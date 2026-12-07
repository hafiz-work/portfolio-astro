import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Accessibility, AlertTriangle, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/Select";
import type { BusPosition } from "@/lib/pengangkutan-awam";
import { distanceKm, geoErrorText, locateOnce } from "@/lib/geo";
import { setParam } from "@/lib/url";
import { CHANGE_WALK_MIN, journeyMinutes, lastDeparture, nearestStations, planRoute, serviceOn, seq, sliceShape, stationNames, trainTimesOn, type Journey, type LineTimes, type RailService, type RailStation } from "./rail-route";
import { snap, type Path, type Snap } from "./bus-path";
// The map (2D and 3D are one MapLibre map; the switch animates the tilt) pulls in three.js and
// MapLibre: lazy() keeps them out of this chunk, so the page shell paints first.
const Rail3D = lazy(() => import("./Rail3D"));
import { headTo } from "./rail3d/network";
import { nowLocal } from "./rail3d/trains";
import type { RouteLine, Vehicle, View } from "./rail3d/engine";
import type { BusStop } from "./rail3d/geo";
import { SHEET_CARD } from "./map-sheet";

/**
 * /pengangkutan-awam: live vehicles of one operator on the shared map (Rail3D: buses glide to each
 * new position, the rail network stays underneath), refreshed every 30 s from
 * /pengangkutan-awam/<feed>.json (paused while the tab is hidden, and after IDLE_MS without a tap,
 * scroll or key - a forgotten open tab would otherwise poll all day). The feed sits in ?feed= so a
 * link opens the same operator; a route filter refits the map to that route and
 * draws its line (public/data/pengangkutan-awam/<feed>/<routeId>.json, scripts/pengangkutan-awam/shapes.py).
 * The pseudo-feed "rel" shows the Rapid KL rail network instead, on one MapLibre map (Rail3D: 2D =
 * flat, 3D = tilted, the switch animates between them) - data.gov.my has no live train positions, so
 * lines + stations + timetable trains. Tapping a station opens a place panel (StationDetail): every line at that name
 * (interchanges), headway, the stations either side, OKU, directions, "Dari sini"/"Ke sini".
 * URL: ?feed= (else the last feed from localStorage), ?laluan= (bus route), ?stesen= (rail station).
 * The rail journey planner (rail-route.ts) counts stops + changes from rel.json only - no live times.
 */
type Feed = { id: string; label: string; region: string };
type Payload = { vehicles: BusPosition[]; source: string | null; stale: boolean; error?: string };
type RailLine = { id: string; short: string; name: string; ends: string; color: string; headway: [number, number] | null; shapes: [number, number][][] } & LineTimes;
type Station = RailStation;
type Rail = { lines: RailLine[]; stations: Station[]; services?: RailService[] };

const RAIL = "rel";
const POLL_MS = 30_000;
const IDLE_MS = 10 * 60_000;
const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
// The full screen under the sticky navbar (h-14), across the whole page column.
const MAP_BOX = "relative h-[calc(100dvh-3.5rem)] min-h-128 overflow-hidden";
/** Every card floating on the map: one look for the rail and bus views. */
const CARD =
  "rounded-xl bg-white/95 text-gray-950 shadow-lg ring-1 ring-gray-950/10 backdrop-blur-sm dark:bg-gray-900/95 dark:text-white dark:ring-white/10";
const FEED_KEY = "pengangkutan-awam:feed";
const PILL =
  "rounded-full border border-gray-950/10 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-60 dark:border-white/10 dark:text-gray-200 dark:hover:bg-gray-800";

// Kept for the page's life, so switching operator back and forth shows something at once: the last
// live positions per feed (refreshed straight after) and the rail network (static).
const lastPositions = new Map<string, Payload>();
let railCache: Promise<Rail> | null = null;

const param = (key: string) => new URLSearchParams(location.search).get(key);

/** Badge on a line colour: white or gray-950 text, whichever contrasts more (WCAG luminance) - Monorail green, Putrajaya yellow need dark. */
const lineBadge = (hex = "#0284c7") => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { backgroundColor: hex, color: (l + 0.05) / 0.055 > 1.05 / (l + 0.05) ? "#030712" : "#fff" };
};

const Skeleton = ({ className = "" }: { className?: string }) => (
  <span className={cn("block rounded-md bg-gray-200 motion-safe:animate-pulse dark:bg-gray-800", className)} aria-hidden="true" />
);
const MapSkeleton = () => (
  <div className="relative h-full">
    <Skeleton className="h-full rounded-none" />
    <span className="sr-only">Memuatkan…</span>
  </div>
);

/**
 * The map box: the map fills it and everything else floats on it. A toolbar along the top (`bar`);
 * its height goes into --map-bar, which the cards and Rail3D's tools use to sit under it.
 * `cards` (SHEET_CARD items, plus whatever Rail3D portals into `cardsHost`): a column top-left from
 * md, a bottom sheet below md (where the site's tab bar is) - peek by default, half open when
 * `sheetKey` becomes something (a pick), back to peek when it goes; the handle taps between peek and
 * half; dragging the handle moves the sheet with the finger and snaps to peek / half / full. Rail3D reads `data-map-bar` / `data-map-sheet`
 * to keep the camera centred on the part of the map they leave visible.
 * `legend` sits bottom-left from md, at the top of the sheet below md.
 */
