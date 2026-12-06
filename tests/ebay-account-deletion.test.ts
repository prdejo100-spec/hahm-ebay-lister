import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/ebay/account-deletion/route";

const mocks = vi.hoisted(() => ({ remove: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/ebay/connection-store", () => ({
  managedEbayConnections: () => true,
  deleteEbayAccountData: mocks.remove,
}));
vi.mock("@/lib/ebay/taxonomy", () => ({ appToken: async () => "app-token" }));
vi.mock("@/lib/network", () => ({ boundedFetch: mocks.fetch }));

const endpoint = "https://example.com/api/ebay/account-deletion";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("answers the eBay challenge using the configured endpoint URL", async () => {
  vi.stubEnv("EBAY_DELETION_ENDPOINT_URL", endpoint);
  vi.stubEnv("EBAY_DELETION_VERIFICATION_TOKEN", "test-verification-token");
  const response = GET(new NextRequest(endpoint + "?challenge_code=challenge"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    challengeResponse: createHash("sha256")
      .update("challengetest-verification-token" + endpoint)
      .digest("hex"),
  });
});

it("deletes only the account in an authentic notification and rejects tampering", async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  mocks.fetch.mockResolvedValue(Response.json({
    key: pair.publicKey.export({ format: "pem", type: "spki" }),
    digest: "SHA256",
  }));
  const message = JSON.stringify({
    metadata: { topic: "MARKETPLACE_ACCOUNT_DELETION" },
    notification: { data: { userId: "seller-id" } },
  });
  const signature = Buffer.from(JSON.stringify({
    alg: "ecdsa",
    kid: "test-key",
    digest: "SHA256",
    signature: sign("sha256", Buffer.from(message), pair.privateKey).toString("base64"),
  })).toString("base64");
  const request = (body: string) => new NextRequest(endpoint, {
    method: "POST",
    headers: { "x-ebay-signature": signature },
    body,
  });

  expect((await POST(request(message.replace("seller-id", "other-id")))).status).toBe(412);
  expect(mocks.remove).not.toHaveBeenCalled();
  expect((await POST(request(message))).status).toBe(204);
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith("seller-id");
  mocks.remove.mockRejectedValueOnce(new Error("Database unavailable"));
  expect((await POST(request(message))).status).toBe(503);
});
