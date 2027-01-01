# Housemate

**The housemate who actually knows where everything is — and how it works.**

Photograph your boiler, fuse box, drawers and damp patches. Housemate builds your
house manual, remembers where you put things, reminds you about services and
batteries, and tells you honestly whether a problem can wait, needs a DIY fix,
or needs a professional.

Built for the Google DeepMind / Cerebral Valley **Gemini API New Year Virtual
Hackathon** (deadline 11 January 2027, 07:59 GMT).

## The three jobs

1. **House Manual** — photos of the boiler, appliances, meters, stopcock and fuse
   box become a searchable manual: brand/model, quirks, reset steps, service and
   warranty reminders, and an emergency card for 2am leaks.
2. **Where Is It?** — photos of drawers, shelves and cupboards are indexed item
   by item, so "where are the spare batteries?" gets an answer grounded in your
   own house.
3. **Is This Serious?** — photo/description triage for cracks, damp, leaks and
   mould: urgency verdict (monitor / DIY / professional / urgent), likely cause,
   next steps, tools, rough UK cost band and safety warnings.

Plus **Ask Housemate**: questions answered from the house profile (your boiler
model, your stopcock location), not generic internet advice.

## How Gemini is used at runtime

Every submitted project must call the Gemini API at runtime — Housemate does, in
three server-side route handlers:

| Route | What it does |
|---|---|
| `POST /api/analyse` | Sends the uploaded house photo (base64) + a structured-JSON prompt to Gemini `generateContent`. Extracts appliances, utilities, inventory items, issues and reminders into editable cards. |
| `POST /api/ask` | Sends the question + the full house profile JSON to Gemini, which answers grounded in that profile with steps, safety notes and the profile facts it used. |
| `POST /api/triage` | Sends a problem photo and/or description to Gemini for an urgency verdict, likely cause, steps, tools, cost band and red flags. |
| `GET /api/status` | Reports whether Gemini is configured (drives the Live/Demo pill in the UI). |

- The API key is read from `GEMINI_API_KEY` **server-side only** and sent as the
  `x-goog-api-key` header. It is never exposed to the browser.
- Model is configurable via `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- Responses use `responseMimeType: "application/json"` and are parsed into typed
  records (`lib/types.ts`).
- Prompts include explicit safety rules: gas/fixed electrics/structural work =
  qualified professional; stopcock first for leaks; never invent a model number.
- **Demo mode:** with no `GEMINI_API_KEY` set, the same routes return
  clearly-labelled sample responses (`lib/demoResponses.ts`) so judges can click
  through everything. The UI shows a "Demo mode" pill and badges on demo results.

The house profile lives in browser `localStorage`, seeded with a fictional demo
house (`lib/demoHouse.ts`) so the app works instantly with no sign-up. Photos are
downscaled in the browser (max 1280px) before upload; the API validates image
type and size (~6MB cap).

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

Without a key the app still runs fully in demo mode.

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
need qualified professionals. Cost bands are rough UK estimates. Demo house data
is fictional.

## Hackathon submission checklist

- [ ] Live, public app URL (no paywall/sign-up) with `GEMINI_API_KEY` set in production
- [ ] Public GitHub repository (this code) — confirm no `.env` files are committed
- [ ] Project title + one-line pitch (≤150 chars), e.g. "Housemate — photograph your house; it remembers where everything is, how it works, and whether that damp patch is serious." *(count before submitting)*
- [ ] Project description: problem, who it helps, how it works
- [ ] 1–2 minute public demo video (YouTube/Vimeo/Loom): drawer photo → indexed items → "where are the batteries?"; boiler photo → manual card; damp photo → triage verdict; emergency card
- [ ] 150–300 words on Gemini API / Google tools use (runtime integration + any starter/third-party disclosures)
- [ ] Team members listed; eligibility/Official Rules confirmed
- [ ] Submitted before **11 January 2027, 07:59 GMT** (aim for the evening of 10 January)
