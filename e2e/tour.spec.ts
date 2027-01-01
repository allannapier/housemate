import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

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
  await page.getByRole("button", { name: "Tour my home" }).click();
  await expect(page.getByText("Your camera and voice go to Google while the tour runs.")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
}

const live = (page: Page) => expect(page.getByText("Point at something and say what it is.")).toBeVisible();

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

  google.say({ toolCall: { functionCalls: [{ id: "c1", name: "save_item", args: { name: "Boiler", room: "kitchen", note: "By the door" } }] } });
  const chip = page.getByRole("list", { name: "Saved on this tour" }).getByRole("listitem");
  await expect(chip).toHaveText("BoilerKitchen · By the door");
  await expect(chip.getByRole("img", { name: "Boiler" })).toHaveAttribute("src", /^data:image\/jpeg;base64,.{1000}/);
  await expect.poll(() => google.replies().length).toBe(1);
  expect(google.replies()[0].toolResponse.functionResponses).toEqual([
    { id: "c1", name: "save_item", response: { result: "saved", name: "Boiler" } },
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

  await page.getByRole("button", { name: "End tour" }).click();
  await expect(page.getByText("This was a trial. Nothing was added to your home.")).toBeVisible();
  await expect(chip).toContainText("Boiler");
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expectAllClosed(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Add a photo" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("housemate-home-v2"))).not.toContain("Boiler");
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
  test(`${what} ends the tour, says so and keeps the chip`, async ({ page }) => {
    const google = await fakeGemini(page);
    await startTour(page);
    await live(page);
    google.say({ toolCall: { functionCalls: [{ id: "c1", name: "save_item", args: { name: "Boiler" } }] } });
    await expect(page.getByRole("listitem")).toContainText("Boiler");

    drop(google);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(message);
    await expect(page.getByRole("listitem")).toContainText("Boiler");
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
  await expectAllClosed(page);
});

test("the back button closes everything", async ({ page }) => {
  await fakeGemini(page);
  await startTour(page);
  await live(page);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Add a photo" })).toBeVisible();
  await expectAllClosed(page);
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
  await page.getByRole("button", { name: "See an example home" }).click();
  await page.getByRole("button", { name: "Tour my home" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();

  const robots = async (host?: string) =>
    (await request.get("/", host ? { headers: { host } } : {})).headers()["x-robots-tag"];
  expect(await robots("abc123-housemate.someone.workers.dev")).toBe("noindex");
  expect(await robots("housemate.someone.workers.dev")).toBeUndefined();
  expect(await robots()).toBeUndefined();
});
