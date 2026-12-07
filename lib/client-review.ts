import { has99PriceEnding } from "./pricing";
import type { ItemGroup } from "./types";
import { shippingSchema, skuSchema } from "./validation";
import { validateAspects } from "./ebay/draft";
export function draftIssues(g: ItemGroup): string[] {
  const l = g.listing;
  if (!l) return ["Generate a draft first."];
  const issues: string[] = [];
  if (!skuSchema.safeParse(g.sku).success) issues.push("Enter a valid SKU.");
  if (!l.title.trim() || l.title.length > 80)
    issues.push("Title must be 1–80 characters.");
  if (!l.description.trim()) issues.push("Enter a description.");
  if (
    !Number.isFinite(Number(l.suggested_price)) ||
    Number(l.suggested_price) <= 0
  )
    issues.push("Enter a positive price.");
  else if (!has99PriceEnding(l.suggested_price))
    issues.push("Enter a price ending in .99.");
  if (
    !g.preparation ||
    g.preparation.categoryId !== l.category_id ||
    g.preparation.expiresAt < Date.now()
  )
    issues.push("Prepare this category before publishing.");
  else {
    if (!g.preparation.conditions.some((c) => c.value === l.ebay_condition))
      issues.push("Choose an eBay condition.");
    issues.push(
      ...validateAspects(
        Object.fromEntries(
          Object.entries(l.item_specifics ?? {})
            .filter(([, v]) => v.trim())
            .map(([k, v]) => [k, v.split(" | ").map((x) => x.trim())]),
        ),
        g.preparation.aspects,
      ),
    );
  }
  if (!shippingSchema.safeParse(g.shipping).success)
    issues.push(
      "Choose policies and shipping origin. Package measurements are optional; if supplied, enter valid values and all three dimensions.",
    );
  if (!g.photoIds.length || g.photoIds.length > 24)
    issues.push("Select 1–24 photos for this item.");
  return issues;
}

export function batchDraftIssues(
  group: ItemGroup,
  groups: readonly ItemGroup[],
  allowsRepeatedSkus: boolean,
): string[] {
  const issues = draftIssues(group);
  if (
    !allowsRepeatedSkus &&
    groups.some((other) => other.id !== group.id && other.sku === group.sku)
  )
    issues.push("Another item in this batch has the same SKU.");
  return issues;
}
