import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { EMAIL } from "./auth.env";
import { box, cards, file, fits, home, inDesign, jpeg, mockGemini, model, stored, subtitle, upload, versions } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */

const after = (page: Page, name = "My car") => page.getByRole("img", { name: `${name} after` });
const slider = (page: Page) => page.getByRole("slider");

test("the example shows a design, its versions and what is in it, without calling anything", async ({ page }) => {
  const sent = await mockGemini(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "See it changed before you change it" })).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await fits(page);
  await page.getByRole("button", { name: /Try an example/ }).click();

  await expect(subtitle(page)).toHaveText("Version 3 of 3");
  await expect(after(page, "Living room")).toHaveAttribute("src", "/example/oak.svg");
  await expect(versions(page)).toHaveCount(4);
  await expect(inDesign(page)).toContainText(["Soft sage wall paint£38", "Marlow corner sofa£899", "Light oak floor"]);
  await slider(page).fill("90");
  await expect(after(page, "Living room")).toHaveCSS("clip-path", "inset(0px 0px 0px 90%)");
  await fits(page);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(subtitle(page)).toHaveText("Version 2 of 2");
  await expect(inDesign(page)).toHaveCount(2);
  expect(sent.remodel).toHaveLength(0);

  // It is kept apart from their own projects.
  await home(page);
  await expect(cards(page)).toHaveCount(1);
});

