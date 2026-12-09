# Masjid & Surau - `/prayer-times/mosques`

JAKIM's official mosque/surau list by district, plus "Terdekat dengan saya" on a map.

## Files
- `src/pages/prayer-times/mosques.astro`, `src/lib/mosques.ts`, `src/components/mosques/NearestMosque.tsx`
  (`client:only`).
- Generated (never edit by hand): `src/data/mosque-districts.ts` <- `python3 scripts/mosques/districts.py`;
  `public/data/mosques/osm.json` <- `bun scripts/mosques/osm.ts` (one Overpass query for Malaysia; mirrors skipped
  when their copy is >30 days old).

## Data
- JAKIM SISMIM list page, 10 a page (HTML parsed; a page must hold exactly the rows its total implies, else
  rejected) -> Rewsyaydee/malaysia-masjid-dataset snapshot (CC BY 4.0, 3 Apr 2026; "all types" only) -> stored.
  Fresh 1 day / stale 30 days.
- Terdekat: the static OSM extract (ODbL, attributed on the page).

## Behaviour
- Params: `?district=` SISMIM district code, `?kind=` SISMIM type, `?page=`; default `1403` KL Zon 3. Last
  district in localStorage `mosques-district` (a bare URL opens it).
- Name + address only; links to a Google Maps search + the SISMIM detail page. No map for the list (no reliable
  coordinates - see `OPEN-API.md` §3; betaqwa's are centroids).
- Terdekat: one location reading, nearest 30 within 15 km on `PointsMap` (`me` = the reading already taken),
  distance computed on the device - not matched to SISMIM. Directions via `directionsUrl`.

## Rules
- No phone / fax (PDPA).
- Local `astro dev` (workerd) can't reach SISMIM (TLS "internal error", GlobalSign Root E46) and shows the snapshot.

## Check
`bun scripts/check-mosques.ts`
