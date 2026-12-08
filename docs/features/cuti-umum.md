# Cuti Umum - `/cuti-umum`

Federal + state public holidays for one state, and days to the next one.

## Files
`src/pages/cuti-umum.astro`, `src/lib/cuti-umum.ts` (`nextCuti`), `src/data/cuti-umum.ts` (2026 + 2027; copies +
sha256 in `docs/sources/kabinet/`). States: `NEGERI` from `src/data/takwim-sekolah.ts`.

## Data
Hand-typed from BKPP JPM's PDFs (kabinet.gov.my/hari-kelepasan-am, the p4-6 "Persekutuan dan Negeri" table).
Static, no fallback. `*` "Tertakluk kepada perubahan" -> `tentative`, labelled on the page.

## Behaviour
- `?negeri=` validated against `NEGERI`, `?tahun=` a published year; default WP Kuala Lumpur + the current year;
  remembered picker. `nextCuti` uses the Malaysian date, across the year boundary.
- No cuti ganti and no weekend pattern shown (the PDFs list neither).

## Rules
- Add next year when BKPP publishes it (around August) - never from blogs, news or calendar sites.
- pypdf text drops some √ ticks in these tables: read the rendered page, not the extracted text.

## Check
`bun scripts/check-cuti-umum.ts`

## Next
- "Tambah ke kalendar" (`.ics`): prerendered static files like the Kecemasan vCards (`getStaticPaths`,
  `/cuti-umum/<negeri>-<tahun>.ics`), no Worker request per download; tentative (`*`) days labelled in the event
  title. Small. Same for Takwim Sekolah.
