# Pengangkutan Awam - `/pengangkutan-awam`

Live bus positions for 14 operators and the Rapid KL rail network (LRT/MRT/Monorel/BRT) on one 2D/3D map:
nearest station, journey planner, station and bus-stop cards, follow a train or a bus.

## Files
- Page: `src/pages/pengangkutan-awam.astro` (prerendered shell) + `src/components/pengangkutan-awam/PengangkutanAwamMap.tsx`
  (island: `MapFrame`, `RailView`, bus view, `StationDetail`, `BusStopDetail`, `StationPicker`, `JourneySteps`).
- Feed proxy: `src/pages/pengangkutan-awam/[feed].json.ts`; feeds in `FEEDS` (`src/lib/pengangkutan-awam.ts`,
  mirrored in `scripts/pengangkutan-awam/feeds.py`); protobuf reader `src/lib/gtfs-rt.ts` (hand-written, no dependency).
- Map: `Rail3D.tsx` (the only React file of the map; lazy, three.js in its own chunk) + plain-TS engine in
  `rail3d/` (`engine.ts`, `build.ts`, `cars.ts`, `labels.ts`, `network.ts`, `stroke.ts`, `trains.ts`, `geo.ts`).
- Rail logic: `rail-route.ts` (planner, times, nearest stations); bus logic: `bus-path.ts`; card styles:
  `map-sheet.ts` (`CARD`, `SHEET_CARD`).
