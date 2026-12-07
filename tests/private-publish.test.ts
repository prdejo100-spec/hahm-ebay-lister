import { beforeEach, describe, expect, it, vi } from "vitest";
import { boundedFetch } from "@/lib/network";
import { publishPrivateListing } from "@/lib/ebay/private-publish";

vi.mock("@/lib/network", () => ({ boundedFetch: vi.fn() }));
const send = vi.mocked(boundedFetch);
const item = {
  sku: "BG-01",
  title: "Game & Expansion",
  description: "Board game <sealed>",
  conditionId: "1000",
  categoryId: "180349",
  price: 22,
  zip: "77385",
  photos: ["https://i.ebayimg.com/demo.jpg"],
  specifics: { Theme: ["Games"] },
  identifiers: { upc: "012345678905" },
  shipping: {
    fulfillmentPolicyId: "10001",
    paymentPolicyId: "10002",
    returnPolicyId: "10003",
    locationKey: "origin",
  },
};
const xml = (name: string, body: string) =>
  new Response(`<${name}Response>${body}</${name}Response>`);
const verifyOk = () => xml("VerifyAddFixedPriceItem", "<Ack>Success</Ack>");

beforeEach(() => send.mockReset());

describe("private eBay publishing", () => {
  it("verifies and submits a private listing, then reads its live privacy flag", async () => {
    send
      .mockResolvedValueOnce(verifyOk())
      .mockResolvedValueOnce(xml("AddFixedPriceItem", "<Ack>Success</Ack><ItemID>123456789012</ItemID>"))
      .mockResolvedValueOnce(xml("GetItem", "<Ack>Success</Ack><Item><PrivateListing>true</PrivateListing></Item>"));

    expect(await publishPrivateListing("token", item)).toEqual({
      success: true, sku: item.sku, listingId: "123456789012",
    });
    for (const index of [0, 1]) {
      const body = String(send.mock.calls[index][1]?.body);
      expect(body).toContain("<PrivateListing>true</PrivateListing>");
      expect(body).toContain("<InventoryTrackingMethod>ItemID</InventoryTrackingMethod>");
      expect(body).toContain("<SKU>BG-01</SKU>");
      expect(body).toContain("Game &amp; Expansion");
      expect(body).toContain("<UPC>012345678905</UPC>");
      expect(body).toContain("<ShippingProfileID>10001</ShippingProfileID>");
    }
  });

  it("sends declared UTF-8 XML with the byte length and valid XML characters", async () => {
    send.mockResolvedValueOnce(xml("VerifyAddFixedPriceItem", "<Ack>Failure</Ack>"));
    await publishPrivateListing("token", {
      ...item,
      title: "Café & Tea ☕",
      description: "Box\u0000 with café 🎲\n<sealed>\uD800",
    });

    const request = send.mock.calls[0][1];
    const body = String(request?.body);
    expect(body).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    expect(body).toContain("<Title>Café &amp; Tea ☕</Title>");
    expect(body).toContain("<Description>Box with café 🎲\n&lt;sealed&gt;</Description>");
    expect(new Headers(request?.headers).get("Content-Length")).toBe(
      String(Buffer.byteLength(body, "utf8")),
    );
    expect(body).toMatch(/<\/VerifyAddFixedPriceItemRequest>$/);
  });

  it("reports the eBay build and validation stage when the XML is rejected", async () => {
    send.mockResolvedValueOnce(xml("VerifyAddFixedPriceItem",
      "<Ack>Failure</Ack><Build>E1485_TEST</Build><Errors><ErrorCode>5</ErrorCode></Errors>",
    ));
    expect(await publishPrivateListing("token", item)).toMatchObject({
      success: false,
      error: "eBay 5: eBay could not parse the XML during listing validation (eBay build E1485_TEST).",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not publish if eBay warns that the privacy setting is unsupported", async () => {
    send.mockResolvedValueOnce(xml("VerifyAddFixedPriceItem",
      "<Ack>Warning</Ack><Errors><LongMessage>Private listing is not supported</LongMessage></Errors>",
    ));
    expect(await publishPrivateListing("token", item)).toMatchObject({ success: false });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reuses the same UUID after an uncertain publication result", async () => {
    for (let i = 0; i < 2; i++) {
      send.mockResolvedValueOnce(verifyOk()).mockRejectedValueOnce(new Error("timeout"));
      await expect(publishPrivateListing("token", { ...item, draftId: "draft-one" })).rejects.toThrow("timeout");
    }
    const uuid = (index: number) => String(send.mock.calls[index][1]?.body)
      .match(/<UUID>([A-F0-9]{32})<\/UUID>/)?.[1];
    expect(uuid(1)).toBeDefined();
    expect(uuid(3)).toBe(uuid(1));
  });

  it("uses separate publication IDs for drafts with the same SKU", async () => {
    for (const draftId of ["draft-one", "draft-two"]) {
      send.mockResolvedValueOnce(verifyOk()).mockRejectedValueOnce(new Error("timeout"));
      await expect(publishPrivateListing("token", { ...item, draftId })).rejects.toThrow("timeout");
    }
    const posts = [1, 3].map((index) => String(send.mock.calls[index][1]?.body));
    const uuids = posts.map((body) => body.match(/<UUID>([A-F0-9]{32})<\/UUID>/)?.[1]);
    expect(posts.every((body) => body.includes("<SKU>BG-01</SKU>"))).toBe(true);
    expect(uuids[0]).toBeDefined();
    expect(uuids[1]).toBeDefined();
    expect(uuids[1]).not.toBe(uuids[0]);
  });

  it("preserves the item ID and warns if the live privacy setting cannot be confirmed", async () => {
    send
      .mockResolvedValueOnce(verifyOk())
      .mockResolvedValueOnce(xml("AddFixedPriceItem", "<Ack>Success</Ack><ItemID>123456789012</ItemID>"))
      .mockResolvedValueOnce(xml("GetItem", "<Ack>Success</Ack><Item><PrivateListing>false</PrivateListing></Item>"));
    const result = await publishPrivateListing("token", item);
    expect(result).toMatchObject({ success: true, listingId: "123456789012" });
    expect(result.warnings?.[0]).toContain("could not confirm Private listing");
  });
});
