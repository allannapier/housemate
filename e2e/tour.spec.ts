import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import { EMAIL } from "./auth.env";
import { openRecords } from "./records";

/* eslint-disable @typescript-eslint/no-explicit-any */

// A fake camera and microphone; Google is answered by the test.
test.use({
  permissions: ["camera", "microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

/** Record what the tour does with audio, the camera and the screen lock. */
async function spy(page: Page) {
  await page.addInitScript(() => {
    const seen: any = { contexts: [], streams: [], played: [], cut: 0, locks: 0, released: 0 };
    (window as any).seen = seen;

    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        seen.contexts.push({ context: this, inTap: navigator.userActivation.isActive, beforeCamera: !seen.streams.length });
      }
    };
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      seen.played.push(this.buffer!.sampleRate);
      return start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      seen.cut++;
      return stop.apply(this, args);
    };

    const media = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await media(constraints);
      seen.streams.push(stream);
      return stream;
    };
    Object.defineProperty(navigator, "wakeLock", {
      value: { request: async () => (seen.locks++, { release: async () => void seen.released++ }) },
    });
  });
}

/** Stand in for the token route and for Google's socket. */
async function fakeGemini(page: Page, { setup = true } = {}) {
  const google = {
    sent: [] as any[],
    socket: undefined as WebSocketRoute | undefined,
    url: "",
    say: (message: object) => google.socket!.send(Buffer.from(JSON.stringify(message))),
    of: (kind: string) => google.sent.filter((m) => m.realtimeInput?.[kind]),
    replies: () => google.sent.filter((m) => m.toolResponse),
  };
  await page.route("**/api/tour/token", (route) =>
    route.fulfill({ json: { token: "auth_tokens/abc", model: "gemini-4-live" } })
  );
  await page.routeWebSocket(/BidiGenerateContentConstrained/, (ws) => {
    google.socket = ws;
    google.url = ws.url();
    ws.onMessage((data) => {
      const message = JSON.parse(data.toString());
      google.sent.push(message);
      if (message.setup && setup) google.say({ setupComplete: {} });
    });
  });
  return google;
}

async function startTour(page: Page) {
  await page.goto("/");
  await openTour(page);
}

/** From the rooms or from the records, whichever is showing. */
async function openTour(page: Page) {
  await page.getByRole("button", { name: "Film my home" }).first().click();
  await expect(page.getByText("Your camera and voice go to Google while you film.")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
}

const live = (page: Page) => expect(page.getByText("Say which room you’re in")).toBeVisible();

type Google = Awaited<ReturnType<typeof fakeGemini>>;

let calls = 0;
/** Gemini calls a function, and the tour answers it. */
async function call(google: Google, name: "save_item" | "update_item", args: object) {
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0); // so there is a still
  const before = google.replies().length;
  google.say({ toolCall: { functionCalls: [{ id: `c${++calls}`, name, args }] } });
  await expect.poll(() => google.replies().length).toBe(before + 1);
}

const chips = (page: Page) => page.getByRole("list", { name: "Saved on this tour" }).getByRole("listitem");
const rows = (page: Page) => page.getByRole("list", { name: "Things to save" }).getByRole("listitem");
const names = (page: Page) => rows(page).getByRole("textbox", { name: "Name" });
const end = (page: Page) => page.getByRole("button", { name: "End tour" }).click();
const saveAll = (page: Page) => page.getByRole("button", { name: "Save all" });
const onHome = (page: Page) => expect(page.getByRole("button", { name: "Film my home" })).toBeVisible();
const filmedRooms = (page: Page) => page.getByRole("list", { name: "Rooms to save" }).getByRole("listitem");

/** Check and save is showing, and the entry that Start added has gone. */
async function atReview(page: Page) {
  await expect(page.getByRole("heading", { name: "Check and save" })).toBeVisible();
  await page.waitForFunction(() => !window.history.state?.view?.live);
}

/** Answer "Discard this tour?" with each of these in turn, and record what was asked. */
function answers(page: Page, ...discard: boolean[]) {
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.message());
    (discard.shift() ? dialog.accept() : dialog.dismiss()).catch(() => {});
  });
  return asked;
}

