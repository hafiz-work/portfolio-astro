# Inflasi (IHP) - `/inflation`

DOSM's monthly CPI inflation: headline, the 13 divisions and a 12-month trend.

## Files
`src/pages/inflation.astro`, `src/lib/inflation.ts`, `ui/LineChart.astro`.

## Data
data.gov.my `cpi_headline_inflation`, one request (14 rows x 12 months, `sort=-date`) -> stored. Fresh 12 h /
stale 45 days (no other provider has the division breakdown). Any malformed row, or a newest month missing a
division, is rejected (never cached).

## Behaviour / rules
- The reference month shown big ("Data bagi Ogos 2026" - DOSM releases with a lag), headline yoy + mom.
- Division names are copied from data.gov.my's ms-MY catalogue page - never invent them.

## Check
`bun scripts/check-inflation.ts`