function MapFrame({
  className,
  full,
  bar,
  cards,
  legend,
  sheetKey,
  cardsHost,
  children,
}: {
  className?: string;
  /** Full screen covers the tab bar: the sheet can go down to the edge. */
  full?: boolean;
  bar: React.ReactNode;
  cards?: React.ReactNode;
  legend?: React.ReactNode;
  sheetKey?: string | null;
  cardsHost?: (el: HTMLDivElement | null) => void;
  children: React.ReactNode;
}) {
  const barEl = useRef<HTMLDivElement>(null);
  const [barH, setBarH] = useState(52);
  useEffect(() => {
    const el = barEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBarH(el.offsetTop + el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [size, setSize] = useState<0 | 1 | 2>(0); // peek, half, full
  useEffect(() => setSize(sheetKey ? 1 : 0), [sheetKey]);
  // Dragging the handle: the sheet follows the finger (height set straight on the element, no React
  // render per move), then snaps to the nearest size - or one step on, for a flick.
  const sheetEl = useRef<HTMLDivElement>(null);
  const bodyEl = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number; t: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const heights = () => [112, innerHeight * 0.38, innerHeight * 0.7]; // max-h-28, 38dvh, 70dvh
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const body = bodyEl.current;
    if (!d || !body) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      sheetEl.current?.setAttribute("data-dragging", ""); // Rail3D holds the camera still meanwhile
      body.style.transition = "none";
      body.style.overflow = "hidden";
    }
    body.style.maxHeight = `${Math.min(Math.max(d.h - dy, 48), innerHeight * 0.85)}px`;
  };
  const onDragEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    const body = bodyEl.current;
    drag.current = null;
    if (!d?.moved || !body) return;
    const dy = e.clientY - d.y;
    const h = d.h - dy;
    const fast = Math.abs(dy) / Math.max(1, performance.now() - d.t) > 0.6; // px per ms
    const hs = heights();
    // A flick: the next stop past where the finger let go, in its direction. Slow: the nearest stop.
    const above = hs.findIndex((x) => x > h + 1); // -1: already past full
    const below = hs.findLastIndex((x) => x < h - 1); // -1: already under peek
    const nearest = hs.reduce((best, x, i) => (Math.abs(x - h) < Math.abs(hs[best] - h) ? i : best), 0);
    const to = !fast ? nearest : dy < 0 ? (above < 0 ? 2 : above) : Math.max(0, below);
    body.style.transition = body.style.overflow = body.style.maxHeight = ""; // animates to the class size
    sheetEl.current?.removeAttribute("data-dragging");
    setSize(to as 0 | 1 | 2);
  };
  return (
    <div className={cn(MAP_BOX, className)} style={{ "--map-bar": `${barH}px` } as React.CSSProperties}>
      {children}
      <div ref={barEl} data-map-bar className={"pointer-events-none absolute inset-x-3 top-3 z-30 flex flex-wrap items-start gap-2 *:pointer-events-auto"}>
        {bar}
      </div>
      <div
        ref={sheetEl}
        data-map-sheet
        className={cn(
          "absolute z-20 hidden flex-col has-[.map-card]:flex",
          // Below md: one sheet; the cards inside are flat sections of it.
          CARD,
          "text-sm max-md:overflow-hidden",
          full
            ? "max-md:inset-x-0 max-md:bottom-0 max-md:rounded-b-none max-md:pb-[env(safe-area-inset-bottom)]"
            : "max-md:inset-x-2 max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]",
          // md up: no sheet, a column of floating cards.
          "md:pointer-events-none md:top-[calc(var(--map-bar)+0.75rem)] md:left-3 md:w-80 md:max-h-[calc(100%-var(--map-bar)-4.5rem)] md:bg-transparent md:text-gray-950 md:shadow-none md:ring-0 md:backdrop-blur-none dark:md:bg-transparent dark:md:text-white",
        )}
      >
        <button
          type="button"
          aria-label={size ? "Kecilkan panel" : "Besarkan panel"}
          aria-expanded={size > 0}
          // A tap or a key toggles; a drag ends in onDragEnd, and its click is swallowed there.
          onClick={(e) => {
            if (e.detail && dragged.current) return void (dragged.current = false);
            setSize(size ? 0 : 1);
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragged.current = false;
            drag.current = { y: e.clientY, h: bodyEl.current?.offsetHeight ?? 0, t: performance.now(), moved: false };
          }}
          onPointerMove={onDragMove}
          onPointerUp={(e) => {
            dragged.current = !!drag.current?.moved;
            onDragEnd(e);
          }}
          onPointerCancel={onDragEnd}
          className="grid h-7 w-full shrink-0 cursor-grab touch-none place-items-center active:cursor-grabbing md:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-600" aria-hidden="true" />
        </button>
        <div
          ref={bodyEl}
          className={cn(
            "flex min-h-0 flex-col overflow-y-auto overscroll-contain max-md:transition-[max-height] max-md:duration-200 max-md:ease-out",
            "max-md:divide-y max-md:divide-gray-950/10 max-md:dark:divide-white/10 max-md:*:shrink-0",
            ["max-md:max-h-28 max-md:overflow-hidden", "max-md:max-h-[38dvh]", "max-md:max-h-[70dvh]"][size],
            "md:gap-2 md:*:pointer-events-auto",
          )}
        >
          {legend && <div className={cn(SHEET_CARD, "order-0 px-4 pb-2 text-xs/5 md:hidden")}>{legend}</div>}
          {cards}
          <div ref={cardsHost} className="contents" />
        </div>
      </div>
      {legend && <div className={cn(CARD, "absolute bottom-3 left-3 z-10 hidden max-w-[calc(100%-16rem)] px-3 py-2 text-xs/5 md:block")}>{legend}</div>}
    </div>
  );
}

/** 2D or 3D, kept in ?pandangan= so a link opens the same one. */
function useView() {
  const [view, setView] = useState<View>(() => (param("pandangan") === "3d" ? "3d" : "2d"));
  useEffect(() => setParam("pandangan", view === "3d" ? "3d" : null), [view]);
  return [view, setView] as const;
}

type Fullscreen = ReturnType<typeof useFullscreen>;
/** The map box inside the full-screen wrapper: fills it while full. */
const frameClass = (fs: Fullscreen) => (fs.full ? "h-full min-h-0" : undefined);

/**
 * Full screen = the map box fixed over the page (works on iPhone, which has no element fullscreen),
 * plus the Fullscreen API where there is one, to hide the browser's own bars.
 */
function useFullscreen() {
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const setFullscreen = (on: boolean) => {
    setFull(on);
    if (on) box.current?.requestFullscreen?.().catch(() => { });
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  };
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFullscreen(false);
    // Esc in native full screen exits it without a keydown; follow it.
    const onChange = () => !document.fullscreenElement && setFull(false);
    addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [full]);
  const className = cn(full && "fixed inset-0 z-60 h-dvh bg-gray-100 dark:bg-gray-950");
  return { box, full, setFullscreen, className };
}

