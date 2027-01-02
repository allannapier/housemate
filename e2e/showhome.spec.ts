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
