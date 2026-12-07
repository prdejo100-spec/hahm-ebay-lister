import { expect, it } from "vitest";
import { batchDraftIssues, draftIssues } from "@/lib/client-review";
import type { ItemGroup } from "@/lib/types";

it("allows separate private listings in a batch to use the same SKU", () => {
  const first: ItemGroup = {
    id: "first",
    sku: "RACK-1",
    name: "First item",
    photoIds: ["photo"],
    status: "done",
    listing: { title: "First item", description: "Description", suggested_price: 19.99 },
  };
  const groups = [first, { ...first, id: "second" }];

  expect(batchDraftIssues(first, groups, true)).toEqual(draftIssues(first));
  expect(batchDraftIssues(first, groups, false)).toContain(
    "Another item in this batch has the same SKU.",
  );
});
