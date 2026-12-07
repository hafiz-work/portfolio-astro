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

// Shared track (build.ts trackRuns): Ampang + Sri Petaling share Sentul Timur-Chan Sow Lin and must
// draw it once - Sri Petaling as the guest over ~8.5 km each way; a line with no shared running
// (Kelana Jaya) has no guest run.
{
  const { loadNetwork } = await import("../src/components/pengangkutan-awam/rail3d/network.ts");
  const { trackRuns } = await import("../src/components/pengangkutan-awam/rail3d/build.ts");
  const raw = await Bun.file(new URL("../public/data/pengangkutan-awam/rel3d.json", import.meta.url)).text();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(raw)) as unknown as typeof fetch;
  const loaded = await loadNetwork();
  globalThis.fetch = realFetch;
  const t0 = performance.now();
  const guestLen = (id: string) => {
    const li = loaded.lines.findIndex((l) => l.id === id);
    return loaded.lines[li].directions.map((d) =>
      trackRuns(loaded, li, d)
        .filter((r) => r.kind === "guest")
        .reduce((sum, r) => sum + d.dist[r.to] - d.dist[r.from], 0),
    );
  };
  for (const m of guestLen("PH")) expect(m).toBeGreaterThan(8000);
  for (const m of guestLen("KJ")) expect(m).toBe(0);
  for (const m of guestLen("AG")) expect(m).toBe(0); // listed first: AG owns the shared track
  console.log(`check-rail3d: shared track ok (${Math.round(performance.now() - t0)} ms)`);
}

// Tunnels (network.ts trackOff): the two tracks sit TRACK_OFF from the centre on viaduct and spread to
// BORE_HALF inside a bore, so two 3.4 m bores side by side do not overlap.
{
  const { trackOff, TRACK_OFF, BORE_HALF } = await import("../src/components/pengangkutan-awam/rail3d/network.ts");
  const tun: [number, number][] = [[1000, 2000]];
  expect(trackOff(tun, 0)).toBe(TRACK_OFF);
  expect(trackOff(tun, 1500)).toBe(BORE_HALF);
  expect(trackOff(tun, 1000)).toBe(BORE_HALF);
  const mid = trackOff(tun, 940);
  expect(mid).toBeGreaterThan(TRACK_OFF);
  expect(mid).toBeLessThan(BORE_HALF);
  expect(BORE_HALF * 2).toBeGreaterThan(3.4 * 2); // bore centres further apart than one bore's width
  console.log("check-rail3d: twin bores ok");
}

// Shared-track phase (trains.ts PHASE): Sri Petaling trains must not sit on Ampang ones heading the
// same way. Before the phase there were 10k overlaps a day; allow a small remainder at the junction.
{
  const { loadNetwork, pointAlong } = await import("../src/components/pengangkutan-awam/rail3d/network.ts");
  const { trainsAt } = await import("../src/components/pengangkutan-awam/rail3d/trains.ts");
  const raw = await Bun.file(new URL("../public/data/pengangkutan-awam/rel3d.json", import.meta.url)).text();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(raw)) as unknown as typeof fetch;
  const loaded = await loadNetwork();
  globalThis.fetch = realFetch;
  let overlaps = 0;
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0 };
  for (let sec = 6 * 3600; sec < 23 * 3600; sec += 60) {
    const ts = trainsAt(loaded.lines, sec, 2).filter((t) => t.line.id === "AG" || t.line.id === "PH");
    for (const a of ts) for (const b of ts) {
      if (a.line.id !== "AG" || b.line.id !== "PH") continue;
      pointAlong(a.dir, a.along + 10, p);
      pointAlong(b.dir, b.along + 10, q);
      if ((p.x - a.x) * (q.x - b.x) + (p.z - a.z) * (q.z - b.z) > 0 && Math.hypot(a.x - b.x, a.z - b.z) < 100) overlaps++;
    }
  }
  expect(overlaps).toBeLessThan(400);
  console.log(`check-rail3d: shared-track phase ok (${overlaps} close passes)`);
}

// Cars (cars.ts carRotation): the car's length follows the track in 3D - pitched on a ramp - and its
// roof never rolls sideways, whichever way the ramp turns.
{
  const THREE = await import("three");
  const { carRotation } = await import("../src/components/pengangkutan-awam/rail3d/cars.ts");
  for (const [dx, dy, dz] of [[1, 0, 0], [0, 0.1, 1], [-1, -0.08, 0.3], [0.5, 0.05, -2]]) {
    const q = new THREE.Quaternion().setFromEuler(carRotation(dx, dy, dz));
    const len = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const want = new THREE.Vector3(dx, dy, dz).normalize();
    expect(len.distanceTo(want)).toBeLessThan(1e-9);
    // No roll: the car's side axis (+z) stays horizontal.
    expect(Math.abs(new THREE.Vector3(0, 0, 1).applyQuaternion(q).y)).toBeLessThan(1e-9);
  }
  console.log("check-rail3d: cars pitch with the track ok");
}

