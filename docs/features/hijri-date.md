# Tarikh Hijri - `/hijri-date`

Masihi <-> Hijri date converter.

## Files
`src/pages/hijri-date.astro`; `toHijri` / `toGregorian` in `src/lib/islamic-holidays.ts`; `DatePicker`.

## Data / behaviour
- JAKIM takwim for the current year (reverse lookup; JAKIM's month length wins), otherwise the Umm al-Qura
  estimate flagged "Anggaran ±1 hari".
- GET `?gregorian=` / `?hijri=YYYY-MM-DD`; the Hijri form's `hy`/`hm`/`hd` redirect to `?hijri=`.
- Years: Masihi 1900-2100, Hijri 1318-1524.

## Check
`bun scripts/check-hijri-date.ts` (offline)
