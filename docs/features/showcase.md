# Showcase - `/showcase` (framework for every app)

Small public apps for people in Malaysia, each under its own route. Official Malaysian data first, then
fallbacks; cheap to run.

## Files
- List: `APPS` in `src/data/showcase-apps.ts` (cards: `src/components/showcase/AppCard.astro`), shown in full
  on `/showcase` (prerendered) and on the home page (first five, `compact`, + "All N apps"; gated apps skipped).
- Fallback chains: `src/lib/fallback.ts` (`withFallback(key, [planA, planB, …])`, `getJson` with timeout).
- Disclaimer: `src/components/ui/Disclaimer.astro`; full text `/disclaimer` (`src/pages/disclaimer.astro`).
- Offline: `public/sw.js` (registered by `PublicLayout.astro` in production only).

## Adding an app
1. Build its route. Start the page column with `<BackLink />` (`src/components/ui/BackLink.astro`, -> /showcase;
   sub-pages pass their parent app). Its row also has "Kongsi" (Web Share of `location.href`, else copies it) -
   so keep app state in the URL.
2. Add one `APPS` entry (`featured: true` pins it first and spans the full row).
3. End the page with a `Disclaimer` and list its sources on `/disclaimer` (bump `UPDATED` when the wording changes).
4. Add the route to `PAGES` in `public/sw.js` (unless gated).
5. Write `docs/features/<app>.md` and a `bun scripts/check-<app>.ts` for any non-trivial logic.

## Data: `withFallback`
- Plans are tried in order; the answer is colo-cached ("fresh"); a longer-lived "stale" copy is served -
  flagged `stale: true` - when every plan fails, then re-served for up to 60 s before the plans are retried
  (an outage doesn't make every visit wait out every timeout).
- Pages show which source answered and say when it is the stored copy. Bad responses are never cached.
- Check: `bun scripts/check-fallback.ts`.

## Disclaimer
- `sources` = agency name + link; empty = computed on the device; `copied` = figures typed in by hand from
  those sources' documents (tariffs, holidays, numbers, nisab) -> says "disalin dengan tangan", not "diambil
  secara automatik". The slot holds a page-specific line (ibadah / kecemasan 999 / kesihatan / kewangan).
- Every app page ends with one; `/disclaimer` is linked from each Disclaimer and `/showcase` (not the footer).
  Widgets carry a one-line version with a link; Paparan Masjid has it in Tetapan.

## Gated apps
- An owner switch in `/admin/showcase-modules` (backend `FEATURES` entry, `group: "showcase"`) + `gate` in
  `APPS`. Off = the API 404s, the page rewrites to /404 and the card stays hidden (a HEAD probe unhides it).
- Never in `sw.js` `PAGES` (a switched-off page must not be served from cache). Example: [drunk-driving-cases](drunk-driving-cases.md).

## Offline (`public/sw.js`)
- Network-first for `/showcase` + the app routes; the last copy is served with `<html data-salinan>` -> an
  "Anda di luar talian" Alert. `/_astro/*` cache-first. Never admin/account/auth/api/POST/cross-origin.
- **Keep `PAGES` in step with `APPS`.** Bump `VERSION` to drop caches; the kill switch is documented in the file;
  dev unregisters any leftover worker.
- Plain JS with `// @ts-check` + JSDoc, outside tsconfig. Check:
  `npx tsc --noEmit --allowJs --checkJs --strict --skipLibCheck --target es2022 --lib es2022,webworker public/sw.js`

## Shared patterns
- **Transitions:** showcase card title <-> app h1 morph (`app-title` view-transition name, set only during that
  navigation; `pixel-swipe` skips /showcase navigations). `MobileTabBar`: Showcase is active on any page with a
  `BackLink` (it carries `data-showcase-app`).
- **Remembered pickers:** Ramalan Cuaca (`lokasi`), Cuti Umum and Takwim Sekolah (`negeri`) mark their form
  `data-remember` / `data-param` / `data-value` and import `src/lib/remember-param.ts` - a bare URL redirects
  to the last choice (localStorage); the server still validates it.
- **Calculators** (Gaji, Bil Elektrik, Cukai Jalan, Kadar Tukaran's converter) keep inputs in the URL
  (`replaceState`) and the last ones in localStorage `calculator-<name>` via `src/lib/calc-state.ts`
  (`loadState` / `saveState` / `pickOption`; URL wins, params validated by the page, invalid ones dropped).
  "Set semula" = `ResetButton.astro` (markup only; the page wires `[data-reset]`).
- **Peta / Senarai tabs** (`/air-quality`, `/earthquakes`): `bindViewTabs(listId)` in `src/lib/map-view.ts` (panel = the
  tab's `aria-controls`; no `data-tab` - MobileTabBar uses it); outside code selects a point with
  `POINTS_MAP_FOCUS`.
- **Charts:** server-rendered SVG via `ui/LineChart.astro` (`priceAxis` / `linePath` in `src/lib/chart.ts`).
- **Embeddable widgets:** only routes in `EMBEDDABLE` (`src/middleware.ts`) drop `X-Frame-Options` and get
  `frame-ancestors *`. Never cache their HTML (see `TODO.md` PENTING).

## Rules
- Untrusted input (`?zone=`, `?station=`, `?location=`, `?state=`, calculator state…) is validated against an
  allow-list before use and written to `.value` / text, never HTML.
- Hand-copied data: official sources only (never blogs, news or directory sites); keep the evidence in
  `docs/sources/<agency>/` with sha256.
- Times from some feeds are Malaysian wall-clock stored as UTC: format those with `timeZone: "UTC"`.
- Routes, params and values are English. The old Malay URLs (`/waktu-solat/paparan?jam=12`…) 301 to the
  English ones through `src/lib/legacy-urls.ts` (`PATHS`, `PARAMS`, `VALUES`; run by `src/middleware.ts`). A
  renamed route or param adds its old name there.
- An `APPS` entry (`src/data/showcase-apps.ts`) also drives SEO: `CoreLayout` marks its route and sub-routes
  `lang="ms"` / `og:locale` `ms_MY`, and `/llms.txt` (`src/pages/llms.txt.ts`, for AI search) lists every
  ungated app with its description.

## Next
New app ideas: `IDEA.md`.
