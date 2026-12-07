"use client";

// The rail and bus map (MapLibre globe + our three.js rail layer; buses as a MapLibre layer). three and MapLibre are imported only
// when the box is close to the viewport - the same pattern HeroLanyard uses, because three is
// ~170 KB gz and must not enter the entry chunk. Map credits come from MapLibre's attribution control.
//
// The engine is plain TypeScript with no React in it (rail3d/engine.ts). This file owns the clock,
// the canvas host and nothing else.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Compass, Layers, Maximize2, Minimize2, Minus, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MapThemeToggle, useMapTheme } from "@/components/ui/MapThemeToggle";
import { geoErrorText, locateOnce } from "@/lib/geo";
import { headTo, loadNetwork, type Network, type Station } from "./rail3d/network";
import type { Engine, RouteLine, Vehicle, View } from "./rail3d/engine";
import type { BusStop } from "./rail3d/geo";
import { nowLocal, type Train } from "./rail3d/trains";
import { SHEET_CARD } from "./map-sheet";

// Same look as the PointsMap control pills, so 2D and 3D share one control language.
const PILL =
  "flex items-center gap-1.5 rounded-full border border-gray-950/10 bg-white/90 px-2.5 py-1 text-xs font-medium text-gray-600 shadow-sm backdrop-blur-sm transition-colors hover:bg-white aria-pressed:bg-sky-600 aria-pressed:text-white dark:border-white/10 dark:bg-gray-900/90 dark:text-gray-300 dark:hover:bg-gray-900 dark:aria-pressed:bg-sky-600 dark:aria-pressed:text-white";

/** One floating card on the map: the tool row, the Lapisan panel, the follow card, the camera row. */
const CARD = "rounded-xl bg-white/95 text-xs text-gray-950 shadow-lg ring-1 ring-gray-950/10 backdrop-blur-sm dark:bg-gray-900/95 dark:text-white dark:ring-white/10";

/** A labelled on/off row in the Lapisan panel. */
function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-800"
    >
      <span>
        {label}
        {hint && <span className="block text-[11px] text-gray-500 dark:text-gray-400">{hint}</span>}
      </span>
      <span className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", on ? "bg-sky-600" : "bg-gray-300 dark:bg-gray-700")} aria-hidden="true">
        <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
      </span>
    </button>
  );
}

/**
 * One map for the page. Switching operator (bus <-> rail) swaps the whole view component; rebuilding
 * MapLibre + the 3D scene each time was a reload ("Memuatkan peta 3D…"). So the engine and its
 * element outlive a Rail3D: on unmount they are kept for a moment, the next Rail3D takes them over
 * (reset, then flies to its own framing); nobody takes them (page left) -> disposed.
 */
let kept: { el: HTMLDivElement; engine: Engine; claimed: boolean } | null = null;
/** The engine's click handlers go to whichever Rail3D owns it now. */
type Handlers = Pick<Props, "onTrain" | "onStation" | "onLabelPick" | "onVehicle" | "onStop"> & { setPicked: (id: string | null) => void };
const holder: { current: { current: Handlers } } = { current: { current: { setPicked: () => { } } } };

