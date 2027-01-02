import { expect, type Page } from "@playwright/test";

/** From the rooms, the first screen, to the house records. A reload may already have stayed there. */
export async function openRecords(page: Page) {
  const open = page.getByRole("button", { name: /^(Home records|Records)$/ });
  await expect(open.or(page.getByRole("button", { name: "Rooms" }))).toBeVisible();
  if (await open.count()) await open.click();
}
