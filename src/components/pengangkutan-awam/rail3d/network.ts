// Reading the 3D network file and turning it into what the engine needs.
//
// rel3d.json (scripts/pengangkutan-awam/shapes3d.py) is metres from one origin. This module is the
// only place that knows the file's shape; everything downstream works with the parsed result.

export type Service = {
  /** [arriveSeconds, departSeconds] offsets from the direction's first departure. */
  stops: [number, number][];
  /** [startSeconds, endSeconds, headwaySeconds]. A single scheduled train is [t, t+1, 1]. */
  windows: [number, number, number][];
};

export type Direction = {
  headsign: string;
  /** [x, y, z] triples: metres east, up, south. y is negative underground. */
  path: [number, number, number][];
  /** Cumulative metres along `path`, same length. */
  dist: number[];
  stopIds: string[];
  /** Metres along `path` for each stop, same length as stopIds. */
  stopAlong: number[];
  /** [startMetres, endMetres] runs drawn as tunnels. */
  tunnels: [number, number][];
  services: Record<string, Service>;
};

export type Station = {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  under: boolean;
  oku: boolean;
};

export type Line = {
  id: string;
  short: string;
  name: string;
  ends: string;
  color: string;
  mode: string;
  directions: Direction[];
  stations: Station[];
};

export type Network = {
  origin: { lat: number; lng: number; mPerDegLat: number; mPerDegLon: number };
  generated: string;
  attribution: string;
  heightsFrom: 'osm' | 'estimated';
  lines: Line[];
};

export type ServiceKey = 'weekday' | 'saturday' | 'sunday';

/** Which timetable a weekday number maps to (0 = Sunday). */
export function serviceKey(weekday: number): ServiceKey {
  return weekday === 0 ? 'sunday' : weekday === 6 ? 'saturday' : 'weekday';
}

/**
 * "From Gombak to Putra Heights" -> "Putra Heights".
 *
 * The feed writes every headsign this way. A card only has room for the destination, and "From X to Y"
 * wastes half the width repeating where the train came from.
 */
export function headTo(headsign: string): string {
  return headsign.replace(/^From .*? to /i, '').trim();
}

/** True when `seconds` falls inside a window and the window still has a train running. */
export function inWindow(window: [number, number, number], seconds: number): boolean {
  return seconds >= window[0] && seconds <= window[1];
}

let cached: Promise<Network> | null = null;

/**
 * Fetch and parse the network once per session. The promise is cached so two components mounting
 * together cannot trigger two 245 KB downloads.
 */
/** Metres from the line's centre to each direction's track. */
export const TRACK_OFF = 2.3;
/** In a tunnel each track has its own bore, centres 7 m apart (KL MRT twin bores). */
export const BORE_HALF = 3.5;
/** Metres over which the tracks ease apart before a portal, so they enter the bores, not the wall. */
const SPREAD = 120;

/** Offset from the centreline at `along`: TRACK_OFF on viaduct, BORE_HALF in a tunnel, smoothstep between. */
export function trackOff(tunnels: [number, number][], along: number): number {
  let o = TRACK_OFF;
  for (const [t0, t1] of tunnels) {
    const d = along < t0 ? t0 - along : along > t1 ? along - t1 : 0;
    if (d < SPREAD) {
      const k = 1 - d / SPREAD;
      o = Math.max(o, TRACK_OFF + (BORE_HALF - TRACK_OFF) * k * k * (3 - 2 * k));
    }
  }
  return o;
}

/**
 * Moves a direction's path sideways to the left of travel (Malaysian rail runs on the left), in place.
 * GTFS gives both directions the same centreline; without this both tracks, trains and bores draw on
 * top of each other. `dist` is unchanged: 2 m sideways does not change length measurably.
 */
export function offsetLeft(path: [number, number, number][], off: number | ((i: number) => number)) {
  const n = path.length;
  if (n < 2) return;
  const shifted = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz) || 1;
    const o = typeof off === 'number' ? off : off(i);
    // Left of travel with x east and z south (y up): (dz, -dx).
    return [p[0] + (dz / len) * o, p[1], p[2] - (dx / len) * o] as [number, number, number];
  });
  for (let i = 0; i < n; i++) path[i] = shifted[i];
}

export function loadNetwork(url = '/data/pengangkutan-awam/rel3d.json'): Promise<Network> {
  cached ??= fetch(url, { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) throw new Error(`rel3d.json ${res.status}`);
      const data = (await res.json()) as Network;
      if (!data.lines?.length) throw new Error('rel3d.json has no lines');
      // Every downstream loop trusts these three arrays. Fail here, once, with the line named,
      // rather than three seconds later in a shader with NaN in it.
      for (const line of data.lines) {
        for (const dir of line.directions) {
          if (dir.path.length !== dir.dist.length) {
            throw new Error(`${line.short}: path ${dir.path.length} vs dist ${dir.dist.length}`);
          }
          if (dir.stopIds.length !== dir.stopAlong.length) {
            throw new Error(`${line.short}: stopIds vs stopAlong`);
          }
          offsetLeft(dir.path, (i) => trackOff(dir.tunnels, dir.dist[i]));
        }
      }
      return data;
    })
    .catch((err) => {
      cached = null; // let a retry try again
      throw err;
    });
  return cached;
}

/** The extent of every station, in metres. Used to frame the camera. */
export function networkBounds(net: Network) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const line of net.lines) {
    for (const s of line.stations) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    width: maxX - minX,
    depth: maxZ - minZ,
  };
}

/** True when a distance along a direction is inside one of its tunnel runs. */
export function inTunnel(dir: Direction, along: number): boolean {
  for (const [a, b] of dir.tunnels) if (along >= a && along <= b) return true;
  return false;
}

/**
 * Point at `along` metres down a direction's path, by binary search over `dist`.
 * Linear between points, which is right here: path points are metres apart on straights and tight
 * enough on curves that the chord error is under a metre.
 */
export function pointAlong(
  dir: Direction,
  along: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const d = dir.dist;
  const p = dir.path;
  const last = d.length - 1;
  let lo = 0;
  let hi = last;
  if (along <= 0) {
    out.x = p[0][0];
    out.y = p[0][1];
    out.z = p[0][2];
    return out;
  }
  if (along >= d[last]) {
    out.x = p[last][0];
    out.y = p[last][1];
    out.z = p[last][2];
    return out;
  }
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (d[mid] <= along) lo = mid;
    else hi = mid;
  }
  const span = d[hi] - d[lo] || 1;
  const t = (along - d[lo]) / span;
  const a = p[lo];
  const b = p[hi];
  out.x = a[0] + (b[0] - a[0]) * t;
  out.y = a[1] + (b[1] - a[1]) * t;
  out.z = a[2] + (b[2] - a[2]) * t;
  return out;
}
