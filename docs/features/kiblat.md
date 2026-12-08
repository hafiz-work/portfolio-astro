# Kompas Kiblat - `/kiblat`

Qibla direction and distance from the phone's location, with a compass dial and the great-circle line on a map.

## Files
`src/pages/kiblat.astro` (prerendered), `src/lib/kiblat.ts` (`qiblaPath`), `src/components/kiblat/KiblatMap.tsx`.

## Behaviour
- GPS -> great-circle bearing + distance to the Kaabah. Nothing leaves the device.
- The dial turns with the compass: `webkitCompassHeading` on iOS after `requestPermission` from the tap; absolute
  `alpha` elsewhere (relative `alpha` is ignored - it is not north-referenced). No compass -> static dial, north up.
- Below the dial `KiblatMap` draws the line on `PointsMap` once the page script dispatches `kiblat:lokasi`.

## Check
`bun scripts/check-kiblat.ts` (against JAKIM zone bearings)
