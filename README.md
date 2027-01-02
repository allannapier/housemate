# Housemate

**The housemate who actually knows where everything is — and how it works.**

Snap it now, find it later. Photograph a drawer, the boiler or the fuse box and
Housemate reads the photo and remembers what's there and where it is.

Built for the Google DeepMind / Cerebral Valley **Gemini API New Year Virtual
Hackathon** (deadline 11 January 2027, 07:59 GMT).

## How it works

1. **Add a photo** — pick the room, add a note if you like.
2. **Check and save** — Gemini reads the photo: make and model, gauge readings,
   error codes, circuit labels, items and expiry dates. Anything it is unsure of
   is marked; fix it and save.
3. **Find it** — search for an item and see it ringed in its photo.
4. **Ask** — questions are answered from your own home's details.

Appliances keep their model, service date and what to do if they stop working. An
**Emergency** filter shows the stopcock, fuse box and meters. Photos that show a
problem (damp, a leak, a crack) get a warning with a likely cause, urgency, next
step and a rough cost estimate. Service and expiry dates become reminders.

**Tour my home** is a live camera and voice tour. Walk round saying what things
are ("this is the stopcock, under the sink") and correct them as you go ("no,
that's in the garage"). Gemini answers out loud. Ending the tour, losing the
connection, locking the screen or reaching 9 minutes takes you to **Check and
save**, where you can rename or remove things before **Save all**. Nothing is
added to your home until then, and reloading the page loses an unsaved tour.

## Sign-in and the demo

Pages and API routes are closed to everyone except:

- **Approved Google accounts** (`ALLOWED_EMAILS`), who see their own home.
- **The demo**, offered only when the site is opened from the private link
  `/?demo=<DEMO_KEY>`. Every tap on **Demo** starts an empty home, kept in that
  browser tab only and apart from any real home on the device.

To set up Google sign-in:

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients),
   create an OAuth client of type **Web application** (set up the consent screen
   first if asked, and publish it).
2. Add the authorised redirect URI `https://<your site>/auth/google/callback`
   (and `http://localhost:3000/auth/google/callback` to sign in locally).
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAILS` and
   `DEMO_KEY` as Worker secrets.

A built site stays closed until the client ID and secret are set. `npm run dev`
is open while they are not, so local work and the Gemini eval need no account.
Removing an address from `ALLOWED_EMAILS` signs that account out, and changing
`DEMO_KEY` ends every demo.

## Saved homes

A signed-in home is saved online and appears on any device where that account
signs in. Records and reminders are in the D1 database `housemate`, photos in
the R2 bucket `housemate-photos`, both filed under a home rather than a person
so that a home can be shared later. The server works out whose home it is from
the sign-in session only.

The device keeps its own copy (`localStorage` and IndexedDB), and a service
worker keeps the app itself, so cards and photos such as the fuse box and
stopcock open without signal. Changes made offline upload when the signal is
back. If two devices edit the same card, the last to upload wins.

Whatever was already on a phone from before accounts uploads to the first
account that signs in on it. Signing out removes the offline copy of the app;
the home's own copy stays on the device for the next sign-in.

The demo is never saved online, and off Cloudflare (`npm run dev`, `npm start`)
a home stays on the device.

R2 has to be switched on once for the Cloudflare account (dashboard → R2).

## Daily limits

Every photo, question, online lookup and tour is counted on the server before
Gemini is called (`lib/limits.ts`). A close-up second look at a label counts as
another photo request. Requests Gemini then fails still count.

| Cap | Starting value | Set by |
|---|---|---|
| One demo | 30 a day | `DEMO_DAILY_LIMIT` |
| All demos together | 300 a day | `ALL_DEMOS_DAILY_LIMIT` |
| One signed-in home | 200 a day | `HOME_DAILY_LIMIT` |

The caps are in `wrangler.jsonc`. Days are UTC. At a cap the app says so in one
line and Gemini is not called. Counts are kept in the D1 database `housemate`; if
it can't be reached, demos stop using Gemini and your own home carries on. Off
Cloudflare (`npm run dev`, `npm start`) nothing is counted.

Deploying creates the database if it doesn't exist. The Workers Builds API token
needs **D1 → Edit** for that (Cloudflare → My Profile → API Tokens).

## How Gemini is used at runtime

Gemini is called from server-side route handlers, and in the tour directly from the browser:

| Route | What it does |
|---|---|
| `POST /api/analyse` | Sends the photo, room and note to Gemini `generateContent` with a response schema and a checklist per kind of photo. Gets back transcribed readings, details, items with positions, issues and maintenance. If a label needs a closer look, the browser crops it from the full-size photo and asks once more (`mode: "closeup"`). |
| `POST /api/lookup` | Only when you tap **Look it up online** on a product card. Sends that photo, make, model and what was read to Gemini with the **Google Search** tool: likely models, specs, manual, error codes, common faults and recalls. Shown as written, with sources and Google's search suggestions, and kept on the card only if you choose. |
| `POST /api/tour/token` | Only for **Tour my home**. Creates a single-use token, good for 10 minutes, with the model, instructions and the `save_item` and `update_item` functions locked into it. The browser uses it to connect to the Gemini **Live API**, sending the microphone and one camera frame a second, and plays the spoken replies. Refused to other sites' pages, and limited to 5 a minute for each visitor. |
| `POST /api/ask` | Sends the question and the house details (no photos) to Gemini, which answers from them with steps, urgency, when to call a professional, a cost estimate and the records it used. |

- The API key is read from `GEMINI_API_KEY` **server-side only** and sent as the
  `x-goog-api-key` header. It is never exposed to the browser; the tour gets a
  short-lived token instead.
- Model is configurable via `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- Output is structured (`lib/schemas.ts`), and still checked field by field
  before use (`lib/analysis.ts`). If a model rejects the schema, the request is
  repeated with the schema in the prompt.