/** A tour with one boiler, ended with the button. */
async function reviewBoiler(page: Page) {
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);
  await call(google, "save_item", { name: "Boiler", kind: "appliance" });
  await end(page);
  await atReview(page);
}

/** The signed-in account's home, as kept on this device. */
const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).home, `housemate-home:${EMAIL}`);

/** A second of quiet speech, as Gemini sends it. */
const speech = {
  serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: Buffer.alloc(48_000).toString("base64") } }] } },
};

const seen = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).seen;
    return {
      contexts: s.contexts.map((c: any) => ({
        rate: c.context.sampleRate, state: c.context.state, inTap: c.inTap, beforeCamera: c.beforeCamera,
      })),
      tracks: s.streams.flatMap((m: MediaStream) => m.getTracks().map((t) => t.readyState)) as string[],
      played: s.played as number[],
      cut: s.cut as number,
      locks: s.locks as number,
      released: s.released as number,
    };
  });

/** The camera, mic and audio are all let go. */
async function expectAllClosed(page: Page) {
  await expect.poll(async () => (await seen(page)).contexts.map((c: any) => c.state)).toEqual(["closed", "closed"]);
  const after = await seen(page);
  expect(after.tracks).toEqual(["ended", "ended"]);
  expect(after.released).toBe(after.locks);
}

test.beforeEach(async ({ page }) => spy(page));

test("a thing said is shown as a chip with a still, and answered once", async ({ page }) => {
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);

  expect(google.url).toContain("access_token=auth_tokens%2Fabc");
  expect(google.sent[0]).toEqual({ setup: { model: "models/gemini-4-live" } });
  await expect.poll(() => google.of("audio").length).toBeGreaterThan(2);
  expect(google.of("audio")[0].realtimeInput.audio.mimeType).toBe("audio/pcm;rate=16000");
  await expect.poll(() => google.of("video").length).toBeGreaterThan(1);
  expect(google.of("video")[0].realtimeInput.video.mimeType).toBe("image/jpeg");

  google.say({ toolCall: { functionCalls: [{ id: "c1", name: "save_item", args: { name: "Boiler", kind: "appliance", room: "kitchen", location: "By the door" } }] } });
  const chip = chips(page);
  await expect(chip).toHaveText("BoilerKitchen · By the door");
  await expect(chip.getByRole("img", { name: "Boiler" })).toHaveAttribute("src", /^data:image\/jpeg;base64,.{1000}/);
  await expect.poll(() => google.replies().length).toBe(1);
  expect(google.replies()[0].toolResponse.functionResponses).toEqual([
    { id: "c1", name: "save_item", response: { result: "saved", number: 1, name: "Boiler" } },
  ]);

  google.say(speech);
  google.say({ serverContent: { outputTranscription: { text: "Saved the " } } });
  google.say({ serverContent: { outputTranscription: { text: "boiler." }, turnComplete: true } });
  await expect(page.getByText("Saved the boiler.")).toBeVisible();
  google.say({ serverContent: { outputTranscription: { text: "Anything else?" } } });
  await expect(page.getByText("Anything else?", { exact: true })).toBeVisible();

  const during = await seen(page);
  expect(during.contexts).toEqual([
    { rate: 16000, state: "running", inTap: true, beforeCamera: true },
    { rate: 24000, state: "running", inTap: true, beforeCamera: true },
  ]);
  expect(during.played).toEqual([24000]);
  expect(during.locks).toBe(1);
  expect(during.released).toBe(0);

  await end(page);
  await atReview(page);
  await expect(names(page)).toHaveValue("Boiler");
  await expect(filmedRooms(page).getByRole("combobox", { name: "Room name" })).toHaveValue("Kitchen");
  await expect(rows(page).getByRole("textbox", { name: "Room" })).toHaveValue("Kitchen");
  await expect(rows(page)).toContainText("By the door");
  await expect(rows(page).getByRole("img", { name: "Boiler" })).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expectAllClosed(page);
  // Nothing is in the home until Save all.
  expect(JSON.stringify(await stored(page))).not.toContain("Boiler");
});

