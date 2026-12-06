import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { readEbayListingIds } from "@/lib/ebay/connection-store";
import { EBAY_COOKIE } from "@/lib/ebay/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  try {
    const listings = await readEbayListingIds(req.cookies.get(EBAY_COOKIE)?.value);
    return NextResponse.json({ listings }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not read the eBay listing IDs." }, { status: 503 });
  }
}
