import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { EBAY_COOKIE } from "@/lib/ebay/session";

import { deleteEbayConnection } from "@/lib/ebay/connection-store";

export const dynamic = "force-dynamic";

// Forget the stored eBay connection.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;

  try {
    await deleteEbayConnection(req.cookies.get(EBAY_COOKIE)?.value);
  } catch {
    return NextResponse.json({ ok: false, error: "Could not delete the saved eBay connection." }, { status: 503 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(EBAY_COOKIE);
  return res;
}
