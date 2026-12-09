// rel3d.json's local metres (x east, y up, z south of the origin) -> the two worlds MapLibre draws in.
//
// A custom layer gets a mercator matrix (input: mercator 0..1, z in mercator units) and, on the globe,
// a unit-sphere matrix plus a 0..1 blend between them. Both maps below are linear, so the engine can
// blend the finished matrices exactly as MapLibre's own shaders blend positions.
//
// Pure numbers, no three/maplibre: checked by scripts/check-rail3d.ts. Matrices are column-major
// (three's Matrix4.fromArray order).

export type Origin = { lat: number; lng: number; mPerDegLat: number; mPerDegLon: number };

/** MapLibre's earth radius, metres. */
const R = 6371008.8;
const RAD = Math.PI / 180;

export function toLngLat(o: Origin, x: number, z: number): [number, number] {
  return [o.lng + x / o.mPerDegLon, o.lat - z / o.mPerDegLat];
}

export const mercX = (lng: number) => (lng + 180) / 360;
export const mercY = (lat: number) => (180 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD) / 360;

/** Local metres -> mercator. Linear about the origin; shortcut: ~7 m off at 40 km, fine for the Klang Valley. */
export function mercatorMatrix(o: Origin): number[] {
  const cos = Math.cos(o.lat * RAD);
  const ex = 1 / (360 * o.mPerDegLon);
  const sy = 1 / (360 * cos * o.mPerDegLat);
  const up = 1 / (2 * Math.PI * R * cos);
  return [ex, 0, 0, 0, 0, 0, up, 0, 0, sy, 0, 0, mercX(o.lng), mercY(o.lat), 0, 1];
}

/**
 * Local metres -> MapLibre's unit sphere (x = sin(lng)cos(lat), y = sin(lat), z = cos(lng)cos(lat)).
 * A tangent plane at the origin: 40 km out it sits ~125 m above the sphere, under a pixel at the
 * zooms where the globe is drawn (below ~12, MapLibre is flat mercator).
 */
export function globeMatrix(o: Origin): number[] {
  const l = o.lng * RAD;
  const p = o.lat * RAD;
  const kx = (Math.cos(p) * RAD) / o.mPerDegLon;
  const kz = RAD / o.mPerDegLat;
  const P = [Math.sin(l) * Math.cos(p), Math.sin(p), Math.cos(l) * Math.cos(p)];
  const E = [Math.cos(l), 0, -Math.sin(l)];
  const S = [Math.sin(l) * Math.sin(p), -Math.cos(p), Math.cos(l) * Math.sin(p)]; // minus north
  return [E[0] * kx, E[1] * kx, E[2] * kx, 0, P[0] / R, P[1] / R, P[2] / R, 0, S[0] * kz, S[1] * kz, S[2] * kz, 0, P[0], P[1], P[2], 1];
}

/** A GTFS bus stop as stops.json has it: [lng, lat, name, bearing of the route there, first bus
 * "HH:MM", last bus, [low, high] minutes between buses] - the timetable ones null when unknown. */
export type BusStop = [number, number, string, number, (string | null)?, (string | null)?, ([number, number] | null)?];

/**
 * A bus shelter as map polygons, for a fill-extrusion layer: a roof (2.5-2.8 m), a back wall
 * (0-2.5 m), a bench, and the stop sign - a pole at the kerb with a plate on top. Malaysia drives on
 * the left, so the shelter sits on the left of travel with its wall away from the road. Each
 * polygon is a [lng, lat] ring plus its base and top in metres.
 */
export function shelter([lng, lat, , bearing]: BusStop) {
  const b = bearing * RAD;
  const f = [Math.sin(b), Math.cos(b)]; // forward, (east, north)
  const l = [-f[1], f[0]]; // left of travel
  const mx = 1 / (111320 * Math.cos(lat * RAD));
  const my = 1 / 110574;
  const box = (off: number, len: number, depth: number, fwd = 0): [number, number][] => {
    const c = [l[0] * off + f[0] * fwd, l[1] * off + f[1] * fwd];
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([u, v]) => {
      const e = c[0] + f[0] * u * (len / 2) + l[0] * v * (depth / 2);
      const n = c[1] + f[1] * u * (len / 2) + l[1] * v * (depth / 2);
      return [lng + e * mx, lat + n * my] as [number, number];
    });
    return pts;
  };
  return [
    { part: 'roof', base: 2.5, top: 2.8, ring: box(1, 4, 2) },
    { part: 'wall', base: 0, top: 2.5, ring: box(1.9, 4, 0.15) },
    { part: 'bench', base: 0.4, top: 0.5, ring: box(1.6, 2.6, 0.45) },
    { part: 'pole', base: 0, top: 3.2, ring: box(0.1, 0.12, 0.12, 2.6) },
    { part: 'sign', base: 2.6, top: 3.2, ring: box(0.1, 0.6, 0.06, 2.6) },
  ];
}
