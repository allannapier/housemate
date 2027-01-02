import { expect, test, type Page } from "@playwright/test";
import { openRecords } from "./records";

const analysis = {
  demo: false,
  kind: "appliance",
  name: "Combi boiler",
  location: "Kitchen cupboard",
  brand: "Worcester Bosch",
  confidence: "high",
  readings: [{ label: "Pressure", value: "1.1 bar", confidence: "medium" }],
  details: [{ label: "Fuel", value: "Natural gas", confidence: "high" }],
  photoTip: "Photograph the rating plate for the exact model.",
  labelBox: { x: 0.2, y: 0.2, w: 0.3, h: 0.2 },
  steps: ["Check the pressure"],
  items: [],
  others: [],
  issues: [{ title: "Small leak", urgency: "professional", cause: "Worn seal", advice: "Call an engineer", cost: "£80–£150" }],
  reminders: [{ title: "Boiler service", due: "2028-01-01", category: "service", everyMonths: 12 }],
};

/** Answer the API routes, recording what the app sent. */
async function mockApi(page: Page) {
  const sent: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.route("**/api/analyse", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    await new Promise((done) => setTimeout(done, 400));
    await route.fulfill({
      json:
        body.mode === "closeup"
          ? { demo: false, model: "Greenstar 30i", confidence: "high", details: [], readings: [] }
          : analysis,
    });
  });
  await page.route("**/api/ask", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      json: { demo: false, title: "Check the pressure", answer: "Look at the gauge.", steps: [], urgency: "diy", sources: [] },
    });
  });
  return sent;
}

/** A large photo, as a phone would take it. */
async function bigPhoto(page: Page) {
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 2250;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#89a";
    ctx.fillRect(0, 0, 3000, 2250);
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return { name: "boiler.jpg", mimeType: "image/jpeg", buffer: Buffer.from(url.split(",")[1], "base64") };
}

const longEdge = (page: Page, url: string) =>
  page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return Math.max(img.width, img.height);
  }, url);

const addPhoto = async (page: Page) => page.locator('input[type="file"]').setInputFiles(await bigPhoto(page));

test("first screen and example home show Gemini and never call it unasked", async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto("/");
  await openRecords(page);
  await expect(page.getByText("Photo reading and answers by Gemini")).toBeVisible();
  await page.getByRole("button", { name: "See an example home" }).click();
  await expect(page.getByRole("heading", { name: "Example home" })).toBeVisible();
  await expect(page.getByText("Photo reading and answers by Gemini")).toBeVisible();
  expect(sent).toHaveLength(0);

  await page.getByRole("button", { name: /Combi boiler/ }).click();
  await expect(page.getByText("Example card, not read from a photo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await page.goBack();

  await page.getByRole("button", { name: "Reminders" }).click();
  await expect(page.getByText("Smoke alarm batteries")).toBeVisible();
  await expect(page.getByText("Boiler service")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await page.goBack();

  await page.getByRole("button", { name: /Ask Gemini/ }).click();
  await expect(page.getByText("Live answer by Gemini, using the made-up example home")).toBeVisible();
  await expect(page.getByText("You can fix this")).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("a real photo is read, looked at again, saved, and replaces the example", async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto("/");
  await openRecords(page);
  await page.getByRole("button", { name: "See an example home" }).click();
  await addPhoto(page);
  await page.getByRole("button", { name: "Read this photo" }).click();
  await expect(page.getByRole("status")).toContainText("Gemini is reading your photo");
  await expect(page.getByRole("status")).toContainText("closer look");

  await expect(page.getByRole("heading", { name: "Check and save" })).toBeVisible();
  await expect(page.getByLabel("Make and model")).toHaveValue("Worcester Bosch Greenstar 30i");
  await expect(page.getByText("Check this")).toBeVisible();
  await expect(page.getByText("Rough cost (estimate): £80–£150")).toBeVisible();
  await expect(page.getByText("Boiler service")).toBeVisible();
  expect(sent.map((s) => s.mode)).toEqual([undefined, "closeup"]);
  expect(await longEdge(page, `data:image/jpeg;base64,${sent[0].imageBase64}`)).toBe(2048);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Your home" })).toBeVisible();
  await expect(page.getByText("Documents drawer")).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: /Combi boiler/ }).click();
  await expect(page.getByText("1.1 bar")).toBeVisible();
  await expect(page.getByText("Natural gas")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  // The stored copy stays small.
  const src = await page.getByRole("img", { name: "Combi boiler" }).getAttribute("src");
  expect(await longEdge(page, src!)).toBe(1280);
});

test("a home saved before this change still loads", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "housemate-home-v2",
      JSON.stringify({
        example: false,
        records: [
          {
            id: "a", kind: "appliance", name: "Old boiler", room: "Kitchen", location: "Kitchen", model: "30i",
            steps: ["Hold reset"], items: [], issues: [{ title: "Drip", urgency: "monitor", advice: "Watch it" }],
          },
        ],
        reminders: [{ id: "r", title: "Boiler service", due: "2027-03-01", category: "service", recordId: "a" }],
      })
    );
  });
  await page.goto("/");
  await openRecords(page);
  await expect(page.getByRole("heading", { name: "Your home" })).toBeVisible();
  await page.getByRole("button", { name: /Old boiler/ }).click();
  await expect(page.getByText("Drip · Keep an eye on it")).toBeVisible();
  await expect(page.getByText("Hold reset")).toBeVisible();
});

test("a first-version home is upgraded", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "housemate-profile-v1",
      JSON.stringify({ items: [{ id: "x1", name: "Spare fuses", location: "Hall drawer" }] })
    );
  });
  await page.goto("/");
  await openRecords(page);
  await page.getByRole("button", { name: /Hall drawer/ }).click();
  await expect(page.getByText("Spare fuses")).toBeVisible();
});

test("a product can be looked up online and the result kept", async ({ page }) => {
  await mockApi(page);
  const asked: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.route("**/api/lookup", async (route) => {
    asked.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        text: "Greenstar 30i: a combi boiler.\nEA means no flame.",
        searched: true,
        sources: [{ url: "https://example.com/manual", title: "example.com" }],
        suggestions: '<a href="https://www.google.com/search?q=greenstar">greenstar manual</a>',
      },
    });
  });
  await page.goto("/");
  await openRecords(page);
  await addPhoto(page);
  await page.getByRole("button", { name: "Read this photo" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: /Combi boiler/ }).click();

  await page.getByRole("button", { name: "Look it up online" }).click();
  await expect(page.getByText("EA means no flame.")).toBeVisible();
  await expect(page.getByRole("link", { name: "example.com" })).toHaveAttribute("target", "_blank");
  await expect(page.frameLocator('iframe[title="Google Search suggestions"]').getByText("greenstar manual")).toBeVisible();
  expect(asked[0].model).toBe("Greenstar 30i");
  expect(asked[0].imageBase64.length).toBeGreaterThan(100);
  expect(asked[0].location).toBeUndefined();

  await page.getByRole("button", { name: "Keep on this card" }).click();
  await page.reload();
  await page.getByRole("button", { name: /Combi boiler/ }).click();
  await expect(page.getByText("EA means no flame.")).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("button", { name: "Look it up online" })).toBeVisible();
});
