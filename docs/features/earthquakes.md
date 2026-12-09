# Gempa Bumi - `/earthquakes`

The latest 50 earthquakes reported by MET, on a map and a list.

## Files
`src/pages/earthquakes.astro`, `src/lib/earthquakes.ts`, `PointsMap` (`focusZoom={5}`).

## Data
MET via data.gov.my, `visible` rows only -> stored. Fresh 10 min / stale 6 h.

## Behaviour / rules
- Peta / Senarai tabs like `/air-quality` (`bindViewTabs`); magnitude bands Kecil / Sederhana / Kuat / Sangat kuat / Major.
- Times are Malaysian wall-clock stored as UTC: format with `timeZone: "UTC"`.
- data.gov.my `weather/*` URLs need the trailing slash.
