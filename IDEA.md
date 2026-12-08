# Ideas - not built yet

New features only. Follow-ups to a built feature live in its doc's "Next" section (`docs/features/<feature>.md`);
unfinished work and owner tasks in `TODO.md`. When an idea is built, delete it here and write its feature doc.

New Showcase apps follow `docs/features/showcase.md`: official Malaysian data first, a fallback chain through
`src/lib/fallback.ts`, useful to people in Malaysia, cheap to run. Data sources were checked on the dates given;
re-check before building. API research: `OPEN-API.md`.

Next recommended: **20** (smallest, high safety value), then **21**, then **25**.

## 20. Semak Produk NPRA (kosmetik/ubat dibatalkan) - `/semak-produk`

- **Data:** data.moh.gov.my (NPRA), files only - not in the API (404):
  `storage.data.gov.my/healthcare/cosmetic_notifications_cancelled.csv` (14 KB, 125 products with the
  **banned substance found** - mercury, tretinoin, hydroquinone…) and
  `pharmaceutical_products_cancelled.csv` (223 KB, cancelled MAL registrations). Data as of 1 Oct 2026, CC BY 4.0.
- **Why:** people check "krim ni ada merkuri ke?" before buying online; the official list is buried.
- **Scope:** search by product name / NOT / MAL number / company; each hit shows the substance or the
  cancellation date + "rujuk NPRA". Small files -> fetched and colo-cached a day (stale a month), searched
  on the page.
- **Later, maybe:** "is this product registered?" needs the full lists (10.7 MB ubat, 23.9 MB kosmetik) - a
  generated index or server search, not a page download. Skip until the small version proves useful.
- **Caution:** absence from the cancelled list does **not** mean a product is safe or registered - say so
  on the page; NPRA's own search (quest3plus) is the final word.
- **Effort:** small.

## 21. Semak Amaran Pengguna BNM - `/semak-syarikat`

- **Data:** `https://api.bnm.gov.my/public/consumer-alert` (verified 200 without a key, 2026-10-21; 53 KB:
  name, registration number, date added, websites).
- **Why:** investment/loan scams; fits the 997 NSRC line on `/kecemasan`.
- **Scope:** search by company or website; hit -> "dalam Senarai Amaran BNM sejak <tarikh>" + link to BNM;
  no hit -> "tiada dalam senarai - ini tidak bermaksud ia berlesen", link to BNM's licensed lists.
- **Fallback:** stored copy (fresh 1 day, stale 30 days).
- **Caution:** never say "selamat"; read the APIKijang terms and rate limits before building.
- **Effort:** small.

## 17. Zakat Fitrah (setiap negeri) - `/kalkulator-zakat-fitrah`

**Ditangguh hingga Januari 2027** (diputuskan 2026-10-14): kadar 1448H diumumkan setiap negeri menjelang
Ramadan (~Feb 2027); kadar 1447H sudah lepas dan tidak boleh dipaparkan. Bina sekali gus apabila
negeri mula mengumumkan; negeri yang belum umum = "belum diumumkan", tiada angka.

- **Data:** each state's Majlis Agama Islam / zakat authority rate for the year. No single official combined
  table - collect state by state (some states fix it per person, others per kg of rice eaten).
- **Why:** every Muslim in Malaysia pays it in Ramadan; the rate changes by state and year.
- **Scope:** state → this year's rate, who must pay, the deadline (before Aidilfitri prayer), link to the
  state's official payment portal.
- **Fallback:** none - static table, dated per entry like `kecemasan`.
- **Caution:** religious matter - official state sources only, never blogs/mirrors; add it to `/kalkulator-zakat` (`docs/features/kalkulator-zakat.md`) or its own route.
- **Effort:** small-medium (data entry per state).

## 25. Tanya AI tentang portfolio - `/tanya`

Owner's idea, 2026-12-08: visitors chat with our AI about the portfolio only (for now), starting from preset
questions; standard, professional chat UI/UX.

- **Why:** a recruiter or client gets "what has he built with React?" answered in one line, with links,
  instead of reading every page.
- **Context (portfolio only):** the backend builds it from **public** data only: projects (confidential ones
  never name the client, same rule as `useAiField`), experiences, tech stack, published blog titles +
  excerpts, the public profile. Never family, admin, user or contact data. Off-topic questions get a polite
  "I can only answer about Hafiz's work" + a link to `/contact`. Replies in the visitor's language (BM / EN).
- **Preset questions** (chips in the empty state, 4-6): e.g. "Projek apa yang pernah dibina?", "Tech stack
  utama?", "Pengalaman kerja?", "Boleh diupah untuk projek freelance?" (-> `/contact`). Owner-editable later
  if wanted; hard-coded first.
