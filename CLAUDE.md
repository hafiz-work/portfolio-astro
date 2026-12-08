# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Ponytail ultra is mandatory** for every agent working in this repo (Claude, Codex, subagents).
> Claude Code gets it from `.claude/settings.json` (`PONYTAIL_DEFAULT_MODE=ultra` - the plugin's own
> setting, also injected into subagents). Other agents: load the ponytail skill at **ultra** before any
> change. Don't switch it to lite/full/off unless the owner asks in that session.

## Commands

```bash
npm run dev       # Start dev server (localhost:4321)
npm run build     # Production build - the verification step (TypeScript + Vite)
npm run preview   # Preview the production build locally
```

- No test runner or linter. Verify with `npm run build` plus the feature's `bun scripts/check-*.ts` (each feature
  doc names its checks). Build errors from ECONNREFUSED are expected (local API not running).
- Cross-cutting checks: `check-sanitize` (blog/user-post HTML, AI chat links), `check-api-retry` (one refresh +
  retry on 401, shared between services), `check-chart-data`, `check-date-my`, `check-fallback`. Scripts are
  Bun-only (no `node:` imports; `scripts/tsconfig.json` has Bun types; `bun:test` `expect`).
- `public/sw.js` (plain JS, outside tsconfig): `npx tsc --noEmit --allowJs --checkJs --strict --skipLibCheck --target es2022 --lib es2022,webworker public/sw.js`.
- Tailwind canonical classes: `bun scripts/tailwind-canonical.ts` (dry run) / `--write` (string literals only;
  lists look-alikes it skipped).
- Brand assets (logo, favicons, OG image): `scripts/brand/gen.py` - never edit by hand (`STYLE.md` -> Brand).
- The dev server has its own Vite cache (`node_modules/.vite-dev`, `dev-vite-cache` in `astro.config.ts`), so
  `astro check`/`sync`/`build` can run beside it. `astro dev --force` **replaces the running dev server**; a second
  one needs `--ignore-lock` and its own `cacheDir`. After regenerating `public/` data, restart `npm run dev`.

## Working agreements

- Never commit, push, or deploy unless the owner asks - leave changes in the working tree. Never run remote D1
  migrations.
- Don't spawn subagents unless asked; do the work inline.
- Before saying done: `npm run build` (plus the relevant checks); for backend work, `bun run type-check` and the
  matching `bun scripts/verify-*.ts`.
- **Docs:** each feature has one file in `docs/features/<feature>.md` (index: `docs/features/README.md`). Read it
  before changing the feature and update it in the same change. A new feature gets a new file. Don't add plans,
  reports or handoff docs elsewhere - finished work lives in git history.
- Where findings go: bugs / security / possible errors -> `VULNERABLE.md` (numbered, file:line, a concrete case and
  the smallest fix - not fixed unless the owner says "fix N"); behaviour-preserving improvements -> fix them; new
  features -> `IDEA.md`; follow-ups to a built feature -> its doc's "Next"; unfinished work / owner tasks ->
  `TODO.md` (Malay; its "PENTING" section is required reading).

## Shared code (reuse, don't re-write)

- **Lib:** `date-my` (`todayMY`, `formatIsoMs`, `isoToDmy`, `dmyToIso`, `addDays`/`addMonths`), `geo` (`distanceKm`, `locateOnce`, `geoErrorText`, `directionsUrl`), `clipboard` (`copyText` - returns false when blocked; offer a fallback), `url` (`setParam`), `money` (`rm`, `ringgit`, integer sen), `fallback` (`withFallback`, `getJson` with timeout), `calc-state`, `remember-param`, `turnstile` (`createTurnstile(containerId, siteKey, action)` -> `{ execute, reset }`), `sanitize` (`sanitizeRichHtml`, `renderUserMarkdown`, `renderRichText`, `serializeJsonForHtml`), `public-content` (SSR loaders with curated fallback), `form-errors`, `form-guard`, `print-table`, `map-view` (`bindViewTabs`, `POINTS_MAP_FOCUS`), `map-focus`, `chart` + `ui/LineChart.astro`, `theme`, `admin-ui` (`showToast`, `confirmDialog`, form normalisers, `adminTime`), `constants` (`CONTACT_EMAIL`).
- **UI:** `PointsMap` (any map of points - try it before writing a map), `map.tsx` primitives, `MapThemeToggle` (+ `MAP_PILL`), transit `map-sheet.ts` (`CARD`, `SHEET_CARD`), `Combobox`, `DatePicker`/`DateInput`, `Dropdown`/`MultiDropdown`, `Select`, `Alert`, `AlertToast`, `Disclaimer`, `BackLink`, `GridFillers`, `ResetButton`, `DataTable`/`AccountDataTable`, `.link`, `.btn-pill-*`, `.admin-*`. Details: `docs/features/ui-components.md`.

## Rules learned the hard way

- `astro:page-load` also fires on the first load: register `init` there only, never `init()` + the listener (it ran twice). A listener on `document`/`window` from a module script needs a `dataset.bound`-style guard.
- Dates: never `toISOString().slice(0, 10)` or a hand-made `+8h` - use `todayMY()` / `formatIsoMs` (Malaysian day; UTC is yesterday before 8 am). Show API timestamps with `timeZone: "Asia/Kuala_Lumpur"`; feeds that store Malaysian wall-clock as UTC (APIMS, MET quakes) with `timeZone: "UTC"`.
- Turnstile only through `createTurnstile` (one widget per container, `execute` on submit, `reset` after).
- The refresh token rotates: two refreshes at once sign the owner out. Every refresh goes through the one module-level promise in `api-client.ts` (`refreshAccessToken` / `authService.tryRefresh`) - never a direct `fetch` of `/auth/refresh`.
- User text into the DOM: `textContent` / DOM building only; HTML only through `sanitize.ts`.
- `Select`'s menu is `position: fixed`: inside a `transform` / `filter` / `backdrop-filter` ancestor it opens in the wrong place and gets clipped - use a modal `<dialog>` there.
- Untrusted URL / localStorage input is validated against an allow-list before use and written to `.value` / text, never HTML.
- `.astro` files use `<Image>` from `astro:assets`, never a plain `<img>` (except private owner-API images).

