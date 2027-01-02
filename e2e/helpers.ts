import { expect, type Page } from "@playwright/test";
import { EMAIL } from "./auth.env";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A flat picture of one colour, as a stand-in for a photo or for Gemini's picture. */
export async function jpeg(page: Page, colour: string, width = 1600, height = 1200) {
  const url = await page.evaluate(
    ([colour, width, height]) => {
      const canvas = document.createElement("canvas");
      canvas.width = width as number;
      canvas.height = height as number;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = colour as string;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.9);
    },
    [colour, width, height]
  );
  return url.split(",")[1];
}

export const file = async (page: Page, colour: string, name = "photo.jpg") => ({
  name,
  mimeType: "image/jpeg",
  buffer: Buffer.from(await jpeg(page, colour), "base64"),
});

export const CAR = { name: "My car", what: "a car", ideas: ["Change the paint", "New wheels", "Add a roof box"] };

/** Answer the photo and change routes, a new colour each time, recording what was sent. */
export async function mockGemini(page: Page, names: { name: string; things: { name: string; item: number }[] }[] = []) {
  const sent = { look: [] as any[], remodel: [] as any[] };
  await page.route("**/api/look", (route) => {
    sent.look.push(route.request().postDataJSON());
    return route.fulfill({ json: CAR });
  });
  await page.route("**/api/remodel", async (route) => {
    const body = route.request().postDataJSON();
    sent.remodel.push(body);
    const n = sent.remodel.length;
    const imageBase64 = await jpeg(page, ["#33c", "#c33", "#3c3"][n % 3]);
    await new Promise((done) => setTimeout(done, 200));
    const named = names[n - 1] ?? { name: `Change ${n}`, things: [{ name: `Thing ${n}`, item: 0 }] };
    await route.fulfill({ json: { imageBase64, mimeType: "image/jpeg", gone: [], ...named } });
  });
  return sent;
}

/** Upload a photo from the home screen and wait for the project it starts. */
export async function upload(page: Page) {
  await page.getByLabel("Upload").setInputFiles(await file(page, "#765"));
  await expect(page.getByRole("heading", { name: "What would you change?" })).toBeVisible();
}

export const box = (page: Page) => page.getByLabel("Describe a change");
export const model = (page: Page) => page.getByRole("button", { name: "Model it" }).click();
export const versions = (page: Page) => page.getByRole("navigation", { name: "Versions" }).getByRole("button");
export const inDesign = (page: Page) => page.getByRole("region", { name: "In this design" }).getByRole("listitem");
/** "Version 2 of 2", under the name on a phone; wide screens show the versions down the side instead. */
export const subtitle = (page: Page) => page.locator(".title p");
export const home = (page: Page) => page.getByRole("button", { name: "Back to projects" }).click();
export const cards = (page: Page) => page.getByRole("list", { name: "Your projects" }).getByRole("listitem");

/** The signed-in account's projects, as kept on this device. */
export const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), `showhome-projects:${EMAIL}`);

export const fits = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
