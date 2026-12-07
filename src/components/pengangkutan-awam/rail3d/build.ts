// Building the static 3D geometry from the network file: guideways, tunnel bores, station markers.
//
// Everything here runs once, when the engine starts. Trains are the only thing that moves; see
// engine.ts for the frame loop and trains.ts for the timetable.
//
// Drawing decisions worth knowing:
//   - the guideway is a rectangular ribbon, not a tube; a 5 m pipe reads as plumbing next to a 3 m train
//   - a screen-space stroke is drawn on top, because at valley scale a 5 m deck is under one pixel
//   - tunnel bores are translucent tubes so the track inside stays visible through them
//   - a station sits on the track at its stop, turned with it: platforms + roof when elevated, a
//     translucent station box + shaft to the street when underground. All instanced: 4 draw calls

import * as THREE from 'three';
import { pointAlong, type Line, type Network, type Station } from './network';
import { exaggerateY, stroke } from './stroke';

export const DECK_HALF = 5.4; // metres, half the guideway width at grade
const DECK_THICK = 2.2;
const TRACK_BED_HALF = 2.4; // half a single-track bed; two of them make the guideway
const BORE_R = 3.4; // tunnel bore radius
const BORE_C = 3.0; // bore centre above track level

export type StationMarker = { station: Station; pos: THREE.Vector3 };

export type BuiltNetwork = {
  /** One group per line, so a line can be hidden as a unit. */
  groups: Map<string, THREE.Group>;
  stations: StationMarker[];
  /** Every screen-space line material, for resize(). */
  strokeMaterials: THREE.Material[];
  /** Track two lines share, drawn once: visible while any of `lines` is. */
  shared: { group: THREE.Group; lines: string[] }[];
};

const SHARE_M = 3; // a point this close to another line's track is on the same track
const SHARE_MIN = 150; // shorter overlaps are crossings, not shared running

type Run = { from: number; to: number; kind: 'own' | 'owner' | 'guest'; partner?: string };

/**
 * Splits a direction into runs: its own track, track it shares and draws (owner: the line listed
 * first in rel3d.json), and track another line already draws (guest). Same-direction tracks of two
 * lines coincide because every direction is offset to its own left (network.ts).
 */
export function trackRuns(net: Network, li: number, dir: Line['directions'][number], grid = segmentGrid(net)): Run[] {
  const tag: { kind: Run['kind']; partner?: string }[] = dir.path.map((p) => {
    const lj = nearLine(p, li, grid);
    return lj < 0 ? { kind: 'own' } : { kind: lj < li ? 'guest' : 'owner', partner: net.lines[lj].id };
  });
  const runs: Run[] = [];
  for (let i = 0; i < tag.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.kind === tag[i].kind && last.partner === tag[i].partner) last.to = i;
    else runs.push({ from: Math.max(0, i - 1), to: i, kind: tag[i].kind, partner: tag[i].partner });
  }
  // Short overlaps (a crossing, two stations side by side) stay each line's own track.
  for (const r of runs) if (r.kind !== 'own' && dir.dist[r.to] - dir.dist[r.from] < SHARE_MIN) r.kind = 'own';
  return runs;
}

type Seg = [line: number, ax: number, az: number, bx: number, bz: number];
const CELL = 50;
const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** Every track segment, bucketed by the 50 m cells it passes through: a lookup is a few segments. */
export function segmentGrid(net: Network): Map<string, Seg[]> {
  const grid = new Map<string, Seg[]>();
  net.lines.forEach((line, lj) => {
    for (const d of line.directions) {
      for (let j = 1; j < d.path.length; j++) {
        const [ax, , az] = d.path[j - 1];
        const [bx, , bz] = d.path[j];
        const seg: Seg = [lj, ax, az, bx, bz];
        const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2)) + 1;
        const seen = new Set<string>();
        for (let k = 0; k <= steps; k++) {
          const x = ax + ((bx - ax) * k) / steps;
          const z = az + ((bz - az) * k) / steps;
          // The cell and its neighbours, so a point within SHARE_M of the segment always finds it.
          for (const dx of [-SHARE_M, 0, SHARE_M]) for (const dz of [-SHARE_M, 0, SHARE_M]) seen.add(cellKey(x + dx, z + dz));
        }
        for (const key of seen) {
          const list = grid.get(key);
          if (list) list.push(seg);
          else grid.set(key, [seg]);
        }
      }
    }
  });
  return grid;
}

