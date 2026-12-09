# Harga Emas - `/gold-price`

Kijang Emas buy-back / sell prices (1, ½, ¼ oz), change from the previous price day, per gram, 30-day trend.

## Files
`src/pages/gold-price.astro`, `src/lib/gold-price.ts`, `ui/LineChart.astro` (thousands of RM).

## Data
BNM open API `kijang-emas` (same Accept header as Kadar Tukaran), this month + last month by `/year/Y/month/M` (a
new month's empty list is fine) -> stored. Fresh 1 h / stale 7 days; no other official source. Any malformed row
rejects the answer.

## Rules
- Per gram = coin price / 31.1034768 - **not** market gold, and not PPZ's gold price: never use it for zakat nisab.

## Check
`bun scripts/check-gold-price.ts`
