export const LISTING_WRITER_ORIGIN_KEY = "listing-writer-shipping-origin";

export function isUSShippingZip(zip: string): boolean {
  return /^\d{5}$/.test(zip);
}
