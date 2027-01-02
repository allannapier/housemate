import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { cards, home, mockGemini, subtitle, versions } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */

// A fake camera and microphone; Google is answered by the test.
test.use({
  permissions: ["camera", "microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

/** Record what is done with audio and the camera. */
async function spy(page: Page) {
  await page.addInitScript(() => {
    const seen: any = { contexts: [], streams: [] };
    (window as any).seen = seen;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        super(options);
        seen.contexts.push({ context: this, inTap: navigator.userActivation.isActive });
      }
    };
    const media = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await media(constraints);
      seen.streams.push(stream);
      return stream;
    };
  });
}

/** Stand in for the token route and for Google's socket. */
async function fakeLive(page: Page) {
  let calls = 0;
  const google = {
    sent: [] as any[],
    socket: undefined as WebSocketRoute | undefined,
    say: (message: object) => google.socket!.send(Buffer.from(JSON.stringify(message))),
    of: (kind: string) => google.sent.filter((m) => m.realtimeInput?.[kind]),
    replies: () => google.sent.filter((m) => m.toolResponse),
    /** Gemini asks for a change, and the page answers it. */
    async change(args: object) {
      await expect.poll(() => google.of("video").length).toBeGreaterThan(0); // so the camera is going
      const before = google.replies().length;
      google.say({ toolCall: { functionCalls: [{ id: `c${++calls}`, name: "remodel_photo", args }] } });
      await expect.poll(() => google.replies().length).toBe(before + 1);
    },
  };
  await page.route("**/api/tour/token", (route) =>
    route.fulfill({ json: { token: "auth_tokens/abc", model: "gemini-4-live" } })
  );
  await page.routeWebSocket(/BidiGenerateContentConstrained/, (ws) => {
    google.socket = ws;
    ws.onMessage((data) => {
      const message = JSON.parse(data.toString());
      google.sent.push(message);
      if (message.setup) google.say({ setupComplete: {} });
    });
  });
  return google;
}

const talk = (page: Page) => page.getByRole("button", { name: "Talk it through" }).click();
const listening = (page: Page) => expect(page.getByText("Listening")).toBeVisible();
const card = (page: Page) => page.getByRole("button", { name: "Open the new design" });

/** Everything the session opened has been let go. */
const released = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const { contexts, streams } = (window as any).seen;
        return [
          ...contexts.map((c: any) => c.context.state),
          ...streams.flatMap((s: MediaStream) => s.getTracks().map((t) => t.readyState)),
        ].every((state) => state === "closed" || state === "ended");
      })
    )
    .toBe(true);

test("changes asked for by voice are drawn, one building on another", async ({ page }) => {
  await spy(page);
  const sent = await mockGemini(page);
  const google = await fakeLive(page);
  await page.goto("/");
  await talk(page);
  await listening(page);
  await expect(page.getByText("Camera and voice go to Google while this is on.")).toBeVisible();
  expect(await page.evaluate(() => (window as any).seen.contexts.map((c: any) => c.inTap))).toEqual([true, true]);
  await expect.poll(() => google.of("audio").length).toBeGreaterThan(0);

  google.say({ serverContent: { inputTranscription: { text: "Make the door " } } });
  google.say({ serverContent: { inputTranscription: { text: "navy." } } });
  await expect(page.getByText("“Make the door navy.”")).toBeVisible();

  await google.change({ request: "Make the door navy", subject: "Front of house", same: false });
  await expect(card(page)).toContainText("Design ready");
  await google.change({ request: "Render the walls white", subject: "Front of house", same: true });
  await expect.poll(() => sent.remodel.length).toBe(2);
  expect(sent.remodel[1].imageBase64).not.toBe(sent.remodel[0].imageBase64);
  expect(sent.remodel[1].subject).toBe("Front of house");
  await expect(card(page)).toContainText("Design ready");

  await card(page).click();
  await expect(subtitle(page)).toHaveText("Version 2 of 2");
  await released(page);
  await expect(versions(page)).toHaveCount(3);
  await home(page);
  await expect(cards(page).first()).toContainText("Front of house2 versions");
});

test("Take photo keeps a view, and the next change is made to it", async ({ page }) => {
  await spy(page);
  const sent = await mockGemini(page);
  const google = await fakeLive(page);
  await page.goto("/");
  await talk(page);
  await listening(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(card(page)).toContainText("Photo kept");
  await expect.poll(() => sent.look.length).toBe(1);

  await google.change({ request: "New wheels", subject: "My car", same: false });
  await expect(card(page)).toContainText("Design ready");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(subtitle(page)).toHaveText("Version 1 of 1");
  await home(page);
  await expect(cards(page)).toHaveCount(2);
});

test("going back ends it, and a token that can't be had says why", async ({ page }) => {
  await spy(page);
  const google = await fakeLive(page);
  await page.goto("/");
  await talk(page);
  await listening(page);
  await expect.poll(() => google.of("video").length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "End and go back" }).click();
  await released(page);
  await expect(cards(page)).toHaveCount(1);

  await page.unroute("**/api/tour/token");
  await page.route("**/api/tour/token", (route) =>
    route.fulfill({ status: 429, json: { error: "Too many tries. Wait a minute." } })
  );
  await talk(page);
  await expect(page.getByRole("alert").filter({ hasText: "Too many tries" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await released(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(cards(page)).toHaveCount(1);
});
