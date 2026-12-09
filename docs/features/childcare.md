# Taska Berdaftar - `/childcare`

Check whether a taska is registered with JKM: list by state/district plus name search.

## Files
`src/pages/childcare.astro`, `src/lib/childcare.ts`.

## Data
JKM's public register `jkm.gov.my/main/taska` (HTML, 10 a page; a page must hold exactly the rows its "Paparan a -
b daripada N" total implies, "Tiada rekod dijumpai" = 0, else rejected) -> stored. Fresh 1 day / stale 30 days.
Only the page asked for is fetched - no crawl, no public copy of the register (no open licence, like SISMIM).

## Behaviour
- Params: `?state=` JKM state code 1-16, `?district=` validated against the districts JKM lists for that state (read
  from its own page, cached), `?name=` max 60 chars, `?page=`. Default WP Kuala Lumpur; "Semua negeri" only with a name.
- Each taska: name, registration number, validity ("Tempoh tamat" badge past the end date - JKM still lists some),
  category, address, "Arah" (JKM's GPS when inside Malaysia, else an address search, via `directionsUrl`).
- Says "senarai JKM sahaja" (KEMAS / Perpaduan taska are other agencies); Talian Kasih 15999 for unregistered taska.

## Rules
- Never show phone / fax / email (PDPA - many operators are individuals).

## Check
`bun scripts/check-childcare.ts`

## Next
- **Taska terdekat** on a `PointsMap`: needs the whole register (3,658 taska, ~88% with GPS). Either a polite
  monthly crawler (`scripts/childcare/jkm.ts`, 366 pages at 1 request / 2 s) kept **server-side** (an endpoint returning
  the nearest 20 for a rounded location - never a public file), or a data request to **KPWKM** ("Senarai TASKA
  Berdaftar (JKM) dengan koordinat", `OPEN-API.md` §7) whose licensed file would replace the crawl.
- Don't build: rumah pengasuh (no JKM list, and a public map of individuals' homes is a safety problem); tadika (no
  national list - revisit only if KPM publishes one).