/** Index of the first other line with track within SHARE_M of p, or -1. */
function nearLine(p: number[], li: number, grid: Map<string, Seg[]>): number {
  let best = -1;
  for (const [lj, ax, az, bx, bz] of grid.get(cellKey(p[0], p[2])) ?? []) {
    if (lj === li || (best >= 0 && lj >= best)) continue;
    const dx = bx - ax;
    const dz = bz - az;
    const len = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[2] - az) * dz) / len));
    if (Math.hypot(p[0] - ax - t * dx, p[2] - az - t * dz) < SHARE_M) best = lj;
  }
  return best;
}

const STATION_KEY = (n: string) => n.toLowerCase().split(' · ')[0].replace(/[^a-z0-9]/g, '');

/**
 * @param depthScale multiplier for negative y. 1 draws tunnels at true depth, which is invisible at
 *   valley scale; 4 matches the live 3D map's default.
 */
export function buildNetwork(net: Network, scene: THREE.Scene, depthScale = 4): BuiltNetwork {
  const groups = new Map<string, THREE.Group>();
  const strokeMaterials: THREE.Material[] = [];
  const stationMarkers: StationMarker[] = [];
  const seenStations = new Set<string>();
  const parts: StationParts = { platform: [], roof: [], box: [], shaft: [] };
  const shared: BuiltNetwork['shared'] = [];
  const grid = segmentGrid(net);
  const sharedGroup = (a: string, b: string) => {
    let entry = shared.find((x) => x.lines.includes(a) && x.lines.includes(b));
    if (!entry) {
      entry = { group: new THREE.Group(), lines: [a, b] };
      entry.group.name = `shared-${a}-${b}`;
      scene.add(entry.group);
      shared.push(entry);
    }
    return entry.group;
  };

  net.lines.forEach((line, li) => {
    const group = new THREE.Group();
    group.name = line.id;
    const colour = new THREE.Color(line.color);

    line.directions.forEach((dir, di) => {
      // Depth exaggeration: a 12 m tunnel drawn at true depth is invisible next to an 8 m viaduct at
      // valley scale, so negative y is multiplied. 4x is the same default the 3D live map uses.
      const pts = dir.path.map(([x, y, z]) => new THREE.Vector3(x, exaggerateY(y, depthScale), z));

      // Each direction is already on its own track (network.ts offsets it), so each gets its own
      // narrow bed; side by side they make the double-track guideway. Shared track (Ampang + Sri
      // Petaling from Sentul Timur to Chan Sow Lin) is drawn once by its owner, in a group that shows
      // while either line does; the guest line adds a dashed stroke on top, as transit maps do.
      for (const run of trackRuns(net, li, dir, grid)) {
        const seg = pts.slice(run.from, run.to + 1);
        const into = run.kind === 'owner' ? sharedGroup(line.id, run.partner!) : group;
        if (run.kind !== 'guest') {
          const deck = ribbon(seg, TRACK_BED_HALF, DECK_THICK, colour);
          if (deck) into.add(deck);
        }
        // One stroke per line: two directions 4.6 m apart are the same pixels at valley scale.
        if (di !== 0) continue;
        const flat: number[] = [];
        for (const p of seg) flat.push(p.x, p.y + (run.kind === 'guest' ? 7.5 : 6), p.z);
        const passes: [number, boolean][] = run.kind === 'guest' ? [[3.2, false]] : [[5.0, true], [3.2, false]];
        for (const [width, isCasing] of passes) {
          const s = stroke(flat, colour, { width, isCasing, dashed: run.kind === 'guest' });
          if (!s) continue;
          if (run.kind === 'guest') s.line.renderOrder = 5;
          into.add(s.line);
          strokeMaterials.push(s.material);
        }
      }

      buildTunnels(dir, colour, group, depthScale);
    });

    scene.add(group);
    groups.set(line.id, group);

    // One marker per interchange: two lines at one station draw once.
    for (const s of mergeStations(line)) {
      if (seenStations.has(s.station.id)) continue;
      seenStations.add(s.station.id);
      // Shared-track stations (AG8 + SP8 Plaza Rakyat) have two ids in one place: one roof, or the
      // two z-fight. focusStation finds the kept marker by position.
      const key = STATION_KEY(s.station.name);
      if (stationMarkers.some((m) => STATION_KEY(m.station.name) === key && Math.hypot(m.station.x - s.station.x, m.station.z - s.station.z) < 5)) continue;
      const pos = placeStation(line, s.station, colour, depthScale, parts);
      stationMarkers.push({ station: s.station, pos });
    }
  });
  scene.add(stationMeshes(parts));

  return { groups, stations: stationMarkers, strokeMaterials, shared };
}