// geo.ts: local metres -> mercator and -> MapLibre's unit sphere. A point 36 km out must land within
// 15 m of the exact mercator position, and within the tangent plane's curvature (~100 m) on the
// sphere; a sign or axis mistake is tens of km.
{
  const { globeMatrix, mercatorMatrix, mercX, mercY, toLngLat } = await import("../src/components/pengangkutan-awam/rail3d/geo.ts");
  const o = { lat: 3.1478, lng: 101.6953, mPerDegLat: 110574, mPerDegLon: 111152 };
  const apply = (m: number[], [x, y, z]: number[]) => [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
  const R = 6371008.8;
  for (const [x, z] of [[30000, -20000], [-25000, 18000], [0, 0]]) {
    const [lng, lat] = toLngLat(o, x, z);
    const m = apply(mercatorMatrix(o), [x, 0, z]);
    const errM = Math.hypot(m[0] - mercX(lng), m[1] - mercY(lat)) * 2 * Math.PI * R * Math.cos((lat * Math.PI) / 180);
    expect(errM).toBeLessThan(15);
    const g = apply(globeMatrix(o), [x, 0, z]);
    const l = (lng * Math.PI) / 180;
    const p = (lat * Math.PI) / 180;
    const exact = [Math.sin(l) * Math.cos(p), Math.sin(p), Math.cos(l) * Math.cos(p)];
    expect(Math.hypot(g[0] - exact[0], g[1] - exact[1], g[2] - exact[2]) * R).toBeLessThan(150);
  }
  // Up is up on both: 100 m of height raises mercator z and moves out along the sphere normal.
  expect(apply(mercatorMatrix(o), [0, 100, 0])[2]).toBeGreaterThan(0);
  const g0 = apply(globeMatrix(o), [0, 0, 0]);
  const g1 = apply(globeMatrix(o), [0, 100, 0]);
  expect((Math.hypot(...g1) - Math.hypot(...g0)) * R).toBeCloseTo(100, 0);
  console.log("check-rail3d: geo matrices ok");
}

// A bus shelter sits on the left of travel (Malaysia drives on the left), wall further out than the roof.
{
  const { shelter } = await import("../src/components/pengangkutan-awam/rail3d/geo.ts");
  const mid = (ring: [number, number][]) => ring.slice(0, 4).reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
  // Heading north: left = west (smaller lng).
  const [roof, wall] = shelter([101.7, 3.15, "x", 0]);
  expect(mid(roof.ring)[0]).toBeLessThan(101.7);
  expect(mid(wall.ring)[0]).toBeLessThan(mid(roof.ring)[0]);
  expect(Math.abs(mid(roof.ring)[1] - 3.15)).toBeLessThan(1e-7);
  // Heading east: left = north.
  const [roofE] = shelter([101.7, 3.15, "x", 90]);
  expect(mid(roofE.ring)[1]).toBeGreaterThan(3.15);
  // 1 m off the stop, 4 m long.
  expect((101.7 - mid(roof.ring)[0]) * 111320 * Math.cos(3.15 * Math.PI / 180)).toBeCloseTo(1, 2);
  expect(Math.hypot((roof.ring[1][0] - roof.ring[0][0]) * 111320 * Math.cos(3.15 * Math.PI / 180), (roof.ring[1][1] - roof.ring[0][1]) * 110574)).toBeCloseTo(4, 2);
  console.log("check-rail3d: bus shelter ok");
}

// Buses on their route line (bus-path.ts).
{
  const { snap, pathLength, pointAt } = await import("../src/components/pengangkutan-awam/bus-path.ts");
  // An out-and-back road: east along lat 3.15000, back west along lat 3.15020 (~22 m north).
  const out: [number, number][] = [[101.70, 3.15], [101.71, 3.15]];
  const back: [number, number][] = [[101.71, 3.1502], [101.70, 3.1502]];
  const loop = [[...out, ...back]];
  // 8 m south of the east-bound side: snaps onto it, heading east.
  const s1 = snap(loop, 101.705, 3.14993)!;
  expect(s1.lat).toBeCloseTo(3.15, 6);
  expect(s1.bearing).toBeCloseTo(90, 0);
  // Right between the two sides but heading west: the west-bound side wins.
  const s2 = snap(loop, 101.705, 3.1501, 270)!;
  expect(s2.lat).toBeCloseTo(3.1502, 6);
  expect(s2.along).toBeGreaterThan(s1.along);
  // Too far off the route: no snap.
  expect(snap(loop, 101.705, 3.16)).toBeNull();
  // Metres along and back: pointAt(snap.along) is the snapped point; past the end clamps.
  const p1 = pointAt(loop[0], s1.along);
  expect(p1.lng).toBeCloseTo(101.705, 6);
  expect(p1.bearing).toBeCloseTo(90, 0);
  const end = pointAt(loop[0], pathLength(loop[0]) + 500);
  expect(end.lng).toBeCloseTo(101.70, 6);
  expect(end.lat).toBeCloseTo(3.1502, 6);
  // Round the corner: 100 m past the east end the bus is on the west-bound side, heading west.
  const corner = pointAt(loop[0], snap(loop, 101.71, 3.15)!.along + 100);
  expect(corner.bearing).toBeCloseTo(270, 0);
  console.log("check-rail3d: bus snap ok");
}