/** Right end of the bar: the map's camera buttons (drawn here by Rail3D, into `slot`), then 2D/3D. */
const ViewControls = ({ view, onChange, slot }: { view: View; onChange: (v: View) => void; slot: (el: HTMLDivElement | null) => void }) => (
  <div className="flex flex-wrap items-start gap-2 max-sm:basis-full max-sm:justify-between sm:ml-auto">
    <div ref={slot} className="contents" />
    <ViewSwitch view={view} onChange={onChange} />
  </div>
);

const ViewSwitch = ({ view, onChange }: { view: View; onChange: (v: View) => void }) => (
  <div className={cn(CARD, "flex gap-1 p-1")} role="group" aria-label="Paparan peta">
    {(["2d", "3d"] as const).map((v) => (
      <button
        key={v}
        type="button"
        onClick={() => onChange(v)}
        aria-pressed={view === v}
        className={cn(
          "rounded-lg px-3 py-1 text-sm font-semibold uppercase",
          view === v ? "bg-sky-600 text-white" : "text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800",
        )}
      >
        {v}
      </button>
    ))}
  </div>
);

const ago = (at: number, now: number) => {
  const s = Math.max(0, Math.round(now / 1000 - at));
  return s < 90 ? `${s} saat lalu` : `${Math.round(s / 60)} minit lalu`;
};

export default function PengangkutanAwamMap({ feeds }: { feeds: Feed[] }) {
  const [feed, setFeed] = useState<string | null>(null);
  // Owned here, around both views: an operator switch swaps the view, and a full-screen element
  // that leaves the DOM drops the browser out of full screen.
  const fs = useFullscreen();
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(FEED_KEY);
    } catch { }
    const known = (id: string | null) => feeds.some((f) => f.id === id);
    const fromUrl = param("feed");
    setFeed(known(fromUrl) ? fromUrl : known(saved) ? saved : feeds[0].id);
  }, [feeds]);

  const pickFeed = (id: string) => {
    setFeed(id);
    try {
      localStorage.setItem(FEED_KEY, id);
    } catch { }
    setParam("feed", id);
    setParam("laluan", null);
    setParam("stesen", null);
  };
  if (!feed)
    return (
      <div className={MAP_BOX}>
        <MapSkeleton />
      </div>
    );

  const feedSelect = (
    <Select
      ariaLabel="Operator"
      value={feed}
      onChange={(v) => pickFeed(String(v))}
      options={feeds.map((f) => ({ value: f.id, label: `${f.label} (${f.region})` }))}
      className="min-w-0 flex-1 shadow-lg max-sm:basis-full sm:w-72 sm:flex-none"
    />
  );
  return (
    <div ref={fs.box} className={fs.className}>
      {feed === RAIL ? <RailView fs={fs} feedSelect={feedSelect} /> : <BusView key={feed} fs={fs} feed={feed} feeds={feeds} feedSelect={feedSelect} />}
    </div>
  );
}

