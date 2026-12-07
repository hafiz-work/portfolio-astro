// Building the static 3D geometry from the network file: guideways, tunnel bores, station markers.
//
// Everything here runs once, when the engine starts. Trains are the only thing that moves; see
// engine.ts for the frame loop and trains.ts for the timetable.
//
// Drawing decisions worth knowing:
//   - the guideway is a rectangular ribbon, not a tube; a 5 m pipe reads as plumbing next to a 3 m train
//   - a screen-space stroke is drawn on top, because at valley scale a 5 m deck is under one pixel
//   - tunnel bores are translucent tubes so the track inside stays visible through them
//   - a station is a small upright cylinder, taller when underground so it pokes out of the deck

import * as THREE from 'three';
import type { Line, Network, Station } from './network';
import { exaggerateY, stroke } from './stroke';

export const DECK_HALF = 5.4; // metres, half the guideway width at grade
const DECK_THICK = 2.2;
const TRACK_OFF = 2.4; // metres from the guideway centre to each track
const BORE_R = 3.4; // tunnel bore radius
const BORE_C = 3.0; // bore centre above track level

export type StationMarker = { mesh: THREE.Mesh; station: Station; pos: THREE.Vector3 };

export type BuiltNetwork = {
  /** One group per line, so a line can be hidden as a unit. */
  groups: Map<string, THREE.Group>;
  stations: StationMarker[];
  /** Every screen-space line material, for resize(). */
  strokeMaterials: THREE.Material[];
};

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
  const v = { x: 0, y: 0, z: 0 };

  for (const line of net.lines) {
    const group = new THREE.Group();
    group.name = line.id;
    const colour = new THREE.Color(line.color);

    for (const dir of line.directions) {
      // Depth exaggeration: a 12 m tunnel drawn at true depth is invisible next to an 8 m viaduct at
      // valley scale, so negative y is multiplied. 4x is the same default the 3D live map uses.
      const pts = dir.path.map(([x, y, z]) => new THREE.Vector3(x, exaggerateY(y, depthScale), z));

      const deck = ribbon(pts, DECK_HALF, DECK_THICK, colour);
      if (deck) group.add(deck);

      // Constant-width stroke over the deck. Without it the network vanishes at valley scale.
      // Negative y is kept: flattening it here was what made every line look like it ran at ground
      // level - a tunnel at -12 m was drawn at +6 m, the same as a viaduct.
      const flat: number[] = [];
      for (const p of pts) flat.push(p.x, p.y + 6, p.z);
      for (const [width, isCasing] of [
        [5.0, true],
        [3.2, false],
      ] as [number, boolean][]) {
        const s = stroke(flat, colour, { width, isCasing });
        if (!s) continue;
        group.add(s.line);
        strokeMaterials.push(s.material);
      }

      buildTunnels(dir, colour, group, v, depthScale);
    }

    scene.add(group);
    groups.set(line.id, group);

    // One marker per interchange: two lines at one station draw once.
    for (const s of mergeStations(line)) {
      if (seenStations.has(s.station.id)) continue;
      seenStations.add(s.station.id);
      const h = s.station.under ? 14 : 10;
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(4, 4, h, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(line.color) }),
      );
      mesh.position.set(s.station.x, exaggerateY(s.station.y, depthScale) + h / 2, s.station.z);
      group.add(mesh);
      stationMarkers.push({ mesh, station: s.station, pos: mesh.position.clone() });
    }
  }

  return { groups, stations: stationMarkers, strokeMaterials };
}

function buildTunnels(
  dir: Line['directions'][number],
  colour: THREE.Color,
  group: THREE.Group,
  v: { x: number; y: number; z: number },
  depthScale: number,
) {
  for (const [a, b] of dir.tunnels) {
    for (const side of [-1, 1]) {
      const axis: THREE.Vector3[] = [];
      const step = Math.max(4, Math.floor((b - a) / 40));
      const p = { x: 0, y: 0, z: 0 };
      for (let along = a; along <= b; along += step) {
        samplePath(dir, along, p);
        axis.push(new THREE.Vector3(p.x, exaggerateY(p.y, depthScale) + BORE_C, p.z + side * TRACK_OFF));
      }
      if (axis.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(axis, false, 'centripetal');
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, axis.length * 2, BORE_R, 8, false),
        new THREE.MeshBasicMaterial({
          color: colour,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      tube.renderOrder = 2;
      group.add(tube);
    }
  }
  void v;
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

/** Station positions for labels, across the whole network. */
export function stationPoints(net: Network) {
  const seen = new Map<string, { name: string; x: number; y: number; z: number; lines: string[] }>();
  for (const line of net.lines) {
    for (const s of line.stations) {
      const k = STATION_KEY(s.name);
      const prev = seen.get(k);
      if (prev && Math.hypot(prev.x - s.x, prev.z - s.z) < 700) {
        if (!prev.lines.includes(line.short)) prev.lines.push(line.short);
        if (s.y < prev.y) prev.y = s.y;
        continue;
      }
      seen.set(k, { name: s.name.split(' · ')[0], x: s.x, y: s.y, z: s.z, lines: [line.short] });
    }
  }
  return [...seen.values()];
}