- Serial, document and account numbers and postcodes are excluded by the prompt
  and stripped again in code (`lib/redact.ts`).
- Prompts include explicit safety rules: gas/fixed electrics/structural work =
  qualified professional; stopcock first for leaks; never invent a model number.
- **Without a key** the same routes return sample responses, labelled as such on
  screen (`lib/demoResponses.ts`).

"See an example home" loads a fictional house
(`lib/exampleHome.ts`). In the browser a photo becomes a 2048px copy for Gemini
and a 1280px copy to keep; the API validates image type and size (~6MB cap).
The server stores the daily use counts and signed-in
homes (see [Saved homes](#saved-homes)).

### What goes to Google during a tour

The screen before **Start** says your camera and voice go to Google. While the
tour runs, the browser sends Google what the microphone hears and one camera
picture a second, straight from the phone, so point the camera away from people
and private papers. Gemini is told not to record people, addresses, or serial and
document numbers, and long numbers and postcodes are stripped from what it saves.
That cleaning covers the text on your cards, not the sound and pictures already
sent. The pictures you keep are saved with your home (a demo keeps them in its tab).

### Cost and limits

Turn on billing for the Gemini key and set a spend cap. Google's terms require
the paid tier for apps offered to people in the UK or EEA, and free-tier content is
used to improve Google's products.

Tour tokens are limited with Cloudflare's rate limiter (`TOUR_LIMITER` in
`wrangler.jsonc`), by visitor IP address. The count is kept per Cloudflare
location and changing address gets round it, so the spend cap is the real
protection. The [daily limits](#daily-limits) apply to every Gemini route,
including the tour.

Search grounding has its own limits: a paid key has a monthly free allowance
for Gemini 3 models, and on the free tier the lookup falls back to
`gemini-2.5-flash-lite`.

## Setup

```bash
npm install
cp .env.example .env.local   # then add your key
npm run dev                  # http://localhost:3000
```

Environment variables (see `.env.example`):

```bash
GEMINI_API_KEY=            # from Google AI Studio; server-side only
GEMINI_MODEL=gemini-3.5-flash-lite   # optional override
GEMINI_SEARCH_MODEL=       # optional; model for web lookups
GEMINI_LIVE_MODEL=gemini-4-live      # optional; model for the tour
GOOGLE_CLIENT_ID=          # Google sign-in client
GOOGLE_CLIENT_SECRET=
ALLOWED_EMAILS=            # who may sign in, separated by commas
DEMO_KEY=                  # secret part of the demo link
```

Without a key the app still runs, using sample responses.

## Build

```bash
npm run build
npm start
```

## Tests

```bash
npm test          # parsing, redaction, reminders, routes (Gemini stubbed)
npm run e2e       # browser tests on phone and desktop (API stubbed)
```

`eval/` holds synthetic test photos (no real house) and what should be read from
them. To score a running dev server (`npm run dev`) that has a key:

```bash
node eval/run.mjs http://localhost:3000
```

To check the tour's live session (needs `espeak-ng` to make the spoken clips):

```bash
node --import tsx eval/live.mjs http://localhost:3000
```

The **Gemini eval** GitHub Action does both when the `GEMINI_API_KEY` repository
secret is set. Each run uses Gemini quota.

## Deployment notes

- **Cloudflare Workers** (chosen): the app uses the OpenNext Cloudflare adapter.
  `wrangler.jsonc` names the Worker `housemate`; `GEMINI_MODEL` is set there as a
  plain variable. Connect this GitHub repo in Cloudflare Workers Builds with
  build command `npm run build` and deploy command
  `npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy`, or run
  `npm run deploy` locally after `npx wrangler login`. Set `GEMINI_API_KEY` as a
  Worker secret (dashboard Settings → Variables and Secrets, or
  `npx wrangler secret put GEMINI_API_KEY`) — never commit it.
- For preview builds of other branches, set the **non-production deploy command**
  (Cloudflare → housemate → Settings → Build) to
  `npx opennextjs-cloudflare build && npx opennextjs-cloudflare upload`.
- Cloudflare preview addresses (`*-housemate.*.workers.dev`) are sent with
  `X-Robots-Tag: noindex`.
- Either way judges must be able to get in: give them the demo link with the
  submission (check the rules allow it). The Gemini key must be set in production or the app falls back to
  sample responses (which would fail Gemini runtime verification).

## Safety

Housemate is a guide, not a substitute for qualified tradespeople. Gas work must
be done by a Gas Safe registered engineer; fixed electrics and structural work
need qualified professionals. Cost bands are rough UK estimates. Example home data
is fictional.

## Hackathon submission checklist

- [ ] Private demo link for judges, with `GEMINI_API_KEY` set in production
- [ ] Public GitHub repository (this code) — confirm no `.env` files are committed
- [ ] Project title + one-line pitch (≤150 chars), e.g. "Housemate — photograph your house; it remembers where everything is, how it works, and whether that damp patch is serious." *(count before submitting)*
- [ ] Project description: problem, who it helps, how it works
- [ ] 1–2 minute public demo video (YouTube/Vimeo/Loom): drawer photo → found items → "where are the batteries?"; boiler photo → appliance card; damp photo → urgency warning; Emergency filter
- [ ] 150–300 words on Gemini API / Google tools use (runtime integration + any starter/third-party disclosures)
- [ ] Team members listed; eligibility/Official Rules confirmed
- [ ] Submitted before **11 January 2027, 07:59 GMT** (aim for the evening of 10 January)
