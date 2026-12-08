# Kiraan Detik - `/kiraan-detik`

Days to Ramadan, Aidilfitri, Aidiladha and other Islamic days.

## Files
`src/pages/kiraan-detik.astro`, `src/lib/hari-kebesaran.ts`.

## Data
JAKIM takwim (the Hijri date on every e-solat `period=year` row, current year only) -> stored -> the Umm al-Qura
calendar from `Intl`, flagged "Anggaran ±1 hari" (vs JAKIM 2026: same Aidiladha, 1 day early for Ramadan/Syawal).
JAKIM publishes next year's takwim late in the year.

## Check
`bun scripts/check-hari-kebesaran.ts` (offline)
