# Housemate

**The housemate who actually knows where everything is — and how it works.**

Snap it now, find it later. Photograph a drawer, the boiler or the fuse box and
Housemate reads the photo and remembers what's there and where it is.

Built for the Google DeepMind / Cerebral Valley **Gemini API New Year Virtual
Hackathon** (deadline 11 January 2027, 07:59 GMT).

## How it works

1. **Add a photo** — pick the room, add a note if you like.
2. **Check and save** — Gemini names what it found; fix anything and save.
3. **Find it** — search for an item and see it ringed in its photo.
4. **Ask** — questions are answered from your own home's details.

Appliances keep their model, service date and what to do if they stop working. An
**Emergency** filter shows the stopcock, fuse box and meters. Photos that show a
problem (damp, a leak, a crack) get a warning with an urgency level.

## How Gemini is used at runtime

Gemini is called from two server-side route handlers:

| Route | What it does |
|---|---|
| `POST /api/analyse` | Sends the photo, room and note to Gemini `generateContent` and gets back structured JSON: what the photo shows, the items and their positions in it, issues and reminders. |
| `POST /api/ask` | Sends the question and the house details (no photos) to Gemini, which answers from them with steps, a safety warning and the records it used. |

- The API key is read from `GEMINI_API_KEY` **server-side only** and sent as the
  `x-goog-api-key` header. It is never exposed to the browser.
- Model is configurable via `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- Gemini's reply is checked field by field before use (`lib/analysis.ts`).
- Prompts include explicit safety rules: gas/fixed electrics/structural work =
  qualified professional; stopcock first for leaks; never invent a model number.
- **Without a key** the same routes return sample responses, labelled as such on
  screen (`lib/demoResponses.ts`).

House details live in browser `localStorage` and photos in IndexedDB, so nothing
needs a sign-up. "See an example home" loads a fictional house
(`lib/exampleHome.ts`). Photos are downscaled in the browser (max 1280px) before
upload; the API validates image type and size (~6MB cap).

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
```

Without a key the app still runs, using sample responses.

## Build

```bash
npm run build
npm start
```

## Deployment notes

- **Cloudflare Workers** (chosen): the app uses the OpenNext Cloudflare adapter.
  `wrangler.jsonc` names the Worker `housemate`; `GEMINI_MODEL` is set there as a
  plain variable. Connect this GitHub repo in Cloudflare Workers Builds with
  build command `npm run build` and deploy command
  `npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy`, or run
  `npm run deploy` locally after `npx wrangler login`. Set `GEMINI_API_KEY` as a
  Worker secret (dashboard Settings → Variables and Secrets, or
  `npx wrangler secret put GEMINI_API_KEY`) — never commit it.
- Either way the deployed URL must be public with no paywall or sign-up for
  judges, and the Gemini key must be set in production or the app falls back to
  demo mode (which would fail Gemini runtime verification).

## Safety

Housemate is a guide, not a substitute for qualified tradespeople. Gas work must
be done by a Gas Safe registered engineer; fixed electrics and structural work
need qualified professionals. Cost bands are rough UK estimates. Example home data
is fictional.

## Hackathon submission checklist

- [ ] Live, public app URL (no paywall/sign-up) with `GEMINI_API_KEY` set in production
- [ ] Public GitHub repository (this code) — confirm no `.env` files are committed
- [ ] Project title + one-line pitch (≤150 chars), e.g. "Housemate — photograph your house; it remembers where everything is, how it works, and whether that damp patch is serious." *(count before submitting)*
- [ ] Project description: problem, who it helps, how it works
- [ ] 1–2 minute public demo video (YouTube/Vimeo/Loom): drawer photo → found items → "where are the batteries?"; boiler photo → appliance card; damp photo → urgency warning; Emergency filter
- [ ] 150–300 words on Gemini API / Google tools use (runtime integration + any starter/third-party disclosures)
- [ ] Team members listed; eligibility/Official Rules confirmed
- [ ] Submitted before **11 January 2027, 07:59 GMT** (aim for the evening of 10 January)
