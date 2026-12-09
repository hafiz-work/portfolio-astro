// Trains as cars: the real formation per line, a livery painted on a canvas, laid along the track.
//
// One InstancedMesh per line (its livery is one texture), sized for that line's busiest moment, so a
// frame is a matrix write per car and one draw call per line.

import * as THREE from 'three';
import { pointAlong, type Line } from './network';
import { exaggerateY } from './stroke';
import type { Train } from './trains';

/** Cars x car length in metres, per line - the published formations. */
const CONSIST: Record<string, [number, number]> = {
  AG: [6, 14],
  PH: [6, 14],
  KJ: [4, 17.5],
  KGL: [4, 22.5],
  PYL: [4, 22.5],
  MR: [4, 11.5],
  BRT: [1, 12],
  SA: [3, 18],
};
// Drawn wider and taller than real (~2.7 x 3.8 m) so a car reads from a few km up.
const WIDTH = 4.2;
const HEIGHT = 4.6;
const GAP = 0.4;
const PER_LINE = 160; // trains a line can show at once; the busiest has ~60

export type Cars = {
  paint: (trains: Train[], depthScale: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
};

export function createCars(lines: Line[], scene: THREE.Scene): Cars {
  const group = new THREE.Group();
  group.name = 'cars';
  scene.add(group);
  const meshes = new Map<string, { mesh: THREE.InstancedMesh; cars: number; len: number }>();
  const textures: THREE.Texture[] = [];

  for (const line of lines) {
    const [cars, len] = CONSIST[line.id] ?? [4, 18];
    const side = livery(line.color);
    const end = cab(line.color);
    textures.push(side, end);
    const body = new THREE.MeshLambertMaterial({ color: 0xe8ecf0 });
    const face = new THREE.MeshLambertMaterial({ map: end });
    // BoxGeometry face order: +x, -x (ends), +y (roof), -y, +z, -z (sides). Every car end gets the
    // cab face: the inner ones sit 0.4 m from the next car and are hidden, the outer two are the
    // train's front and back - and either can lead.
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(len, HEIGHT, WIDTH),
      [face, face, new THREE.MeshLambertMaterial({ color: 0xb8c0c8 }), body, new THREE.MeshLambertMaterial({ map: side }), new THREE.MeshLambertMaterial({ map: side })],
      PER_LINE * cars,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.set(line.id, { mesh, cars, len });
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const euler = new THREE.Euler(0, 0, 0, 'YZX');
  const front = { x: 0, y: 0, z: 0 };
  const back = { x: 0, y: 0, z: 0 };
  const used = new Map<string, number>();

  return {
    paint(trains, depthScale) {
      used.clear();
      for (const t of trains) {
        const entry = meshes.get(t.line.id);
        if (!entry) continue;
        const { mesh, cars, len } = entry;
        let c = used.get(t.line.id) ?? 0;
        if (c + cars > mesh.instanceMatrix.count) continue;
        // Laid backwards from the front, each car on its own chord, so a consist bends with the
        // curve. The front is clamped so a train at a terminus never pokes off the end of the track.
        const pitch = len + GAP;
        const total = pitch * cars;
        const end = t.dir.dist[t.dir.dist.length - 1];
        const head = Math.min(end, Math.max(total, t.along + total / 2));
        for (let k = 0; k < cars; k++) {
          pointAlong(t.dir, head - k * pitch, front);
          pointAlong(t.dir, head - k * pitch - len, back);
          // Turned along the car's own chord in 3D, so it pitches with ramps and portals instead of
          // staying level and cutting through the track. Heights use the drawn (exaggerated) y.
          const fy = exaggerateY(front.y, depthScale);
          const by = exaggerateY(back.y, depthScale);
          q.setFromEuler(carRotation(front.x - back.x, fy - by, front.z - back.z, euler));
          pos.set((front.x + back.x) / 2, (fy + by) / 2 + HEIGHT / 2 + 0.6, (front.z + back.z) / 2);
          mesh.setMatrixAt(c++, m.compose(pos, q, one));
        }
        used.set(t.line.id, c);
      }
      for (const [id, { mesh }] of meshes) {
        mesh.count = used.get(id) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    setVisible(visible) {
      group.visible = visible;
    },
    dispose() {
      for (const { mesh } of meshes.values()) {
        mesh.geometry.dispose();
        for (const mat of mesh.material as THREE.Material[]) mat.dispose();
      }
      for (const t of textures) t.dispose();
      group.removeFromParent();
    },
  };
}

/**
 * Rotation for a car whose length (+x) runs along (dx, dy, dz): yaw about y, then pitch about the
 * car's own z - so it tilts on a ramp but never rolls. (setFromUnitVectors from +x would roll a car
 * on a curving ramp.)
 */
export function carRotation(dx: number, dy: number, dz: number, out = new THREE.Euler(0, 0, 0, 'YZX')) {
  return out.set(0, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), 'YZX');
}

/** A cab end: windscreen, destination band, line-colour nose, headlights and tail lights. */
export function cab(hex: string): THREE.CanvasTexture {
  const w = 64;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#eef1f4';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#111a24'; // destination display
  g.fillRect(14, 6, 36, 5);
  g.fillStyle = '#f5b83d';
  g.fillRect(18, 7, 28, 3);
  g.fillStyle = '#1f2a36'; // windscreen
  g.fillRect(6, 13, 52, 20);
  g.fillStyle = '#5d7a94';
  g.fillRect(9, 15, 46, 16);
  g.fillStyle = hex; // nose band in the line colour
  g.fillRect(0, 36, w, 10);
  g.fillStyle = '#fff8d6'; // headlights
  g.fillRect(7, 49, 8, 5);
  g.fillRect(49, 49, 8, 5);
  g.fillStyle = '#d93b3b'; // tail lights
  g.fillRect(17, 50, 4, 3);
  g.fillRect(43, 50, 4, 3);
  g.fillStyle = '#3a4350'; // coupler / skirt
  g.fillRect(0, 57, w, 7);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The side of one car: white body, dark window band, doors, the line's stripe, grey skirt. */
export function livery(hex: string): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#eef1f4';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#c4cbd2'; // roof edge
  g.fillRect(0, 0, w, 5);
  g.fillStyle = '#1f2a36'; // window band
  g.fillRect(0, 12, w, 20);
  g.fillStyle = '#5d7a94'; // glass
  for (let x = 8; x < w; x += 22) g.fillRect(x, 15, 14, 14);
  g.fillStyle = hex; // line stripe
  g.fillRect(0, 36, w, 8);
  g.fillStyle = '#3a4350'; // skirt
  g.fillRect(0, 54, w, 10);
  g.strokeStyle = '#7d8894'; // doors
  g.lineWidth = 2;
  for (const x of [w * 0.2, w * 0.5, w * 0.8]) g.strokeRect(x - 9, 12, 18, 40);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
