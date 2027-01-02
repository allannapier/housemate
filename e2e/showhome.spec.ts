import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A flat picture of one colour, as a stand-in for a photo or for Gemini's cleaned copy. */
async function jpeg(page: Page, colour: string, width = 1600, height = 1200) {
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

/** Answer the cleaning and listing routes, recording what the app sent. */
async function mockApi(page: Page) {
  const sent = { clean: [] as any[], listing: [] as any[] };
  await page.route("**/api/clean", async (route) => {
    sent.clean.push(route.request().postDataJSON());
    const imageBase64 = await jpeg(page, sent.clean.length % 2 ? "#cde" : "#edc");
    await new Promise((done) => setTimeout(done, 200));
    await route.fulfill({ json: { imageBase64, mimeType: "image/jpeg" } });
  });
  await page.route("**/api/listing", async (route) => {
    sent.listing.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        demo: false,
        title: "Light two-room flat",
        description: "A kitchen and a bedroom.",
        amenities: ["Oven"],
        sleeping: ["Bedroom"],
      },
    });
  });
  return sent;
}

async function addRooms(page: Page, count = 2) {
  const files = [];
  for (let i = 0; i < count; i++) {
    files.push({ name: `room${i}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(await jpeg(page, "#765"), "base64") });
  }
  await page.getByLabel("Add room photos").setInputFiles(files);
  await expect(page.getByRole("heading", { name: "Your rooms" })).toBeVisible();
}

const room = (page: Page, name: string) => page.getByRole("region", { name });

test("the example shows a messy room and its tidy version, without calling anything", async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto("/");
  await expect(page.getByRole("slider", { name: "Compare Example kitchen before and after" })).toBeVisible();
  await page.getByRole("button", { name: "See an example" }).click();

  const kitchen = room(page, "Kitchen");
  await expect(kitchen.getByRole("img", { name: "Kitchen before" })).toHaveAttribute("src", "/example/kitchen-before.svg");
  await expect(kitchen.getByRole("img", { name: "Kitchen after" })).toHaveAttribute("src", "/example/kitchen-after.svg");
  await expect(kitchen.getByText("Example", { exact: true })).toBeVisible();
  await kitchen.getByRole("slider").fill("90");
  await expect(kitchen.getByRole("img", { name: "Kitchen after" })).toHaveCSS("clip-path", "inset(0px 0px 0px 90%)");
  await expect(room(page, "Bedroom").getByRole("img", { name: "Bedroom after" })).toBeVisible();
  expect(sent.clean).toHaveLength(0);

  // The real thing, from the example: the drawing is sent as a JPEG, with what is known about the room.
  await kitchen.getByRole("button", { name: "Regenerate" }).click();
  await expect(kitchen.getByText("AI-staged")).toBeVisible();
  expect(sent.clean[0].mimeType).toBe("image/jpeg");
  expect(sent.clean[0].keep).toContain("Combi boiler");

  await page.getByRole("button", { name: "Leave example" }).click();
  await expect(page.getByRole("button", { name: "Film my home" })).toBeVisible();
});

test("rooms are cleaned once for each look, kept, and only made again on Regenerate", async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto("/");
  await addRooms(page);

  await page.getByRole("button", { name: "Clean all 2 rooms" }).click();
  await expect(room(page, "Room 2").getByRole("slider")).toBeVisible();
  expect(sent.clean.map((s) => [s.room, s.mode])).toEqual([
    ["Room 1", "tidy"],
    ["Room 2", "tidy"],
  ]);

  await room(page, "Room 1").getByLabel("Room name").fill("Kitchen");
  const kitchen = room(page, "Kitchen");
  const after = kitchen.getByRole("img", { name: "Kitchen after" });
  const tidy = await after.getAttribute("src");

  await kitchen.getByRole("button", { name: "Staged" }).click();
  await expect(kitchen.getByText("Not cleaned")).toBeVisible();
  await kitchen.getByRole("button", { name: "Cosy" }).click();
  await kitchen.getByRole("button", { name: "Clean", exact: true }).click();
  await expect(kitchen.getByRole("status")).toContainText("Gemini is cleaning");
  await expect(after).toBeVisible();
  expect(sent.clean.at(-1)).toMatchObject({ mode: "staged", style: "cosy", room: "Kitchen" });

  // Going back to Tidy costs nothing.
  await kitchen.getByRole("button", { name: "Tidy" }).click();
  await expect(after).toHaveAttribute("src", tidy!);
  await page.reload();
  await expect(after).toHaveAttribute("src", tidy!);
  expect(sent.clean).toHaveLength(3);

  await kitchen.getByRole("button", { name: "Regenerate" }).click();
  await expect(after).not.toHaveAttribute("src", tidy!);
  expect(sent.clean).toHaveLength(4);
});

test("a refused cleaning says why, and the photo stays", async ({ page }) => {
  await page.route("**/api/clean", (route) =>
    route.fulfill({ status: 503, json: { error: "Photo cleaning isn’t available on this Gemini key." } })
  );
  await page.goto("/");
  await addRooms(page);
  await page.getByRole("button", { name: "Clean all 2 rooms" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn’t available" })).toHaveCount(1);
  await expect(room(page, "Room 1").getByRole("img", { name: "Room 1 before" })).toBeVisible();
});

test("rooms can be reordered, retaken and removed", async ({ page }) => {
  await page.goto("/");
  await addRooms(page);
  await room(page, "Room 2").getByRole("button", { name: "Move Room 2 up" }).click();
  await expect(page.locator("section.room").first()).toHaveAttribute("aria-label", "Room 2");

  const first = room(page, "Room 2");
  await page.getByLabel("Retake Room 2").setInputFiles({
    name: "again.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(await jpeg(page, "#123"), "base64"),
  });
  await expect(first.getByRole("button", { name: "Use shot 1" })).toHaveAttribute("aria-pressed", "true");
  await first.getByRole("button", { name: "Use shot 2" }).click();
  await expect(first.getByRole("button", { name: "Use shot 2" })).toHaveAttribute("aria-pressed", "true");

  page.on("dialog", (dialog) => dialog.accept());
  await first.getByRole("button", { name: "Remove Room 2" }).click();
  await expect(page.locator("section.room")).toHaveCount(1);
});

test("the listing pack has copy by section and photos marked AI-staged", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const sent = await mockApi(page);
  await page.goto("/");
  await addRooms(page);
  await room(page, "Room 1").getByRole("button", { name: "Clean", exact: true }).click();
  await expect(room(page, "Room 1").getByRole("slider")).toBeVisible();

  await page.getByRole("button", { name: "Listing pack" }).click();
  await expect(page.getByText("1 room isn’t cleaned yet")).toBeVisible();
  await page.getByRole("button", { name: "Sale" }).click();
  await page.getByLabel("Anything to mention?").fill("Parking outside");
  await page.getByRole("button", { name: "Write listing" }).click();
  await expect(page.getByRole("region", { name: "Title" })).toContainText("Light two-room flat");
  await expect(page.getByRole("region", { name: "Bedrooms" })).toContainText("Bedroom");
  await expect(page.getByRole("region", { name: "About the photos" })).toContainText("Photos are AI-staged");
  expect(sent.listing[0]).toEqual({ purpose: "sale", rooms: ["Room 1", "Room 2"], appliances: [], extra: "Parking outside" });

  await page.getByRole("button", { name: "Copy title" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Light two-room flat");

  const photos = page.getByRole("list", { name: "Photos" }).getByRole("img");
  await expect(photos).toHaveCount(2);
  await expect(photos.first()).toHaveAttribute("alt", "01-room-1-ai-staged.jpg");
  await expect(photos.last()).toHaveAttribute("alt", "02-room-2.jpg");

  const downloads: { name: string; path: string }[] = [];
  page.on("download", async (d) => downloads.push({ name: d.suggestedFilename(), path: await d.path() }));
  await page.getByRole("button", { name: "Download photos" }).click();
  await expect.poll(() => downloads.length).toBe(2);
  const file = async (name: string) => (await readFile(downloads.find((d) => d.name === name)!.path)).toString("latin1");
  expect(await file("01-room-1-ai-staged.jpg")).toContain("AI-staged");
  expect(await file("02-room-2.jpg")).not.toContain("AI-staged");
});

test("the social pack makes a vertical video and photos sized for posts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByRole("button", { name: "Social pack" }).click();

  const photos = page.getByRole("list", { name: "Photos" }).getByRole("img");
  await expect(photos).toHaveCount(2);
  expect(await photos.first().evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1080, 1350]);
  await expect(page.getByRole("region", { name: "Caption" })).toContainText("Room tour: kitchen, bedroom.");

  await page.getByRole("button", { name: /Make video \(9s\)/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Making your video" })).toBeVisible();
  const video = page.getByLabel("Your room tour video");
  await expect(video).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight]))
    .toEqual([1080, 1920]);
  await expect(page.getByRole("button", { name: "Download video" })).toBeVisible();
});

/** Answer the remodelling route, a new colour each time, recording what was sent. */
async function mockRemodel(page: Page) {
  const sent: any[] = [];
  await page.route("**/api/remodel", async (route) => {
    sent.push(route.request().postDataJSON());
    const imageBase64 = await jpeg(page, ["#c33", "#3c3", "#33c"][sent.length % 3]);
    await new Promise((done) => setTimeout(done, 200));
    await route.fulfill({ json: { imageBase64, mimeType: "image/jpeg" } });
  });
  return sent;
}

const changes = (page: Page) => page.getByRole("list", { name: "Changes" }).getByRole("listitem");
const drawn = (page: Page) => page.getByRole("img", { name: "Room 1 after" });

test("a room is remodelled a change at a time, with the exact item, and can be undone", async ({ page }) => {
  const sent = await mockRemodel(page);
  await page.goto("/");
  await addRooms(page, 1);
  await room(page, "Room 1").getByRole("button", { name: "Remodel" }).click();

  const show = page.getByRole("button", { name: "Show me" });
  await expect(show).toBeDisabled();
  await page.getByRole("button", { name: "New sofa" }).click();
  await page.getByLabel("Add a picture of the item").setInputFiles({
    name: "sofa.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(await jpeg(page, "#080", 2000, 1000), "base64"),
  });
  await expect(page.getByRole("button", { name: "Remove item picture 1" })).toBeVisible();
  await show.click();
  await expect(page.getByRole("status")).toContainText("drawing your idea");
  await expect(page.getByText("Design idea", { exact: true })).toBeVisible();
  await expect(changes(page)).toHaveText(["Replace the sofa with a dark green velvet one"]);
  expect(sent[0].items).toHaveLength(1);
  expect(sent[0].aspectRatio).toBe("4:3");
  await expect(page.getByLabel("What next?")).toHaveValue("");
  const first = await drawn(page).getAttribute("src");

  // The next change is made to the picture with the last one in it.
  await page.getByLabel("What next?").fill("Paint the walls blue");
  await show.click();
  await expect(changes(page)).toHaveCount(2);
  expect(`data:image/jpeg;base64,${sent[1].imageBase64}`).not.toBe(`data:image/jpeg;base64,${sent[0].imageBase64}`);
  expect(sent[1].items).toEqual([]);
  const second = await drawn(page).getAttribute("src");

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(drawn(page)).not.toHaveAttribute("src", second!);
  await expect(changes(page)).toHaveCount(2);
  expect(sent[2].imageBase64).toBe(sent[1].imageBase64); // from the same place

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(changes(page)).toHaveCount(1);
  await expect(drawn(page)).toHaveAttribute("src", first!);

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save picture" }).click();
  expect((await saved).suggestedFilename()).toBe("01-room-1-design-idea.jpg");

  // It is kept, and the packs still show the room as it is.
  await page.getByRole("button", { name: "Back" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Your design (1)" })).toBeVisible();
  await expect(room(page, "Room 1").getByText("Not cleaned")).toBeVisible();
  await page.getByRole("button", { name: "Listing pack" }).click();
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveAttribute("alt", "01-room-1.jpg");
});

test("a change that fails says why, and keeps what was typed and drawn", async ({ page }) => {
  await page.route("**/api/remodel", (route) =>
    route.fulfill({ status: 429, json: { error: "You’ve reached today’s photo cleaning limit. Try again tomorrow." } })
  );
  await page.goto("/");
  await addRooms(page, 1);
  await page.getByRole("button", { name: "Remodel" }).click();
  await page.getByLabel("What would you change?").fill("Add a bay window");
  await page.getByRole("button", { name: "Show me" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "limit" })).toBeVisible();
  await expect(page.getByLabel("What would you change?")).toHaveValue("Add a bay window");
  await expect(page.getByRole("img", { name: "Room 1 before" })).toBeVisible();
});

test("a sofa is found in the shops, drawn into the room and kept with its buy link", async ({ page }) => {
  const sent = await mockRemodel(page);
  const searched: any[] = [];
  const picture = await (async () => {
    await page.goto("/");
    return Buffer.from(await jpeg(page, "#080"), "base64");
  })();
  const sofa = {
    id: "p1",
    title: "Velvet three-seater sofa",
    image: "https://cdn.example/sofa.jpg",
    price: 499,
    currency: "GBP",
    shop: "sofas.example",
    url: "https://www.buy.trychannel3.com/p1",
  };
  await page.route("https://cdn.example/**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop", (route) => {
    searched.push(route.request().postDataJSON());
    return route.fulfill({ json: { products: [{ ...sofa, signature: "signed" }] } });
  });
  await page.route("**/api/shop/picture?**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));

  await addRooms(page, 1);
  await room(page, "Room 1").getByRole("button", { name: "Remodel" }).click();
  await page.getByLabel("Find it, or paste a link").fill("green velvet sofa");
  await page.getByLabel("Find it, or paste a link").press("Enter");

  const results = page.getByRole("list", { name: "Shop results" });
  await expect(results.getByRole("listitem")).toContainText("£499");
  await expect(results.getByRole("listitem")).toContainText("sofas.example");
  const buy = results.getByRole("link", { name: "Buy Velvet three-seater sofa at sofas.example" });
  await expect(buy).toHaveAttribute("href", sofa.url);
  await expect(buy).toHaveAttribute("rel", /sponsored/);
  await expect(page.getByText("We may earn a commission when you buy through links.")).toBeVisible();
  expect(searched).toEqual([{ query: "green velvet sofa" }]);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);

  await page.getByRole("button", { name: "Try Velvet three-seater sofa in your room" }).click();
  await expect(changes(page)).toContainText("Put the Velvet three-seater sofa in the room, replacing any like it");
  expect(sent[0].items).toHaveLength(1);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  // The product and where to buy it stay with the design.
  await page.getByRole("button", { name: "Back" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Your design (1)" }).click();
  const kept = changes(page).getByRole("link", { name: "Buy it: £499.00 at sofas.example ↗" });
  await expect(kept).toHaveAttribute("href", sofa.url);
  await expect(kept).toHaveAttribute("rel", /sponsored/);
});

const tv = {
  id: "tv1",
  title: "Acme 55-inch TV",
  image: "https://cdn.example/tv.jpg",
  shop: "tvs.example",
  url: "https://tvs.example/p/acme-55",
  signature: "signed",
};

/** Open a room to remodel, with the link and picture routes answered. Returns the links asked for. */
async function mockLink(page: Page, product: object = tv) {
  const asked: any[] = [];
  await page.goto("/");
  const picture = Buffer.from(await jpeg(page, "#080"), "base64");
  await page.route("https://cdn.example/**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/picture?**", (route) => route.fulfill({ body: picture, contentType: "image/jpeg" }));
  await page.route("**/api/shop/link", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { product } });
  });
  await addRooms(page, 1);
  await room(page, "Room 1").getByRole("button", { name: "Remodel" }).click();
  return asked;
}

test("a pasted link is read and the product drawn straight into the room", async ({ page }) => {
  const sent = await mockRemodel(page);
  const asked = await mockLink(page);
  await page.getByLabel("Find it, or paste a link").fill(`Look at this ${tv.url}`);
  await page.getByRole("button", { name: "Show", exact: true }).click();

  await expect(changes(page)).toContainText("Put the Acme 55-inch TV in the room, replacing any like it");
  expect(asked).toEqual([{ url: tv.url }]);
  expect(sent[0].items).toHaveLength(1);
  // No price was known, so the link is just to view it.
  await expect(changes(page).getByRole("link", { name: "View it at tvs.example ↗" })).toHaveAttribute("href", tv.url);
  await expect(page.getByRole("link", { name: "View Acme 55-inch TV at tvs.example" })).toHaveAttribute("href", tv.url);
});

test("a link among the words of a change stands for the product", async ({ page }) => {
  const sent = await mockRemodel(page);
  const long = `${tv.url}?ref=${"x".repeat(400)}`;
  const asked = await mockLink(page, { ...tv, price: 449, currency: "GBP" });
  await page.getByLabel("What would you change?").fill(`Put ${long} on the left wall`);
  await page.getByRole("button", { name: "Show me" }).click();

  await expect(changes(page)).toContainText("Put the Acme 55-inch TV on the left wall");
  expect(asked).toEqual([{ url: long }]);
  expect(sent[0].request).toBe("Put the Acme 55-inch TV on the left wall");
  expect(sent[0].items).toHaveLength(1);
  await expect(changes(page).getByRole("link", { name: "Buy it: £449.00 at tvs.example ↗" })).toBeVisible();
  await expect(page.getByLabel("What next?")).toHaveValue("");
});

test("a link that can't be read says to add a screenshot, and keeps what was typed", async ({ page }) => {
  const error = "Couldn’t read a product from that link. Add a screenshot of it instead.";
  await page.route("**/api/shop/link", (route) => route.fulfill({ status: 502, json: { error } }));
  await page.goto("/");
  await addRooms(page, 1);
  await page.getByRole("button", { name: "Remodel" }).click();
  const typed = "https://shop.example/sofa by the window";
  await page.getByLabel("What would you change?").fill(typed);
  await page.getByRole("button", { name: "Show me" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "screenshot" })).toBeVisible();
  await expect(page.getByLabel("What would you change?")).toHaveValue(typed);

  await page.getByLabel("Find it, or paste a link").fill("https://shop.example/sofa");
  await page.getByLabel("Find it, or paste a link").press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "screenshot" })).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Search Google Shopping ↗" })).toHaveCount(0);
});

test("without shop results, the search still leads to Google Shopping", async ({ page }) => {
  await page.route("**/api/shop", (route) => route.fulfill({ status: 503, json: { error: "Shop results aren’t set up yet." } }));
  await page.goto("/");
  await addRooms(page, 1);
  await page.getByRole("button", { name: "Remodel" }).click();
  await page.getByLabel("Find it, or paste a link").fill("oak table");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "set up" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Search Google Shopping ↗" })).toHaveAttribute("href", /tbm=shop&q=oak%20table/);
});
