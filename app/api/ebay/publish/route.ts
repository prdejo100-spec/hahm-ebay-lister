import { withDeadline } from "@/lib/network";
import { validationMessage } from "@/lib/validation";
import { NextRequest, NextResponse } from "next/server";
import { EBAY_COOKIE, accessTokenFromCookie } from "@/lib/ebay/session";
import { guardApiRequest } from "@/lib/api-guard";
import { managedEbayConnections, saveEbayListingId } from "@/lib/ebay/connection-store";
import { publishListing } from "@/lib/ebay/publish";
import type { PublishInput } from "@/lib/ebay/publish";

// Photo upload + several eBay calls + recovery loops — give it room.
// (Uploads now run in parallel, but a 12-photo item with recovery retries can
// still be slow; 300s is within both Hobby-with-fluid-compute and Pro limits.)
export const maxDuration = 300;

async function handle(req: NextRequest) {
  // Check access + rate limit BEFORE parsing the (potentially large) body.
  const denied = guardApiRequest(req);
  if (denied) return denied;

  let body: PublishInput;
  try {
    body = (await req.json()) as PublishInput;
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request." },
      { status: 400 },
    );
  }

  const hasImages = Array.isArray(body.images) && body.images.length > 0;
  const hasImageUrls =
    Array.isArray(body.imageUrls) && body.imageUrls.length > 0;
  if (!body.sku || !body.listing || (!hasImages && !hasImageUrls)) {
    return NextResponse.json(
      { success: false, error: "Missing SKU, listing, or photos." },
      { status: 400 },
    );
  }

  if (body.draftId !== undefined &&
      (typeof body.draftId !== "string" || !/^[a-zA-Z0-9.-]{1,128}$/.test(body.draftId))) {
    return NextResponse.json({ success: false, error: "Invalid draft ID." }, { status: 400 });
  }

  // Mint a fresh access token from the encrypted connection cookie.
  let accessToken: string | null;
  try {
    accessToken = await accessTokenFromCookie(
      req.cookies.get(EBAY_COOKIE)?.value,
    );
  } catch (e) {
    return NextResponse.json(
      { success: false, error: validationMessage(e) },
      { status: 500 },
    );
  }
  if (!accessToken) {
    return NextResponse.json(
      {
        success: false,
        error: "eBay isn't connected. Connect your account and try again.",
      },
      { status: 401 },
    );
  }

  try {
    const result = await publishListing(accessToken, body);
    if (managedEbayConnections() && result.listingId && (result.success || result.alreadyListed)) {
      try {
        await saveEbayListingId(req.cookies.get(EBAY_COOKIE)?.value, body.sku, result.listingId, body.draftId);
      } catch {
        // eBay may already have published the listing. Report that outcome even
        // if saving its ID failed, so the UI does not encourage duplicate posts.
        result.warnings = [...(result.warnings ?? []), "eBay returned a listing ID, but the app could not save it."];
      }
    }
    // A failed publish is a business outcome (eBay rejected the listing), not a
    // server error. Return 422 so it can't be confused with Vercel's own
    // platform 502 (function crash/timeout). The client keys off `success`, not
    // the HTTP status. True server faults still throw and surface as 500 below.
    return NextResponse.json(result, { status: result.success ? 200 : 422 });
  } catch (e) {
    console.error(`[ebay/publish] unhandled error sku=${body.sku}:`, e);
    return NextResponse.json(
      { success: false, sku: body.sku, error: (e as Error).message },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  return withDeadline(240_000, () => handle(req));
}
