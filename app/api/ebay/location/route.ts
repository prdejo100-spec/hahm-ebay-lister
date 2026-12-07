import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { createShippingOrigin } from "@/lib/ebay/publish";
import { accessTokenFromCookie, EBAY_COOKIE } from "@/lib/ebay/session";
import { isUSShippingZip } from "@/lib/shipping-origin";

export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const zip = typeof body?.zip === "string" ? body.zip.trim() : "";
  if (!isUSShippingZip(zip))
    return NextResponse.json({ ok: false, error: "Enter a five-digit US shipping ZIP code." }, { status: 400 });

  try {
    const token = await accessTokenFromCookie(req.cookies.get(EBAY_COOKIE)?.value);
    if (!token)
      return NextResponse.json({ ok: false, error: "Connect eBay before setting a shipping origin." }, { status: 401 });
    const locationKey = await createShippingOrigin(token, zip);
    return NextResponse.json({ ok: true, locationKey });
  } catch (error) {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 502 });
  }
}
