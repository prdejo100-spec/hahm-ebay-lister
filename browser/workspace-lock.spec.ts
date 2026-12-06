import { expect, test } from "@playwright/test";

test("a second tab can connect to eBay and opens drafts when the workspace lock is released", async ({ page, context }) => {
  await context.route("**/api/ebay/status", (route) =>
    route.fulfill({ json: { configured: true, connected: false, managed: false } }),
  );

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dump every photo." })).toBeVisible();
  const waitingTab = await context.newPage();
  await waitingTab.goto("/");
  await expect(waitingTab.getByText("Waiting for the other Listing Writer tab to close.", { exact: false })).toBeVisible();
  await expect(waitingTab.getByRole("button", { name: "Open eBay" })).toBeVisible();
  await expect(waitingTab.getByRole("heading", { name: "Dump every photo." })).toHaveCount(0);

  await page.close();
  await expect(waitingTab.getByRole("heading", { name: "Dump every photo." })).toBeVisible();
  await expect(waitingTab.getByText("Waiting for the other Listing Writer tab to close.", { exact: false })).toHaveCount(0);
});
