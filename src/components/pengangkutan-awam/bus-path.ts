// Buses on their route line. GPS positions drift into buildings and rivers; the route's GTFS shape is
// where the bus actually drives. snap() puts a position on the nearest stretch of the route (going
// the bus's way when it reports a heading), as metres along it; pointAt() turns metres along back into
// a point, so the map can drive the bus along the road between updates. Plain [lng, lat] in, out.

export type Path = [number, number][];
export type Snap = { path: number; along: number; lng: number; lat: number; bearing: number };

const RAD = Math.PI / 180;
const M_LAT = 110574;
const mLng = (lat: number) => 111320 * Math.cos(lat * RAD);

/** Cumulative metres along each path, computed once per path. */
const lengths = new WeakMap<Path, number[]>();
function cum(path: Path): number[] {
  let d = lengths.get(path);
  if (d) return d;
  d = [0];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    d.push(d[i - 1] + Math.hypot((b[0] - a[0]) * mLng(a[1]), (b[1] - a[1]) * M_LAT));
  }
  lengths.set(path, d);
  return d;
}

const bearingOf = (a: [number, number], b: [number, number]) =>
  ((Math.atan2((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) / RAD) % 360 + 360) % 360;
const turn = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/**
 * The nearest point on any of the paths within maxM metres, or null (off route: a depot run, a
 * detour). With a heading, segments running the other way (the opposite carriageway, an out-and-
 * back loop) cost an extra 50 m, so the bus lands on its own side.
 */
export function snap(paths: Path[], lng: number, lat: number, heading: number | null = null, maxM = 60): Snap | null {
  const mx = mLng(lat);
  let best: Snap | null = null;
  let bestCost = Infinity;
  paths.forEach((path, p) => {
    const d = cum(path);
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const ax = (a[0] - lng) * mx, ay = (a[1] - lat) * M_LAT;
      const bx = (b[0] - lng) * mx, by = (b[1] - lat) * M_LAT;
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = len2 ? Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / len2)) : 0;
      const dist = Math.hypot(ax + (bx - ax) * t, ay + (by - ay) * t);
      if (dist > maxM) continue;
      const brg = bearingOf(a, b);
      const cost = dist + (heading != null && turn(brg, heading) > 90 ? 50 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = { path: p, along: d[i - 1] + (d[i] - d[i - 1]) * t, lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, bearing: brg };
      }
    }
  });
  return best;
}

/** Length of a path in metres. */
export const pathLength = (path: Path) => {
  const d = cum(path);
  return d[d.length - 1];
};

/** The point m metres along a path (clamped to its ends), with the heading there. */
export function pointAt(path: Path, m: number): { lng: number; lat: number; bearing: number } {
  const d = cum(path);
  const want = Math.min(d[d.length - 1], Math.max(0, m));
  let i = 1;
  while (i < path.length - 1 && d[i] < want) i++;
  const [a, b] = [path[i - 1], path[i]];
  const t = d[i] > d[i - 1] ? (want - d[i - 1]) / (d[i] - d[i - 1]) : 0;
  return { lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, bearing: bearingOf(a, b) };
}
