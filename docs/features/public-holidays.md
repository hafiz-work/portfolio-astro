# Cuti Umum - `/public-holidays`

Federal + state public holidays for one state, and days to the next one.

## Files
`src/pages/public-holidays.astro`, `src/lib/public-holidays.ts` (`nextHoliday`), `src/data/public-holidays.ts` (2026 + 2027; copies +
sha256 in `docs/sources/kabinet/`). States: `NEGERI` from `src/data/school-calendar.ts`.

## Data
Hand-typed from BKPP JPM's PDFs (kabinet.gov.my/hari-kelepasan-am, the p4-6 "Persekutuan dan Negeri" table).
Static, no fallback. `*` "Tertakluk kepada perubahan" -> `tentative`, labelled on the page.

## Behaviour
- `?state=` validated against `STATES`, `?year=` a published year; default WP Kuala Lumpur + the current year;
  remembered picker. `nextHoliday` uses the Malaysian date, across the year boundary.
- No cuti ganti and no weekend pattern shown (the PDFs list neither).

## Rules
- Add next year when BKPP publishes it (around August) - never from blogs, news or calendar sites.
- pypdf text drops some √ ticks in these tables: read the rendered page, not the extracted text.

## Check
`bun scripts/check-public-holidays.ts`

## Next
- "Tambah ke kalendar" (`.ics`): prerendered static files like the Kecemasan vCards (`getStaticPaths`,
  `/public-holidays/<negeri>-<tahun>.ics`), no Worker request per download; tentative (`*`) days labelled in the event
  title. Small. Same for Takwim Sekolah.
