import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { deleteEbayAccountData, managedEbayConnections } from "@/lib/ebay/connection-store";
import { appToken } from "@/lib/ebay/taxonomy";
import { boundedFetch } from "@/lib/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const signatureSchema = z.object({
  alg: z.literal("ecdsa"),
  kid: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/),
  digest: z.enum(["SHA1", "SHA256"]),
  signature: z.string().regex(/^[a-zA-Z0-9+/]+={0,2}$/).max(512),
});
const notificationSchema = z.object({
  metadata: z.object({ topic: z.literal("MARKETPLACE_ACCOUNT_DELETION") }),
  notification: z.object({
    data: z.object({ userId: z.string().min(1).max(512) }),
  }),
});

const keys = new Map<string, { key: KeyObject; digest: string; expiresAt: number }>();

async function publicKey(id: string) {
  const cached = keys.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached;
  const token = await appToken().catch((error: unknown) => {
    const status = error instanceof Error
      ? /^eBay app token failed \((\d{3})\)$/.exec(error.message)?.[1]
      : undefined;
    console.warn("[ebay account deletion] application token unavailable", { status });
    throw error;
  });
  const result = await boundedFetch(
    `https://api.ebay.com/commerce/notification/v1/public_key/${id}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (result.status === 404) return null;
  if (!result.ok) {
    console.warn("[ebay account deletion] public key lookup rejected", { status: result.status });
    throw new Error("Could not retrieve the eBay verification key.");
  }
  const { key, digest } = z.object({
    key: z.string(),
    digest: z.enum(["SHA1", "SHA256"]),
  }).parse(await result.json());
  const pem = key.replace(/-----BEGIN PUBLIC KEY-----\s*/, "-----BEGIN PUBLIC KEY-----\n")
    .replace(/\s*-----END PUBLIC KEY-----/, "\n-----END PUBLIC KEY-----");
  const publicKey = createPublicKey(pem);
  if (publicKey.asymmetricKeyType !== "ec") return null;
  if (keys.size >= 32) keys.clear();
  const entry = { key: publicKey, digest, expiresAt: Date.now() + 3_600_000 };
  keys.set(id, entry);
  return entry;
}

export function GET(req: NextRequest) {
  const endpoint = process.env.EBAY_DELETION_ENDPOINT_URL;
  const token = process.env.EBAY_DELETION_VERIFICATION_TOKEN;
  if (!managedEbayConnections() || !endpoint || !token)
    return new NextResponse(null, { status: 503 });
  const challenge = req.nextUrl.searchParams.get("challenge_code");
  if (!challenge || challenge.length > 512)
    return new NextResponse(null, { status: 400 });
  const challengeResponse = createHash("sha256")
    .update(challenge).update(token).update(endpoint).digest("hex");
  return NextResponse.json({ challengeResponse });
}

export async function POST(req: NextRequest) {
  if (!managedEbayConnections()) return new NextResponse(null, { status: 503 });
  const header = req.headers.get("x-ebay-signature");
  if (!header || header.length > 4096) return new NextResponse(null, { status: 412 });
  let signature: z.infer<typeof signatureSchema>;
  try {
    signature = signatureSchema.parse(JSON.parse(Buffer.from(header, "base64").toString("utf8")));
  } catch {
    return new NextResponse(null, { status: 412 });
  }
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length > 16_384) return new NextResponse(null, { status: 413 });

  let stage = "signature verification";
  try {
    let message: unknown;
    try {
      message = JSON.parse(bytes.toString("utf8"));
    } catch {
      return new NextResponse(null, { status: 400 });
    }
    const entry = await publicKey(signature.kid);
    const signed = Buffer.from(signature.signature, "base64");
    const algorithm = signature.digest.toLowerCase();
    if (!entry || entry.digest !== signature.digest ||
        !(verify(algorithm, bytes, entry.key, signed) ||
          verify(algorithm, Buffer.from(JSON.stringify(message)), entry.key, signed)))
      return new NextResponse(null, { status: 412 });
    const parsed = notificationSchema.safeParse(message);
    if (!parsed.success) return new NextResponse(null, { status: 400 });
    stage = "database deletion";
    await deleteEbayAccountData(parsed.data.notification.data.userId);
    return new NextResponse(null, { status: 204 });
  } catch {
    // Record the stage without logging credentials, signatures or account data.
    console.error("[ebay account deletion] notification processing failed", { stage });
    // Return a failure so eBay retries when key retrieval or deletion fails.
    return new NextResponse(null, { status: 503 });
  }
}
