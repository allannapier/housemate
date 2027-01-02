# Showhome

**Film it as it is. Show it at its best.**

Film your home, and Showhome tidies each room with Gemini so it is ready to show:
for an Airbnb, sale or rental listing, or a social room tour. (Working name; the
repository, Worker and storage are still called `housemate`.)

**We tidy the mess. We don't hide the house.**

Built for the Google DeepMind / Cerebral Valley **Gemini API New Year Virtual
Hackathon** (deadline 11 January 2027, 07:59 GMT).

## How it works

1. **Film or add photos** — walk room to room with the live tour (talking is
   optional; "this is the kitchen" names the room, **Take photo** keeps a view),
   or add one photo per room. The tour keeps the four sharpest stills of each
   room, taken apart in time, and you pick one or retake it. Say "remove the
   clutter from the table" and Gemini takes a still and cleans it there and then.
2. **Clean** — **Tidy** removes the mess; **Staged** also adds light styling
   (Bright & minimal, Cosy or Scandinavian). A slider compares before and after.
   Each result is kept, so only **Regenerate** costs another picture.
3. **Remodel** — on any room, say what you would change: a new sofa, paint, a
   floor, an extension. Changes build on each other and can be undone. **Find it,
   or paste a link** shows real products with pictures and prices
   ([shop results](#shop-results)): **Try it** draws one into the room, and the
   design keeps its buy link. Paste the link to a product you have, there or in
   the change box ("put <link> under the window"), and it is read and drawn in. You can
   also add your own photo or screenshot of a product; if you only name it, Gemini
   may look it up with Google image search, and the search suggestions and sources
   are shown. Saying "put a grey sofa
   there" on the tour does the same. Results are marked **Design idea**, kept apart
   from the cleaned photos, and never go into the listing or social packs.
4. **Share** — a **Listing pack** (photos in room order, and a title, description,
   amenities and bedrooms to copy) or a **Social pack** (a vertical video with a
   pan across each room and a before/after wipe, a caption, and 4:5 photos). The
   video is made in the browser, in real time, as MP4 or WebM.

**See an example** shows a drawn messy home and its tidy version without calling
Gemini; **Regenerate** there makes a real one.

## Shop results

Products come from [Channel3](https://channel3.ai)'s search, whose buy links pay a
commission (Channel3 keeps part of it; its terms say half to start). Set
`CHANNEL3_API_KEY` as a Worker secret to turn them on. Without it, the search box
says so and links to Google Shopping.

- Each result shows the cheapest in-stock shop **that pays commission**, or the
  cheapest if none does. Prices are as they were when found.
- A pasted link is read by Channel3's [URL lookup](https://channel3.ai/docs/guides/url-lookup),
  so our server never fetches an address a visitor typed. The link kept is the
  visitor's own shop's (Channel3's buy link for it where there is one), never a
  cheaper shop's. A price is shown only if that shop's is known. Some pages can't
  be read; the app then asks for a screenshot.
- Results come from the visitor's country where Channel3 has it, otherwise the UK.
- The commission note sits by the links, which Channel3's terms and UK advertising
  rules ask for, and the links are marked `rel="sponsored"` for search engines.
- Channel3 gives 1,000 free searches a month, then charges $0.007 each once a card
  is added. A link costs the same as a search. Daily caps, for both together: 20 for a visitor, 100 for all visitors together.

## Cleaning rules

The prompt is in `lib/cleaning.ts`. It keeps walls, windows, doors, proportions,
flooring, fixtures, radiators, furniture and large appliances as they are; keeps
cracks, damp, stains and damage visible (including any already recorded for that
room); removes clutter, washing up, laundry, cables, bins, personal items, people,
pets, papers, photographs of people and number plates; and fixes light, verticals,
beds and surfaces. A prompt cannot guarantee any of this, so compare every picture
with the room before posting it.

Cleaned pictures are labelled **AI-staged** in the app, in file names, in the JPEG
metadata (IPTC digital source type), in captions and listing text, and with a
corner mark you can turn off for listing photos. The video and post photos always
carry the mark. Gemini adds its own invisible SynthID watermark too.

## Home records

**Home records**, one tap from the first screen, is what Housemate did: photograph a
drawer, the boiler or the fuse box and it remembers what is there, answers
questions about the house, looks products up, shows an **Emergency** list and
reminds you of services. Naming things on the tour adds them here, and they tell
the cleaner what must stay and what is damaged.

## Who can use it

**Anyone, with no sign-up**, within the [daily limits](#daily-limits). Rooms and
records stay on the visitor's own device.

Google sign-in is built in but off. Setting `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` turns it on, and pages and API routes are then closed to
everyone except:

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

Removing an address from `ALLOWED_EMAILS` signs that account out, and changing
`DEMO_KEY` ends every demo.

## Saved homes

Saving online needs sign-in, so it is off while the site is open. Rooms, their
photos and cleaned pictures stay on the device (`localStorage` and IndexedDB) and are not uploaded to an account. Home records work as follows.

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

Every photo, question, online lookup, listing and tour is counted on the server before
Gemini is called (`lib/limits.ts`). A close-up second look at a label counts as
another photo request. Requests Gemini then fails still count.

| Cap | Starting value | Set by |
|---|---|---|
| One visitor (no sign-in) | 60 a day | `VISITOR_DAILY_LIMIT` |
| All visitors together | 300 a day | `ALL_VISITORS_DAILY_LIMIT` |
| One demo | 30 a day | `DEMO_DAILY_LIMIT` |
| All demos together | 300 a day | `ALL_DEMOS_DAILY_LIMIT` |
| One signed-in home | 200 a day | `HOME_DAILY_LIMIT` |

Making a picture costs the most (about $0.05 at 2K), so cleaning has caps of its
own: 15 a day for one demo (`DEMO_DAILY_CLEANS`), 150 for all demos together
(`ALL_DEMOS_DAILY_CLEANS`) and 100 for a signed-in home (`HOME_DAILY_CLEANS`). Without sign-in it is 30 a
day for one visitor (`VISITOR_DAILY_CLEANS`) and 150 for all visitors together
(`ALL_VISITORS_DAILY_CLEANS`).

A visitor is told apart by network address. Only a scramble of it, different each
day, is stored with the count.

Shop searches are counted the same way, with their own `…_DAILY_SEARCHES` settings.

The caps are in `wrangler.jsonc`. Days are UTC. At a cap the app says so in one
line and Gemini is not called. Counts are kept in the D1 database `housemate`; if
it can't be reached, visitors and demos stop using Gemini and a signed-in home carries on. Off
Cloudflare (`npm run dev`, `npm start`) nothing is counted.

Deploying creates the database if it doesn't exist. The Workers Builds API token
needs **D1 → Edit** for that (Cloudflare → My Profile → API Tokens).

## How Gemini is used at runtime

Gemini is called from server-side route handlers, and in the tour directly from the browser:

| Route | What it does |
|---|---|
| `POST /api/analyse` | Sends the photo, room and note to Gemini `generateContent` with a response schema and a checklist per kind of photo. Gets back transcribed readings, details, items with positions, issues and maintenance. If a label needs a closer look, the browser crops it from the full-size photo and asks once more (`mode: "closeup"`). |
| `POST /api/lookup` | Only when you tap **Look it up online** on a product card. Sends that photo, make, model and what was read to Gemini with the **Google Search** tool: likely models, specs, manual, error codes, common faults and recalls. Shown as written, with sources and Google's search suggestions, and kept on the card only if you choose. |
| `POST /api/clean` | Sends one room photo and the cleaning rules to a Gemini image model through the **Interactions API**, with `store: false`, and returns the edited photo. Nothing is kept on the server. Refused to other sites' pages. |
| `POST /api/remodel` | Sends a room photo, the change asked for and up to three pictures of the item to a Gemini image model. With no item pictures it turns on Google Search (web and image), and retries without it if the key refuses. `store: false`; counts against the cleaning cap. |
| `POST /api/shop`, `/api/shop/link`, `GET /api/shop/picture` | Not Gemini: product search and link lookup through Channel3, and the chosen product's picture so it can be sent with a remodel. Only pictures a search or lookup signed are fetched. |
| `POST /api/listing` | Sends room names, appliance names and your note to Gemini and gets listing copy back with a response schema. Nothing from drawers or documents, and no stopcock or key locations. |
| `POST /api/tour/token` | Only for filming. Creates a single-use token, good for 10 minutes, with the model, instructions and the `start_room`, `save_item`, `update_item`, `clean_photo` and `remodel_photo` functions locked into it. The browser uses it to connect to the Gemini **Live API**, sending the microphone and one camera frame a second, and plays the spoken replies. Refused to other sites' pages, and limited to 5 a minute for each visitor. |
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
- The image model is `GEMINI_IMAGE_MODEL`. Unset, it tries
  `gemini-nano-banana-3` (newest, and among the cheapest per picture), then
  `gemini-nano-banana-2.1`, then `gemini-3.1-flash-image`, moving on only when
  the key has no such model. **Image models need a paid key.**
- **Without a key** the other routes return sample responses, labelled as such on
  screen (`lib/demoResponses.ts`). Cleaning has none: it says it needs a key.

In Home records, "See an example home" loads a fictional house
(`lib/exampleHome.ts`). In the browser a photo becomes a 2048px copy for Gemini
and a 1280px copy to keep; the API validates image type and size (~6MB cap).
The server stores the daily use counts and signed-in
homes (see [Saved homes](#saved-homes)).

### What goes to Google

Cleaning sends the chosen photo of that room to Google, and remodelling sends the
photo, what you typed and any item pictures (asking for either on the tour sends a
still straight away, before anything is saved). A remodel without item pictures may
send a Google search. **Find it** sends only the words searched for, or the link
pasted, to Channel3, which may show them to the shops in the results and reads the
linked page; trying a product sends its picture to Google with the room. Writing a listing sends
room and appliance names and your note. Nothing else about the rooms leaves the
device.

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
GEMINI_IMAGE_MODEL=        # optional; model that cleans photos
CHANNEL3_API_KEY=          # optional; shop results on Remodel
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

To see which image models a key has, what they make of a made-up messy
kitchen, and whether a remodel with image search works (costs a few pictures;
results go to `eval/out/`):

```bash
GEMINI_API_KEY=... node --import tsx eval/clean.mjs
```

The **Gemini eval** GitHub Action does all three (the cleaning check only when run by hand) when the `GEMINI_API_KEY` repository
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
- Judges need no account or link: the live address is enough. The Gemini key must be set in production or the app falls back to
  sample responses (which would fail Gemini runtime verification).

## Safety

Showhome is a guide, not a substitute for qualified tradespeople. Gas work must
be done by a Gas Safe registered engineer; fixed electrics and structural work
need qualified professionals. Cost bands are rough UK estimates. Example home data
is fictional.

## Hackathon submission checklist

- [ ] Live link for judges, with `GEMINI_API_KEY` set in production
- [ ] Public GitHub repository (this code) — confirm no `.env` files are committed
- [ ] Project title + one-line pitch (≤150 chars), e.g. "Showhome — film your home as it is; Gemini tidies it for your listing or room tour, without hiding the house." *(count before submitting)*
- [ ] Project description: problem, who it helps, how it works
- [ ] 1–2 minute public demo video (YouTube/Vimeo/Loom): film a real messy kitchen → Clean → before/after slider → listing pack and social video from the same tour
- [ ] 150–300 words on Gemini API / Google tools use (runtime integration + any starter/third-party disclosures)
- [ ] Team members listed; eligibility/Official Rules confirmed
- [ ] Submitted before **11 January 2027, 07:59 GMT** (aim for the evening of 10 January)
