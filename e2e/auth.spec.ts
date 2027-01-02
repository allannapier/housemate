import { expect, test, type Page } from "@playwright/test";
import { AUTH } from "./auth.env";
import { openRecords } from "./records";

const demoLink = `/?demo=${AUTH.DEMO_KEY}`;

const REAL_HOME = JSON.stringify({
  example: false,
  records: [{ id: "a", kind: "appliance", name: "Real boiler", room: "Kitchen", location: "Kitchen", items: [] }],
  reminders: [],
});

const google = (page: Page) => page.getByRole("button", { name: "Sign in with Google" });
const demo = (page: Page) => page.getByRole("button", { name: "Demo", exact: true });
const firstVisit = (page: Page) => expect(page.getByRole("button", { name: "Film my home" })).toBeVisible();

/** Add one thing by photo, with the reading stubbed. */
async function addBoiler(page: Page) {
  await page.route("**/api/analyse", (route) =>
    route.fulfill({
      json: {
        demo: false, kind: "appliance", name: "Demo boiler", location: "Kitchen", confidence: "high",
        readings: [], details: [], steps: [], items: [], others: [], issues: [], reminders: [],
      },
    })
  );
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 200;
    return canvas.toDataURL("image/jpeg");
  });
  await page.locator('input[type="file"]').setInputFiles({
    name: "boiler.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(url.split(",")[1], "base64"),
  });
  await page.getByRole("button", { name: "Read this photo" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Your home" })).toBeVisible();
}

test("signing out closes the site and its API", async ({ page }) => {
  await page.goto("/");
  await firstVisit(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(google(page)).toBeVisible();
  await expect(demo(page)).toHaveCount(0);
  await page.reload();
  await expect(google(page)).toBeVisible();
  expect((await page.request.post("/api/ask", { data: {} })).status()).toBe(401);
});

test.describe("without a session", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the plain address offers only Google, and a refused account gets one line", async ({ page }) => {
    await page.goto("/");
    await expect(google(page)).toBeVisible();
    await expect(demo(page)).toHaveCount(0);
    await page.goto("/?demo=guess");
    await expect(demo(page)).toHaveCount(0);
    await page.goto("/?error=refused");
    await expect(page.getByRole("alert")).toHaveText("That Google account isn’t approved.");

    const res = await page.request.get("/auth/google", { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    const to = new URL(res.headers().location);
    expect(to.host).toBe("accounts.google.com");
    expect(to.searchParams.get("redirect_uri")).toBe("http://localhost:3100/auth/google/callback");
  });

  test("each tap on Demo starts an empty home and leaves the real one alone", async ({ page }) => {
    await page.goto(demoLink);
    // A real home already on this device.
    await page.evaluate((home) => localStorage.setItem("housemate-home-v2", home), REAL_HOME);
    await demo(page).click();
    await firstVisit(page);
    await openRecords(page);
    await expect(page.getByRole("button", { name: "See an example home" })).toBeVisible();
    await expect(page.getByText("Real boiler")).toHaveCount(0);

    await addBoiler(page);
    await expect(page.getByText("A demo home, kept only in this tab.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("img", { name: "Demo boiler" })).toHaveAttribute("src", /^data:image/);

    await page.getByRole("button", { name: "Leave demo" }).click();
    await demo(page).click();
    await firstVisit(page);
    await openRecords(page);
    await expect(page.getByRole("button", { name: "See an example home" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("housemate-home-v2"))).toBe(REAL_HOME);
    // The last demo's photos are gone too.
    await expect
      .poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)))
      .not.toContain("housemate-demo");
  });
});
