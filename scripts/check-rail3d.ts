// bun scripts/check-rail3d.ts - the 3D network file (public/data/pengangkutan-awam/rel3d.json),
// produced by scripts/pengangkutan-awam/shapes3d.py.
//
// Five assertions catch nearly every real breakage: a mismatched parallel array, an unsorted
// distance list, a tunnel range outside the path, a stop id that is not on its line, and a
// timetable whose stop offsets do not line up with the stop list. If this passes, the 3D engine
// can trust the file.
import { expect } from "bun:test";

type Service = { stops: [number, number][]; windows: [number, number, number][] };
type Direction = {
  headsign: string;
  path: [number, number, number][];
  dist: number[];
  stopIds: string[];
  stopAlong: number[];
  tunnels: [number, number][];
  services: Record<string, Service>;
};
type Station = { id: string; name: string; x: number; z: number; y: number; under: boolean; oku: boolean };
type Line = {
  id: string;
  short: string;
  name: string;
  ends: string;
  color: string;
  mode: string;
  directions: Direction[];
  stations: Station[];
};
type Net = {
  origin: { lat: number; lng: number; mPerDegLat: number; mPerDegLon: number };
  generated: string;
  attribution: string;
  heightsFrom: "osm" | "estimated";
  lines: Line[];
};

const url = new URL("../public/data/pengangkutan-awam/rel3d.json", import.meta.url);
const net = (await Bun.file(url).json()) as Net;

// ---------------------------------------------------------------- shape of the file

expect(net.origin, "origin present").toBeTruthy();
expect(net.origin.mPerDegLat, "mPerDegLat").toBeGreaterThan(100_000);
expect(net.origin.mPerDegLon, "mPerDegLon").toBeGreaterThan(100_000);
expect(net.origin.mPerDegLat === net.origin.mPerDegLon, "two distinct scale factors").toBe(false);
expect(net.attribution.includes("OpenStreetMap"), "OSM attribution").toBe(true);
expect(net.attribution.includes("data.gov.my"), "data.gov.my attribution").toBe(true);
expect(net.generated, "generated date").toMatch(/^\d{4}-\d{2}-\d{2}$/);

// ---------------------------------------------------------------- the network

expect(net.lines.length, "8 Rapid Rail lines").toBe(8);

const lineIds = new Set(net.lines.map((l) => l.id));
expect(lineIds.size, "line ids unique").toBe(net.lines.length);

let directions = 0;
let stations = 0;
let tunnelRuns = 0;
let pathPoints = 0;

