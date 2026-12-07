import { LISTING_WRITER_ORIGIN_KEY } from "./shipping-origin";
import type { AccountOptions } from "./ebay/publish";
import type { ShippingSelection } from "./validation";
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function preferredPolicy(
  verified: { id: string; name: string }[],
  preferredName: string,
): string | undefined {
  const named = verified.filter((policy) => normalize(policy.name) === normalize(preferredName));
  if (named.length === 1) return named[0].id;
  return verified.length === 1 ? verified[0].id : undefined;
}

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
  if (!next.paymentPolicyId) {
    const paymentPolicyId = preferredPolicy(
      options.payment.filter((policy) => policy.immediatePay),
      "eBay Payments:Immediate pay",
    );
    if (paymentPolicyId) next.paymentPolicyId = paymentPolicyId;
  }
  if (!next.returnPolicyId) {
    const returnPolicyId = preferredPolicy(
      options.returns.filter((policy) => policy.buyerPaid30DayMoneyBack),
      "30 days money back (259250514010)",
    );
    if (returnPolicyId) next.returnPolicyId = returnPolicyId;
  }
  if (!next.locationKey) {
    const locations = options.locations.filter(
      (location) => normalize(location.name.split("·")[0]) === normalize("Hustle at Home Mom HQ"),
    );
    if (locations.length === 1) next.locationKey = locations[0].id;
  }
  return next;
}
