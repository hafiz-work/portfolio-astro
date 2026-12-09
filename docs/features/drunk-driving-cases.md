# Pemandu Mabuk - `/drunk-driving-cases`, admin `/admin/crime/cases`

Court-convicted drunk drivers, from the API's crime cases (`GET /crime/cases?category=drunk_driving`). A gated Showcase app.

## Files
`src/pages/drunk-driving-cases.astro`, `src/lib/crime-cases.ts` (service, `CATEGORIES` mirror, `isSafeSourceUrl`, `addMonths`),
`src/lib/crime-case-draft.ts`, `src/lib/mykad.ts`, admin `src/pages/admin/crime/cases/` (`CasesTable`, `CaseEditor`, `EvidencePhotos`).

## Behaviour
- Owner switch `crime_drunk_drivers` (`/admin/showcase-modules`, System group): off = the API 404s, the page
  rewrites to /404 and the showcase card stays hidden (`gate` in `APPS`; a HEAD probe unhides it).
- Public sees name, IC mask, conviction date, law + section, non-court sources only; `noindex`.
- Admin form previews date of birth (from the IC) and age with `mykad.ts`; `lastCheckedOn` uses `todayMY()`.

## Rules
- Victims, dates of birth and ages are owner-only. Evidence photos are private: `<img>` straight from the owner API
  route (cookie, same site).
- Not in `sw.js` `PAGES` on purpose (a switched-off page must not be served from cache).
- `mykad.ts`, `isSafeSourceUrl` and `addMonths` mirror the API's - change both together.

## Check
`bun scripts/check-crime-mirrors.ts`, `bun scripts/check-crime-case-draft.ts` (both need the `hono-workers` repo next to this one)