for (const line of net.lines) {
  const tag = line.short;

  // every line is a real line with the fields the engine reads
  expect(line.color, `${tag} colour`).toMatch(/^#[0-9a-fA-F]{6}$/);
  expect(line.mode, `${tag} mode`).toBeTruthy();
  expect(line.directions.length, `${tag} at least one direction`).toBeGreaterThan(0);

  const stationIds = new Set(line.stations.map((s) => s.id));
  expect(stationIds.size, `${tag} station ids unique`).toBe(line.stations.length);

  for (const s of line.stations) {
    expect(Number.isFinite(s.x), `${tag}/${s.id} x`).toBe(true);
    expect(Number.isFinite(s.z), `${tag}/${s.id} z`).toBe(true);
    expect(Number.isFinite(s.y), `${tag}/${s.id} y`).toBe(true);
    // `under` must agree with the drawn height, or the card will lie about the station
    expect(s.under, `${tag}/${s.id} under matches y`).toBe(s.y < -3);
    // the metric plane puts the valley within about 60 km of the origin
    expect(Math.abs(s.x), `${tag}/${s.id} x within the plane`).toBeLessThan(80_000);
    expect(Math.abs(s.z), `${tag}/${s.id} z within the plane`).toBeLessThan(80_000);
  }

  for (const d of line.directions) {
    directions++;
    const dirTag = `${tag} ${d.headsign.slice(0, 28)}`;

    // assertion 1: the three parallel arrays
    expect(d.stopIds.length, `${dirTag} stopIds vs stopAlong`).toBe(d.stopAlong.length);
    expect(d.path.length, `${dirTag} path vs dist`).toBe(d.dist.length);
    expect(d.path.length, `${dirTag} has enough points`).toBeGreaterThan(2);

    // assertion 2: distances ascend from zero
    expect(d.dist[0], `${dirTag} dist starts at 0`).toBe(0);
    for (let i = 1; i < d.dist.length; i++) {
      if (!(d.dist[i] > d.dist[i - 1])) {
        throw new Error(`${dirTag}: dist not ascending at ${i} (${d.dist[i - 1]} -> ${d.dist[i]})`);
      }
    }

    // assertion 2b: the total length is a plausible rail line, not a scrambled path.
    // A shape sorted as strings instead of integers jumps across the city - the Kelana Jaya line
    // measured 1,888 km when shape_pt_sequence was compared as text. The longest real line here is
    // the Putrajaya MRT at about 57 km, so anything past 80 km means the points are out of order.
    const lengthKm = d.dist.at(-1)! / 1000;
    expect(lengthKm, `${dirTag} total length is plausible`).toBeLessThan(80);
    expect(lengthKm, `${dirTag} total length is not a stub`).toBeGreaterThan(1);

    // assertion 2c: no single step is absurd. Points are metres apart; a 5 km step between
    // consecutive shape points is a data fault, not a curve.
    let maxStep = 0;
    for (let i = 1; i < d.dist.length; i++) maxStep = Math.max(maxStep, d.dist[i] - d.dist[i - 1]);
    expect(maxStep, `${dirTag} largest step between points`).toBeLessThan(2_000);

    // assertion 3: tunnels lie inside the path and are not degenerate
    for (const [a, b] of d.tunnels) {
      expect(a, `${dirTag} tunnel start >= 0`).toBeGreaterThanOrEqual(0);
      expect(b, `${dirTag} tunnel end <= length`).toBeLessThanOrEqual(d.dist.at(-1)!);
      expect(b - a, `${dirTag} tunnel has length`).toBeGreaterThan(10);
    }
    tunnelRuns += d.tunnels.length;

    // assertion 4: every stop exists on this line and its distance is on the path
    for (let i = 0; i < d.stopIds.length; i++) {
      const sid = d.stopIds[i];
      expect(stationIds.has(sid), `${dirTag} stop ${sid} is on this line`).toBe(true);
      const along = d.stopAlong[i];
      expect(along, `${dirTag} stop ${sid} along >= 0`).toBeGreaterThanOrEqual(0);
      expect(along, `${dirTag} stop ${sid} along <= length`).toBeLessThanOrEqual(d.dist.at(-1)!);
      if (i > 0) {
        expect(along, `${dirTag} stops in path order (${sid})`).toBeGreaterThanOrEqual(d.stopAlong[i - 1]);
      }
    }

    // assertion 5: every service's stops line up with the stop list
    const services = Object.keys(d.services);
    expect(services.length, `${dirTag} has at least one service`).toBeGreaterThan(0);
    for (const key of services) {
      expect(["weekday", "saturday", "sunday"].includes(key), `${dirTag} service name "${key}"`).toBe(true);
      const svc = d.services[key];
      expect(svc.stops.length, `${dirTag}/${key} stops align`).toBe(d.stopIds.length);

      // arrival <= departure at every stop, and monotonic along the run.
      // The first stop's arrival is NEGATIVE (typically -18 s): offsets are measured from the
      // trip's first departure, and a train arrives at the terminus it starts from slightly
      // before it leaves. Only entries after the first must be non-decreasing.
      for (let si = 0; si < svc.stops.length; si++) {
        const [arr, dep] = svc.stops[si];
        expect(dep, `${dirTag}/${key} dep >= arr at stop ${si}`).toBeGreaterThanOrEqual(arr);
        if (si === 0) {
          expect(dep, `${dirTag}/${key} first departure is offset 0`).toBe(0);
          expect(arr, `${dirTag}/${key} first arrival at or before departure`).toBeLessThanOrEqual(0);
        } else {
          expect(arr, `${dirTag}/${key} arr after previous dep at stop ${si}`).toBeGreaterThanOrEqual(
            svc.stops[si - 1][1],
          );
        }
      }

      expect(svc.windows.length, `${dirTag}/${key} has windows`).toBeGreaterThan(0);
      for (const [start, end, headway] of svc.windows) {
        expect(start, `${dirTag}/${key} window start < end`).toBeLessThan(end);
        expect(headway, `${dirTag}/${key} headway >= 1`).toBeGreaterThanOrEqual(1);
        expect(start, `${dirTag}/${key} window within a day`).toBeLessThan(36 * 3600);
        expect(end, `${dirTag}/${key} window within a day`).toBeLessThanOrEqual(36 * 3600);
      }
    }

    pathPoints += d.path.length;
  }
  stations += line.stations.length;
}

// ---------------------------------------------------------------- totals, recorded so a
// regeneration that silently loses data fails here instead of in the engine.

expect(net.lines.length, "line count").toBe(8);
expect(directions, "direction count").toBe(16);
expect(stations, "station records").toBe(187);
// 7,280 points across 16 directions, measured from the feed. The band is wide enough to survive a
// shape refresh and tight enough to catch a direction that failed to load.
expect(pathPoints, "path points").toBeGreaterThan(6_000);
expect(pathPoints, "path points").toBeLessThan(9_000);

// A tunnel-less network is only correct if OSM was unavailable. If OSM was read, the MRT lines
// must show tunnels - they are underground through the city centre.
if (net.heightsFrom === "osm") {
  const tunnelled = net.lines.filter((l) => l.directions.some((d) => d.tunnels.length > 0));
  expect(tunnelled.length, "lines with tunnels when OSM was read").toBeGreaterThan(0);
} else {
  expect(tunnelRuns, "no tunnels when heights are estimated").toBe(0);
  console.log("check-rail3d: heights are estimated (OSM unavailable) - tunnel assertions skipped");
}

console.log(
  `check-rail3d: ok ${net.lines.length} lines, ${directions} directions, ${stations} stations, ` +
    `${pathPoints} path points, ${tunnelRuns} tunnel runs, heights from ${net.heightsFrom}`,
);
