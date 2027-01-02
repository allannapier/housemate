# Showhome

**See it changed before you change it.**

Take a photo of a room, the front of a house or your car, say what you would change,
and see it. (Working name; the repository, Worker and storage are still called
`housemate`.)

Built for the Google DeepMind / Cerebral Valley **Gemini API New Year Virtual
Hackathon** (deadline 11 January 2027, 07:59 GMT).

## How it works

1. **Start a project** — **Take a photo** or **Upload**. Gemini says what it looks
   like and suggests changes. **Try an example** needs no photo and calls nothing.
2. **Describe a change** — type it. **Image** adds a photo or screenshot of the
   exact thing, **Link** reads a product from its address, and **Shops** finds one
   ([shop results](#shop-results)). Words say what to change; pictures and links
   show which one.
3. **Compare and refine** — a slider shows before and after. Every change is a
   version: go back to one, change it, **Undo** or **Try again**. **In this design**
   lists what went in, with buy links or **Find**.
4. **Share** — a side-by-side picture, a short vertical wipe video, or the new look
   on its own. Every export is marked **Design idea**.

**Talk it through** does it by voice: point the camera, say the change, and a design
appears while you carry on talking. **Take photo** keeps a view to change.

Projects stay on the device (`localStorage` and IndexedDB). Rooms kept by the
earlier version of the app become projects. Its Home records and packs were
removed; what they saved on a device or online is left where it is.

Damage such as damp or cracks is never hidden (`lib/remodelling.ts`). A prompt
cannot guarantee that, so compare a design with the real thing.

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

## Who can use it

**Anyone, with no sign-up**, within the [daily limits](#daily-limits). Projects
stay on the visitor's own device.

Google sign-in is built in but off. Setting `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` turns it on, and pages and API routes are then closed to
everyone except:

- **Approved Google accounts** (`ALLOWED_EMAILS`), who see their own projects.
- **The demo**, offered only when the site is opened from the private link
  `/?demo=<DEMO_KEY>`. Every tap on **Demo** starts with no projects, kept in
  that browser tab only and apart from any real ones on the device.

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

## Daily limits

Every new photo, change and conversation is counted on the server before Gemini is
called (`lib/limits.ts`). Requests Gemini then fails still count.

| Cap | Starting value | Set by |
|---|---|---|
| One visitor (no sign-in) | 60 a day | `VISITOR_DAILY_LIMIT` |
| All visitors together | 300 a day | `ALL_VISITORS_DAILY_LIMIT` |
| One demo | 30 a day | `DEMO_DAILY_LIMIT` |
| All demos together | 300 a day | `ALL_DEMOS_DAILY_LIMIT` |
| One signed-in account | 200 a day | `HOME_DAILY_LIMIT` |

Making a picture costs the most (about $0.05 at 2K), so pictures have caps of their
own: 15 a day for one demo (`DEMO_DAILY_CLEANS`), 150 for all demos together
(`ALL_DEMOS_DAILY_CLEANS`) and 100 for a signed-in account (`HOME_DAILY_CLEANS`).
Without sign-in it is 30 a day for one visitor (`VISITOR_DAILY_CLEANS`) and 150 for
all visitors together (`ALL_VISITORS_DAILY_CLEANS`).

A visitor is told apart by network address. Only a scramble of it, different each
day, is stored with the count.

Shop searches are counted the same way, with their own `…_DAILY_SEARCHES` settings.

The caps are in `wrangler.jsonc`. Days are UTC. At a cap the app says so in one
line and Gemini is not called. Counts are kept in the D1 database `housemate`; if
it can't be reached, visitors and demos stop using Gemini and a signed-in account carries on. Off
Cloudflare (`npm run dev`, `npm start`) nothing is counted.

Deploying creates the database if it doesn't exist. The Workers Builds API token
needs **D1 → Edit** for that (Cloudflare → My Profile → API Tokens).

## How Gemini is used at runtime

Gemini is called from server-side route handlers, and for Talk it through directly
from the browser:

| Route | What it does |
|---|---|
| `POST /api/look` | Sends a new photo to Gemini `generateContent` with a response schema. Gets back a project name, what it looks like and changes to suggest. |
| `POST /api/remodel` | Sends the photo, the change and up to three labelled pictures of items to a Gemini image model through the **Interactions API**, with `store: false`. With no item pictures it turns on Google Search (web and image), and retries without it if the key refuses. Alongside, a text call names the change and what it put in. |
| `POST /api/tour/token` | Only for Talk it through. Creates a single-use token, good for 10 minutes, with the model, instructions and the `remodel_photo` function locked into it. The browser uses it to connect to the Gemini **Live API**, sending the microphone and one camera frame a second. Refused to other sites' pages, and limited to 5 a minute for each visitor. |
| `POST /api/shop`, `/api/shop/link`, `GET /api/shop/picture` | Not Gemini: product search and link lookup through Channel3, and a product's picture so it can be sent with a change. Only pictures a search or lookup signed are fetched. |

- The API key is read from `GEMINI_API_KEY` **server-side only**. It is never exposed
  to the browser; Talk it through gets a short-lived token instead.
- The text model is `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- The image model is `GEMINI_IMAGE_MODEL`. Unset, it tries `gemini-nano-banana-3`,
  then `gemini-nano-banana-2.1`, then `gemini-3.1-flash-image`, moving on only when
  the key has no such model. **Image models need a paid key.**
- Serial, document and account numbers and postcodes are stripped from what is
  typed or said before it is sent on (`lib/redact.ts`).
- Without a key, photos can still be added and the example explored; the app says
  that changing them needs a key.

### What goes to Google

A new photo goes to Google to be named, and again with each change, along with what
you typed and any item pictures. A change without item pictures may send a Google
search. Shop searches and pasted links go to Channel3, which may show them to the
shops in the results and reads the linked page. While Talk it through is listening,
the browser sends Google what the microphone hears and one camera picture a second,
straight from the phone, so point the camera away from people and private papers.

### Cost and limits

Turn on billing for the Gemini key and set a spend cap. Google's terms require the
paid tier for apps offered to people in the UK or EEA, and free-tier content is used
to improve Google's products.

Live tokens are limited with Cloudflare's rate limiter (`TOUR_LIMITER` in
`wrangler.jsonc`), by visitor IP address. The count is kept per Cloudflare location
and changing address gets round it, so the spend cap is the real protection.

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
GEMINI_LIVE_MODEL=gemini-4-live      # optional; model for Talk it through
GEMINI_IMAGE_MODEL=        # optional; model that draws changes
CHANNEL3_API_KEY=          # optional; shop results
GOOGLE_CLIENT_ID=          # Google sign-in client
GOOGLE_CLIENT_SECRET=
ALLOWED_EMAILS=            # who may sign in, separated by commas
DEMO_KEY=                  # secret part of the demo link
```

Without a key the app still runs, and the example works.

## Tests

```bash
npm test          # projects, redaction, routes (Gemini stubbed)
npm run e2e       # browser tests on phone and desktop (API stubbed)
```

To check the live session against a running dev server with a key (needs
`espeak-ng` to make the spoken clips):

```bash
node --import tsx eval/live.mjs http://localhost:3000
```

To see which image models a key has and what they make of a made-up kitchen (costs
a few pictures; results go to `eval/out/`):

```bash
GEMINI_API_KEY=... node --import tsx eval/picture.mjs
```

The **Gemini eval** GitHub Action does both (the picture check only when run by
hand) when the `GEMINI_API_KEY` repository secret is set. Each run uses Gemini quota.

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
- Judges need no account or link: the live address is enough. The Gemini key must be
  set in production.

## Safety

Designs are pictures of an idea, not plans. Gas work must be done by a Gas Safe
registered engineer; fixed electrics and structural work need qualified
professionals. Check building rules and your insurer before changing a house or car.
The example is made up.

## Hackathon submission checklist

- [ ] Live link for judges, with `GEMINI_API_KEY` set in production
- [ ] Public GitHub repository (this code) — confirm no `.env` files are committed
- [ ] Project title + one-line pitch (≤150 chars), e.g. "Showhome — photograph a room, house or car, say what you'd change, and see it before you do it." *(count before submitting)*
- [ ] Project description: problem, who it helps, how it works
- [ ] 1–2 minute public demo video (YouTube/Vimeo/Loom): photograph a real room → describe a change → before/after slider → talk it through → share
- [ ] 150–300 words on Gemini API / Google tools use (runtime integration + any starter/third-party disclosures)
- [ ] Team members listed; eligibility/Official Rules confirmed
- [ ] Submitted before **11 January 2027, 07:59 GMT** (aim for the evening of 10 January)
