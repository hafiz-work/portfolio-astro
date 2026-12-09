# Amaran Cuaca - `/weather-warnings`

Active MET Malaysia weather warnings.

## Files
`src/pages/weather-warnings.astro`, `src/lib/weather-warnings.ts`.

## Data
data.gov.my `weather/warning` -> stored. Fresh 15 min / stale 3 h.

## Behaviour / rules
- Times are Malaysian wall-clock (`+08:00`).
- "Tiada Nasihat" rows (no `valid_to`) are dropped; expiry is filtered on every render, so the stored copy never
  shows an ended warning.
- data.gov.my `weather/*` URLs need the trailing slash (otherwise 301).

## Check
`bun scripts/check-weather-warnings.ts`