type Part = { pos: THREE.Vector3; yaw: number; size: THREE.Vector3; colour: THREE.Color };
type StationParts = Record<'platform' | 'roof' | 'box' | 'shaft', Part[]>;

const PLATFORM_LEN = { MR: 60, BRT: 40 } as Record<string, number>;
const WHITE = new THREE.Color(0xd9dee4);

/** Adds one station's parts, on the track at its stop and turned with it. Returns the pick point. */
function placeStation(line: Line, st: Station, colour: THREE.Color, depthScale: number, parts: StationParts): THREE.Vector3 {
  const dir = line.directions.find((d) => d.stopIds.includes(st.id)) ?? line.directions[0];
  const along = dir.stopAlong[dir.stopIds.indexOf(st.id)] ?? 0;
  // Centred between the two tracks: the midpoint of every direction's point at this stop.
  const here = line.directions.filter((d) => d.stopIds.includes(st.id));
  const at = here.length ? { x: 0, y: 0, z: 0 } : { x: st.x, y: st.y, z: st.z };
  for (const d of here) {
    const q = pointAlong(d, d.stopAlong[d.stopIds.indexOf(st.id)], { x: 0, y: 0, z: 0 });
    at.x += q.x / here.length;
    at.y += q.y / here.length;
    at.z += q.z / here.length;
  }
  const a = pointAlong(dir, along + 30, { x: 0, y: 0, z: 0 });
  const b = pointAlong(dir, along - 30, { x: 0, y: 0, z: 0 });
  const yaw = Math.atan2(-(a.z - b.z), a.x - b.x);
  const y = exaggerateY(at.y, depthScale);
  const len = PLATFORM_LEN[line.id] ?? 100;
  const width = DECK_HALF * 2 + 8;

  if (at.y < -3) {
    // Station box around the platforms, and a shaft up to the street - the entrance a rider walks to.
    parts.box.push({ pos: new THREE.Vector3(at.x, y + 4, at.z), yaw, size: new THREE.Vector3(len + 40, 16, width + 6), colour });
    parts.shaft.push({ pos: new THREE.Vector3(at.x, y / 2, at.z), yaw, size: new THREE.Vector3(14, -y, 14), colour });
    parts.platform.push({ pos: new THREE.Vector3(at.x, y + 0.5, at.z), yaw, size: new THREE.Vector3(len, 1.2, width - 4), colour: WHITE });
  } else {
    parts.platform.push({ pos: new THREE.Vector3(at.x, y + 0.6, at.z), yaw, size: new THREE.Vector3(len, 1.2, width), colour: WHITE });
    parts.roof.push({ pos: new THREE.Vector3(at.x, y + 9, at.z), yaw, size: new THREE.Vector3(len + 6, 1, width + 2), colour });
  }
  return new THREE.Vector3(at.x, y + 6, at.z);
}

function stationMeshes(parts: StationParts): THREE.Group {
  const group = new THREE.Group();
  group.name = 'stations';
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const material = {
    platform: new THREE.MeshLambertMaterial(),
    roof: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.9 }),
    // Translucent so the track and trains inside stay visible.
    box: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.28, depthWrite: false }),
    shaft: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false }),
  };
  for (const kind of Object.keys(parts) as (keyof StationParts)[]) {
    const list = parts[kind];
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(unit, material[kind], list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(p.pos, q.setFromAxisAngle(up, p.yaw), p.size));
      mesh.setColorAt(i, p.colour);
    });
    mesh.renderOrder = kind === 'box' || kind === 'shaft' ? 3 : 1;
    group.add(mesh);
  }
  return group;
}

const RING_EVERY = 12; // metres between lining rings, as in KLFlow

/**
 * Tunnel bores for one direction: a translucent tube on that direction's own track (network.ts
 * spreads the two tracks to 7 m apart inside tunnels, so the two bores sit side by side), plus a
 * lining ring every 12 m - the rings are what read as a tunnel rather than a pipe.
 */
