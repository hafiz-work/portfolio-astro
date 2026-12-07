// Rail journey planner for /pengangkutan-awam (feed "rel"): pure, works only on rel.json.
// Fewest stops with a penalty per change of line - by stops, not live times.
// Adjacent = consecutive station numbers on one line (GTFS stop_ids run in line order, "KJ13");
// a transfer = the same station name on another line. Check: bun scripts/check-rail-route.ts

import { distanceKm } from "../../lib/geo";

/** Per direction: [end station id, [first, last] ("HH:MM") or null for each entry of RailService[]]. */
export type StationTimes = [string, ([string, string] | null)[]][];
export type RailStation = { id: string; name: string; lat: number; lng: number; line: string; oku: boolean; times?: StationTimes };
/** A GTFS service: the weekdays it runs (0 = Sunday) and the feed's end date (yyyymmdd). */
export type RailService = { id: string; days: number[]; until?: string | null };

const HARI = ["Ahad", "Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu"];

/**
 * First and last train at a stop on `weekday` (0 = Sunday), one row per direction, from the service
 * running that day. `label` names the days that timetable covers ("Isnin-Jumaat"); null when no
 * service runs that day or the stop has no times.
 */
/** Index (in RailService[]) of the timetable running on `weekday` (0 = Sunday); -1 for none. */
export const serviceOn = (services: RailService[] | undefined, weekday: number) => services?.findIndex((sv) => sv.days.includes(weekday)) ?? -1;

export function trainTimesOn(times: StationTimes | undefined, services: RailService[] | undefined, weekday: number) {
  const i = serviceOn(services, weekday);
  if (i < 0 || !times?.length) return null;
  const rows = times.flatMap(([to, per]) => (per[i] ? [{ to, first: per[i]![0], last: per[i]![1] }] : []));
  if (!rows.length) return null;
  const days = services![i].days;
  const label = days.length > 2 ? `${HARI[days[0]]}-${HARI[days.at(-1)!]}` : days.map((d) => HARI[d]).join(" & ");
  return { rows, label, until: services![i].until ?? null };
}
export type Leg = {
  line: string;
  from: RailStation;
  to: RailStation;
  /** The line's end station in the direction of travel ("arah ..."). */
  towards: RailStation;
  stops: number;
  path: RailStation[];
};
export type Journey = { legs: Leg[]; stops: number; transfers: number };

/** A change of line costs this many stops (walking + waiting). */
const TRANSFER = 4;

/** Station number within its line ("KJ10" -> 10, "KG18A" -> 18). */
export const seq = (id: string) => Number(id.match(/\d+/)?.[0] ?? 0);

/** Each station name once (interchanges are one row per line), sorted. */
export const stationNames = (stations: RailStation[]) => [...new Set(stations.map((s) => s.name))].sort((a, b) => a.localeCompare(b, "ms"));

const byLine = (stations: RailStation[]) => {
  const lines = new Map<string, RailStation[]>();
  for (const s of stations) lines.set(s.line, [...(lines.get(s.line) ?? []), s]);
  for (const l of lines.values()) l.sort((a, b) => seq(a.id) - seq(b.id));
  return lines;
};

export function planRoute(stations: RailStation[], fromName: string, toName: string): Journey | null {
  if (fromName === toName) return null;
  const lines = byLine(stations);
  const byId = new Map(stations.map((s) => [s.id, s]));
  const next = new Map<string, [string, number][]>();
  for (const l of lines.values())
    l.forEach((s, i) => next.set(s.id, [l[i - 1], l[i + 1]].filter(Boolean).map((n) => [n.id, 1])));
  for (const s of stations)
    for (const o of stations) if (o.name === s.name && o.id !== s.id) next.get(s.id)!.push([o.id, TRANSFER]);

  // Dijkstra from every platform of the start name. ponytail: O(n²) scan, fine for ~190 stations.
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  for (const s of stations) if (s.name === fromName) dist.set(s.id, 0);
  const done = new Set<string>();
  let end: string | undefined;
  while (true) {
    let cur: string | undefined;
    for (const [id, d] of dist) if (!done.has(id) && (cur === undefined || d < dist.get(cur)!)) cur = id;
    if (cur === undefined) return null;
    if (byId.get(cur)!.name === toName) {
      end = cur;
      break;
    }
    done.add(cur);
    for (const [n, w] of next.get(cur)!) {
      const d = dist.get(cur)! + w;
      if (d < (dist.get(n) ?? Infinity)) {
        dist.set(n, d);
        prev.set(n, cur);
      }
    }
  }

  const ids = [end];
  while (prev.has(ids[0])) ids.unshift(prev.get(ids[0])!);
  // Split the station chain into legs at each change of line.
  const legs: Leg[] = [];
  let path: RailStation[] = [];
  for (const s of ids.map((id) => byId.get(id)!)) {
    if (path.length && path[0].line !== s.line) {
      if (path.length > 1) legs.push(leg(path, lines));
      path = [];
    }
    path.push(s);
  }
  if (path.length > 1) legs.push(leg(path, lines));
  const stops = legs.reduce((n, l) => n + l.stops, 0);
  return { legs, stops, transfers: legs.length - 1 };
}

function leg(path: RailStation[], lines: Map<string, RailStation[]>): Leg {
  const from = path[0];
  const to = path.at(-1)!;
  const l = lines.get(from.line)!;
  return { line: from.line, from, to, towards: seq(to.id) > seq(from.id) ? l.at(-1)! : l[0], stops: path.length - 1, path };
}

