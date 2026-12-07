import { createHash } from "node:crypto";
import { XMLBuilder, XMLParser } from "fast-xml-parser";
import { boundedFetch } from "@/lib/network";
import type { ShippingSelection } from "@/lib/validation";
import type { ProductIdentifiers } from "./identifiers";
import type { PublishResult } from "./publish";

interface PrivateListing {
  sku: string;
  draftId?: string;
  title: string;
  description: string;
  conditionId: string;
  conditionNotes?: string;
  categoryId: string;
  price: number;
  zip: string;
  photos: string[];
  specifics: Record<string, string[]>;
  identifiers: ProductIdentifiers;
  shipping: ShippingSelection;
}

const xml = new XMLBuilder({ ignoreAttributes: false });
const parser = new XMLParser({ parseTagValue: false, processEntities: false });

async function tradingRequest(
  accessToken: string,
  call: "VerifyAddFixedPriceItem" | "AddFixedPriceItem" | "GetItem",
  payload: Record<string, unknown>,
) {
  const payloadXml = xml.build({
    [call + "Request"]: {
      "@_xmlns": "urn:ebay:apis:eBLBaseComponents",
      ...payload,
    },
  });
  // XML 1.0 excludes some pasted control characters and unpaired surrogates.
  // The Unicode flag preserves valid supplementary characters, including emoji.
  const cleanXml = payloadXml.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
  const body = '<?xml version="1.0" encoding="UTF-8"?>' + cleanXml;
  const response = await boundedFetch("https://api.ebay.com/ws/api.dll", {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      "Content-Length": String(Buffer.byteLength(body, "utf8")),
      "X-EBAY-API-CALL-NAME": call,
      "X-EBAY-API-SITEID": "0",
      "X-EBAY-API-COMPATIBILITY-LEVEL": "1489",
      "X-EBAY-API-IAF-TOKEN": accessToken,
    },
    body,
  });
  if (!response.ok) throw new Error(`eBay ${call} returned HTTP ${response.status}.`);
  const result = parser.parse(await response.text())?.[call + "Response"];
  if (!result?.Ack) throw new Error(`eBay returned an unreadable ${call} response.`);
  return result;
}

function packageDetails(shipping: ShippingSelection) {
  const { weightOz, lengthIn, widthIn, heightIn } = shipping;
  if (weightOz === undefined && lengthIn === undefined) return undefined;
  const ounces = weightOz === undefined ? undefined : Math.ceil(weightOz);
  return {
    MeasurementUnit: "English",
    ShippingPackage: "PackageThickEnvelope",
    ...(ounces === undefined ? {} : {
      WeightMajor: Math.floor(ounces / 16),
      WeightMinor: ounces % 16,
    }),
    ...(lengthIn === undefined ? {} : {
      PackageLength: Math.ceil(lengthIn),
      PackageWidth: Math.ceil(widthIn!),
      PackageDepth: Math.ceil(heightIn!),
    }),
  };
}

function requestItem(details: PrivateListing) {
  const { identifiers, shipping } = details;
  const product = { UPC: identifiers.upc, EAN: identifiers.ean, ISBN: identifiers.isbn };
  const packaging = packageDetails(shipping);
  return {
    Title: details.title,
    Description: details.description,
    PrimaryCategory: { CategoryID: details.categoryId },
    ConditionID: details.conditionId,
    ...(details.conditionNotes ? { ConditionDescription: details.conditionNotes } : {}),
    Country: "US",
    Currency: "USD",
    PostalCode: details.zip,
    Site: "US",
    ListingType: "FixedPriceItem",
    ListingDuration: "GTC",
    StartPrice: details.price.toFixed(2),
    Quantity: 1,
    SKU: details.sku,
    InventoryTrackingMethod: "ItemID",
    PrivateListing: true,
    PictureDetails: { PictureURL: details.photos },
    ItemSpecifics: {
      NameValueList: Object.entries(details.specifics).map(([Name, Value]) => ({ Name, Value })),
    },
    ...(Object.values(product).some(Boolean) ? {
      ProductListingDetails: {
        ...Object.fromEntries(Object.entries(product).filter(([, value]) => value)),
        IncludePrefilledItemInformation: false,
        IncludeStockPhotoURL: false,
      },
    } : {}),
    SellerProfiles: {
      SellerShippingProfile: { ShippingProfileID: shipping.fulfillmentPolicyId },
      SellerPaymentProfile: { PaymentProfileID: shipping.paymentPolicyId },
      SellerReturnProfile: { ReturnProfileID: shipping.returnPolicyId },
    },
    ...(packaging ? { ShippingPackageDetails: packaging } : {}),
  };
}

const accepted = (ack: unknown) => ack === "Success" || ack === "Warning";

function issues(result: any, stage: string): { message: string; privateSetting: boolean }[] {
  const errors = Array.isArray(result.Errors) ? result.Errors : result.Errors ? [result.Errors] : [];
  return errors.map((error: any) => {
    if (error.ErrorCode === "5") {
      const build = typeof result.Build === "string" && /^[A-Za-z0-9_-]+$/.test(result.Build)
        ? ` (eBay build ${result.Build})`
        : "";
      return { message: `eBay 5: eBay could not parse the XML during ${stage}${build}.`, privateSetting: false };
    }
    const message = String(error.LongMessage || error.ShortMessage || "").trim();
    return {
      message: [error.ErrorCode ? `eBay ${error.ErrorCode}` : "", message].filter(Boolean).join(": "),
      privateSetting: /private\s*listing/i.test(message),
    };
  });
}

export async function publishPrivateListing(accessToken: string, details: PrivateListing): Promise<PublishResult> {
  const sku = details.sku;
  const item = requestItem(details);
  const verification = await tradingRequest(accessToken, "VerifyAddFixedPriceItem", { Item: item });
  const reviewIssues = issues(verification, "listing validation");
  const blocking = reviewIssues.find((issue) => issue.privateSetting);
  if (!accepted(verification.Ack) || blocking)
    return { success: false, sku, error: blocking?.message || reviewIssues[0]?.message || "eBay rejected the private listing review." };

  // Keep retries stable per draft. Older attempts retain their original UUID.
  const key = details.draftId
    ? "listing-writer-private-us-draft:" + details.draftId
    : "listing-writer-private-us:" + sku;
  const uuid = createHash("sha256").update(key)
    .digest("hex").slice(0, 32).toUpperCase();
  const result = await tradingRequest(accessToken, "AddFixedPriceItem", {
    Item: { ...item, UUID: uuid },
  });
  const listingId = typeof result.ItemID === "string" && /^\d+$/.test(result.ItemID)
    ? result.ItemID
    : undefined;
  if (!accepted(result.Ack) || !listingId)
    return { success: false, sku, error: issues(result, "publication")[0]?.message || "eBay did not confirm the listing. Check Seller Hub before retrying." };

  try {
    const live = await tradingRequest(accessToken, "GetItem", { ItemID: listingId });
    if (accepted(live.Ack) && live.Item?.PrivateListing === "true")
      return { success: true, sku, listingId };
  } catch {
    // eBay returned an item ID, so treat a readback failure as an existing listing.
  }
  return {
    success: true,
    sku,
    listingId,
    warnings: ["eBay published this item, but the Writer could not confirm Private listing. Check the live item before posting more."],
  };
}