function buildTunnels(
  dir: Line['directions'][number],
  colour: THREE.Color,
  group: THREE.Group,
  depthScale: number,
) {
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0 };
  const rings: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const tan = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  for (const [a, b] of dir.tunnels) {
    const axis: THREE.Vector3[] = [];
    const step = Math.max(4, Math.floor((b - a) / 60));
    for (let along = a; along <= b; along += step) {
      samplePath(dir, along, p);
      axis.push(new THREE.Vector3(p.x, exaggerateY(p.y, depthScale) + BORE_C, p.z));
    }
    if (axis.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(axis, false, 'centripetal');
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, axis.length * 2, BORE_R, 16, false),
      new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    );
    tube.renderOrder = 2;
    group.add(tube);

    for (let along = a; along <= b; along += RING_EVERY) {
      samplePath(dir, along, p);
      samplePath(dir, along + 2, q);
      tan.set(q.x - p.x, exaggerateY(q.y, depthScale) - exaggerateY(p.y, depthScale), q.z - p.z).normalize();
      quat.setFromUnitVectors(zAxis, tan);
      rings.push(m.compose(new THREE.Vector3(p.x, exaggerateY(p.y, depthScale) + BORE_C, p.z), quat, one).clone());
    }
  }
  if (!rings.length) return;
  const ring = new THREE.InstancedMesh(
    new THREE.TorusGeometry(BORE_R, 0.22, 4, 24),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.6, depthWrite: false }),
    rings.length,
  );
  rings.forEach((r, i) => ring.setMatrixAt(i, r));
  ring.renderOrder = 2;
  group.add(ring);
}

/** Local copy of pointAlong, so this module does not import the engine's copy. */
function samplePath(dir: Line['directions'][number], along: number, out: { x: number; y: number; z: number }) {
  const d = dir.dist;
  const p = dir.path;
  const last = d.length - 1;
  if (along <= 0) {
    out.x = p[0][0];
    out.y = p[0][1];
    out.z = p[0][2];
    return;
  }
  if (along >= d[last]) {
    out.x = p[last][0];
    out.y = p[last][1];
    out.z = p[last][2];
    return;
  }
  let lo = 0;
  let hi = last;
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
}

/**
 * A box-section ribbon along a path: a top face, an underside and two sides.
 *
 * Hand-built rather than TubeGeometry: the guideway is rectangular, and a tube reads as a pipe.
 */
function ribbon(pts: THREE.Vector3[], halfW: number, thick: number, colour: THREE.Color) {
  const n = pts.length;
  if (n < 2) return null;

  const left: THREE.Vector3[] = [];
  const right: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const lx = tz;
    const lz = -tx;
    left.push(new THREE.Vector3(pts[i].x + lx * halfW, pts[i].y, pts[i].z + lz * halfW));
    right.push(new THREE.Vector3(pts[i].x - lx * halfW, pts[i].y, pts[i].z - lz * halfW));
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const strip = (A: THREE.Vector3[], B: THREE.Vector3[], dyA: number, dyB: number) => {
    const base = positions.length / 3;
    for (let i = 0; i < n; i++) {
      positions.push(A[i].x, A[i].y + dyA, A[i].z, B[i].x, B[i].y + dyB, B[i].z);
    }
    for (let i = 0; i < n - 1; i++) {
      const p = base + i * 2;
      indices.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
    }
  };

  strip(left, right, 0, 0); // top
  strip(right, left, -thick, -thick); // underside
  strip(left, left, -thick, 0); // left side
  strip(right, right, 0, -thick); // right side

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colour, side: THREE.DoubleSide }));
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * One entry per station *place*: two lines at an interchange share a position, so the marker is
 * drawn once. Same merging rule as the 2D map and the planner: same normalised name, within 700 m.
 */
export function mergeStations(line: Line) {
  const out = new Map<string, { station: Station; pos: THREE.Vector3; lines: string[] }>();
  for (const s of line.stations) {
    const k = STATION_KEY(s.name);
    const existing = out.get(k);
    if (existing && Math.hypot(existing.station.x - s.x, existing.station.z - s.z) < 700) {
      if (!existing.lines.includes(line.id)) existing.lines.push(line.id);
      continue;
    }
    out.set(k, { station: s, pos: new THREE.Vector3(s.x, s.y, s.z), lines: [line.id] });
  }
  return [...out.values()];
}