/** The part of a line shape ([lng, lat][]) between two stations, via the nearest vertices. */
export function sliceShape(shape: [number, number][], a: { lng: number; lat: number }, b: { lng: number; lat: number }) {
  const nearest = (p: { lng: number; lat: number }) => {
    let best = 0;
    shape.forEach(([x, y], i) => {
      const [bx, by] = shape[best];
      if ((x - p.lng) ** 2 + (y - p.lat) ** 2 < (bx - p.lng) ** 2 + (by - p.lat) ** 2) best = i;
    });
    return best;
  };
  const i = nearest(a);
  const j = nearest(b);
  return i <= j ? shape.slice(i, j + 1) : shape.slice(j, i + 1).reverse();
}

/** Walking pace for the estimate: 80 m a minute (4.8 km/h), on the straight line. */
const WALK_M_PER_MIN = 80;

/**
 * The `n` nearest stations to a point, one per place (an interchange's platforms share a name; the
 * first stop with that name stands for it, as everywhere else), within `maxKm`. Straight-line
 * distance and walking minutes - an estimate, not a route.
 */
export function nearestStations(stations: RailStation[], lat: number, lng: number, n = 3, maxKm = 3) {
  const byName = new Map<string, { station: RailStation; km: number }>();
  for (const s of stations) {
    const km = distanceKm(lat, lng, s.lat, s.lng);
    const prev = byName.get(s.name);
    if (!prev) byName.set(s.name, { station: stations.find((x) => x.name === s.name)!, km });
    else if (km < prev.km) prev.km = km;
  }
  return [...byName.values()]
    .filter((x) => x.km <= maxKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, n)
    .map(({ station, km }) => ({ station, km, walkMin: Math.max(1, Math.ceil((km * 1000) / WALK_M_PER_MIN)) }));
}

/** A line's timetable for the planner (rel.json, shapes.py rail_runs): `run` = per direction, the
 * stops with minutes from the trip's first stop; `every` = per service, [start, end, gap] minutes. */
export type LineTimes = { id: string; run?: [string, number][][]; every?: [number, number, number][][] };

/** Walking between platforms at a change, on top of the wait for the next train. */
export const CHANGE_WALK_MIN = 3;

/** Minutes from one stop to another on a line: the direction that reaches `toId` after `fromId`. */
export function legMinutes(line: LineTimes | undefined, fromId: string, toId: string): number | null {
  for (const run of line?.run ?? []) {
    const a = run.findIndex(([id]) => id === fromId);
    const b = run.findIndex(([id]) => id === toId);
    if (a >= 0 && b > a) return run[b][1] - run[a][1];
  }
  return null;
}

/**
 * Scheduled minutes for a journey leaving at `startAt` (minutes after midnight) on service `service`:
 * each leg's running time, and at each change a platform walk plus half the line's gap between
 * trains at that moment. `outside` = a change falls outside that line's service hours (no wait
 * counted for it). Null when a leg has no running time.
 */
export function journeyMinutes(journey: Journey, lines: LineTimes[], service: number, startAt: number) {
  let total = 0;
  let outside = false;
  const legs: { ride: number; wait: number }[] = [];
  for (const [i, l] of journey.legs.entries()) {
    const line = lines.find((x) => x.id === l.line);
    let wait = 0;
    if (i > 0) {
      const at = (startAt + total) % 1440;
      const gap = line?.every?.[service]?.find(([s, e]) => at >= s && at < e)?.[2];
      if (gap == null) outside = true;
      wait = CHANGE_WALK_MIN + (gap == null ? 0 : Math.ceil(gap / 2));
    }
    const ride = legMinutes(line, l.from.id, l.to.id);
    if (ride == null) return null;
    legs.push({ ride, wait });
    total += wait + ride;
  }
  return { total, legs, outside };
}

/** "HH:MM" -> minutes after midnight; before 03:00 counts as the night after (24:00+), as GTFS does. */
export const timetableMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return (h < 3 ? h + 24 : h) * 60 + m;
};

/**
 * The latest time (minutes after midnight, past 1440 after midnight) to leave the journey's first
 * station on service `service` and still make every connection: worked back from the last leg -
 * each leg's last train from its station (StationTimes), and early enough to ride it to the change
 * and walk CHANGE_WALK_MIN to the next leg's last train. Null when a leg has no times.
 */
export function lastDeparture(journey: Journey, lines: LineTimes[], service: number): number | null {
  let next = Infinity;
  for (let k = journey.legs.length - 1; k >= 0; k--) {
    const leg = journey.legs[k];
    const line = lines.find((l) => l.id === leg.line);
    const ride = legMinutes(line, leg.from.id, leg.to.id);
    // The direction this leg rides: the run passing `from` before `to`; its last stop names it.
    const run = line?.run?.find((r) => {
      const a = r.findIndex(([id]) => id === leg.from.id);
      return a >= 0 && r.findIndex(([id]) => id === leg.to.id) > a;
    });
    const last = leg.from.times?.find(([end]) => end === run?.at(-1)?.[0])?.[1][service]?.[1];
    if (ride == null || !last) return null;
    next = Math.min(timetableMin(last), next - CHANGE_WALK_MIN - ride);
  }
  return next;
}
