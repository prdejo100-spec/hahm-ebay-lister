import { expect, it } from "vitest";
import { applyShippingDefaults } from "@/lib/shipping-defaults";
import { shippingSchema } from "@/lib/validation";
const options = {
  fulfillment: [
    { id: "usual", name: "USPS Ground Advantage ($7.95), 2 day handling" },
    { id: "heavy", name: "Heavy shipping" },
  ],
  payment: [{ id: "payment", name: "eBay Payments:Immediate pay", immediatePay: true }],
  returns: [
    { id: "return", name: "30 days money back (259250514010)", buyerPaid30DayMoneyBack: true },
    { id: "free-return", name: "free 30 days money back", buyerPaid30DayMoneyBack: false },
  ],
  locations: [{ id: "origin", name: "Hustle at Home Mom HQ · 84095 · US" }],
};
it("uses verified account IDs for the requested defaults, without overwriting overrides", () => {
  expect(applyShippingDefaults({}, options)).not.toHaveProperty("fulfillmentPolicyId");
  const defaults = applyShippingDefaults({}, options, "usual");
  expect(defaults).toEqual({
    fulfillmentPolicyId: "usual",
    paymentPolicyId: "payment",
    returnPolicyId: "return",
    locationKey: "origin",
  });
  expect(
    applyShippingDefaults({ fulfillmentPolicyId: "heavy" }, options, "usual")
      .fulfillmentPolicyId,
  ).toBe("heavy");
  expect(
    applyShippingDefaults({}, { ...options, fulfillment: [] }, "usual"),
  ).not.toHaveProperty("fulfillmentPolicyId");
});
it("allows absent measurements and rejects partial or invalid provided measurements", () => {
  const defaults = applyShippingDefaults({}, options, "usual");
  expect(shippingSchema.safeParse(defaults).success).toBe(true);
  expect(shippingSchema.safeParse({ ...defaults, weightOz: 0 }).success).toBe(
    false,
  );
  expect(shippingSchema.safeParse({ ...defaults, lengthIn: 10 }).success).toBe(
    false,
  );
  expect(shippingSchema.safeParse({ ...defaults, weightOz: 8 }).success).toBe(
    true,
  );
});

it("leaves unverified payment and return defaults unselected and retains explicit selections", () => {
  const unavailable = {
    ...options,
    payment: [{ id: "payment", name: "eBay Payments:Immediate pay" }],
    returns: [{ id: "return", name: "30 days money back (259250514010)" }],
  };
  expect(applyShippingDefaults({}, unavailable)).toEqual({ locationKey: "origin" });
  expect(applyShippingDefaults({ paymentPolicyId: "other", returnPolicyId: "free-return" }, options))
    .toMatchObject({ paymentPolicyId: "other", returnPolicyId: "free-return" });
});

it("uses the exact What A Sale free-shipping policy until a buyer-facing override is selected", () => {
  const store = {
    ...options,
    fulfillment: [
      { id: "ground", name: "Flat:USPS Parcel Se(Free),2 business days#6" },
      { id: "media", name: "Free Media Mail" },
    ],
  };
  expect(applyShippingDefaults({}, store).fulfillmentPolicyId).toBe("ground");
  expect(applyShippingDefaults({}, store, "media").fulfillmentPolicyId).toBe("media");
  expect(applyShippingDefaults({ fulfillmentPolicyId: "media" }, store).fulfillmentPolicyId).toBe("media");
});
