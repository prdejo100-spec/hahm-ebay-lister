import { createHmac, randomUUID } from "node:crypto";
import { db, environment } from "@/lib/cloud/store";
import { boundedFetch } from "@/lib/network";

const prefix = "db:";
const connections = () => db().from("lister_ebay_connections");

export function managedEbayConnections() {
  return process.env.EBAY_MANAGED_CONNECTIONS === "true";
}

function sessionId(handle?: string) {
  const id = handle?.startsWith(prefix) ? handle.slice(prefix.length) : "";
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

function accountKey(userId: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Set SESSION_SECRET first.");
  return createHmac("sha256", secret).update("ebay-account:" + userId).digest("hex");
}

export async function saveEbayConnection(
  accessToken: string,
  encryptedConnection: string,
  expiresAt: number,
) {
  const response = await boundedFetch("https://apiz.ebay.com/commerce/identity/v1/user/", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Could not verify the eBay account ID (${response.status}).`);
  const { userId } = await response.json();
  if (typeof userId !== "string" || !userId) throw new Error("eBay returned no account ID.");

  const id = randomUUID();
  const { error } = await connections().insert({
    id,
    environment: environment(),
    account_key: accountKey(userId),
    encrypted_connection: encryptedConnection,
    expires_at: new Date(expiresAt).toISOString(),
  });
  if (error) throw new Error("Could not save the eBay connection.");
  return prefix + id;
}

export async function readEbayConnection(handle?: string) {
  const id = sessionId(handle);
  if (!id) return null;
  const { data, error } = await connections()
    .select("encrypted_connection")
    .eq("id", id)
    .eq("environment", environment())
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error("Could not read the eBay connection.");
  return data?.encrypted_connection as string | undefined;
}

export async function deleteEbayConnection(handle?: string) {
  const id = sessionId(handle);
  if (!id) return;
  const { error } = await connections().delete().eq("id", id).eq("environment", environment());
  if (error) throw new Error("Could not delete the eBay connection.");
}

export async function deleteEbayAccountData(userId: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const sessionSecret = process.env.SESSION_SECRET;
  if (!url || !key || !sessionSecret || sessionSecret.length < 32) {
    console.warn("[ebay account deletion] database configuration incomplete", {
      hasUrl: Boolean(url),
      hasKey: Boolean(key),
      sessionSecretValid: Boolean(sessionSecret && sessionSecret.length >= 32),
    });
    throw new Error("The eBay database is not configured.");
  }

  let request;
  try {
    request = connections()
      .delete()
      .eq("environment", environment())
      .eq("account_key", accountKey(userId));
  } catch (error) {
    console.warn("[ebay account deletion] database client initialization failed", {
      errorName: error instanceof TypeError ? "TypeError" : "Error",
      hasNativeWebSocket: typeof WebSocket !== "undefined",
    });
    throw error;
  }

  const { error, status } = await request;
  if (error) {
    const code = /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(error.code) ? error.code : undefined;
    const transportCode = /(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|UND_ERR_CONNECT_TIMEOUT)/.exec(error.details ?? "")?.[0];
    console.warn("[ebay account deletion] database request failed", { status, code, transportCode });
    throw new Error("Could not delete the eBay account data.");
  }
}

export async function saveEbayListingId(handle: string | undefined, sku: string, listingId: string, draftId?: string) {
  const id = sessionId(handle);
  if (!id) return;
  const { error } = await db().from("lister_ebay_listings").upsert(
    { connection_id: id, sku, listing_id: listingId, ...(draftId && { draft_id: draftId }) },
    { onConflict: "connection_id,listing_id" },
  );
  if (error) throw new Error("Could not save the eBay listing ID.");
}

export async function readEbayListingIds(handle?: string) {
  const id = sessionId(handle);
  if (!id || !(await readEbayConnection(handle))) return [];
  const { data, error } = await db().from("lister_ebay_listings")
    .select("sku,listing_id,draft_id").eq("connection_id", id);
  if (error) throw new Error("Could not read the eBay listing IDs.");
  return data;
}
