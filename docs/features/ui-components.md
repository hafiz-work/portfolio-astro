# Shared UI components

Reuse these before writing new ones. Four UI bases coexist - read the folder README before adding anything:
`src/components/ui/` (ours, default), `src/components/shadcn/` (shadcn/ui via `npx shadcn add`, tokens in
`src/styles/shadcn.css`, token classes only in that folder + `account/`), `src/components/great-ui/` (hand-copied
from Next.js), `src/components/react-bits/` (hand-copied, MIT + Commons Clause - never `npx shadcn add
@react-bits/...`; some pull `three`/`motion`, check the bundle cost in its README).

## Astro components (`src/components/ui/`)
Each has its own `<script>` that calls a `setup*()` on load and re-registers on `astro:page-load`; they expose
`window.setup*()` so pages can re-init after dynamic content.
- `Dropdown.astro` - single select; a hidden input stores the value. Items need a `<span>` around the label
  (the change listener reads `querySelector("span")?.textContent`). `MultiDropdown.astro` stores a JSON array.
- `Combobox.astro` - searchable select for long lists (optional groups, search, ↑ ↓ Enter Esc), `.field-trigger` /
  `.menu` look. The native `<select>` keeps the value (no-JS fallback); a pick fires `change`, or submits with
  `submitOnPick`. Per-option `data` goes onto the native `<option>`. Used by Waktu Solat, Kadar Tukaran, IPU widget.
- `DatePicker.astro` - shows/accepts **dd/mm/yyyy**, submits ISO `yyyy-mm-dd` from a hidden input carrying `id` +
  `name`; calendar popover (month + year dropdowns, Isnin-first grid, keyboard, "Hari ini" / "Kosongkan",
  `min`/`max`). Label with `for={`${id}-text`}`. Code that sets the hidden input must dispatch `change`; its
  `disabled` is mirrored. Logic in `src/lib/date-my.ts` (check `bun scripts/check-date-my.ts`). `DateInput.astro`
  = admin label + DatePicker. (`FamilyTreeBuilder.tsx` still uses a native date input.)
- `Alert.astro` - static callout: `variant` info|warning|danger|success|neutral, optional `title`, `role="note"`.
  Toasts: `AlertToast.astro` (fixed bottom UI sits above the phone tab bar:
  `max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]`).
- `Disclaimer.astro`, `BackLink.astro` - see [showcase](showcase.md).
- `GridFillers.astro` - hatched cells closing the last row of a `gap-px` 1/2/3-column card grid
  (`<GridFillers count={n} />` as the grid's last child).
- `ResetButton.astro`, `LineChart.astro`.
- `TechHeading.astro` - React Bits TechText on lg+, not an island: its script imports `TechTitle.tsx` only once
  `(min-width: 64rem)` matches, so phones never load React for it (dev injects the React Refresh preamble).

## React components
- `Select.tsx` - React Dropdown. Its menu is `position: fixed` from the trigger (opens upward near the bottom),
  so table/card overflow can't clip it - but inside a `transform` / `filter` / `backdrop-filter` ancestor it
  opens in the wrong place: use a modal `<dialog>` there (example: `StationPicker` in [public-transport](public-transport.md)).
- `DataTable` (admin), `AccountDataTable` (account) - TanStack tables.

## Maps
- `map.tsx` - MapLibre primitives (Map, markers, popups, controls - `home` adds a back-to-start button, routes, polygons); CARTO tiles, follows the
  site theme; popups draw their own themed card (MapLibre's white frame is reset in `index.css`); the loader is a
  pulsing gray skeleton.
- `MapThemeToggle.tsx` - `useMapTheme()` + the Auto/Light/Dark pill (`MAP_PILL` = the floating map button look):
  auto -> light -> dark, remembered in localStorage `map-theme`; auto follows the site theme, then time of day.
  `lang="ms"` for Malay labels.
- `PointsMap.tsx` - **any map of points: try it first.** Props: `points: MapPoint[]` (id, lat/lng, title,
  subtitle, detail, badge, markerClass, hex `color`, `label` shown from `labelZoom` (default 13), `effect`,
  popup `extra`), optional `lines` (`{ coordinates, color, width }`, included in the fit), `renderDetail(point,
  select)` (a place panel instead of the popup: card from sm, bottom sheet on phones above the tab bar, drag the
  handle; Esc/X closes), `initialId`, `onSelect(id | null)` (every change - pages keep `?station=` / localStorage
  in step; a selected point that leaves `points` is closed with `onSelect(null)`), `searchPlaceholder`,
  `focusZoom`, `me` (a location reading already taken). Built in: fit all points, click/Enter selects + flies,
  zoom/locate/fullscreen, theme pill, "Lokasi saya" pill (one reading, pulsing dot, remembered across remounts);
  markers glide to a new lat/lng for the same id. Select from outside:
  `window.dispatchEvent(new CustomEvent("points-map:focus", { detail: { id } }))`. Mount with
  `client:only="react"` inside a fixed-height parent. Used by `/air-quality`, `/earthquakes`, `/qibla`, Masjid terdekat.
- The transit map is its own engine (MapLibre globe + three.js) - see [public-transport](public-transport.md).

## Lib helpers (`src/lib/`)
`date-my` (`todayMY`, `formatIsoMs`, `isoToDmy`, `dmyToIso`, `addDays`/`addMonths`), `geo` (`distanceKm`,
`locateOnce`, `geoErrorText`, `directionsUrl`), `clipboard` (`copyText` - false when blocked; offer a fallback),
`url` (`setParam`, pass `history.state`), `money` (`rm(sen)` = "RM 1,234.50", `ringgit`; integer sen), `fallback`,
`calc-state`, `remember-param`, `turnstile` (`createTurnstile`), `sanitize`, `form-errors`, `form-guard`,
`print-table` (`bindPrintTable`), `map-view`, `map-focus`, `chart`, `theme`, `admin-ui`. Icons: lucide.
