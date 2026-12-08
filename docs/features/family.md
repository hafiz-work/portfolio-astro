# Family - `/family`, `/family/<slug>`, admin `/admin/family`

A public, read-only family-tree explorer and a private admin builder. **Read this whole file before touching
Family code**: it holds the privacy invariants, the merge identity model, the admin/public boundary and the hard
"never" rules (no remote D1 migration, no PII in the public DTO, no name-based merge).

Current state: the public **backend** API is sanitized (`family-public-dto.ts`, verified in production
2026-10-17); `src/lib/family-privacy.ts` stays as the second layer for the rendered page.

## Quick reference
- Public pages use `FamilyExplorer.tsx` as the single React island; data fetched in frontmatter at request time
  (`prerender = false`) through `src/lib/family.ts` and passed as props. Public fetches avoid `noCache` params and
  the no-store `ApiClient` path, so the backend's cache stays effective.
- `/family` builds the combined view server-side (`src/lib/family-merge.ts` + `src/data/family.ts`); keep it
  unlisted from the public navbar unless the privacy decision changes.
- `family-privacy.ts` maps backend data to a strict public DTO: strips notes, metadata, timestamps, tree IDs,
  relationship IDs and dates, admin/backend fields; living people's birth dates become year-only strings.
- Chart: `family-chart` with theme overrides in `src/styles/family-chart-theme.css`; `src/hooks/useFamilyChart.ts`
  owns the public chart lifecycle (the library's real d3 zoom handlers); read-only
  (`setSingleParentEmptyCard(false)`); `initialView` = `"fit"` (default) or `"center"` (main person at 1:1). Shared
  transform: `src/lib/chart-data.ts` (card text escaped, avatars https-only - the library uses innerHTML).
- `FamilyTreeChart.tsx` = the legacy/admin wrapper (`h-full w-full`, needs a fixed-height parent). Window events:
  `family:set-main`, `family:fit`, `family:center-main`, `family:set-orientation`; selection via `onSelectPerson`.
- Also used by [salasilah-rasulullah](salasilah-rasulullah.md).
- Check: `bun scripts/check-chart-data.ts`. D1 remediation check (run in `hono-workers`, local first):
  `docs/features/family-d1-verification.sql`.

---

# Part 1 - Rules (do / don't)
> Strict operating rules for any AI agent (Opus/Codex/etc.) modifying the Family module.
> Read Part 2 for context. These rules win over convenience.
> If a rule blocks you, **stop and ask** - do not work around it.

---

### 🚫 Hard "never" rules

1. **Never push.** Commit locally only. The human pushes.
2. **Never run remote D1 migration** (`npm run db:migrate:remote`) or any `wrangler ... --remote`
   write. Reads are still privileged - don't run them without being asked.
3. **Never mutate production / remote data.** No remote `UPDATE`/`INSERT`/`DELETE`.
4. **Never deploy** (`npm run deploy`, `wrangler deploy`).
5. **Never add `/family` to the public navbar** unless the human explicitly approves the privacy change.
6. **Never widen the public DTO** in `src/lib/family-privacy.ts` without an explicit privacy decision.
   Adding a field there can leak PII to the browser.
7. **Never merge people by display name.** Identity is `globalKey` (then `tree:id` fallback) only.
   Re-introducing name matching corrupts same-named distinct people.
8. **Never implement Phase 5 visibility schema** (per-person privacy columns) unless explicitly approved.
9. **Never remediate remote D1 by `display_name` alone.** Always scope by `tree_id` and/or `global_key`,
   and always run the verification SELECTs first.
10. **Never rewrite the Family module from scratch.** Verify, extend, and patch real issues only.

---

### ✅ Always do

- **Read this whole file first** before editing Family code.
- **Run `npm run build`** (frontend) before committing - it's the only type-check/verify step.
  ECONNREFUSED during build = local API down = expected, not a failure.
- **Re-audit the island payload for privacy** whenever you touch pages, the sanitizer, the merge,
  or `chart-data.ts`. Confirm no `notes`/`metadata`/`firstName`/`lastName`/`treeId`/full living
  birthdates/relationship ids/dates reach the browser. (How: run the SSR page against the prod
  read-only API and parse the `<astro-island props=...>` JSON - see the fable review report for the method.)
- **Keep sanitization the last step** before data enters the island. Merge/transform on full data,
  sanitize, *then* pass to React.
- **Test the four public scenarios** after frontend changes: `/family`, `/family/[slug]`,
  a bad slug (must be HTTP 404), and `?p=<globalKey>`.
- **Smoke-test the admin builder** after any change to shared code (`FamilyTreeChart.tsx`,
  `chart-data.ts`, `useFamilyChart.ts`, family types): card selection, inline add
  father/mother/spouse/son/daughter, fit/center/orientation. (This needs auth - if you can't, say so.)
- **Verify before remediation.** For D1 work, run `docs/features/family-d1-verification.sql`
  SELECTs locally, inspect output, and ask before any remote step.
- **Mark untested work honestly** in any report you write. Do not claim verified without evidence.

---

### ⚠️ Red flags - stop and think

| If you catch yourself… | …stop because |
|---|---|
| Adding a field to `PublicFamily*` interfaces | You may be leaking PII. Confirm it's whitelist-safe. |
| Calling the public family API and assuming it's privacy-safe | It returns **full PII**. Sanitization is frontend-only. |
| "Just" matching people by name to merge/link | Corrupts same-named people. Use `globalKey`. |
| Editing `FamilyTreeChart.tsx` | It's the admin chart with a window-event contract. Don't break the events or inline edit. |
| Hardcoding a person/name patch in merge or chart | The old name-based cross-tree logic was removed on purpose. Don't reintroduce. |
| Reaching for `new Date(year).getFullYear()` for display | Timezone-drifts. Use `displayYear()` / regex year extraction. |
| Running migrate against `--remote` | Forbidden here. Local only, and only if asked. |
| Combined-tree numeric ids in a share link | They're unstable. Use `globalKey`. |
| Setting `globalKey` via admin API | Not supported (validators omit it). It's seed/SQL-managed. |

---

### Files: edit caution map

**Do not edit casually (shared / contract-bearing / privacy-critical):**
- `src/lib/family-privacy.ts` - privacy boundary. Changes here can leak PII.
- `src/lib/family-merge.ts` - identity/merge invariants.
- `src/components/admin/family/FamilyTreeChart.tsx` - admin chart; window-event contract + inline edit.
- `src/hooks/useFamilyChart.ts` - public chart lifecycle; easy to introduce leaks/duplicate inits.
- `src/lib/chart-data.ts` - shared by public + admin charts.
- Backend `src/services/family.ts`, `src/routes/v1/**/family.ts` (hono-workers) - API contract.
- Backend migrations / seeds - schema + `global_key` source of truth.

**Safer extension points:**
- `src/components/family/PersonDetailPanel.tsx`, `PersonSearch.tsx`,
  `FamilyToolbar.tsx` - presentational, public-only.
- `src/styles/family-chart-theme.css` - visual theming (verify light/dark in devtools).
- `src/data/family.ts` - combined-view config.
- This doc (`docs/features/family.md`) and `docs/features/family-d1-verification.sql`.

---

### Commit etiquette for this module

- Scope commits to the Family module + its docs. Don't bundle unrelated changes.
- Frontend and backend are **separate repos** - never mix their changes in one commit.
- Run `npm run build` before committing frontend changes; quote the result.
- If you find a code bug while documenting, **document it first and ask** before patching, unless it
  is a critical, obvious, low-risk fix.

---

# Part 2 - How it works
> **Purpose.** This is the long-term "brain" for the Family module. If you are an AI
> agent (Opus/Codex/etc.) about to touch anything related to `/family`, read this first,
> then Part 1, then Part 3.
> It exists so future sessions continue from accumulated understanding instead of
> re-deriving the module from scratch.
>
> **Honesty note.** Items are marked ✅ verified, ⚠️ partially verified / risky, or
> ❌ not tested. Do not upgrade these markers without doing the work.

---

### 0. Two repos, one module

| Concern | Repo | Path |
|---|---|---|
| Frontend (Astro + React island + family-chart) | `portfolio-astro` | `/Users/hafiz/Developments/portfolio-astro` |
| Backend (Hono + Workers + D1) | `hono-workers` | `/Users/hafiz/Developments/hono-workers` |

This doc lives in the **frontend** repo (`docs/features/family.md`) but describes
**both** sides. Backend file paths below are relative to the `hono-workers` repo.

**API base URLs** (frontend `src/lib/config.ts`):
- Local: `http://localhost:8787/api/v1`
- Production: `https://api.hafizbahtiar.com/api/v1`
- (The `hono-workers.hafizbahtiar98.workers.dev` host is **not** the family API origin - it 404s.)

---

### 1. What the Family module is

A public, read-only family-tree explorer plus a private admin builder.

- **Public** `/family` - a synthetic **combined** tree merging every public family tree
  (currently 5: `azhari-family`, `bahtiar-family`, `basri-family`, `hafiz-family`,
  `hamid-family`), centered on `muhamad-nurhafiz`.
- **Public** `/family/[slug]` - a single public tree by slug.
- **Admin** `/admin/family`, `/admin/family/new`, `/admin/family/edit` - authenticated
  CRUD builder for trees / people / relationships, with an inline "add relative" canvas.

`/family` is intentionally **not linked from the public navbar** (privacy decision).

---

### 2. How `/family` (combined) works - exact sequence

File: `src/pages/family/index.astro` (`prerender = false`, SSR at request time).

1. `getPublicFamilyTrees()` → list of public `FamilyTree` (slug/name/etc.).
2. For each tree, `getPublicFamilyTreeBySlug(slug)` (parallel `Promise.all`) → full `FamilyTreeDetail`.
3. `mergeFamilyTrees(details, COMBINED_FAMILY)` (`src/lib/family-merge.ts`) → one synthetic combined `FamilyTreeDetail`.
4. `sanitizeFamilyDetailForPublic(merged)` (`src/lib/family-privacy.ts`) → `PublicFamilyTreeDetail` DTO. **This is the last step before the island and the privacy boundary.**
5. `<FamilyExplorer client:load detail={detail} ancestryDepth={6} progenyDepth={5} />`.
6. `trees[]` is *also* used to render server-side nav chips linking to each `/family/<slug>`. These chips render in HTML only (name + slug); the full `trees[]` objects are **not** passed into the island.
7. On any thrown error → `loadError = true` → red alert UI. If `details` is empty → "not available yet" empty state.

Merge happens on **full** (unsanitized) details so the merge can use `notes`/`metadata`/etc.
internally; sanitization strips them immediately afterward, so the browser never sees them.

### 3. How `/family/[slug]` works

File: `src/pages/family/[slug]/index.astro` (`prerender = false`).

1. `getPublicFamilyTreeBySlug(slug)` → `FamilyTreeDetail | null`.
2. If found → `sanitizeFamilyDetailForPublic()` → `<FamilyExplorer client:load detail={detail} />` (default depths).
3. If `null` and no error → `Astro.response.status = 404` + "no family tree at this address" UI (✅ verified returns HTTP 404).
4. On thrown error → red alert UI.

### 4. The React island (`FamilyExplorer.tsx`)

`src/components/family/FamilyExplorer.tsx` is the **single** public island per page (✅ verified exactly one `<astro-island>` of `FamilyExplorer`).

State:
- `vertical`: chart orientation.
- `selectedId`: init `detail.tree.defaultMainPersonId ?? detail.people[0]?.id ?? null`.
- `sheetOpen`: mobile bottom-sheet visibility.
- `apiRef`: the chart control API handed up from `FamilyTreeCanvas`.

Behaviors:
- **Deep link** (`resolveDeepLink`): reads `?p=<value>` from `window.location.search`. Resolves by `globalKey` (case-insensitive) first, then numeric `id`. **Fails safe to `null`** (keeps default main) on unknown values. Runs in a `useEffect` after mount.
- **URL sync** (`syncUrl`): on selection, sets `?p=` to `globalKey || String(id)` via `history.replaceState`. **Prefers globalKey** so share links survive synthetic-id churn.
- `selectPerson(id, {center, openSheet})`: updates `selectedId`, syncs URL, optionally `apiRef.setMain()` (center), optionally opens the mobile sheet (storing focus to restore).
- Empty state when `detail.people.length === 0`.

Children: `FamilyToolbar`, `FamilyTreeCanvas` (tree only - the public List view was removed
2026-09-30; keyboard users reach people through `PersonSearch`), and `PersonDetailPanel`
(desktop side panel + mobile bottom sheet).

### 5. The chart (`useFamilyChart.ts` + `FamilyTreeCanvas.tsx`)

`src/hooks/useFamilyChart.ts` owns the **public** chart lifecycle around `family-chart@0.9.0`.

- Dynamically `import("family-chart")`, `createChart(container, data)`, `setCardHtml()` with `imageCircleRect`, avatar field, `[["label"],["birthday"]]` display.
- **Real d3 zoom** via `f3.handlers.manualZoom({ amount, svg, transition_time })` and `f3.handlers.zoomTo(svg, 1)` - **not** fake card-spacing. (✅ both handlers confirmed to exist in the installed package types.)
- Exposed `FamilyChartApi`: `zoomIn` (×1.25), `zoomOut` (×0.8), `fit`, `resetView` (zoomTo 1 + fit), `centerMain` (`main_to_middle`), `setOrientation`. Selecting a card only reports the id via `onSelect`; the `mainId` effect is the single place that re-centers.
- **Reduced motion**: `prefersReducedMotion()` → `transitionTime = 0` (✅ respected).
- **Read-only placeholders**: `setSingleParentEmptyCard(false)` - the library's "ADD" cards never render (public cannot add people). `initialView` is `"fit"` (default) or `"center"` (opens on the main person at 1:1; used by `/salasilah-rasulullah`).
- Init effect deps: `[ancestryDepth, data, initialView, progenyDepth]` (callbacks held in refs so they don't re-init). A separate effect re-centers when `mainId` changes.
- **Cleanup**: sets `destroyed`, nulls refs, `onApiReady(null)`, `container.innerHTML = ""`. No `chart.destroy()` exists in the lib; clearing the container removes the SVG and its listeners.

`FamilyTreeCanvas.tsx` is the thin wrapper: `role="application"` with an aria-label telling
users to use the person search for keyboard access; bridges the chart API up via `apiRefOut`.

### 6. Chart data transform (`chart-data.ts`)

`src/lib/chart-data.ts` `buildChartData(detail)` converts a `FamilyTreeDetail` **or**
`PublicFamilyTreeDetail` into family-chart `Data[]`. Shared by **both** the public hook and the
**admin** `FamilyTreeChart`.

- Person → `{ id, data: {...}, rels: {parents, spouses, children} }`.
- `metadata` is included **only if the object has it** (`"metadata" in person`) - public DTOs
  don't, so it resolves to `null` (no leak).
- `first name`/`last name` use the real fields if present, else derive from `displayName`
  (`splitDisplayName`). Public DTOs have no `firstName`/`lastName`, so they derive - again no leak.
- `birthday`/`death` use `displayYear()` (timezone-safe; see §8).
- Relationships → edges: `parent`/`adoptive_parent` and `child`/`adopted_child` populate
  parents/children; `spouse` populates spouses (both directions). **`sibling` rows are NOT turned
  into chart edges** - family-chart infers siblings from shared parents. (Sibling labels still
  appear in the detail panel relationship list.) All `rels` arrays are de-duplicated via `Set`.

### 7. Privacy model (read carefully)

**The privacy whitelist is enforced on the FRONTEND only**, in
`src/lib/family-privacy.ts::sanitizeFamilyDetailForPublic`. Allowed public payload:

- **Tree**: `slug`, `name`, `description`, `defaultMainPersonId`.
- **Person**: `id`, `displayName`, `globalKey`, `gender`, `birthDate`*, `deathDate`*, `isLiving`, `photoUrl`.
- **Relationship**: `personId`, `relatedPersonId`, `relationshipType`.

\* Date rules (`yearOnly()`, regex-first → timezone-safe):
- Living person `birthDate` → **year-only string** (e.g. `"1994"`).
- Living person `deathDate` → **forced `null`**.
- Deceased person → keeps **full** `birthDate`/`deathDate` (intended).

✅ **Verified against real production data**: rendered `/family` island payload contained exactly
the whitelist fields; 69 living people all year-only birth + null death; 8 deceased kept full dates;
no `notes`, `metadata`, `firstName`, `lastName`, `treeId`, relationship `id`/`isPrimary`/dates,
`createdByUserId`, or timestamps present.

✅ **Backend sanitizes too** (`hono-workers` `src/services/family-public-dto.ts`, allow-list).
Verified in production 2026-10-17: `GET /api/v1/family/:slug` and `/family/person/:id` return only
the person fields above (living birth dates not full) and relationships as `personId` /
`relatedPersonId` / `relationshipType`. Keep the frontend whitelist anyway - two layers, and a
backend regression must not reach the page.

### 8. Year handling (`family-format.ts`)

`src/lib/family-format.ts::displayYear(value)` extracts the leading 4-digit year **textually**
(regex), with no `Date` timezone interpretation. This fixed a real bug where
`new Date("2022").getFullYear()` rendered `2021` for viewers west of UTC. Used by `chart-data.ts`,
`PersonSearch.tsx`, and `PersonDetailPanel.tsx`. The SSR `yearOnly()` in
`family-privacy.ts` is also regex-first for the same reason.

### 9. Merge logic & identity (`family-merge.ts` + `data/family.ts`)

`COMBINED_FAMILY` config (`src/data/family.ts`): `slug: "combined-family"`,
`name: "Big Family (Combined)"`, `mainPersonGlobalKey: "muhamad-nurhafiz"`.

`mergeFamilyTrees(details, config)`:
- **Identity key** (`personKey`): `globalKey` lowercased if present, else
  `tree:${treeId}:person:${id}`. **Never merges by display name.**
- Same person across trees (same `globalKey`) collapses to one node; fields filled
  first-non-null; `isLiving` is OR-ed; gender upgraded from `unknown`.
- Synthetic ids reassigned from `1`, `treeId = 0`. Relationships remapped to synthetic ids and
  de-duplicated by `type:left->right`; dangling refs (person not found) are dropped.
- Main person = match on `config.mainPersonGlobalKey`, else first person.

**Invariant:** a person **without** a `globalKey` stays distinct per tree (never merged), so two
different people who happen to share a display name will not corrupt each other. The price: a
cross-tree person *missing* a `globalKey` appears twice until the key is backfilled in D1.

### 10. Admin builder vs public page

| | Public | Admin |
|---|---|---|
| Island root | `FamilyExplorer.tsx` | `FamilyTreeBuilder.tsx` (new/edit) / `FamilyTreesTable.tsx` (index) |
| Chart | `useFamilyChart.ts` + `FamilyTreeCanvas.tsx` | `FamilyTreeChart.tsx` (legacy) |
| Data | sanitized `PublicFamilyTreeDetail` | full `FamilyTreeDetail` (auth) |
| Controls | props/state (`apiRef`) | **window events** (`family:set-main`, `family:fit`, `family:center-main`, `family:set-orientation`) |
| Editing | none (read-only) | inline add/edit relatives via `chart.editTree()` |

`FamilyTreeChart.tsx` is **admin-only/legacy**. It uses the shared `buildChartData`. The old
`enableCrossTreeNavigation` no-op prop, the unread `window.familyChartApi` global, the event-only
spouse toggle (`family:on-spouses`), and programmatic zoom were removed (2026-10-29) - nothing in
the app ever consumed them. The admin chart was deliberately **not** migrated onto the public hook
to avoid regressing the inline builder.

### 11. Backend shape (hono-workers)

- **Public routes** `src/routes/v1/public/family.ts`: `GET /` (list), `GET /person/:id`,
  `GET /trees-by-global/:key`, `GET /:slug` (detail). In-isolate cache (no KV since 2026-10-09): `family_trees:list` and
  `family_tree_detail:${slug}` (TTL 120s); HTTP `Cache-Control: public, max-age=60,
  stale-while-revalidate=600`. Bypass with `?noCache=1` or `Cache-Control: no-cache`. Malformed
  cache entries are purged, never 500.
- **Owner routes** `src/routes/v1/owner/family.ts`: all behind `jwtAuth + requireAdmin()`. CRUD for
  trees/people/relationships.
- **Service** `src/services/family.ts`: `FamilyService` implements both `PublicFamilyService` and
  `AdminFamilyService`. Public reads gate on `is_public = 1`, then go through `family-public-dto.ts` (allow-list, see §7).
- **Validators** `src/validators/family.ts`: Zod `.strict()`. **`globalKey` is NOT a field** → it
  cannot be set/changed through the admin API or builder UI.
- **Schema** `src/database/migrations/006_family_chart.sql`: `family_trees`, `family_people`,
  `family_relationships`. Migration `007` recreates the `global_key` index with `COLLATE NOCASE`.
- **Seeds** `src/database/seeds/004_setup_family.sql`, `005_setup_basri.sql`, `006_setup_hamid.sql`
  - this is where `global_key` values are assigned.

**Consequence (important):** because `globalKey` is **seed/SQL-managed only**, cross-tree identity
and `?p=` deep-link stability depend on data that the admin UI cannot edit. Fixing/adding a
`globalKey` is a **D1 remediation task**, not an app feature - and must be verified (see
`docs/features/family-d1-verification.sql`) before any remote run.

### 12. Data model quick reference

- **Relationship types**: `parent`, `child`, `spouse`, `sibling`, `adoptive_parent`, `adopted_child`.
- **Gender**: `male`, `female`, `other`, `unknown` (chart maps to `M`/`F`, default `M`).
- Constraints: `UNIQUE(tree_id, person_id, related_person_id, relationship_type)`,
  `CHECK(person_id <> related_person_id)`, cascade deletes from tree → people → relationships.
- Synthetic combined-tree ids are **unstable** across data ordering → share links prefer `globalKey`.

### 13. What has / hasn't been tested (honesty ledger)

| Area | Status |
|---|---|
| `/family`, `/family/[slug]`, bad-slug 404, `?p=` SSR render | ✅ verified via dev server + curl against prod API |
| Public island payload privacy (whitelist, living year-only, deceased full) | ✅ verified against real prod data |
| Backend public API exposes full PII | ✅ verified (direct curl) - this is a gap, not a pass |
| `npm run build` | ✅ passes (exit 0) |
| family-chart zoom/method API names exist | ✅ verified in installed types |
| Deep-link interactive centering (visual) | ⚠️ code-reviewed + SSR 200; not visually confirmed |
| Admin builder click-through (card select, inline add, fit/center/orientation) | ❌ not tested (requires auth) |
| Light/dark chart theme in devtools | ❌ not visually verified |
| Accessibility (VoiceOver/Lighthouse/contrast) | ❌ not audited |
| Remote D1 `globalKey`/parent-bridge remediation | ❌ not run, not verified complete |

---

# Part 3 - Architecture
> Technical architecture, end-to-end data flow, module boundaries, and a file-by-file map.
> Companion to Part 2 (context) and Part 1 (rules). Paths without a repo prefix are in
> `portfolio-astro`; backend paths are in `hono-workers`.

---

### 1. Stack & boundaries

- **Frontend:** Astro 6 (`output: "server"`, `@astrojs/cloudflare`) + React 19 islands +
  Tailwind v4. Public family pages are `prerender = false` (fetch at request time).
- **Backend:** Hono on Cloudflare Workers + D1 (SQLite). Web APIs only.
- **Library:** `family-chart@0.9.0` (d3-based tree layout/rendering).
- **Trust boundary:** the browser. Everything server-side may hold full data; only the sanitized
  `PublicFamilyTreeDetail` may cross into a React island.

---

### 2. End-to-end data flow

```
D1 (family_trees / family_people / family_relationships)
  │   SELECT (is_public = 1 gate for public reads)
  ▼
hono-workers FamilyService  ── full rows, NO field filtering ──┐
  │                                                            │  ⚠ public API
  ▼                                                            │  exposes full PII
Public API  GET /api/v1/family[, /:slug, /person/:id, ...]     │  (see Part 2 §7)
  │   (memory cache 120s; HTTP 60s + swr 600s)                 │
  ▼
Astro SSR frontmatter (prerender=false)
  src/lib/family.ts publicGet()  ── plain fetch, no cache-buster, no no-store ──
  │
  ├─ /family:  getPublicFamilyTrees() → N× getPublicFamilyTreeBySlug()
  │            → mergeFamilyTrees(details, COMBINED_FAMILY)   [full data]
  │
  ▼
sanitizeFamilyDetailForPublic()   ◀── PRIVACY BOUNDARY (frontend-only)
  │   → PublicFamilyTreeDetail (whitelist; living birth year-only; living death null)
  ▼
<FamilyExplorer client:load detail={...} />   [Astro serializes DTO into <astro-island props>]
  │
  ▼ (in browser)
buildChartData(detail)  → family-chart Data[]
  │
  ▼
useFamilyChart()  → createChart() + real d3 zoom (manualZoom/zoomTo)
  │
  ▼
family-chart SVG render  ←→  selection / search / deep link / zoom / fit / list fallback
  │
  ▼
PersonDetailPanel (desktop side panel + mobile bottom sheet)
```

**Why this shape:**
- SSR-in-frontmatter replaced an old **browser-side fetch waterfall** (the previous combined page
  did N+1 cross-tree fetches in the browser). One server-side fetch+merge is faster, avoids the
  waterfall, and - crucially - lets us sanitize **before** serialization.
- The sanitizer exists because the **backend returns full rows** (privacy is enforced here, on the
  way into the island). See Part 2 §7 for the gap this leaves at the raw-API layer.

---

### 3. Interaction model (frontend internals)

- **Selection:** `FamilyExplorer.selectPerson(id, {center, openSheet})` drives `selectedId`
  (single source of truth), URL `?p=`, optional chart centering, optional mobile sheet.
- **Deep link:** `resolveDeepLink()` reads `?p=` → globalKey (case-insensitive) then numeric id →
  fails safe to `null`.
- **URL sync:** `syncUrl()` writes `?p = globalKey || id` via `replaceState` (prefers globalKey).
- **Chart control API** (`FamilyChartApi`, from `useFamilyChart`): `zoomIn`, `zoomOut`,
  `fit`, `resetView`, `centerMain`, `setOrientation` - handed to the toolbar via `apiRef`.
  Selection only reports the id; the `mainId` effect re-centers.
- **Tree only:** the public List view was removed (2026-09-30). Keyboard access to people is via
  `PersonSearch` in the toolbar, which opens the same details panel.
- **Reduced motion:** transition time forced to 0.

### 4. Admin vs public (module boundary)

- **Public** is read-only, props/state-driven, sanitized. Root `FamilyExplorer.tsx`, chart via
  `useFamilyChart`/`FamilyTreeCanvas`.
- **Admin** is authenticated CRUD. Root `FamilyTreeBuilder.tsx` (new/edit) / `FamilyTreesTable.tsx` (index), chart via the
  **legacy** `FamilyTreeChart.tsx`, controlled by **window events** and supporting inline add/edit
  through `chart.editTree()`.
- **Shared** code: `chart-data.ts` (transform), `FamilyTreeChart.tsx` (admin chart), family types.
  Touching shared code requires an admin smoke test.

---

### 5. File map (frontend - `portfolio-astro`)

| Path | Role | Notes |
|---|---|---|
| `src/pages/family/index.astro` | public-only | Combined `/family`. SSR fetch → merge → sanitize → island. |
| `src/pages/family/[slug]/index.astro` | public-only | Single tree. SSR fetch → sanitize → island; 404 handling. |
| `src/components/family/FamilyExplorer.tsx` | public-only | Island root: state, deep link, URL sync, selection. |
| `src/components/family/FamilyTreeCanvas.tsx` | public-only | Wraps `useFamilyChart`; `role="application"`. |
| `src/components/family/FamilyToolbar.tsx` | public-only | Search + view toggle + zoom/fit/reset/center/orientation (aria-labeled). |
| `src/components/family/PersonDetailPanel.tsx` | public-only | Desktop panel + mobile bottom sheet (dialog, Esc, focus mgmt). |
| `src/components/family/PersonSearch.tsx` | public-only | ARIA combobox, keyboard nav. |
| `src/components/admin/family/FamilyTreeChart.tsx` | admin-only ⚠ | Legacy chart; window events `family:set-main` / `family:fit` / `family:center-main` / `family:set-orientation`; inline edit. |
| `src/hooks/useFamilyChart.ts` | public-only ⚠ | Public chart lifecycle + d3 zoom; leak/duplicate-init risk. |
| `src/lib/chart-data.ts` | **shared** ⚠ | `buildChartData` used by public + admin. |
| `src/lib/family.ts` | shared service | `FamilyService` (public `publicGet` + admin Bearer methods) + helpers. |
| `src/lib/family-merge.ts` | public-only ⚠ | `mergeFamilyTrees`; identity invariants. |
| `src/lib/family-privacy.ts` | public-only ⚠ | `sanitizeFamilyDetailForPublic`; **privacy boundary**. |
| `src/lib/family-format.ts` | shared | `displayYear` (timezone-safe year). |
| `src/data/family.ts` | config | `COMBINED_FAMILY` (slug/name/desc/mainPersonGlobalKey). |
| `src/styles/family-chart-theme.css` | styling | Light/dark `.f3` theme; imported by `src/styles/index.css`. |
| `src/components/admin/family/FamilyTreeBuilder.tsx` | admin-only | Builder (tree config, inspector, inline add). |
| `src/components/admin/family/FamilyTreesTable.tsx` | admin-only | Trees table UI. |
| `src/pages/admin/family/{index,new,edit}.astro` | admin-only | Admin routes. |
| `docs/features/family.md` | docs-only | This doc. |

### 6. File map (backend - `hono-workers`)

| Path | Role | Notes |
|---|---|---|
| `src/routes/v1/public/family.ts` | public API ⚠ | `/`, `/:slug`, `/person/:id`, `/trees-by-global/:key`; in-isolate cache; no field filtering. |
| `src/routes/v1/owner/family.ts` | admin API | `jwtAuth + requireAdmin`; CRUD. |
| `src/services/family.ts` | service | `FamilyService` (public + admin); public reads gate on `is_public=1`, then `family-public-dto.ts` (allow-list). |
| `src/types/family.ts` | types | `FamilyTree`/`FamilyPerson`/`FamilyRelationship`/`FamilyTreeDetail` + Create/Update. |
| `src/validators/family.ts` | validators | Zod `.strict()`; **no `globalKey` field** (not admin-settable). |
| `src/database/migrations/006_family_chart.sql` | schema | Tables + indexes. |
| `src/database/migrations/007_performance_indexes.sql` | schema | `global_key` index recreated `COLLATE NOCASE`. |
| `src/database/seeds/{004_setup_family,005_setup_basri,006_setup_hamid}.sql` | seed | Source of truth for `global_key`. |
| `scripts/migrate.js` | tooling | Migration runner (`schema_migrations`, idempotent ADD COLUMN). |

### 7. D1 schema (essentials)

```
family_trees(id PK, slug UNIQUE, name, description, is_public, created_by_user_id,
             default_main_person_id, created_at, updated_at)
family_people(id PK, tree_id FK→trees(CASCADE), first_name, last_name, display_name,
              global_key, gender CHECK(male|female|other|unknown), birth_date, death_date,
              is_living, photo_url, notes, metadata(TEXT json), created_at, updated_at)
family_relationships(id PK, tree_id FK, person_id FK, related_person_id FK,
              relationship_type CHECK(parent|child|spouse|sibling|adoptive_parent|adopted_child),
              is_primary, start_date, end_date, notes, created_at, updated_at,
              CHECK(person_id<>related_person_id),
              UNIQUE(tree_id, person_id, related_person_id, relationship_type))
```

Indexes on slug, created_by, default_main_person, people.tree_id, people.display_name,
people.global_key (NOCASE after 007), relationships.tree_id/person/related/type.

### 8. Caching

- **In-isolate memory** (backend, no KV since 2026-10-09): `family_trees:list`, `family_tree_detail:${slug}`,
  TTL 120s, max 200 keys per isolate. Bypass via `?noCache=1` or `Cache-Control: no-cache`.
- **HTTP** (backend): `Cache-Control: public, max-age=60, stale-while-revalidate=600` on public GETs.
- **Frontend** intentionally uses a plain `fetch` for public reads (no cache-buster, no `no-store`)
  so the backend memory/HTTP cache stays effective. Admin calls still use the authenticated `ApiClient`.
