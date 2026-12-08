# Kualiti Udara (IPU) - `/ipu`, widget `/ipu/embed`

Every JAS APIMS station's current air pollutant index, on a map and a list, with weather per station.

## Files
- `src/pages/ipu.astro`, `src/pages/ipu/embed.astro`, `src/lib/ipu.ts` (`getTrend`), `src/lib/cuaca.ts`
  (`getTodayAll`, `cuacaAt`, `getNowAt`), `src/components/ipu/IpuMap.tsx` (`PointsMap` + `renderDetail`).

## Data
- JAS APIMS, every station in one request -> stored (6 h only - no second real-time source).
- 24 h trend: APIMS `publicportalapims/datatrendchart?datetime=` (one request for every station; mobile stations
  have none).
- Weather: MET forecast for the current part of the day (pagi before 12, petang to 19, malam after; before 6 am
  still pagi - MET has no rows for yesterday) at the nearest MET location with coordinates within 50 km (one
  data.gov.my request for all 440 locations, fresh 3 h). "Anggaran sekarang": Open-Meteo `current`, one request
  for every station, keyed by station id, fresh 30 min - labelled a global-model estimate.

## Behaviour
- Grouped by state, coloured by IPU band. Tabs Peta (default) / Senarai (`#senarai` opens the list).
- "Stesen terdekat saya": nearest station computed in the browser (haversine over the stations on the page - no
  third-party request), focused on both views.
- Station panel: reading, 24 h sparkline, today's MET pagi/petang/malam (current part marked) + min/max, link to
  `/ramalan-cuaca?lokasi=`, the Open-Meteo estimate.
- Rain/thunderstorm stations get the `.rain` / `.rain-storm` animation (`index.css`) on the card and marker
  (`PointsMap` point `effect`, popup `extra`) - it is a forecast, never shown as a rain reading.
- `?stesen=` (validated server-side) / last station in localStorage `ipu-stesen` opens its panel. List cards are
  buttons that open the station on the map. The band legend is `aria-pressed` filters (map via the `ipu:filter`
  window event, list via `hidden`; nearest-station skips hidden ones).
- Widget (`?stesen=<id>&tema=`): one station's reading, unknown `stesen` falls back to the first KL station,
  reloads every 30 min, in `EMBEDDABLE`. Generator with a station Combobox at `/ipu#pasang`.

## Rules
- APIMS `DATETIME` is Malaysian wall-clock stored as UTC: format with `timeZone: "UTC"`.

## Check
`bun scripts/check-cuaca-ipu.ts`, `bun scripts/check-ipu-trend.ts`

## Next
- Active MET warnings on IPU (also on Ramalan Cuaca).
