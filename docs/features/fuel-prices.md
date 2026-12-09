# Harga Minyak - `/fuel-prices`

Weekly fuel prices: this week + 12 weeks, chart and table.

## Files
`src/pages/fuel-prices.astro`, `src/lib/fuel-prices.ts`, `ui/LineChart.astro` (`priceAxis` / `linePath`).

## Data
data.gov.my dataset `fuelprice`: API -> CSV (static storage) -> stored.

## Behaviour / rules
- Line chart of the 13 weeks (RON95, RON97 dashed, Diesel Semenanjung) as server-rendered SVG; the table stays as
  the data view.
- Card notes use data.gov.my's own column descriptions only (BUDI / SKDS diesel columns have none, so only the
  scheme name shows).

## Check
`bun scripts/check-fuel-prices.ts`

## Next
- Kos isi tangki (fill-up cost by tank size).