test("several things are added and corrected, checked, saved and still there after a reload", async ({ page }) => {
  const google = await fakeGemini(page);
  await page.goto("/");
  await openRecords(page);
  await page.getByRole("button", { name: "See an example home" }).click();
  await openTour(page);
  await live(page);

  await call(google, "save_item", { name: "Stopcock", kind: "utility", location: "Under the sink" });
  await call(google, "save_item", { name: "Boiler", kind: "appliance", room: "kitchen" });
  await call(google, "save_item", { name: "Paint tins", kind: "place", room: "kitchen", note: "Hall colour" });
  await call(google, "update_item", { number: 3, room: "conservatory", location: "Top shelf" });
  await expect(chips(page)).toHaveCount(3);
  await expect(chips(page).nth(2)).toHaveText("Paint tinsConservatory · Top shelf · Hall colour");
  await end(page);
  await atReview(page);

  await expect(rows(page)).toHaveCount(3);
  await names(page).first().fill("");
  await expect(saveAll(page)).toBeDisabled();
  await names(page).first().fill("Main stopcock");
  await rows(page).first().getByRole("textbox", { name: "Room" }).fill("utility room");
  await page.getByRole("button", { name: "Remove Boiler" }).click();
  await expect(rows(page)).toHaveCount(2);
  await saveAll(page).click();

  await expect(page.getByRole("region", { name: "Kitchen" })).toBeVisible();
  await openRecords(page);
  await expect(page.getByRole("heading", { name: "Your home" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your home" })).toBeVisible();
  const home = await stored(page);
  expect(home.example).toBe(false);
  expect(home.reminders).toEqual([]);
  expect(home.records.map((r: any) => [r.name, r.kind, r.room, r.location, r.notes])).toEqual([
    ["Main stopcock", "utility", "Utility room", "Under the sink", undefined],
    ["Paint tins", "place", "Conservatory", "Top shelf", "Hall colour"],
  ]);
  await expect(page.getByRole("img", { name: "Paint tins" })).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await page.getByRole("button", { name: "Emergency" }).click();
  await expect(page.getByRole("button", { name: /Main stopcock/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Paint tins/ })).toHaveCount(0);

  // A second tour adds to this home and keeps what was there.
  await openTour(page);
  await live(page);
  await call(google, "save_item", { name: "Fuse box", kind: "utility" });
  await end(page);
  await atReview(page);
  await saveAll(page).click();
  await onHome(page);
  expect((await stored(page)).records.map((r: any) => r.name)).toEqual(["Fuse box", "Main stopcock", "Paint tins"]);
});

test("editing a tour card only moves it when its location changes", async ({ page }) => {
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);
  await call(google, "save_item", { name: "Hose", kind: "place", room: "garage", location: "By the garden tap" });
  await end(page);
  await atReview(page);
  await saveAll(page).click();
  await openRecords(page);

  /** Change one field on the card, and wait for the card to show again. */
  async function edit(label: string, value: string) {
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel(label).fill(value);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Hose reel" })).toBeVisible();
  }
  await page.getByRole("button", { name: /Hose/ }).click();
  await edit("Name", "Hose reel");
  expect((await stored(page)).records[0].room).toBe("Garage");
  await edit("Where it is", "In the kitchen");
  await expect.poll(async () => (await stored(page)).records[0].room).toBe("Kitchen");
});

test("a double tap on Save all adds each card once", async ({ page }) => {
  await reviewBoiler(page);
  await saveAll(page).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await onHome(page);
  expect((await stored(page)).records.map((r: any) => r.name)).toEqual(["Boiler"]);
});

test("if the photos can't be stored, the list stays", async ({ page }) => {
  await reviewBoiler(page);
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    // As a full disk does it: the write is accepted, then the transaction is aborted.
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put;
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
  await saveAll(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Couldn’t save the photos");
  await expect(names(page)).toHaveValue("Boiler");
  await saveAll(page).click();
  await onHome(page);
  expect((await stored(page)).records).toHaveLength(1);
});

test("removing every row keeps the example home, and the tour can start again", async ({ page }) => {
  const google = await fakeGemini(page);
  await page.goto("/");
  await openRecords(page);
  await page.getByRole("button", { name: "See an example home" }).click();
  await openTour(page);
  await live(page);
  await call(google, "save_item", { name: "Boiler" });
  await end(page);
  await atReview(page);
  await page.getByRole("button", { name: "Remove Boiler" }).click();
  await page.getByRole("button", { name: "Remove Room 1" }).click();
  await expect(page.getByText("Nothing to save.")).toBeVisible();
  await expect(saveAll(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Start again" }).click();
  await live(page);
  await expect(chips(page)).toHaveCount(0);
  await end(page);
  await atReview(page);
  // Filming again brought a room with it.
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Close" }).click();
  await openRecords(page);
  await expect(page.getByRole("heading", { name: "Example home" })).toBeVisible();
  expect((await stored(page)).example).toBe(true);
});

test("Back during a tour goes to Check and save, and Back there asks before discarding", async ({ page }) => {
  const asked = answers(page, false, false, true);
  await page.addInitScript(() => {
    const push = History.prototype.pushState;
    (window as any).pushes = 0;
    History.prototype.pushState = function (...args) {
      (window as any).pushes++;
      return push.apply(this, args);
    };
  });
  const pushes = () => page.evaluate(() => (window as any).pushes as number);
  const google = await fakeGemini(page);
  await page.goto("/");
  await onHome(page);
  expect(await pushes()).toBe(0);
  await openTour(page);
  await live(page);
  await call(google, "save_item", { name: "Boiler" });
  const address = page.url();

  await page.goBack();
  await atReview(page);
  await expect(names(page)).toHaveValue("Boiler");
  await expectAllClosed(page);
  expect(asked).toEqual([]);
  expect(await pushes()).toBe(2); // the two taps

  // Saying no, twice, comes back here each time.
  for (let times = 1; times <= 2; times++) {
    await page.goBack();
    await expect.poll(() => asked.length).toBe(times);
    await page.waitForFunction(() => window.history.state?.view?.name === "tour");
    await expect(names(page)).toHaveValue("Boiler");
    expect(page.url()).toBe(address);
  }
  await page.goBack();
  await onHome(page);
  expect(asked).toEqual(Array(3).fill("Discard this tour?"));
  expect(page.url()).toBe(address);
  expect(await pushes()).toBe(2);

  // Home is the first entry again.
  await page.goBack();
  expect(page.url()).toBe("about:blank");
});

test("End tour leaves no spare entry: one Back asks, and one more after that leaves the site", async ({ page }) => {
  const asked = answers(page, true);
  await reviewBoiler(page);
  await page.goBack();
  await onHome(page);
  expect(asked).toHaveLength(1);
  await page.goBack();
  expect(page.url()).toBe("about:blank");
});

test("Close asks once, and keeps everything if refused", async ({ page }) => {
  const asked = answers(page, false, true);
  await reviewBoiler(page);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(names(page)).toHaveValue("Boiler");
  await page.getByRole("button", { name: "Close" }).click();
  await onHome(page);
  expect(asked).toHaveLength(2);
  // With nothing captured, there is nothing to ask about.
  await page.getByRole("button", { name: "Film my home" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await onHome(page);
  expect(asked).toHaveLength(2);
  await page.goBack();
  expect(page.url()).toBe("about:blank");
});

test("after Save all, one Back from home leaves the site", async ({ page }) => {
  const asked = answers(page);
  await reviewBoiler(page);
  await saveAll(page).click();
  await onHome(page);
  await page.waitForFunction(() => !window.history.state?.view);
  await page.goBack();
  expect(page.url()).toBe("about:blank");
  expect(asked).toEqual([]);
});

test("rooms are named by voice or started with the shutter, then saved to be cleaned", async ({ page }) => {
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(page.getByText("Kept a photo of Room 1.")).toBeVisible();

  google.say({ toolCall: { functionCalls: [{ id: "room", name: "start_room", args: { room: "the kitchen" } }] } });
  await expect(page.getByText("Filming: Kitchen")).toBeVisible();
  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(page.getByText("Kept a photo of Kitchen.")).toBeVisible();

  await end(page);
  await atReview(page);
  const inputs = filmedRooms(page).getByRole("combobox", { name: "Room name" });
  await expect(inputs).toHaveCount(2);
  await expect(inputs.last()).toHaveValue("Kitchen");
  await saveAll(page).click();

  await expect(page.getByRole("heading", { name: "Your rooms" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Kitchen" }).getByRole("img", { name: "Kitchen before" })).toHaveAttribute(
    "src",
    /^data:image\/jpeg;base64,/
  );
  await expect(page.getByRole("region", { name: "Room 1" })).toBeVisible();
});

/** Answer the cleaning route when told to, recording what was sent. */
async function fakeClean(page: Page) {
  const sent: any[] = [];
  let answer!: (response: object) => void;
  const answered = new Promise<object>((done) => (answer = done));
  await page.route("**/api/clean", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill(await answered);
  });
  return { sent, answer };
}

const askToClean = (google: Google) =>
  google.say({
    toolCall: {
      functionCalls: [{ id: "clean", name: "clean_photo", args: { request: "Remove the clutter from the table", room: "kitchen" } }],
    },
  });

test("asked to clear the table, it takes a photo and cleans it without a tap", async ({ page }) => {
  const google = await fakeGemini(page);
  const clean = await fakeClean(page);
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);

  askToClean(google);
  await expect(page.getByText("Cleaning your photo of Kitchen…")).toBeVisible();
  await expect.poll(() => google.replies().length).toBe(1); // Gemini isn't kept waiting for the picture
  await expect.poll(() => clean.sent.length).toBe(1);
  expect(clean.sent[0]).toMatchObject({ room: "Kitchen", mode: "tidy", request: "Remove the clutter from the table" });

  await end(page);
  await atReview(page);
  await expect(page.getByRole("button", { name: "Cleaning…" })).toBeDisabled();

  // Any real picture will do for the cleaned one: the one sent.
  clean.answer({ json: { imageBase64: clean.sent[0].imageBase64, mimeType: "image/jpeg" } });
  await expect(filmedRooms(page).getByRole("img", { name: "Kitchen after" })).toBeVisible();
  await expect(filmedRooms(page).getByText("AI-staged")).toBeVisible();
  await saveAll(page).click();

  const kitchen = page.getByRole("region", { name: "Kitchen" });
  await expect(kitchen.getByRole("img", { name: "Kitchen after" })).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await expect(kitchen.getByRole("button", { name: "Regenerate" })).toBeVisible();
  expect(clean.sent).toHaveLength(1); // not paid for twice
});

test("if that cleaning fails, the photo is kept and Clean still asks for the same", async ({ page }) => {
  const google = await fakeGemini(page);
  const clean = await fakeClean(page);
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);

  askToClean(google);
  clean.answer({ status: 503, json: { error: "Photo cleaning isn’t available on this Gemini key." } });
  await expect(page.getByText("Photo cleaning isn’t available")).toBeVisible();
  await end(page);
  await atReview(page);
  await expect(filmedRooms(page).getByRole("alert")).toContainText("isn’t available");
  await saveAll(page).click();

  await page.getByRole("region", { name: "Kitchen" }).getByRole("button", { name: "Clean", exact: true }).click();
  await expect.poll(() => clean.sent.length).toBe(2);
  expect(clean.sent[1].request).toBe("Remove the clutter from the table");
});

test("the tour's code is only loaded on tap", async ({ page }) => {
  const scripts: Promise<string>[] = [];
  page.on("response", (res) => {
    if (res.url().endsWith(".js")) scripts.push(res.text().catch(() => ""));
  });
  const loaded = async () => (await Promise.all(scripts)).some((js) => js.includes("BidiGenerateContentConstrained"));

  await page.goto("/", { waitUntil: "networkidle" });
  expect(scripts.length).toBeGreaterThan(0);
  expect(await loaded()).toBe(false);
  await page.getByRole("button", { name: "Film my home" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await expect.poll(loaded).toBe(true);
});

test("speech still queued is dropped when interrupted, and on End", async ({ page }) => {
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);

  google.say(speech);
  google.say(speech);
  await expect.poll(async () => (await seen(page)).played.length).toBe(2);
  google.say({ serverContent: { interrupted: true } });
  await expect.poll(async () => (await seen(page)).cut).toBe(2);

  google.say(speech);
  await expect.poll(async () => (await seen(page)).played.length).toBe(3);
  await page.getByRole("button", { name: "End tour" }).click();
  await expect.poll(async () => (await seen(page)).cut).toBe(3);
});

for (const [what, drop, message] of [
  ["a dropped connection", (g: any) => g.socket.close({ code: 1011, reason: "Internal error" }), "The connection to Gemini dropped."],
  ["a used-up quota", (g: any) => g.socket.close({ code: 1011, reason: "You exceeded your current quota" }), "Gemini is busy right now."],
  ["Google ending the session", (g: any) => g.say({ goAway: { timeLeft: "10s" } }), "Google ended the session."],
] as const) {
  test(`${what} ends the tour, says so and goes to Check and save`, async ({ page }) => {
    const google = await fakeGemini(page);
    await startTour(page);
    await live(page);
    await call(google, "save_item", { name: "Boiler" });

    drop(google);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(message);
    await atReview(page);
    await expect(names(page)).toHaveValue("Boiler");
    await expectAllClosed(page);
  });
}

test("locking the screen ends the tour", async ({ page }) => {
  await fakeGemini(page);
  await startTour(page);
  await live(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("screen locked");
  await atReview(page);
  await expectAllClosed(page);
});

test("Back after a silent tour keeps the room filmed; with it removed, Back just goes home", async ({ page }) => {
  const asked = answers(page);
  const google = await fakeGemini(page);
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0); // so something is filmed
  await page.goBack();
  await atReview(page);
  await expect(filmedRooms(page).getByRole("combobox", { name: "Room name" })).toHaveValue("Room 1");
  await expectAllClosed(page);
  await page.getByRole("button", { name: "Remove Room 1" }).click();
  await expect(page.getByText("Nothing to save.")).toBeVisible();
  await page.goBack();
  await onHome(page);
  expect(asked).toEqual([]);
});

test("the tour stops at 9 minutes", async ({ page }) => {
  await page.clock.install();
  await fakeGemini(page);
  await startTour(page);
  await live(page);
  await page.clock.fastForward("08:50");
  await expect(page.getByRole("button", { name: "End tour" })).toBeVisible();
  await page.clock.fastForward("00:11");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("9 minute limit");
  await expect(page.getByRole("heading", { name: "Check and save" })).toBeVisible();
  await expectAllClosed(page);
});

test("a refused token leaves a message and closes the camera and mic", async ({ page }) => {
  await fakeGemini(page);
  await page.route("**/api/tour/token", (route) =>
    route.fulfill({ status: 502, json: { error: "Couldn’t start the tour. Please try again." } })
  );
  await startTour(page);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Couldn’t start the tour. Please try again.");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  await expectAllClosed(page);
});

test("a setup that stalls is given up", async ({ page }) => {
  await page.clock.install();
  const google = await fakeGemini(page, { setup: false });
  await startTour(page);
  await expect.poll(() => google.sent.length).toBe(1);
  await expect(page.getByRole("status")).toHaveText("Connecting to Gemini…");
  await page.clock.fastForward("00:21");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Couldn’t start the tour. Please try again.");
  await expectAllClosed(page);
  // Nothing was sent before the setup was accepted.
  expect(google.sent).toHaveLength(1);
});

test("saying no to the camera is explained", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await startTour(page);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Allow the camera and microphone");
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
});

test("the tour is offered from a home too, and previews are not indexed", async ({ page, request }) => {
  await page.goto("/");
  await openRecords(page);
  await page.getByRole("button", { name: "See an example home" }).click();
  await page.getByRole("button", { name: "Film my home" }).first().click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();

  const robots = async (host?: string) =>
    (await request.get("/", host ? { headers: { host } } : {})).headers()["x-robots-tag"];
  expect(await robots("abc123-housemate.someone.workers.dev")).toBe("noindex");
  expect(await robots("housemate.someone.workers.dev")).toBeUndefined();
  expect(await robots()).toBeUndefined();
});

test("the first screen offers capture, and nothing goes to Google before Start", async ({ page }) => {
  const google = await fakeGemini(page);
  const asked: string[] = [];
  page.on("request", (req) => {
    const { pathname } = new URL(req.url());
    // Reading the saved home stays with our own server; every other route goes to Gemini.
    if (pathname.startsWith("/api/") && pathname !== "/api/home") asked.push(pathname);
  });
  await page.goto("/");

  await expect(page).toHaveTitle("Showhome — film it as it is, show it at its best");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "Film your home. Showhome tidies each room with AI for a listing or room tour, and shows how a new sofa, paint or extension would look."
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Film it as it is.Show it at its best.");
  await expect(page.getByText("We tidy the mess. We don’t hide the house.")).toBeVisible();
  await expect(page.getByText("Filming sends your camera and voice to Google. Cleaning sends the photo.")).toBeVisible();

  await page.getByRole("button", { name: "Film my home" }).click();
  await expect(page.getByText("Room photos stay on this phone until you clean them.")).toBeVisible();
  expect(asked).toEqual([]);
  expect(google.url).toBe("");

  await page.getByRole("button", { name: "Start" }).click();
  await live(page);
  expect(asked).toEqual(["/api/tour/token"]);
});

test("asked to put a sofa there, it draws the idea and keeps it apart from the photo", async ({ page }) => {
  const google = await fakeGemini(page);
  const sent: any[] = [];
  await page.route("**/api/remodel", (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    // Any real picture will do for the drawn one: the one sent.
    return route.fulfill({
      json: {
        imageBase64: body.imageBase64,
        mimeType: "image/jpeg",
        found: { sources: [{ url: "https://shop.example/sofa", title: "shop.example" }], suggestions: "<p>grey sofa</p>" },
      },
    });
  });
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);

  google.say({
    toolCall: {
      functionCalls: [{ id: "draw", name: "remodel_photo", args: { request: "Put a grey sofa there", room: "lounge" } }],
    },
  });
  await expect.poll(() => google.replies().length).toBe(1);
  await expect(page.getByText(/Your idea is ready for Living room|Your idea is ready for Lounge/)).toBeVisible();
  expect(sent[0]).toMatchObject({ request: "Put a grey sofa there", items: [] });

  await end(page);
  await atReview(page);
  await expect(filmedRooms(page).getByText("Design idea")).toBeVisible();
  await expect(filmedRooms(page).getByRole("link", { name: "shop.example" })).toBeVisible();
  await expect(page.getByTitle("Google Search suggestions")).toBeVisible();
  await saveAll(page).click();

  await expect(page.getByText("Not cleaned")).toBeVisible(); // the room as it is hasn't changed
  await page.getByRole("button", { name: "Your design (1)" }).click();
  await expect(page.getByRole("list", { name: "Changes" })).toHaveText("Put a grey sofa there");
  await expect(page.getByRole("slider")).toBeVisible();
  await expect(page.getByTitle("Google Search suggestions")).toBeVisible();
});

test("cleared then remodelled in one room, the card shows the tidied photo and still opens the design", async ({ page }) => {
  const google = await fakeGemini(page);
  const echo = (route: Route) =>
    route.fulfill({ json: { imageBase64: route.request().postDataJSON().imageBase64, mimeType: "image/jpeg" } });
  await page.route("**/api/clean", echo);
  await page.route("**/api/remodel", echo);
  await startTour(page);
  await live(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);

  askToClean(google);
  await expect(page.getByText("Cleaned Kitchen. End the tour to see it.")).toBeVisible();
  google.say({ toolCall: { functionCalls: [{ id: "draw", name: "remodel_photo", args: { request: "Add an island" } }] } });
  await expect(page.getByText("Your idea is ready for Kitchen. End the tour to see it.")).toBeVisible();
  await end(page);
  await atReview(page);
  await saveAll(page).click();

  const kitchen = page.getByRole("region", { name: "Kitchen" });
  await expect(kitchen.getByRole("img", { name: "Kitchen after" })).toBeVisible();
  await kitchen.getByRole("button", { name: "Your design (1)" }).click();
  await expect(page.getByRole("list", { name: "Changes" })).toHaveText("Add an island");
});