function BusView({ fs, feed, feeds, feedSelect }: { fs: Fullscreen; feed: string; feeds: Feed[]; feedSelect: React.ReactNode }) {
  const [route, setRoute] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [near, setNear] = useState<{ busy?: boolean; text: string }>({ text: "" });
  useEffect(() => setRoute(param("laluan") ?? ""), []);
  const pickRoute = (r: string) => {
    setRoute(r);
    setParam("laluan", r || null);
  };
  const [data, setData] = useState<Payload | null>(() => lastPositions.get(feed) ?? null);
  const [loading, setLoading] = useState(() => !lastPositions.has(feed));
  const [now, setNow] = useState(Date.now());
  // Route lines by route_id, loaded for the picked route and the picked bus; buses snap onto them.
  const [paths, setPaths] = useState<Record<string, Path[]>>({});
  const [stops, setStops] = useState<{ list: BusStop[]; route: string[] } | null>(null);
  const [selStop, setSelStop] = useState<number | null>(null);
  const [view, setView] = useView();
  const [camHost, setCamHost] = useState<HTMLDivElement | null>(null);
  const [cardsHost, setCardsHost] = useState<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    let lastActive = Date.now();
    let idle = false;
    const ctrl = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(`/pengangkutan-awam/${feed}.json`, { signal: ctrl.signal });
        const json = (await res.json()) as Payload;
        if (res.ok) lastPositions.set(feed, json);
        if (!stop) setData(json);
      } catch {
        if (!stop) setData((d) => d ?? { vehicles: [], source: null, stale: false, error: "Sumber tidak dapat dicapai." });
      } finally {
        if (!stop) {
          setLoading(false);
          setNow(Date.now());
        }
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (Date.now() - lastActive > IDLE_MS) {
          // Nobody is looking: stop until the next tap/scroll/key (onActive).
          idle = true;
          setPaused(true);
          return;
        }
        if (!document.hidden) await load();
        if (!stop) schedule();
      }, POLL_MS);
    };
    const onActive = () => {
      lastActive = Date.now();
      if (!idle) return;
      idle = false;
      setPaused(false);
      load().then(schedule);
    };
    const onVisible = () => {
      if (document.hidden) return;
      if (idle) onActive();
      else load().then(schedule);
    };
    load().then(schedule);
    document.addEventListener("visibilitychange", onVisible);
    for (const type of ACTIVITY) window.addEventListener(type, onActive, { passive: true });
    return () => {
      stop = true;
      ctrl.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      for (const type of ACTIVITY) window.removeEventListener(type, onActive);
    };
  }, [feed]);

  const vehicles = data?.vehicles ?? [];
  const routes = useMemo(() => {
    const names = new Map<string, string>();
    for (const v of vehicles) names.set(v.route, v.routeName);
    return [...names]
      .sort(([a], [b]) => a.localeCompare(b, "ms", { numeric: true }))
      .map(([r, name]) => ({ value: r, label: r === "-" ? "Tanpa nombor laluan" : name ? `${r} - ${name}` : r }));
  }, [vehicles]);
  // A ?laluan= with no bus on it right now is ignored, not an empty map.
  const active = routes.some((r) => r.value === route) ? route : "";
  const shown = active ? vehicles.filter((v) => v.route === active) : vehicles;

  // "Bas terdekat": one location reading, nearest vehicle shown, all on the device.
  const nearest = () => {
    if (!("geolocation" in navigator)) return setNear({ text: "lokasi tidak disokong pada peranti ini" });
    setNear({ busy: true, text: "mencari lokasi anda…" });
    locateOnce().then(
      (coords) => {
        const best = shown
          .map((v) => ({ v, km: distanceKm(coords.latitude, coords.longitude, v.lat, v.lng) }))
          .sort((a, b) => a.km - b.km)[0];
        if (!best) return setNear({ text: "tiada bas untuk dipilih" });
        setPicked(best.v.id);
        const km = best.km < 1 ? `${Math.round(best.km * 1000)} m` : `${best.km.toFixed(1)} km`;
        setNear({ text: `bas terdekat ${km} dari anda (${best.v.route === "-" ? "laluan tidak diketahui" : `Laluan ${best.v.route}`})` });
      },
      (err) => setNear({ text: geoErrorText(err).toLowerCase() }),
    );
  };

  // The picked route's line(s) and stops: every route_id riding under that number.
  const routeIds = useMemo(
    () => (active && active !== "-" ? [...new Set(shown.map((v) => v.routeId).filter(Boolean))].sort().join(",") : ""),
    [active, data], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pickedRoute = (picked && vehicles.find((v) => v.id === picked)?.routeId) || "";
  useEffect(() => {
    const want = [...new Set([...routeIds.split(","), pickedRoute].filter((id) => id && !(id in paths)))];
    if (!want.length) return;
    let stop = false;
    Promise.all(
      want.map((id) =>
        fetch(`/data/pengangkutan-awam/${feed}/${encodeURIComponent(id)}.json`)
          .then((r) => (r.ok ? (r.json() as Promise<Path[]>) : []))
          .catch(() => [] as Path[])
          .then((p) => [id, p] as const),
      ),
    ).then((got) => !stop && setPaths((old) => ({ ...old, ...Object.fromEntries(got) })));
    return () => {
      stop = true;
    };
  }, [feed, routeIds, pickedRoute]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setStops(null);
    setSelStop(null);
    if (!routeIds) return;
    let stop = false;
    const ids = routeIds.split(",");
    Promise.all(
      ids.map((id) =>
        fetch(`/data/pengangkutan-awam/${feed}/${encodeURIComponent(id)}.stops.json`)
          .then((r) => (r.ok ? (r.json() as Promise<BusStop[]>) : []))
          .catch(() => [] as BusStop[]),
      ),
    ).then((all) => !stop && setStops({ list: all.flat(), route: all.flatMap((l, i) => l.map(() => ids[i])) }));
    return () => {
      stop = true;
    };
  }, [feed, routeIds]);
  const lines: RouteLine[] = useMemo(
    () => (routeIds ? routeIds.split(",").flatMap((id) => (paths[id] ?? []).map((coordinates) => ({ coordinates, color: "#0284c7" }))) : []),
    [routeIds, paths],
  );

  // Each bus on its route line (GPS drifts into buildings and rivers), as metres along it: the map
  // drives it on along the road until the next position corrects it - at its reported speed, else
  // the speed it actually made between its last two positions on the same line. Off its route
  // (depot runs, detours) or with no route line loaded: the raw position, glided to.
  // Memoised: a new array every render would restart every bus's glide.
  const prevSnap = useRef(new Map<string, { at: number; snap: Snap }>());
  const { onMap, snaps } = useMemo(() => {
    const snaps = new Map<string, Snap>();
    const onMap: Vehicle[] = shown.map((v) => {
      const p = paths[v.routeId];
      const s = p?.length ? snap(p, v.lng, v.lat, v.bearing ?? null) : null;
      if (s) snaps.set(v.id, s);
      const prev = prevSnap.current.get(v.id);
      let speed = v.speed ?? null;
      if (speed == null && s && prev && prev.snap.path === s.path && v.at > prev.at) {
        // Made good along the route; capped at 25 m/s (90 km/h) against a bad fix.
        speed = Math.min(25, Math.max(0, (s.along - prev.snap.along) / (v.at - prev.at)));
      }
      if (s && (!prev || v.at > prev.at)) prevSnap.current.set(v.id, { at: v.at, snap: s });
      return {
        id: v.id,
        lng: s?.lng ?? v.lng,
        lat: s?.lat ?? v.lat,
        bearing: s?.bearing ?? v.bearing ?? null,
        route: s ? p[s.path] : null,
        along: s?.along,
        speed,
        at: v.at,
        label: v.route === "-" ? "?" : v.route.length > 5 ? `${v.route.slice(0, 4)}…` : v.route,
      };
    });
    return { onMap, snaps };
  }, [data, active, paths]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = picked ? shown.find((v) => v.id === picked) : undefined;
  const current = feeds.find((f) => f.id === feed)!;

  return (
    <MapFrame
      className={frameClass(fs)}
      full={fs.full}
      sheetKey={picked ?? (stops && selStop != null ? `stop-${selStop}` : null)}
      cardsHost={setCardsHost}
      bar={
        <>
          {feedSelect}
          <Select
            ariaLabel="Laluan"
            value={active}
            onChange={(v) => pickRoute(String(v))}
            options={[{ value: "", label: `Semua laluan (${routes.length})` }, ...routes]}
            searchable
            className="min-w-0 flex-1 shadow-lg max-sm:basis-36 sm:w-72 sm:flex-none"
          />
          <button type="button" onClick={nearest} disabled={loading || near.busy || !shown.length} className={cn(CARD, "px-3 py-2 text-sm font-medium disabled:opacity-60")}>
            Bas terdekat
          </button>
          <ViewControls view={view} onChange={setView} slot={setCamHost} />
        </>
      }
      cards={
        sel || (stops && selStop != null && stops.list[selStop]) ? (
          <>
            {stops && selStop != null && stops.list[selStop] && (
              <div className={cn(CARD, SHEET_CARD, "relative order-3")}>
                <button
                  type="button"
                  onClick={() => setSelStop(null)}
                  aria-label="Tutup"
                  className="absolute top-3 right-3 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  <X className="size-4" />
                </button>
                <BusStopDetail
                  stop={stops.list[selStop]}
                  paths={paths[stops.route[selStop]] ?? []}
                  route={vehicles.find((v) => v.routeId === stops.route[selStop]) ?? shown[0]}
                  buses={shown.filter((v) => v.routeId === stops.route[selStop])}
                  snaps={snaps}
                  onBus={setPicked}
                />
              </div>
            )}
            {sel && (
              <div className={cn(CARD, SHEET_CARD, "relative order-1 p-4 pr-10")}>
                <button
                  type="button"
                  onClick={() => setPicked(null)}
                  aria-label="Tutup"
                  className="absolute top-3 right-3 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  <X className="size-4" />
                </button>
                <h3 className="font-semibold">{sel.route === "-" ? "Laluan tidak diketahui" : `Laluan ${sel.route}`}</h3>
                {sel.routeName && <p className="text-sm/6 text-gray-600 dark:text-gray-400">{sel.routeName}</p>}
                <p className="mt-1 text-xs/5 text-gray-500 dark:text-gray-400">{[sel.plate, sel.at ? `kedudukan ${ago(sel.at, now)}` : ""].filter(Boolean).join(" · ")}</p>
                {sel.route !== "-" && sel.route !== active && (
                  <button type="button" onClick={() => pickRoute(sel.route)} className={cn(PILL, "mt-3")}>
                    Tunjuk laluan ini sahaja
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          !loading &&
          !shown.length && (
            <p className={cn(CARD, SHEET_CARD, "order-1 p-4 text-sm/6 text-gray-600 dark:text-gray-300")}>
              {data?.error ?? `Tiada kedudukan sah daripada ${current.label} sekarang - mungkin di luar waktu operasi, atau sumber tidak menghantar kedudukan.`}
            </p>
          )
        )
      }
      legend={
        <p className="text-gray-600 dark:text-gray-300" aria-live="polite">
          {loading ? (
            <Skeleton className="inline-block h-4 w-56 align-middle" />
          ) : (
            `${shown.length} kenderaan · ${paused ? "kemas kini dijeda (tiada aktiviti) - sentuh atau tatal untuk sambung" : "dikemas kini setiap 30 saat"}${data?.stale ? " · data simpanan" : ""}${active && lines.length ? " · garisan laluan dipaparkan" : ""}${stops?.list.length ? ` · ${stops.list.length} hentian` : ""}${near.text ? ` · ${near.text}` : ""}`
          )}
        </p>
      }
    >
      <Suspense fallback={<MapSkeleton />}>
        <Rail3D
          className="h-full w-full"
          view={view}
          route={lines.length ? lines : null}
          vehicles={onMap}
          vehicle={picked}
          onVehicle={setPicked}
          stops={stops?.list ?? null}
          onStop={setSelStop}
          fullscreen={fs.full}
          onFullscreen={fs.setFullscreen}
          cameraHost={camHost}
          cardsHost={cardsHost}
        />
      </Suspense>
    </MapFrame>
  );
}

function RailView({ fs, feedSelect }: { fs: Fullscreen; feedSelect: React.ReactNode }) {
  const [rail, setRail] = useState<Rail | null>(null);
  const [error, setError] = useState(false);
  const [line, setLine] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  // Stesen terdekat: one location reading, the nearest stations to it (computed here, sent nowhere).
  const [near, setNear] = useState<{ busy?: boolean; text?: string; me?: { lat: number; lng: number }; list?: ReturnType<typeof nearestStations> } | null>(null);
  const findNear = () => {
    if (!rail) return;
    if (!("geolocation" in navigator)) return setNear({ text: "Lokasi tidak disokong pada peranti ini." });
    setNear({ busy: true, text: "Mencari lokasi anda…" });
    locateOnce().then(
      (c) => {
        const list = nearestStations(rail.stations, c.latitude, c.longitude);
        setNear({ me: { lat: c.latitude, lng: c.longitude }, list, text: list.length ? "" : "Tiada stesen rel dalam 3 km dari anda." });
      },
      (err) => setNear({ text: geoErrorText(err) }),
    );
  };
  const [view, setView] = useView();
  const [trainInfo, setTrainInfo] = useState("");
  const [camHost, setCamHost] = useState<HTMLDivElement | null>(null);
  const [cardsHost, setCardsHost] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelected(param("stesen"));
    railCache ??= fetch("/data/pengangkutan-awam/rel.json").then((r) => (r.ok ? r.json() : Promise.reject()));
    railCache.then(setRail).catch(() => {
      railCache = null; // a failed load is retried next time
      setError(true);
    });
  }, []);

  useEffect(() => setTrainInfo(""), [view]);

  const onSelect = (id: string | null) => {
    setSelected(id);
    setParam("stesen", id);
  };

  const names = useMemo(() => (rail ? stationNames(rail.stations) : []), [rail]);
  const journey = useMemo(() => (rail && from && to ? planRoute(rail.stations, from, to) : null), [rail, from, to]);

  // A planned journey is drawn over the network, thick, and framed. Memoised: a new array would
  // refit the map on every render.
  const route = useMemo(
    () =>
      journey?.legs.map((leg) => {
        const l = rail?.lines.find((x) => x.id === leg.line);
        return {
          coordinates: l?.shapes[0] ? sliceShape(l.shapes[0], leg.from, leg.to) : leg.path.map((s) => [s.lng, s.lat] as [number, number]),
          color: l?.color ?? "#0284c7",
        };
      }) ?? null,
    [journey, rail],
  );
  const stationOptions = (none: string) => [{ value: "", label: none }, ...names.map((n) => ({ value: n, label: n }))];

  const fromHere = (name: string) => {
    setFrom(name);
    setPlanOpen(true);
  };
  const toHere = (name: string) => {
    setTo(name);
    setPlanOpen(true);
  };

  // The line colours, opened from the map tools ("Warna laluan"); each line filters the map, like
  // the Laluan select.
  const legend = rail && (
    <>
      <ul className="grid gap-0.5" aria-label="Warna laluan">
        {rail.lines.map((l) => (
          <li key={l.id}>
            <button
              type="button"
              aria-pressed={line === l.id}
              onClick={() => setLine(line === l.id ? "" : l.id)}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-gray-700 hover:bg-gray-100 aria-pressed:bg-sky-600/15 aria-pressed:font-medium dark:text-gray-300 dark:hover:bg-gray-800"
            >
              <span className="h-1.5 w-4 shrink-0 rounded-full" style={{ backgroundColor: l.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {l.name}
                <span className="block text-[11px] text-gray-500 dark:text-gray-400">{l.ends}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-gray-500 dark:text-gray-400">Tren ikut jadual, bukan kedudukan langsung.</p>
    </>
  );

  return (
    <MapFrame
      className={frameClass(fs)}
      full={fs.full}
      sheetKey={selected ?? (trainInfo || (near ? "near" : null) || (planOpen ? "plan" : null))}
      cardsHost={setCardsHost}
      bar={
        <>
          {feedSelect}
          <Select
            ariaLabel="Cari stesen"
            value=""
            placeholder="Cari stesen…"
            onChange={(v) => {
              const st = rail?.stations.find((x) => x.name === v);
              if (st) onSelect(st.id);
            }}
            options={names.map((n) => ({ value: n, label: n }))}
            searchable
            className="min-w-0 flex-1 shadow-lg max-sm:basis-36 sm:w-56 sm:flex-none"
          />
          <Select
            ariaLabel="Laluan"
            value={line}
            onChange={(v) => setLine(String(v))}
            options={[
              { value: "", label: `Semua laluan (${rail?.lines.length ?? 0})` },
              ...(rail?.lines ?? []).map((l) => ({ value: l.id, label: `${l.name} - ${l.ends}` })),
            ]}
            className="min-w-0 flex-1 shadow-lg max-sm:basis-36 sm:w-60 sm:flex-none"
          />
          <ViewControls view={view} onChange={setView} slot={setCamHost} />
        </>
      }
      cards={
        rail && (
          <>
            <section aria-labelledby="stesen-terdekat" className={cn(CARD, SHEET_CARD, "relative order-3 p-3")}>
              <button
                type="button"
                id="stesen-terdekat"
                onClick={findNear}
                disabled={near?.busy}
                className="flex w-full items-center gap-2 text-sm font-semibold tracking-tight disabled:opacity-60"
              >
                <span className="size-2 rounded-full bg-sky-500" aria-hidden="true" />
                Stesen terdekat
              </button>
              {near && !near.busy && (
                <button
                  type="button"
                  onClick={() => setNear(null)}
                  aria-label="Tutup stesen terdekat"
                  className="absolute top-2 right-2 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  <X className="size-4" />
                </button>
              )}
              {near?.text && (
                <p className="mt-2 text-xs text-gray-600 dark:text-gray-300" aria-live="polite">
                  {near.text}
                </p>
              )}
              {!!near?.list?.length && (
                <>
                  <ul className="mt-2 grid gap-1">
                    {near.list.map(({ station, km, walkMin }) => (
                      <li key={station.id}>
                        <button
                          type="button"
                          onClick={() => onSelect(station.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-800"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{station.name}</span>
                            <span className="flex flex-wrap gap-1 pt-0.5">
                              {rail.stations
                                .filter((x) => x.name === station.name)
                                .map((x) => (
                                  <span key={x.id} className="rounded px-1 text-[10px] font-semibold" style={lineBadge(rail.lines.find((l) => l.id === x.line)?.color)}>
                                    {x.id}
                                  </span>
                                ))}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-xs tabular-nums text-gray-600 dark:text-gray-300">
                            {km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`}
                            <span className="block text-gray-500 dark:text-gray-400">~{walkMin} minit jalan kaki</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Jarak garis lurus; masa berjalan anggaran.</p>
                </>
              )}
            </section>
            <section aria-labelledby="rancang-perjalanan" className={cn(CARD, SHEET_CARD, "order-3 p-3")}>
              <button
                type="button"
                id="rancang-perjalanan"
                onClick={() => setPlanOpen(!planOpen)}
                aria-expanded={planOpen}
                className="flex w-full items-center justify-between text-sm font-semibold tracking-tight"
              >
                Rancang perjalanan
                <ChevronDown className={cn("size-4 transition-transform", planOpen && "rotate-180")} aria-hidden="true" />
              </button>
              {planOpen && (
                <div className="mt-3 space-y-2">
                  <Select label="Dari" value={from} onChange={(v) => setFrom(String(v))} options={stationOptions("Pilih stesen")} searchable className="w-full" />
                  <Select label="Ke" value={to} onChange={(v) => setTo(String(v))} options={stationOptions("Pilih stesen")} searchable className="w-full" />
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setFrom(to);
                        setTo(from);
                      }}
                      disabled={!from && !to}
                      className={PILL}
                    >
                      Tukar arah
                    </button>
                    {(from || to) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFrom("");
                          setTo("");
                        }}
                        className={PILL}
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                  {from && to && <JourneySteps journey={journey} rail={rail} same={from === to} />}
                </div>
              )}
            </section>
            {trainInfo && !selected && (
              <p className={cn(CARD, SHEET_CARD, "order-1 px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-300")} aria-live="polite">
                {trainInfo}
              </p>
            )}
            {selected && (
              <div className={cn(CARD, SHEET_CARD, "relative order-1")}>
                <button
                  type="button"
                  onClick={() => onSelect(null)}
                  aria-label="Tutup"
                  className="absolute top-3 right-3 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                >
                  <X className="size-4" />
                </button>
                <StationDetail rail={rail} id={selected} shownLine={journey ? "-" : line} select={onSelect} onFrom={fromHere} onTo={toHere} />
              </div>
            )}
          </>
        )
      }
    >
      {/* The map doesn't wait for rel.json (it loads its own network): mounting it at once lets it
        take over the previous operator's map instead of rebuilding. */}
      {!error ? (
        <Suspense fallback={<MapSkeleton />}>
          <Rail3D
            className="h-full w-full"
            view={view}
            route={route}
            line={line}
            focus={selected}
            fullscreen={fs.full}
            onFullscreen={fs.setFullscreen}
            cameraHost={camHost}
            cardsHost={cardsHost}
            me={near?.me ?? null}
            onStation={(s) => onSelect(s ? s.id : null)}
            onLabelPick={(name) => {
              // Labels are one per place; a place can be several stops. Resolve to the first
              // stop with that name, which is the id the panel and the URL use everywhere else.
              const st = rail?.stations.find((x) => x.name.split(" · ")[0] === name);
              if (st) onSelect(st.id);
            }}
            onTrain={(t) => t && setTrainInfo(`${t.line.name} ke ${headTo(t.dir.headsign)} · ${t.kmh} km/j`)}
            legend={legend}
          />
        </Suspense>
      ) : (
        <div className="flex h-full items-center justify-center text-sm/6 text-gray-600 dark:text-gray-400">Peta rel tidak dapat dimuatkan.</div>
      )}
    </MapFrame>
  );
}

function JourneySteps({ journey, rail, same }: { journey: Journey | null; rail: Rail; same: boolean }) {
  if (!journey)
    return (
      <p className="mt-3 text-sm/6 text-gray-600 dark:text-gray-400">
        {same ? "Stesen mula dan destinasi sama." : "Tiada laluan rel ditemui antara dua stesen ini."}
      </p>
    );
  const lineOf = (id: string) => rail.lines.find((l) => l.id === id);
  // Scheduled minutes and the last train, leaving now (Malaysian time). Before 03:00 the trains
  // still running are yesterday's timetable, and the clock reads 24:xx like the timetable does.
  const now = nowLocal();
  const early = now.seconds < 3 * 3600;
  const at = Math.floor(now.seconds / 60) + (early ? 1440 : 0);
  const service = serviceOn(rail.services, early ? (now.weekday + 6) % 7 : now.weekday);
  const time = journeyMinutes(journey, rail.lines, service, at % 1440);
  const last = lastDeparture(journey, rail.lines, service);
  const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const Badge = ({ id }: { id: string }) => {
    const l = lineOf(id);
    return (
      <span className="rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap" style={lineBadge(l?.color)}>
        {l?.name ?? id}
      </span>
    );
  };
  return (
    <div className="mt-3 max-w-2xl">
      <p className="text-sm font-medium">
        {time && <span className="text-base font-semibold">≈ {time.total} minit · </span>}
        {journey.stops} hentian · {journey.transfers ? `${journey.transfers} kali tukar laluan` : "tanpa tukar laluan"}
      </p>
      <ol className="mt-2 space-y-2 border-l-2 border-gray-950/10 pl-4 text-sm/6 text-gray-700 dark:border-white/10 dark:text-gray-300">
        {journey.legs.map((leg, i) => (
          <li key={i}>
            Naik <Badge id={leg.line} /> di <strong>{leg.from.name}</strong> arah {leg.towards.name}, {leg.stops} hentian
            {time && <span className="text-gray-500 dark:text-gray-400"> (≈ {time.legs[i].ride} minit)</span>}
            {i < journey.legs.length - 1 ? (
              <>
                , tukar di <strong>{leg.to.name}</strong> ke <Badge id={journey.legs[i + 1].line} />
                {time && <span className="text-gray-500 dark:text-gray-400"> (≈ {time.legs[i + 1].wait} minit berjalan dan menunggu)</span>}.
              </>
            ) : (
              <>
                , turun di <strong>{leg.to.name}</strong>.
              </>
            )}
          </li>
        ))}
      </ol>
      {last != null && (
        <p className={cn("mt-2 flex items-start gap-1.5 text-xs/5", last - at <= 15 ? "font-semibold text-gray-950 dark:text-white" : "text-gray-600 dark:text-gray-300")}>
          {last - at <= 15 && <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
          {last < at
            ? `Tren terakhir untuk perjalanan ini sudah berlalu (bertolak dari ${journey.legs[0].from.name} sebelum ${hm(last)}).`
            : `Tren terakhir untuk perjalanan ini: bertolak dari ${journey.legs[0].from.name} sebelum ${hm(last)}${last - at <= 15 ? ` - tinggal ${last - at} minit` : ""}.`}
        </p>
      )}
      {time?.outside && (
        <p className="mt-2 text-xs/5 font-medium text-gray-700 dark:text-gray-300">Ada pertukaran di luar waktu operasi jadual - tren mungkin sudah tiada.</p>
      )}
      <p className="mt-2 text-xs/5 text-gray-500 dark:text-gray-400">
        Laluan dipilih ikut bilangan hentian (setiap tukar laluan dikira seperti beberapa hentian). Masa ialah anggaran jadual GTFS
        Prasarana jika bertolak sekarang: masa perjalanan tren, dan di setiap pertukaran {CHANGE_WALK_MIN} minit berjalan serta separuh
        selang tren ketika itu. Tidak termasuk menunggu tren pertama atau gangguan semasa. Semak pengumuman Rapid KL sebelum bertolak.
      </p>
    </div>
  );
}

/** Average bus speed for the "on its way" estimate: Klang Valley stopping service, ~20 km/h. */
const BUS_MS = 5.5;

/**
 * A bus stop, laid out like StationDetail: name and code, directions, the weekday timetable from
 * GTFS (first/last bus, how often), and the buses on this route still before the stop - distance
 * along the route line and a rough time at an average speed. No official arrival times exist.
 */
function BusStopDetail({
  stop,
  paths,
  route,
  buses,
  snaps,
  onBus,
}: {
  stop: BusStop;
  paths: Path[];
  route: BusPosition | undefined;
  buses: BusPosition[];
  snaps: Map<string, Snap>;
  onBus: (id: string) => void;
}) {
  const [lng, lat, name, bearing, first, last, every] = stop;
  const m = name.match(/^([A-Z]{1,4}\d+[A-Z]?)\s+(.+)$/);
  const [code, title] = m ? [m[1], m[2]] : ["", name];
  const at = paths.length ? snap(paths, lng, lat, bearing, 80) : null;
  const coming = at
    ? buses
      .map((v) => ({ v, s: snaps.get(v.id) }))
      .filter(({ s }) => s && s.path === at.path && s.along < at.along)
      .map(({ v, s }) => ({ v, m: at.along - s!.along }))
      .sort((a, b) => a.m - b.m)
      .slice(0, 3)
    : [];
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=transit`;
  return (
    <div className="p-4 pt-3 sm:pt-4">
      <h2 className="pr-8 text-xl font-semibold tracking-tight">{title}</h2>
      <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
        {code && <span className="rounded bg-sky-600 px-1.5 py-0.5 text-xs font-semibold text-white">{code}</span>}
        Hentian bas
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={directions}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center rounded-full bg-sky-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400"
        >
          Arah ke sini
        </a>
      </div>
      <div className="mt-4 border-t border-gray-950/5 pt-3 dark:border-white/10">
        {route && (
          <p className="flex items-center gap-2 text-sm font-medium">
            <span className="rounded bg-sky-600 px-1.5 py-0.5 text-xs font-semibold text-white">{route.route}</span>
            {route.routeName || `Laluan ${route.route}`}
          </p>
        )}
        {first && last && (
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
            Bas pertama {first} · terakhir {last}
            {every ? ` · setiap ${every[0] === every[1] ? every[0] : `${every[0]}-${every[1]}`} minit` : ""} (jadual hari bekerja)
          </p>
        )}
      </div>
      <div className="mt-3 border-t border-gray-950/5 pt-3 dark:border-white/10">
        <p className="text-xs font-medium text-gray-700 dark:text-gray-200">Bas menghampiri</p>
        {coming.length ? (
          <ul className="mt-1.5 grid gap-1">
            {coming.map(({ v, m }) => (
              <li key={v.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="tabular-nums">
                  ~{Math.max(1, Math.round(m / BUS_MS / 60))} min
                  <span className="text-xs text-gray-500 dark:text-gray-400"> · {m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`} · {v.plate}</span>
                </span>
                <button type="button" onClick={() => onBus(v.id)} className="rounded-full border border-gray-950/10 px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100 dark:border-white/10 dark:text-gray-200 dark:hover:bg-gray-800">
                  Lihat
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Tiada bas laluan ini dikesan sebelum hentian ini sekarang.</p>
        )}
      </div>
      <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
        Anggaran ikut jarak di laluan dan purata 20 km/j, bukan waktu tiba rasmi. Jadual daripada GTFS operator.
      </p>
    </div>
  );
}

function StationDetail({
  rail,
  id,
  shownLine,
  select,
  onFrom,
  onTo,
}: {
  rail: Rail;
  id: string;
  shownLine: string;
  select: (id: string) => void;
  onFrom: (name: string) => void;
  onTo: (name: string) => void;
}) {
  const station = rail.stations.find((s) => s.id === id)!;
  const here = rail.stations.filter((s) => s.name === station.name);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}&travelmode=transit`;
  // Malaysian weekday and date: the timetable that runs today, and whether the feed has run out.
  const { weekday } = nowLocal();
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10).replaceAll("-", "");
  let expired = false;
  return (
    <div className="p-4 pt-3 sm:pt-4">
      <h2 className="pr-8 text-xl font-semibold tracking-tight">{station.name}</h2>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
        Stesen {here.length > 1 ? `pertukaran · ${here.length} laluan` : "rel"}
        {station.oku && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-600/15 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
            <Accessibility className="size-3.5" aria-hidden="true" />
            Mesra OKU
          </span>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={directions}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center rounded-full bg-sky-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400"
        >
          Arah ke sini
        </a>
        <button type="button" onClick={() => onFrom(station.name)} className={PILL}>
          Dari sini
        </button>
        <button type="button" onClick={() => onTo(station.name)} className={PILL}>
          Ke sini
        </button>
      </div>
      <ul className="mt-4 divide-y divide-gray-950/5 dark:divide-white/10">
        {here.map((s) => {
          const l = rail.lines.find((x) => x.id === s.line);
          const onLine = rail.stations.filter((x) => x.line === s.line).sort((a, b) => seq(a.id) - seq(b.id));
          const i = onLine.findIndex((x) => x.id === s.id);
          const near = [onLine[i - 1], onLine[i + 1]].filter(Boolean);
          const canGo = !shownLine || shownLine === s.line;
          const tt = trainTimesOn(s.times, rail.services, weekday);
          if (tt?.until && today > tt.until) expired = true;
          return (
            <li key={s.id} className="py-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="rounded px-1.5 py-0.5 text-xs font-semibold" style={lineBadge(l?.color)}>
                  {s.id}
                </span>
                {l?.name ?? s.line}
              </p>
              {l?.ends && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{l.ends}</p>}
              {l?.headway && (
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                  Tren setiap {l.headway[0]}-{l.headway[1]} minit (jadual)
                </p>
              )}
              {tt && (
                <div className="mt-2 text-xs">
                  <p className="text-gray-500 dark:text-gray-400">Tren pertama - terakhir hari ini ({tt.label})</p>
                  <ul className="mt-0.5 grid gap-0.5">
                    {tt.rows.map((row) => (
                      <li key={row.to} className="flex justify-between gap-3 text-gray-700 dark:text-gray-300">
                        <span>Ke {rail.stations.find((x) => x.id === row.to)?.name ?? row.to}</span>
                        <span className="tabular-nums">
                          {row.first} - <span className="font-semibold text-gray-950 dark:text-white">{row.last}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {near.length > 0 && (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  Stesen bersebelahan:
                  {near.map((n) =>
                    canGo ? (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => select(n.id)}
                        className="rounded-full border border-gray-950/10 px-2 py-0.5 font-medium text-gray-700 hover:bg-gray-100 dark:border-white/10 dark:text-gray-200 dark:hover:bg-gray-800"
                      >
                        {n.name}
                      </button>
                    ) : (
                      <span key={n.id} className="font-medium text-gray-700 dark:text-gray-200">{n.name}</span>
                    ),
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        Kekerapan dan masa tren pertama/terakhir ikut jadual GTFS Prasarana (anggaran), bukan masa tren sebenar. Cuti umum mungkin berbeza.
        {expired && " Jadual GTFS ini telah tamat tempoh - semak dengan Rapid KL."}
      </p>
    </div>
  );
}