- **UI/UX (standard chat):** own page `/tanya` (no floating widget on every page: it would load chat JS
  everywhere and sit on the phone tab bar), linked from the home hero, `/projects` and the command palette.
  - Greeting and preset chips when empty; soft user bubble, plain AI text (like the admin chat).
  - A streamed reply with a Stop button. Use streaming only if the backend route can send it; otherwise show
    a thinking row.
  - Copy on each answer. Answers link to `/projects/<slug>` etc.
  - "Jawapan AI boleh silap" under the composer. Error, retry and "limit reached" states.
  - Enter sends, Shift+Enter adds a new line. Replies are announced with `aria-live="polite"`.
  - Phones: full height, the composer above the tab bar and the keyboard (safe areas).
- **Reuse:** the admin AI chat pieces (`ChatComposer`, `ChatMessageRow` / `ThinkingRow`, `ChatMarkdown` on
  `lib/chat-markdown.ts` - DOM only, same-site links only), restyled to the public palette (gray/sky,
  `.btn-pill-*`); `createTurnstile` (action `ask`).
- **Backend (hono-workers):** a public `POST` route, and a new AI use case (`public_chat`) in `AI_ROUTES` so
  the model is picked in `/admin/ai`. No tools.
  - **Owner switch:** a `FEATURES` entry, so it can be turned off in `/admin/showcase-modules`.
  - **Limits:** Turnstile on the first message; per-IP and global daily caps in D1 (no KV); max message length;
    only the last ~6 turns sent.
  - **Storage:** no server-side history for visitors (privacy, cost). Chats live in `sessionStorage` only.
- **Risk:** a public LLM endpoint is a cost/abuse target - the switch, caps and Turnstile are not optional.
  Prompt injection can't reach private data or tools (there are none, and the context is public), so the
  worst case is off-topic text.
- **Effort:** medium (backend route + caps + context builder; frontend page reusing the chat parts).

## PATI enforcement hotspot map

Idea, not started: full spec in `docs/idea/PATI_Enforcement_Heatmap_Agent_Spec.md` (owner decides its two open
questions in §0 before any data is collected).

## Site-wide

- **Source health for the owner** - the stored copy (`withFallback`) hides outages: a page quietly says
  "data simpanan" and nobody notices for days. One admin card (System page) that calls each Showcase lib once
  and lists the plan that answered and whether it is the stored copy. Caveat: the Cache API is per colo, so it
  shows the owner's colo only. Small.
- **Last good copy for blog/projects** - `public-content.ts` drops to the curated static list when the API is
  down, so new posts/projects vanish during an outage. Keeping a stale copy (same idea as `withFallback`) would
  keep the real list. Small; keep the curated list as the last resort.
- **Favourites on `/showcase`** - pin the apps a visitor uses (localStorage), shown first. Small.
- **Tooltips on the SVG charts** (`LineChart`) - value + date on hover/tap. Small.
- **One "Lokasi saya" component** - IPU, Masjid, Kiblat and the transit map each take a reading their own way
  (`locateOnce` underneath); one button + state would keep the wording and errors the same. Small.

## Considered, not recommended

- **Paras air / banjir (JPS)** - publicinfobanjir.water.gov.my has no documented API;
  scraping it would break silently, and wrong flood data is dangerous.
- **Harga barang (PriceCatcher, KPDN)** - checked 2026-10-21: not in the API; monthly files
  `pricecatcher/pricecatcher_YYYY-MM.csv` (19.4 MB) / `.parquet` (0.96 MB) + `lookup_item` / `lookup_premise`.
  Still needs a generator that aggregates a month into per-item/per-area prices and real search - a big
  build, not a small showcase app. Revisit if a "harga barang terdekat" app is worth a week.
- **Cuti umum** - `api.data.gov.my` `public_holidays` returns 404; holidays differ per state.
- **Kalkulator Faraid** - inheritance shares depend on the whole family situation and on
  court practice; a wrong share is a legal and religious problem.
- **Generic developer tools** (JSON formatter, URL shortener) - don't set the portfolio apart.
- **Harga getah harian (LGM / MRE)** - checked 2026-10-14: every MRE and farmgate price API behind
  `lgm.gov.my/webv2api` needs a login (401); the one open endpoint is filled by visitors' browsers and has
  today only (no previous day). No data.gov.my dataset. Only route: ask LGM for official data access.
- **Harga komoditi harian (KPK)** - published as a daily infographic image, not a table or API; an app
  would have to read a picture a day.
- **Kalkulator tol (LLM)** - fares live in per-highway PDFs; hundreds of plaza × vehicle-class combos,
  and revisions keep coming, so a hand-kept table goes stale quickly.
- **Peta masjid/surau (OpenStreetMap) as the main list** - superseded 2026-10-21: the official list
  (SISMIM) is the main view on `/waktu-solat/masjid`; OSM only powers "Terdekat dengan saya", labelled as
  not JAKIM's list. Still true: coverage is uneven outside cities.
- **OpenDOSM analyst datasets** (GDP, LFS, gaji, PPI, IPI, trade, SDG) - checked 2026-10-21: annual or
  quarterly figures for analysts; little day-to-day use for the public. `crime_district` stops at 2023.
