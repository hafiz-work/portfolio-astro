# Takwim Persekolahan - `/school-calendar`

KPM school calendar per state: Kumpulan A or B, terms and holidays, festive extra days, days to the next break.

## Files
`src/pages/school-calendar.astro`, `src/lib/school-calendar.ts` (`nextBreak`), `src/data/school-calendar.ts`
(`STATES`; 2026 + 2027 - 2027 is a scanned PDF; copies + sha256 in `docs/sources/kpm/`).

## Data
Hand-typed from KPM's Kalendar Akademik PDFs. Static, no fallback.

## Behaviour
- `?state=` validated against `STATES`, `?year=` a published year; default WP Kuala Lumpur + the current year;
  remembered picker.
- Kumpulan A (Kedah, Kelantan, Terengganu) vs B shown big; session blocks (penggal / cuti); festive holidays with
  KPM's extra days per group (some per state: `only` / `except`).
- `nextBreak` uses the Malaysian date; a festival counts as a break only when it has a KPM extra day.

## Rules
- Add next year when KPM publishes it (late in the previous year) - never from blogs or news.

## Check
`bun scripts/check-school-calendar.ts`

## Next
- "Tambah ke kalendar" (`.ics`), like Cuti Umum.