test("a photo is recognised, changed a version at a time, and kept", async ({ page }) => {
  const sent = await mockGemini(page);
  await page.goto("/");
  await upload(page);
  await expect(page.getByText("Looks like a car")).toBeVisible();
  expect(sent.look).toHaveLength(1);
  await fits(page);

  // With nothing to send, the tap goes to the box.
  await model(page);
  await expect(box(page)).toBeFocused();
  expect(sent.remodel).toHaveLength(0);
  await page.getByRole("button", { name: "New wheels" }).click();
  await expect(box(page)).toHaveValue("New wheels");
  await model(page);
  await expect(page.getByRole("status")).toContainText("drawing your idea");
  await expect(subtitle(page)).toHaveText("Version 1 of 1");
  await expect(page.getByText("Design idea", { exact: true })).toBeVisible();
  await expect(box(page)).toHaveValue("");
  await expect(inDesign(page)).toContainText(["Thing 1From your description"]);
  expect(sent.remodel[0]).toMatchObject({ subject: "My car", request: "New wheels", items: [], have: [], aspectRatio: "4:3" });
  const first = await after(page).getAttribute("src");

  // The next change is made to the picture with the last one in it.
  await box(page).fill("Paint it blue");
  await model(page);
  await expect(subtitle(page)).toHaveText("Version 2 of 2");
  expect(sent.remodel[1].imageBase64).not.toBe(sent.remodel[0].imageBase64);
  expect(sent.remodel[1].have).toEqual(["Thing 1"]);
  await expect(inDesign(page)).toHaveCount(2);
  const second = await after(page).getAttribute("src");

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(after(page)).not.toHaveAttribute("src", second!);
  await expect(subtitle(page)).toHaveText("Version 2 of 2");
  expect(sent.remodel[2].imageBase64).toBe(sent.remodel[1].imageBase64); // from the same place

  // An older version can be picked and changed, without losing the newer one.
  await versions(page).nth(1).click();
  await expect(after(page)).toHaveAttribute("src", first!);
  await box(page).fill("Add a roof box");
  await model(page);
  await expect(subtitle(page)).toHaveText("Version 3 of 3");
  expect(sent.remodel[3].imageBase64).toBe(sent.remodel[1].imageBase64);
  await expect(inDesign(page)).toContainText(["Thing 1", "Thing 4"]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(subtitle(page)).toHaveText("Version 1 of 2");

  // The original on its own.
  await versions(page).first().click();
  await expect(subtitle(page)).toHaveText("Editing the original");
  await expect(slider(page)).toHaveCount(0);
  await versions(page).nth(1).click();

  await page.reload();
  await expect(after(page)).toHaveAttribute("src", first!);
  await home(page);
  await expect(cards(page).first()).toContainText("My car2 versions");
});

test("a screenshot and a link go with a change, and the link keeps its price", async ({ page }) => {
  const sent = await mockGemini(page, [
    { name: "New sofa", things: [{ name: "Green sofa", item: 2 }, { name: "Rug", item: 0 }] },
  ]);
  const paint = { id: "p1", title: "Soft sage wall paint", image: "https://cdn.example/paint.jpg", price: 38, currency: "GBP", shop: "brushandco.example", url: "https://buy.example/paint" };
  await page.goto("/");
  const picture = Buffer.from(await jpeg(page, "#080"), "base64");
  await page.route("https://cdn.example/**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/picture?**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/link", (route) => route.fulfill({ json: { product: { ...paint, signature: "signed" } } }));
  await upload(page);

  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page.getByLabel("Link to a product").fill("https://brushandco.example/sage");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("£38 · brushandco.example")).toBeVisible();
  await page.getByLabel("Add a picture of the item").setInputFiles(await file(page, "#0a0", "Screenshot 12.jpg"));
  await expect(page.getByText("Your screenshot")).toBeVisible();
  await expect(page.getByText("Images and links show which one.")).toBeVisible();

  await box(page).fill("Swap the sofa and paint the walls this colour");
  await model(page);
  await expect(subtitle(page)).toHaveText("Version 1 of 1");
  expect(sent.remodel[0].items.map((i: any) => i.name)).toEqual(["Soft sage wall paint", undefined]);
  await expect(inDesign(page)).toContainText(["Soft sage wall paint£38", "Green sofaFrom your picture", "RugFrom your description"]);
  const buy = page.getByRole("link", { name: "Buy Soft sage wall paint at brushandco.example" });
  await expect(buy).toHaveAttribute("href", paint.url);
  await expect(buy).toHaveAttribute("rel", /sponsored/);
  await expect(page.getByText(/We may earn a commission .*links\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Your screenshot" })).toHaveCount(0);

  // Another go sends the same pictures again.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => sent.remodel.length).toBe(2);
  expect(sent.remodel[1].items).toEqual(sent.remodel[0].items);
});

test("a sofa is found in the shops and drawn straight in, with the words in the box", async ({ page }) => {
  const sent = await mockGemini(page);
  const searched: any[] = [];
  const sofa = { id: "p1", title: "Velvet sofa", image: "https://cdn.example/sofa.jpg", price: 499, currency: "GBP", shop: "sofas.example", url: "https://buy.example/p1" };
  await page.goto("/");
  const picture = Buffer.from(await jpeg(page, "#080"), "base64");
  await page.route("https://cdn.example/**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/picture?**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop", (route) => {
    searched.push(route.request().postDataJSON());
    return route.fulfill({ json: { products: [{ ...sofa, signature: "signed" }] } });
  });
  await upload(page);
  await box(page).fill("under the window");
  await page.getByRole("button", { name: "Shops" }).click();
  await page.getByRole("searchbox", { name: "Search shops" }).fill("green velvet sofa");
  await page.getByRole("searchbox", { name: "Search shops" }).press("Enter");

  const results = page.getByRole("list", { name: "Shop results" }).getByRole("listitem");
  await expect(results).toContainText("£499");
  await expect(page.getByRole("link", { name: "View Velvet sofa at sofas.example" })).toHaveAttribute("rel", /sponsored/);
  expect(searched).toEqual([{ query: "green velvet sofa" }]);
  await fits(page);

  await page.getByRole("button", { name: "Try Velvet sofa" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(subtitle(page)).toHaveText("Version 1 of 1");
  expect(sent.remodel[0].request).toBe("Add the Velvet sofa: under the window");
  expect(sent.remodel[0].items).toHaveLength(1);

  // "Find" on an item made from words searches the shops for it.
  await box(page).fill("Lay oak flooring");
  await model(page);
  await page.getByRole("button", { name: "Find Thing 2" }).click();
  await expect.poll(() => searched.at(-1)).toEqual({ query: "Thing 2" });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a link among the words stands for the product", async ({ page }) => {
  const sent = await mockGemini(page);
  const tv = { id: "tv", title: "Acme TV", image: "https://cdn.example/tv.jpg", shop: "tvs.example", url: "https://tvs.example/p/1" };
  await page.goto("/");
  const picture = Buffer.from(await jpeg(page, "#080"), "base64");
  await page.route("https://cdn.example/**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/picture?**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/link", (route) => route.fulfill({ json: { product: { ...tv, signature: "signed" } } }));
  await upload(page);
  const long = `${tv.url}?ref=${"x".repeat(400)}`;
  await box(page).fill(`Put ${long} on the left wall`);
  await model(page);
  await expect(subtitle(page)).toHaveText("Version 1 of 1");
  expect(sent.remodel[0].request).toBe("Put the Acme TV on the left wall");
  // No price was known, so the link is just to view it.
  await expect(page.getByRole("link", { name: "View Acme TV at tvs.example" })).toHaveAttribute("href", tv.url);
  await expect(box(page)).toHaveValue("");
});

test("failures say why and keep what was typed", async ({ page }) => {
  await page.route("**/api/look", (route) => route.fulfill({ status: 503, json: { error: "no key" } }));
  await page.route("**/api/remodel", (route) =>
    route.fulfill({ status: 429, json: { error: "You’ve reached today’s picture limit. Try again tomorrow." } })
  );
  await page.route("**/api/shop", (route) => route.fulfill({ status: 503, json: { error: "Shop results aren’t set up yet." } }));
  await page.goto("/");
  await upload(page);
  await expect(page.getByText("What is this?")).toBeVisible();
  await box(page).fill("Add a bay window");
  await model(page);
  await expect(page.getByRole("alert").filter({ hasText: "picture limit" })).toBeVisible();
  await expect(box(page)).toHaveValue("Add a bay window");

  await page.getByRole("button", { name: "Shops" }).click();
  await page.getByRole("searchbox").fill("oak table");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("link", { name: "Search Google Shopping ↗" })).toHaveAttribute("href", /tbm=shop&q=oak%20table/);
});

test("a project can be renamed and deleted, and Back closes a sheet first", async ({ page }) => {
  await mockGemini(page);
  await page.goto("/");
  await upload(page);
  await page.getByRole("button", { name: "Not right?" }).click();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Looks like a car")).toBeVisible();

  await page.getByRole("button", { name: "Not right?" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Front of house" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Looks like the front of a house")).toBeVisible();
  await expect(page.getByRole("button", { name: "Paint the door" })).toBeVisible();

  await home(page);
  await expect(cards(page).first()).toContainText("Front of houseNo changes yet");
  await cards(page).first().getByRole("button").click();

  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: /Rename or delete/ }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(cards(page)).toHaveCount(1);
  expect(await stored(page)).toEqual([]);
});

test("a design is shared side by side, on its own or as a video, marked each time", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try an example/ }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Share this design" });
  await expect(sheet.getByText("Every export is marked “Design idea”.")).toBeVisible();
  await fits(page);

  const save = async () => {
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Save to phone" }).click();
    const done = await download;
    return { name: done.suggestedFilename(), text: (await readFile(await done.path())).toString("latin1") };
  };
  const both = await save();
  expect(both.name).toBe("living-room-before-and-after.jpg");
  expect(both.text).toContain("Design idea, made with AI");

  await sheet.getByRole("radio", { name: /Just the new look/ }).check();
  expect((await save()).name).toBe("living-room-design-idea.jpg");

  await sheet.getByRole("radio", { name: /video/ }).check();
  await expect(sheet.getByRole("status")).toContainText("Making your video");
  await expect(sheet.getByRole("button", { name: "Save to phone" })).toBeEnabled({ timeout: 20_000 });
  expect((await save()).name).toMatch(/^living-room-before-and-after\.(mp4|webm)$/);
});