type Props = {
  /** Class for the canvas box; defaults to the same box the 2D map uses. */
  className?: string;
  /** Called when a train is clicked, for a card outside the canvas. */
  onTrain?: (train: Train | null) => void;
  /** Called when a station is clicked. Trains win a tie. */
  onStation?: (station: Station | null) => void;
  /** Called when a station NAME is clicked. Labels are one per place, so a name, not an id. */
  onLabelPick?: (name: string) => void;
  /** Only this line id is drawn; empty or omitted = every line. */
  line?: string;
  /** Simulated clock, in seconds since midnight. Omit to run live (Malaysian time and weekday). */
  clockSeconds?: number;
  weekday?: number;
  /** Selected station id: the camera flies there and orbits it. */
  focus?: string | null;
  /** Flat (2D) or tilted (3D): one map, the switch animates the tilt. */
  view?: View;
  /** Journey planner legs to draw and frame; null for none. */
  route?: RouteLine[] | null;
  /** Shows the full-screen button when given; the parent owns the box that goes full screen. */
  fullscreen?: boolean;
  onFullscreen?: (on: boolean) => void;
  /** Live buses on the same map (the bus feeds); given = bus mode: station names start off and the
   * camera tools frame the buses, not the rail. */
  vehicles?: Vehicle[];
  /** Selected bus id: highlighted, the camera flies there. */
  vehicle?: string | null;
  onVehicle?: (id: string) => void;
  /** The picked bus route's stops (dot + name, 3D shelter close up). */
  stops?: BusStop[] | null;
  /** Element (next to the page's 2D/3D switch) the camera buttons are drawn into. */
  cameraHost?: HTMLElement | null;
  /** The page's card column (MapFrame): the follow card goes there, under what was picked. */
  cardsHost?: HTMLElement | null;
  /** Called with the index in `stops` of the stop clicked. */
  onStop?: (index: number) => void;
  /** Line colours (and filter), shown in the Lapisan panel. */
  legend?: React.ReactNode;
  /** A location the page read (Stesen terdekat): marked and flown to, like "Lokasi saya". */
  me?: { lat: number; lng: number } | null;
};