- Generated data (never edit by hand):
  - `src/data/pengangkutan-awam-routes.ts` <- `python3 scripts/pengangkutan-awam/routes.py` (GTFS static).
  - `public/data/pengangkutan-awam/<feed>/<routeId>.json` (route shapes) + `<route>.stops.json` (stops + weekday
    timetable) and `rel.json` (rail network) <- `python3 scripts/pengangkutan-awam/shapes.py` (`--rail` = rel.json
    only; `--bus` = bus files only, clears each feed's folder, never `rel*.json`).
  - `rel3d.json` <- `python3 scripts/pengangkutan-awam/shapes3d.py`. Station-name cleaning shared in
    `station_names.py`, so rel.json and rel3d.json always agree.

## Data
- data.gov.my GTFS Realtime vehicle positions, cached 20 s / stale 2 min; positions outside Malaysia dropped
  (KTMB sends ~(0,0)). Route names from GTFS static (Kota Bharu's zip had no usable routes before Dec 2026 ->
  "Laluan tidak diketahui").
- Rapid KL rail has **no realtime feed** (data.gov.my `prasarana?category=rapid-rail-kl` is 404, checked
  7 Dec 2026): train positions are derived from the GTFS timetable (`trains.ts`; Prasarana publishes headways,
  not trips). The pseudo-feed `rel` in the operator list shows that network.
- `rel.json`: 8 lines with official colours, 187 stations, headway, first/last train per direction (`times` +
  `services` from `rail_times`; frequency `end_time` exclusive), run times (`run`, `every` from `rail_runs`).
- `shapes.py` cleans Prasarana's stop data: Kajang Line stops say route `MRT` -> `KGL`, sponsor suffixes
  ("- UOB", "- PETWORLD") dropped, `USJ7` -> `USJ 7`, acronyms kept upper case; since Dec 2026 the feed drops the
  mode prefix and sends Shah Alam as `#FF00FF` - `line_name` puts "LRT"/"MRT"/"BRT" back from `category`,
  `LINE_COLOR` keeps SA `#00A9E0`, "Kinrara BK5" -> "Kinrara". Interchanges match by name.
- Tiles: OpenFreeMap `positron`/`dark` (live, `tiles.openfreemap.org`), AWS Terrain Tiles (terrarium,
  `s3.amazonaws.com`) - both in CSP `connect-src`. OSM (ODbL, rail heights) + OpenFreeMap credited in the page
  Disclaimer and `/penafian`.

## Behaviour
- **Polling:** every 30 s, paused while hidden. `?feed=` picks the operator (last one in localStorage);
  `?stesen=` (rail) / `?laluan=` (bus route) deep links; `?pandangan=3d`.
- **Layout (`MapFrame`):** the map fills a screen-high box under the navbar, outside the text column. Selectors
  float in a top bar (height in CSS var `--map-bar`). `cards` = `SHEET_CARD` items: a column top-left from md, one
  bottom sheet below md above the tab bar (peek / half / full; the handle drag sets the height straight on the
  element, snaps to the nearest stop or, for a flick, the next stop past the release point; `data-dragging` makes
  the camera wait). Order at every size: what was picked (`order-1`), its actions - Rail3D portals the follow card
  in via `cardsHost` (`order-2`), tools such as the planner (`order-3`). Lapisan: a panel under the tool row from
  md, a right sheet below md. The md card column scrolls with room around the cards so their shadows and round
  corners aren't clipped.
- **Camera padding:** Rail3D measures `data-map-bar` / `data-map-sheet` / its tool row into `engine.setPadding`,
  so focus/follow/fits centre on the visible map (a flight overwrites padding; the engine re-applies it on
  `moveend`). Below zoom 5 (`GLOBE_ZOOM`) the padding is dropped and the camera levels off, so the globe sits
  round in the middle of the box; zooming back in restores the padding and the 3D tilt.
- **Stesen terdekat** (rail): one `locateOnce` reading, `nearestStations` - 3 places within 3 km, one row per
  interchange, straight-line distance + walk at 80 m/min (labelled an estimate); the reading is marked via `me`.
- **Rancang perjalanan** (rail):
  - Dari / Ke are buttons that open `StationPicker`: a modal `<dialog>` (top layer, so no card can clip it), full
    screen on phones, a centred panel from md. Search by name or code (exact code first: `kj1` -> Gombak), ↑ ↓
    Enter, Esc/back/X/backdrop close through React (`onCancel`); filling Dari moves straight to Ke. Swap button,
    Kosongkan.
  - Route = fewest stops, a change of line counts 4 (`planRoute`). `journeyMinutes` = "≈ N minit" leaving now:
    leg run times + per change `CHANGE_WALK_MIN` + half the line's gap. `outside` when a change is past service
    hours. `lastDeparture` = the latest start that still makes every change (before 03:00 = yesterday's timetable,
    minutes past 24:00), a warning from 15 min before.
  - Steps are a timeline like Google Maps: start dot, ride bar in the line colour, the stop you get off at, a
    dotted "Jalan kaki ke platform" with the straight-line distance, then the destination pin.
  - The map draws the legs (`setRoute`), dotted walks between platforms, start / change / destination markers,
    and names only the journey's stations while the rest of the network is dimmed.
- **Station card** (`StationDetail`): lines at that name, headway, first/last train today per direction
  (`trainTimesOn` picks the weekday's service; says when the feed's `until` has passed), neighbours, OKU, Google
  Maps directions, Dari sini / Ke sini. Selecting a station flies there and orbits until a one-pointer drag;
  "Ikut tren ke <destination>" per line/direction (`nextTrainsTo`, 4 soonest) follows a train in.
- **Bus mode** (`Rail3D` with `vehicles`): circles + labels that glide 1.5 s to each new position; "Semua bas"
  frames them; the picked route's stops (`setStops`: dot + name, 3D shelter from zoom 15); `BusStopDetail` =
  timetable + buses still before the stop (distance / 20 km/h, labelled an estimate - no official arrival times).
  Buses snap to their route line (`snap` within 60 m, opposite-direction segments cost 50 m using `bearing`) and are
  driven on between updates (along + speed x age, max 45 s, never backwards). No position for 90 s = grey, not
  driven. No reported speed = what it made along the route between its last two positions. "Bas terdekat" = one
  GPS reading, nearest shown bus.
- **One map for every operator:** on unmount Rail3D keeps its engine + element (module `kept`), the next Rail3D
  adopts it (`reset()`, `resize()`, flies to its own framing) - switching bus <-> rail is a camera move, not a
  reload; unclaimed after a tick = disposed. RailView mounts the map without waiting for rel.json.
- **Overlay:** one tool row (theme, camera presets, Lokasi saya, Lapisan, full screen); Lapisan = Nama stesen /
  Nama hentian, Bawah tanah, Malapkan rel (on by itself on every bus view and while a journey is drawn), line
  colours; a follow card (next trains each way, Ikut tren/bas ini, Ikut semula after a drag; follow zoom 16.5-18);
  a camera card (zoom, turn, tilt, north - phones have no right-drag) portalled beside 2D/3D (`cameraHost`).
  Full screen = fixed box + Fullscreen API, Esc exits.

## Engine notes (`rail3d/`)
- `engine.ts` is a MapLibre **globe** map with our rail as one three.js custom layer in the same WebGL context.
  The camera matrix = MapLibre's mercator/globe matrix blended by `projectionTransition` x `geo.ts`'s local-metres
  matrices (checked in `check-rail3d`). build/cars/labels/trains stay in local metres and never import MapLibre.
- 3D buildings = our `fill-extrusion` layer on the `building` source-layer (`render_height`/`render_min_height`,
  `hide_3d` skipped). Our layers go after the style's last non-symbol layer (OpenFreeMap has a label before its
  roads). Flat bus layers (route, stops, dots) sit under the `rail3d` layer; text labels stay on top.
