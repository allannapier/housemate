import { expect, test, type Page } from "@playwright/test";
import { AUTH } from "./auth.env";
import { box, model, mockGemini, subtitle, upload } from "./helpers";

const demoLink = `/?demo=${AUTH.DEMO_KEY}`;

const REAL = JSON.stringify([{ id: "a", name: "Real kitchen", photo: { id: "x", url: "/example/original.svg" }, versions: [], shown: "" }]);

const google = (page: Page) => page.getByRole("button", { name: "Sign in with Google" });
const demo = (page: Page) => page.getByRole("button", { name: "Demo", exact: true });
const atHome = (page: Page) => expect(page.getByRole("button", { name: "Talk it through" })).toBeVisible();

test("signing out closes the site and its API", async ({ page }) => {
  await page.goto("/");
  await atHome(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(google(page)).toBeVisible();
  await expect(demo(page)).toHaveCount(0);
  await page.reload();
  await expect(google(page)).toBeVisible();
  expect((await page.request.post("/api/remodel", { data: {} })).status()).toBe(401);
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

  test("each tap on Demo starts with no projects and leaves the real ones alone", async ({ page }) => {
    await mockGemini(page);
    await page.goto(demoLink);
    // A real project already on this device.
    await page.evaluate((real) => localStorage.setItem("showhome-projects", real), REAL);
    await demo(page).click();
    await atHome(page);
    await expect(page.getByText("Real kitchen")).toHaveCount(0);

    await upload(page);
    await box(page).fill("New wheels");
    await model(page);
    await expect(subtitle(page)).toHaveText("Version 1 of 1");
    await page.reload();
    await expect(page.getByRole("img", { name: "My car after" })).toHaveAttribute("src", /^data:image/);

    await page.getByRole("button", { name: "Back to projects" }).click();
    await page.getByRole("button", { name: "Leave demo" }).click();
    await demo(page).click();
    await atHome(page);
    await expect(page.getByText("My car")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("showhome-projects"))).toBe(REAL);
    // The last demo's photos are gone too.
    await expect
      .poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)))
      .not.toContain("housemate-demo");
  });
});
