import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { NextRequest } from "next/server";
import { POST as saveHome } from "../app/api/home/route";
import { GET as getPhoto, PUT as putPhoto } from "../app/api/photos/[id]/route";
import { bind, d1, r2 } from "../tests/fakes";
import { EMAIL, OTHER_EMAIL } from "./auth.env";
import { openRecords } from "./records";
import { signedInState } from "./session";

// The test server isn't on Cloudflare, so the saved-home routes are answered here, by the
// real handlers with stand-ins for D1 and R2.
let photos: ReturnType<typeof r2>;
test.beforeEach(() => {
  photos = r2();
  bind({ DB: d1(), PHOTOS: photos });
});

const noSignal = new WeakSet<BrowserContext>();

async function serve(context: BrowserContext) {
  await context.route(/\/api\/(home$|photos\/)/, async (route) => {
    // Routes are answered even when the browser is offline, so cut these off too.
    if (noSignal.has(context)) return route.abort("internetdisconnected");
    const from = route.request();
    const method = from.method();
    const req = new NextRequest(from.url(), {
      method,
      headers: await from.allHeaders(),
      body: method === "GET" ? undefined : new Uint8Array(from.postDataBuffer() ?? []),
    });
    const id = new URL(from.url()).pathname.split("/")[3];
    const params = Promise.resolve({ id });
    const res = !id ? await saveHome(req) : await (method === "PUT" ? putPhoto : getPhoto)(req, { params });
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
}

/** Another device, signed in. */
async function device(browser: Browser, email = EMAIL) {
  const context = await browser.newContext({ storageState: await signedInState(email) });
  await serve(context);
  return { context, page: await context.newPage() };
}

const savedOnline = (page: Page) => expect(page.getByText("Saved to your account.")).toBeVisible();
const picture = (page: Page, name: string) => expect(page.getByRole("img", { name })).toHaveAttribute("src", /^data:image/);

/** Put a home on the phone as the app kept it before accounts, photo and all. */
async function oldPhoneHome(page: Page) {
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 200;
    canvas.getContext("2d")!.fillRect(0, 0, 100, 100);
    await new Promise<void>((done, fail) => {
      const open = indexedDB.open("housemate", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("photos");
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("photos", "readwrite");
        tx.objectStore("photos").put(canvas.toDataURL("image/jpeg"), "oldphoto");
        tx.oncomplete = () => {
          open.result.close();
          done();
        };
      };
    });
    localStorage.setItem(
      "housemate-home-v2",
      JSON.stringify({
        example: false,
        records: [
          { id: "a", kind: "utility", utilityKind: "fusebox", name: "Fuse box", room: "Hall", location: "Under the stairs", items: [], photoId: "oldphoto" },
        ],
        reminders: [],
      })
    );
  });
  await page.reload();
}

const empty = (page: Page) => expect(page.getByRole("button", { name: "See an example home" })).toBeVisible();

test("what's on the phone uploads at first sign-in and appears on another device", async ({ browser }) => {
  const phone = await device(browser);
  await phone.page.goto("/");
  await openRecords(phone.page);
  await empty(phone.page);
  await oldPhoneHome(phone.page);
  await savedOnline(phone.page);

  const laptop = await device(browser);
  await laptop.page.goto("/");
  await openRecords(laptop.page);
  await expect(laptop.page.getByRole("heading", { name: "Your home" })).toBeVisible();
  await picture(laptop.page, "Fuse box");

  // A delete on one reaches the other.
  laptop.page.on("dialog", (dialog) => dialog.accept());
  await laptop.page.getByRole("button", { name: /Fuse box/ }).click();
  await laptop.page.getByRole("button", { name: "Edit" }).click();
  await laptop.page.getByRole("button", { name: /Delete/ }).click();
  await empty(laptop.page);
  await expect.poll(() => photos.keys()).toEqual([]);
  await phone.page.reload();
  await empty(phone.page);

  await phone.context.close();
  await laptop.context.close();
});

test("cards and photos open without signal, and not after signing out", async ({ browser }) => {
  const { context, page } = await device(browser);
  await page.goto("/");
  await openRecords(page);
  await oldPhoneHome(page);
  await savedOnline(page);
  await expect
    .poll(() => page.evaluate(async () => !!(await caches.match("/", { ignoreVary: true })) && !!navigator.serviceWorker.controller))
    .toBe(true);

  noSignal.add(context);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Offline. This is the copy on your phone.")).toBeVisible();
  await page.getByRole("button", { name: "Emergency" }).click();
  await page.getByRole("button", { name: /Fuse box/ }).click();
  await expect(page.getByText("Under the stairs").first()).toBeVisible();
  await picture(page, "Fuse box");

  noSignal.delete(context);
  await context.setOffline(false);
  await page.goto("/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  expect(await page.evaluate(async () => !!(await caches.match("/", { ignoreVary: true })))).toBe(false);
  await context.close();
});

test("another account on the same phone sees none of it", async ({ browser }) => {
  const { context, page } = await device(browser);
  await page.goto("/");
  await openRecords(page);
  await oldPhoneHome(page);
  await savedOnline(page);

  await context.addCookies((await signedInState(OTHER_EMAIL)).cookies);
  await page.goto("/");
  await openRecords(page);
  await empty(page);
  await expect(page.getByRole("button", { name: /Fuse box/ })).toHaveCount(0);
  const read = await page.evaluate(
    async (email) => (await fetch("/api/photos/oldphoto", { headers: { "x-housemate-account": email } })).status,
    encodeURIComponent(OTHER_EMAIL)
  );
  expect(read).toBe(404);
  await context.close();
});
