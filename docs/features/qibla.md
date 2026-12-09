# Kompas Kiblat - `/qibla`

Qibla direction and distance from the phone's location, with a compass dial and the great-circle line on a map.

## Files
`src/pages/qibla.astro` (prerendered), `src/lib/qibla.ts` (`qiblaPath`), `src/components/qibla/QiblaMap.tsx`.

## Behaviour
- GPS -> great-circle bearing + distance to the Kaabah. Nothing leaves the device.
- The dial turns with the compass: `webkitCompassHeading` on iOS after `requestPermission` from the tap; absolute
  `alpha` elsewhere (relative `alpha` is ignored - it is not north-referenced). No compass -> static dial, north up.
- Below the dial `QiblaMap` draws the line on `PointsMap` once the page script dispatches `qibla:location`.

## Check
`bun scripts/check-qibla.ts` (against JAKIM zone bearings)