## Architecture

**Stack:** Astro 6 (server output) + React 19 (islands) + Tailwind CSS v4, deployed to Cloudflare Workers.

**Backend:** separate repo `/Users/hafiz/Developments/hono-workers` - a Hono API on Cloudflare Workers with D1 (SQLite), no KV. The site fetches it at `PUBLIC_API_URL` (`.env`: `http://localhost:8787/api/v1`; production `https://api.hafizbahtiar.com/api/v1` - same site); SSR loaders go through the `API` service binding in production.

### Rendering model
SSR (`output: "server"`) via `@astrojs/cloudflare`; pages that can be built ahead use `export const prerender = true`. Pages that need current API data stay SSR (prerendering them does not save cost - `TODO.md` PENTING).

### Security headers / CSP
Astro generates the CSP (`security.csp` in `astro.config.ts`) with build-wide script hashes - no `'unsafe-inline'` or `blob:` in `script-src`. Hand-written inline scripts live in `src/scripts/inline/` and are imported with `?raw`; never add `<script is:inline>` code, `on*=` handlers or `javascript:` URLs. A new external script/connect/frame origin goes in `CSP_DIRECTIVES`/`scriptDirective` in `astro.config.ts`, never in `public/_headers` (the `csp-static-headers` integration copies the generated policy there for prerendered pages; SSR pages get it from `src/middleware.ts`). Only routes in `EMBEDDABLE` (`src/middleware.ts`) may be framed.

### Data flow
`src/lib/*.ts` service classes extend `ApiClient` (`src/lib/api-client.ts`), one per API resource. `ApiClient` sends `credentials: "include"` - auth lives in the API's httpOnly cookies (short-lived access, long-lived rotating refresh); on a 401 it refreshes once (shared promise) and retries once; a 404 returns `null` for GET/HEAD only. Responses are `{ success, data, message?, error? }`. `session_active` is a UX-only cookie. Public endpoints need no auth. Public SSR pages use `src/lib/public-content.ts` (never throws, never empty - curated fallback).

### Database (lives in the API)
No database here; D1 lives in `hono-workers`, shared with Nubi Sport and future apps (one login). Shared + existing portfolio tables keep their names; a new app-specific table is prefixed `<app>_` (e.g. `nubi_teams`); small per-user app records go in `app_items` first. Full rule: `hono-workers/CLAUDE.md` -> Database conventions.

### Layouts
- `CoreLayout.astro` - root HTML shell: theme-init script (`localStorage("theme")` -> `.dark` on `<html>`; the switcher lives in the public Footer), Astro `<ClientRouter>`.
- `PublicLayout.astro` - `Navbar`, `MobileTabBar` (floating pill below md: Home / Projects / Showcase / Blog / Search), `Footer`, `Background`; registers `public/sw.js` in production (`docs/features/showcase.md`). `viewport-fit=cover`: `.page-shell` and the Navbar pad with `env(safe-area-inset-*)`, and `.page-shell` leaves room for the tab bar - fixed bottom UI on public pages sits above it (`max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]`). Phone sizes: page h1 `text-4xl`, top `mt-8`, end spacer `mb-16`.
- `PrivateLayout.astro` - admin (`docs/features/admin.md`); follows the site theme - every admin class needs a light and a `dark:` variant.
- `AccountLayout.astro` - the account area on shadcn/ui (`docs/features/account.md`).
- `ProjectLayout.astro` - thin wrapper for the projects listing.

### Look
One palette everywhere - gray ink, **sky** accent; `.btn-pill-*` on public pages, `.admin-*` atoms in admin; no slate/blue/cyan. Dark mode = `@custom-variant dark (&:where(.dark, .dark *))` in `src/styles/index.css`. `container-main` = `w-full px-4 sm:px-6` inside the public shell column (max 96rem; gutters fill the rest). Public pages follow the tailwindcss.com line (gutter rails, `.line-y` hairline rows, `SectionHeader.astro`). Full system: `STYLE.md`. UI bases (ours, shadcn, Great UI, React Bits): `docs/features/ui-components.md`.

## Features

One doc each in `docs/features/` - read it before touching the feature:

| Feature | Route | Doc |
|---|---|---|
| Home, resume | `/`, `/resume.pdf` | `home.md` |
| Projects (CMS, case studies, app policies) | `/projects` | `projects.md` |
| Blog | `/blog` | `blog.md` |
| Quotes | `/quotes` | `quotes.md` |
| Tanya AI (floating portfolio chat bubble) | all public pages | `tanya.md` |
| Account, public profile | `/login`, `/account/*`, `/u/<username>` | `account.md` |
| Family tree (privacy rules - read first) | `/family` | `family.md` |
| Admin modules, App Access | `/admin/*` | `admin.md` |
| AI models, admin AI chat, AI writing help | `/admin/ai` | `ai.md` |
| Showcase framework (fallback, Disclaimer, sw.js, gates) | `/showcase` | `showcase.md` |
| Shared UI components and maps | - | `ui-components.md` |
| Showcase apps | one route each | `<app>.md` (e.g. `pengangkutan-awam.md`, `waktu-solat.md`, `kalkulator-gaji.md`) |