test("rooms kept before this design become projects", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((email) => {
    localStorage.removeItem(`showhome-projects:${email}`);
    const art = (name: string) => `/example/${name}.svg`;
    localStorage.setItem(
      `showhome-shoot:${email}`,
      JSON.stringify({
        example: false,
        rooms: [
          {
            id: "r1",
            name: "Study",
            chosen: "a",
            mode: "tidy",
            style: "bright",
            shots: [{ id: "a", url: art("original"), cleaned: {}, designs: [{ id: "d", url: art("sage"), request: "Paint it sage" }] }],
          },
        ],
      })
    );
  }, EMAIL);
  await page.reload();
  await expect(cards(page).first()).toContainText("Study1 version");
  await cards(page).first().getByRole("button").click();
  await expect(after(page, "Study")).toHaveAttribute("src", "/example/sage.svg");
});

test("nothing spills over on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await fits(page);
  await page.getByRole("button", { name: /Try an example/ }).click();
  const composer = (await page.locator(".composer").boundingBox())!;
  const go = (await page.getByRole("button", { name: "Model it" }).boundingBox())!;
  expect(go.x + go.width).toBeLessThanOrEqual(composer.x + composer.width);
  await fits(page);
});

test("a wide screen puts versions, the design and what is in it side by side", async ({ page, isMobile }) => {
  test.skip(isMobile, "the studio layout is for wide screens");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /Try an example/ }).click();
  const at = async (name: string) => (await page.locator(name).boundingBox())!;
  const rail = await at(".versions");
  const stage = await at(".stage");
  const things = await at(".things");
  const dock = await at(".dock");
  expect([rail.x, rail.width]).toEqual([0, 248]);
  expect(stage.x).toBeGreaterThanOrEqual(248);
  expect(stage.x + stage.width).toBeLessThanOrEqual(1040);
  expect([things.x, things.width, dock.x]).toEqual([1040, 400, 1040]);
  expect(Math.round(dock.y + dock.height)).toBe(900);
  await expect(page.getByRole("heading", { name: "Versions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What next?" })).toBeVisible();
  const composer = (await page.locator(".composer").boundingBox())!;
  const go = (await page.getByRole("button", { name: "Model it" }).boundingBox())!;
  expect(go.x + go.width).toBeLessThanOrEqual(composer.x + composer.width - 8);
  await fits(page);
});
