import { LISTING_WRITER_ORIGIN_KEY } from "./shipping-origin";
import type { AccountOptions } from "./ebay/publish";
import type { ShippingSelection } from "./validation";
const keys = {
  paymentPolicyId: "payment",
  returnPolicyId: "returns",
  locationKey: "locations",
} as const;
const names = {
  paymentPolicyId: "Managed Payments",
  returnPolicyId: "Returns Accepted,Seller,30 Days,Money Back#1",
  locationKey: "Hustle at Home Mom HQ",
};
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
export function applyShippingDefaults(
  current: Partial<ShippingSelection>,
  options: AccountOptions,
  defaultFulfillmentPolicyId?: string,
): Partial<ShippingSelection> {
  const next = { ...current };
  if (!next.fulfillmentPolicyId &&
      options.fulfillment.some((policy) => policy.id === defaultFulfillmentPolicyId))
    next.fulfillmentPolicyId = defaultFulfillmentPolicyId;
  if (!next.locationKey && options.locations.some((location) => location.id === LISTING_WRITER_ORIGIN_KEY))
    next.locationKey = LISTING_WRITER_ORIGIN_KEY;
  for (const key of Object.keys(keys) as (keyof typeof keys)[]) {
    if (next[key]) continue;
    const matches = options[keys[key]].filter((o) =>
      key === "locationKey"
        ? normalize(o.name.split("·")[0]) === normalize(names[key])
        : normalize(o.name) === normalize(names[key]),
    );
    if (matches.length === 1) next[key] = matches[0].id;
  }
  return next;
}
