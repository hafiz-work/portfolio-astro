# Kiraan Detik - `/countdown`

Days to Ramadan, Aidilfitri, Aidiladha and other Islamic days.

## Files
`src/pages/countdown.astro`, `src/lib/islamic-holidays.ts`.

## Data
JAKIM takwim (the Hijri date on every e-solat `period=year` row, current year only) -> stored -> the Umm al-Qura
calendar from `Intl`, flagged "Anggaran ±1 hari" (vs JAKIM 2026: same Aidiladha, 1 day early for Ramadan/Syawal).
JAKIM publishes next year's takwim late in the year.

## Check
`bun scripts/check-islamic-holidays.ts` (offline)
