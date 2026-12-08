# Tarikh Hijri - `/tarikh-hijri`

Masihi <-> Hijri date converter.

## Files
`src/pages/tarikh-hijri.astro`; `toHijri` / `toMasihi` in `src/lib/hari-kebesaran.ts`; `DatePicker`.

## Data / behaviour
- JAKIM takwim for the current year (reverse lookup; JAKIM's month length wins), otherwise the Umm al-Qura
  estimate flagged "Anggaran ±1 hari".
- GET `?masihi=` / `?hijri=YYYY-MM-DD`; the Hijri form's `hy`/`hm`/`hd` redirect to `?hijri=`.
- Years: Masihi 1900-2100, Hijri 1318-1524.

## Check
`bun scripts/check-tarikh-hijri.ts` (offline)