- 2D and 3D are the same map: 2D = pitch 0 and no orbit; the switch is an animated tilt (`setView`).
- Terrain: hillshade always; hills raised only below zoom 14 (`terrainExaggeration`, quarter steps - `setTerrain`
  rebuilds) because rail heights are street-relative; with hills raised the rail clears depth.
- "Bawah tanah" (`setUnderground`, default on): rail drawn after a depth clear so tunnels show through the faded
  buildings, and clip z scaled by 1/4 (MapLibre's far plane sits just past ground level). Off = a depth-only
  street-level plane hides everything below. Tunnels at true depth (`DEPTH_SCALE` 1). Every negative y goes
  through `exaggerateY`, never `Math.max(y, 0)`.
- Track: each direction shifted 2.3 m left of travel, easing to 3.5 m over 120 m before a portal; twin translucent
  bores with a lining ring every 12 m. `tidy_profile` in `shapes3d.py`: one deck height per line, one tunnel per
  KJ/KGL/PYL direction with smoothstep portals. Shared track (AG/PH Sentul Timur-Chan Sow Lin, KGL/PYL at Kwasa)
  drawn once by the line listed first (`trackRuns`), the other dashed on top; co-located stops get one model.
- Cars close up / dots far by zoom; buses are 3D models from zoom 15 (`BUS_ZOOM`, one InstancedMesh with
  `livery`/`cab`); "Lokasi saya" = pulsing dot, from `BUS_ZOOM` a 3D person (5x life size, on a sky ring).
- Labels (`labels.ts`): a fixed pool of DOM labels, culled by distance and overlap; on for rail, off for bus.
  With a journey drawn only its stations are shown, start/change/end first and lifted above their marker.
- Orbit/follow = `easeTo` slices (30° turn / 0.5 s glide) started only when idle (no pointer down, 400 ms after a
  wheel tick) - never a `jumpTo` per frame (it resets MapLibre's gesture handlers).
- Reduce motion (the OS setting, no in-page switch): never orbit, flights jump, follow slices are `essential`.
- Below `CAR_ZOOM` `setTime` runs 15 times a second and far-out bus frames are skipped (the map can idle).
- Theme = `setStyle(..., { diff: false })`, layers re-added on `style.load`.

## Rules
- Never import `lib/pengangkutan-awam` values into the island (the 22 KB route table stays server-side; types only).
- Never use `map.isStyleLoaded()` as a guard (false while any tile loads) - the engine keeps its own `styleReady`.
- A `Select` inside the backdrop-blur cards opens in the wrong place - use a `<dialog>` (as `StationPicker`).
- After regenerating `public/` data, restart `npm run dev` (Vite keeps a stale list of public files).
- `check-rail-route` fails 14 days before any service's `until`: Prasarana extends calendar.txt's end_date in place -
  re-fetch and run `shapes.py --rail` (2026 feed ends 20261231).
- Ideas from the KLFlow teardown only - its code and assets are not licensed.

## Check
`bun scripts/check-gtfs-rt.ts`, `bun scripts/check-rail-route.ts`, `bun scripts/check-rail3d.ts`

## Next
1. **Shareable journeys** - planner stations in the URL (`?dari=KJ24&ke=AG18`, like `?stesen=`), so "Kongsi"
   shares the trip and the link draws it. Small.
2. **Recent journeys** - last 3-5 planned trips in localStorage, one-tap chips in the planner. Pairs with 1.
3. **Hentian bas terdekat** - like Stesen terdekat for bus stops. Needs one all-stops index per feed from
   `shapes.py` (stops are per route today). Medium.
4. **Cuti umum timetable** - on a public holiday (`src/data/cuti-umum.ts`) use the Sunday service, labelled
   "jadual hari Ahad (cuti umum)" - GTFS has no holiday rule, so it is an assumption.
5. **Expiry note in the planner** - the station card says "tamat tempoh" past the feed's `until`; the planner's
   journey time / last-train line do not. A few lines.
6. **Real-phone test** - sheet drag/flick, follow + orbit, Stesen terdekat, the planner and the globe (the 3D tilt
   coming back after zooming in) were tested only in emulated views.
- Not recommended: fares (the rail GTFS has no fare files) and a faster bus <-> rail switch (~70 ms remount).