export default function Rail3D({
  className = "h-[70vh] max-h-180 min-h-96 rounded-xl",
  onTrain,
  onStation,
  onLabelPick,
  line = "",
  clockSeconds,
  weekday,
  focus = null,
  view = "3d",
  route = null,
  fullscreen,
  onFullscreen,
  cameraHost,
  cardsHost,
  vehicles,
  vehicle = null,
  onVehicle,
  stops = null,
  onStop,
  legend,
  me = null,
}: Props) {
  const bus = vehicles !== undefined;
  const { resolvedTheme, preference, cycle } = useMapTheme();
  const [camView, setCamView] = useState<"core" | "fit">(view === "2d" ? "fit" : "core");
  const host = useRef<HTMLDivElement>(null);
  const elRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  // The engine is built once and lives for the page; the handlers change on every parent render.
  // Routing them through a ref keeps the latest ones without rebuilding the scene.
  const cb = useRef<Handlers>({ setPicked: () => { } });
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(() => (kept ? "ready" : "idle"));
  const [error, setError] = useState<string>("");
  const [count, setCount] = useState(0);
  const [labelsOn, setLabelsOn] = useState(!bus);
  const [stopNames, setStopNames] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  // Dimmed rail: on its own on every bus view (the buses are the subject) and whenever a journey is
  // drawn over the network; a switch either way.
  const [dim, setDim] = useState(bus);
  useEffect(() => setDim(bus || !!route), [bus, route]);
  // "Lokasi saya": one reading, marked on the map; the position never leaves the device.
  const [locating, setLocating] = useState<string>("");
  const [under, setUnder] = useState(true);
  // Following a train: either one the user clicked, or the next one into the focused station - that
  // one hands the camera back to the station orbit when it arrives.
  const [picked, setPicked] = useState<string | null>(null);
  cb.current = { onTrain, onStation, onLabelPick, onVehicle, onStop, setPicked };
  const [follow, setFollow] = useState<{ id: string; station: string | null; stop: number; bus?: boolean } | null>(null);
  const vehiclesRef = useRef(vehicles);
  vehiclesRef.current = vehicles;
  const [followText, setFollowText] = useState("");
  // A drag lets go of the train (the engine stops following); the button brings it back.
  const [lost, setLost] = useState(false);
  const followRef = useRef(follow);
  followRef.current = follow;

  // Keep the camera centred on the visible map: the page's bar (and our tool row) on top, its card
  // column on the left from md, its bottom sheet below md. Measured, since all three change height.
  const rootRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const engine = engineRef.current;
    const box = rootRef.current?.parentElement;
    if (!engine || !box || state !== "ready") return;
    const bar = box.querySelector<HTMLElement>("[data-map-bar]");
    const sheet = box.querySelector<HTMLElement>("[data-map-sheet]");
    const tools = toolsRef.current;
    const pad = () => {
      if (sheet?.hasAttribute("data-dragging")) return; // measured again once it snaps
      const w = box.clientWidth;
      const h = box.clientHeight;
      const top = Math.max(bar ? bar.offsetTop + bar.offsetHeight : 0, tools ? tools.offsetTop + tools.offsetHeight : 0);
      let bottom = 0;
      let left = 0;
      if (sheet?.offsetHeight) {
        if (sheet.offsetWidth > w * 0.6) bottom = h - sheet.offsetTop; // the phone sheet
        else left = sheet.offsetLeft + sheet.offsetWidth; // the md+ column
      }
      // Always leave a strip of map to centre in, however tall the UI gets.
      const t = Math.min(top, h * 0.45);
      engine.setPadding({ top: t, right: 0, bottom: Math.max(0, Math.min(bottom, h - t - 96)), left: Math.min(left, w * 0.5) });
    };
    const ro = new ResizeObserver(pad);
    for (const el of [box, bar, sheet, tools]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [state]);

  // Take over the kept engine: the element moves into this box, the handlers point here, and the
  // camera flies to this view's framing - a morph, not a reload.
  useLayoutEffect(() => {
    const k = kept;
    if (!k || !host.current) return;
    k.claimed = true;
    kept = null;
    host.current.appendChild(k.el);
    engineRef.current = k.engine;
    elRef.current = k.el;
    setState("ready");
    holder.current = cb;
    k.engine.reset();
    k.engine.resize();
    if (!bus) k.engine[camView]();
    setCount(k.engine.trains().length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mount the engine once, when the box is near the viewport.
  useEffect(() => {
    const box = host.current;
    if (!box || engineRef.current) return;

    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setState("loading");

        // Dynamic import keeps three out of the initial chunk.
        Promise.all([import("./rail3d/engine"), loadNetwork()])
          .then(([{ createEngine }, net]: [{ createEngine: typeof import("./rail3d/engine").createEngine }, Network]) => {
            if (cancelled || !host.current) return;
            const el = document.createElement("div");
            el.className = "absolute inset-0";
            host.current.appendChild(el);
            holder.current = cb;
            const h = () => holder.current.current;
            const engine = createEngine(el, net, {
              onPick: (t) => {
                h().setPicked(t?.id ?? null);
                h().onTrain?.(t);
              },
              onStation: (s) => h().onStation?.(s),
              onLabelPick: (name) => h().onLabelPick?.(name),
              onVehicle: (id) => h().onVehicle?.(id),
              onStop: (i) => h().onStop?.(i),
              labelHost: el,
              theme: resolvedTheme,
              view,
              onReady: () => setState("ready"),
            });
            engineRef.current = engine;
            elRef.current = el;
            setCount(engine.trains().length);
          })
          .catch((err: unknown) => {
            if (cancelled) return;
            console.error("rail3d: could not start", err);
            setError(err instanceof Error ? err.message : "Could not load the 3D map.");
            setState("error");
          });
      },
      { rootMargin: "300px" },
    );
    io.observe(box);
    return () => {
      cancelled = true;
      io.disconnect();
    };
    // No dependencies: the callbacks go through cb, so a parent re-render must not tear down and
    // rebuild the whole scene.
  }, []);

  // Drive the clock. Live mode ticks once a second; a fixed clock re-renders when it changes.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let raf = 0;
    let last = -1;
    let frames = 0;

    // Every frame, on fractional seconds: whole seconds made every train jump once a second.
    const tick = () => {
      if (!engine.visible()) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const live = nowLocal();
      const now = clockSeconds ?? ((Date.now() / 1000 + 8 * 3600) % 86400);
      if (now !== last) {
        last = now;
        engine.setTime(now, weekday ?? live.weekday);
        const n = engine.trains().length;
        setCount((prev) => (prev === n ? prev : n));
        const f = followRef.current;
        if (f?.bus && ++frames % 15 === 0) {
          const v = vehiclesRef.current?.find((x) => x.id === f.id);
          if (!v) {
            engine.followVehicle(null); // left the feed
            setFollow(null);
          } else {
            setLost(engine.following() !== f.id);
            setFollowText(`Bas ${v.label}${v.speed != null ? ` · ${Math.round(v.speed * 3.6)} km/j` : ""}`);
          }
        } else if (f && ++frames % 15 === 0) {
          const t = engine.trains().find((x) => x.id === f.id);
          const left = t && f.stop >= 0 ? t.dir.stopAlong[f.stop] - t.along : Infinity;
          const off = engine.following() !== f.id;
          if (!t || (f.station && left < 30)) {
            // Arrived (or ran off its line's end): back to the station orbit - unless the user has
            // dragged away, then just let go.
            engine.followTrain(null);
            if (f.station && !off) engine.focusStation(f.station);
            setFollow(null);
          } else {
            setLost(off);
            const km = Number.isFinite(left) ? ` · ${(left / 1000).toFixed(1)} km lagi` : "";
            setFollowText(`${t.line.name} ke ${headTo(t.dir.headsign)} · ${t.kmh} km/j${km}`);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, clockSeconds, weekday]);

  useEffect(() => engineRef.current?.setTheme(resolvedTheme), [state, resolvedTheme]);
  useEffect(() => {
    if (me) engineRef.current?.showMe(me.lng, me.lat);
  }, [state, me]);
  useEffect(() => engineRef.current?.setView(view), [state, view]);
  useEffect(() => engineRef.current?.setLabelsVisible(labelsOn), [state, labelsOn]);
  useEffect(() => engineRef.current?.setUnderground(under), [state, under]);
  useEffect(() => engineRef.current?.setRoute(route), [state, route]);
  useEffect(() => engineRef.current?.setStops(stops), [state, stops]);
  useEffect(() => engineRef.current?.setRailDim(dim), [state, dim]);
  useEffect(() => engineRef.current?.setStopNamesVisible(stopNames), [state, stopNames]);
  useEffect(() => {
    if (vehicles) engineRef.current?.setVehicles(vehicles);
  }, [state, vehicles]);
  useEffect(() => {
    if (bus) engineRef.current?.focusVehicle(vehicle);
  }, [state, vehicle, bus]);
  useEffect(() => {
    engineRef.current?.focusStation(focus);
    setFollow(null);
  }, [state, focus]);

  const startFollow = (id: string, station: string | null, stop = -1, isBus = false) => {
    if (isBus) engineRef.current?.followVehicle(id);
    else engineRef.current?.followTrain(id);
    setFollowText("");
    setLost(false);
    setFollow({ id, station, stop, bus: isBus });
  };
  const stopFollow = () => {
    engineRef.current?.followTrain(null);
    engineRef.current?.followVehicle(null);
    setFollow(null);
  };
  // Another bus picked (or none): stop following the old one.
  useEffect(() => {
    if (followRef.current?.bus && followRef.current.id !== vehicle) stopFollow();
  }, [vehicle]); // eslint-disable-line react-hooks/exhaustive-deps
  // One button per direction (and per line at an interchange): the next train each way. Refreshed
  // every few seconds while a station is focused, since trains come and go.
  const [nextTrains, setNextTrains] = useState<{ train: Train; stop: number }[]>([]);
  useEffect(() => {
    if (!focus || follow || state !== "ready") return setNextTrains([]);
    const read = () => setNextTrains(engineRef.current?.nextTrainsTo(focus).slice(0, 4) ?? []);
    read();
    const id = setInterval(read, 5000);
    return () => clearInterval(id);
  }, [focus, follow, state]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    for (const id of engine.lineIds()) engine.setLineVisible(id, !line || id === line);
  }, [state, line]);

  // On unmount keep the engine for the next Rail3D (an operator switch mounts one in the same commit);
  // if none takes it, dispose. A layout cleanup: it runs before the new Rail3D's layout effect.
  useLayoutEffect(
    () => () => {
      const engine = engineRef.current;
      const el = elRef.current;
      engineRef.current = null;
      if (!engine || !el) return;
      el.remove();
      const k = (kept = { el, engine, claimed: false });
      setTimeout(() => {
        if (k.claimed || kept !== k) return;
        kept = null;
        engine.dispose();
      }, 0);
    },
    [],
  );

  return (
    // relative + overflow-hidden always, whatever className the page passes: the canvas host and the
    // station labels are absolutely positioned and must clip to this box.
    <div ref={rootRef} className={cn("relative overflow-hidden", className)}>
      <div ref={host} className="absolute inset-0" aria-label="Peta rel 3D" role="img" />

      {state !== "ready" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-gray-100/60 text-sm text-gray-700 dark:bg-gray-950/40 dark:text-white">
          {state === "error" ? error : "Memuatkan peta 3D…"}
        </div>
      )}

      {state === "ready" && (
        <>
          {/* Under the page toolbar (--map-bar), right side (the left is the page's card column): the
            tool row; below it the Lapisan panel. The follow card goes to the card column. */}
          <div ref={toolsRef} className="pointer-events-none absolute top-[calc(var(--map-bar,0px)+0.75rem)] right-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2 md:max-w-[calc(100%-22.5rem)]">
            {/* Phones: one row you swipe sideways, so the tools never cover the map. */}
            <div className="flex max-w-full items-center gap-2 overflow-x-auto *:shrink-0 *:pointer-events-auto max-md:pointer-events-auto">
              <MapThemeToggle lang="ms" preference={preference} onCycle={cycle} />
              {(
                bus
                  ? ([["fit", "Semua bas"]] as const)
                  : ([
                    ["core", "Pusat bandar"],
                    ["fit", "Seluruh lembah"],
                  ] as const)
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={camView === v}
                  onClick={() => {
                    setCamView(v);
                    engineRef.current?.[v]();
                  }}
                  className={PILL}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={locating === "…"}
                onClick={() => {
                  setLocating("…");
                  locateOnce().then(
                    (c) => {
                      setLocating("");
                      engineRef.current?.showMe(c.longitude, c.latitude);
                    },
                    (err) => setLocating(geoErrorText(err)),
                  );
                }}
                className={PILL}
                aria-live="polite"
              >
                <span className="size-2 rounded-full bg-sky-500" aria-hidden="true" />
                {locating === "…" ? "Mencari lokasi…" : locating || "Lokasi saya"}
              </button>
              <button type="button" aria-expanded={layersOpen} aria-pressed={layersOpen} onClick={() => setLayersOpen(!layersOpen)} className={PILL}>
                <Layers className="size-3.5" />
                Lapisan
              </button>
              {onFullscreen && (
                <button
                  type="button"
                  aria-pressed={fullscreen}
                  onClick={() => onFullscreen(!fullscreen)}
                  className={PILL}
                  aria-label={fullscreen ? "Keluar skrin penuh" : "Skrin penuh"}
                  title={fullscreen ? "Keluar skrin penuh (Esc)" : "Skrin penuh"}
                >
                  {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                </button>
              )}
            </div>
          </div>

          {/* Lapisan: a panel under the tool row from md; below md a sheet from the right, over a
            backdrop that closes it. */}
          {layersOpen && (
            <>
              <button type="button" aria-label="Tutup lapisan" onClick={() => setLayersOpen(false)} className="absolute inset-0 z-40 cursor-default bg-gray-950/30 md:hidden" />
              <div
                className={cn(
                  CARD,
                  "absolute z-40 overflow-y-auto overscroll-contain p-2",
                  "max-md:inset-y-0 max-md:right-0 max-md:w-[min(20rem,85%)] max-md:rounded-r-none max-md:pt-[max(0.5rem,env(safe-area-inset-top))] max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))]",
                  "md:top-[calc(var(--map-bar,0px)+3.5rem)] md:right-3 md:z-10 md:max-h-[calc(100%-var(--map-bar,0px)-6rem)] md:w-72",
                )}
                role="dialog"
                aria-label="Lapisan peta"
              >
                <div className="flex items-center justify-between pb-1 pl-1.5">
                  <p className="text-sm font-semibold">Lapisan</p>
                  <button
                    type="button"
                    onClick={() => setLayersOpen(false)}
                    aria-label="Tutup"
                    className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {bus ? (
                  <Toggle on={stopNames} onChange={setStopNames} label="Nama hentian bas" />
                ) : (
                  <Toggle
                    on={labelsOn}
                    onChange={setLabelsOn}
                    label="Nama stesen"
                  />
                )}
                <Toggle
                  on={under}
                  onChange={setUnder}
                  label="Bawah tanah"
                  hint="Terowong dan stesen bawah tanah, tembus bangunan"
                />
                <Toggle on={dim} onChange={setDim} label="Malapkan rel" hint={bus ? "Bas dan laluannya lebih jelas (auto untuk bas)" : "Perjalanan lebih jelas (auto bila dirancang)"} />
                {legend && <div className="mt-2 border-t border-gray-950/10 px-1.5 pt-2 dark:border-white/10">{legend}</div>}
              </div>
            </>
          )}

          {/* Follow card, in the page's card column under what was picked: what is being followed,
            or what can be. */}
          {cardsHost &&
            (follow || (!bus && (focus || picked)) || (bus && vehicle)) &&
            createPortal(
              <div className={cn(CARD, SHEET_CARD, "order-2 flex flex-col gap-1.5 p-2 max-md:px-4 max-md:py-3")} aria-live="polite">
                {follow ? (
                  <>
                    <p className="px-1 font-medium tabular-nums">{followText || (follow.bus ? "Mengikut bas…" : "Mengikut tren…")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {lost && (
                        <button
                          type="button"
                          className={cn(PILL, "bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-600 dark:text-white dark:hover:bg-sky-700")}
                          onClick={() => {
                            if (follow.bus) engineRef.current?.followVehicle(follow.id);
                            else engineRef.current?.followTrain(follow.id);
                            setLost(false);
                          }}
                        >
                          Ikut semula
                        </button>
                      )}
                      <button type="button" className={PILL} onClick={stopFollow}>
                        Berhenti ikut
                      </button>
                    </div>
                  </>
                ) : bus ? (
                  <button type="button" className={PILL} onClick={() => vehicle && startFollow(vehicle, null, -1, true)}>
                    Ikut bas ini
                  </button>
                ) : (
                  <>
                    {focus && <p className="px-1 text-gray-500 dark:text-gray-400">{nextTrains.length ? "Ikut tren seterusnya ke stesen ini" : "Tiada tren menghampiri"}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {nextTrains.map(({ train, stop }) => (
                        <button key={train.id} type="button" className={PILL} onClick={() => startFollow(train.id, focus, stop)} title={`Ikut tren ${train.line.name} seterusnya ke stesen ini`}>
                          <span className="size-2 rounded-full" style={{ background: train.line.color }} aria-hidden="true" />
                          Ke {headTo(train.dir.headsign)}
                        </button>
                      ))}
                      {picked && (
                        <button type="button" className={PILL} onClick={() => startFollow(picked, null)}>
                          Ikut tren ini
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>,
              cardsHost,
            )}

          {/* Camera card, in the page's bar beside 2D/3D: phones have no right-drag or Ctrl to turn
            and tilt. */}
          {cameraHost && createPortal(
          <div className={cn(CARD, "flex gap-0.5 p-1")} role="group" aria-label="Kawalan kamera">
            {(
              [
                [Plus, "Zum masuk", { zoom: 1 }],
                [Minus, "Zum keluar", { zoom: -1 }],
                [RotateCcw, "Putar ke kiri", { bearing: -30 }],
                [RotateCw, "Putar ke kanan", { bearing: 30 }],
                ...(view === "3d"
                  ? ([
                    [ChevronUp, "Condong lagi", { pitch: 10 }],
                    [ChevronDown, "Kurang condong", { pitch: -10 }],
                  ] as const)
                  : []),
              ] as const
            ).map(([Icon, label, move]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => engineRef.current?.nudge(move)}
                className="grid size-7 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                <Icon className="size-4" />
              </button>
            ))}
            <button
              type="button"
              aria-label="Utara ke atas"
              title="Utara ke atas"
              onClick={() => engineRef.current?.north()}
              className="grid size-7 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              <Compass className="size-4" />
            </button>
          </div>, cameraHost)}
          <div className="pointer-events-none absolute right-3 bottom-8 z-10 hidden flex-col items-end gap-1 md:flex">
            {!bus && <span className={cn(PILL, "pointer-events-none tabular-nums")}>{count} tren bergerak</span>}
            <span className="hidden text-[11px] text-gray-600 sm:block dark:text-gray-300">Seret untuk anjak · klik kanan atau Ctrl + seret untuk putar dan condong · tatal untuk zum</span>
          </div>
        </>
      )}
    </div>
  );
}
