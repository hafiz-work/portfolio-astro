// The 3D scene: renderer, camera, lights, ground, and the frame loop.
//
// Static geometry comes from build.ts, train positions from trains.ts. This file owns the three.js
// objects that live for the whole session and nothing else.
//
// Scale note, because it drives most of the visual decisions: the network spans ~39 km, so a camera
// that frames it sits ~33 km out. At that distance a 5 m guideway is under one pixel, which is why
// the lines are screen-space strokes and the trains are point sprites rather than geometry.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { buildNetwork, type BuiltNetwork } from './build';
import { networkBounds, type Network, type Station } from './network';
import { exaggerateY, setStrokeResolution } from './stroke';
import { trainsAt, pruneSpeed, type Train } from './trains';

/** Height above the track a train dot is drawn at, so it sits on the line, not in it. */
const DOT_LIFT = 8;
const MAX_TRAINS = 1200;

export type EngineOptions = {
  /** Called with the train under the pointer. */
  onPick?: (train: Train | null) => void;
  /** Called with the station under the pointer. Trains win a tie: they are smaller targets. */
  onStation?: (station: Station | null) => void;
  /** Called once the first frame has drawn. */
  onReady?: () => void;
};

export type Engine = {
  setTime: (seconds: number, weekday: number) => void;
  fit: () => void;
  resize: () => void;
  dispose: () => void;
  trains: () => Train[];
  setLineVisible: (id: string, visible: boolean) => void;
};

type SpeedEntry = { along: number; t: number; v: number };

export function createEngine(host: HTMLElement, net: Network, opts: EngineOptions = {}): Engine {
  // ---------------------------------------------------------------- renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(host.clientWidth || 1, host.clientHeight || 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x0e1520);
  scene.background = sky;

  const camera = new THREE.PerspectiveCamera(45, 1, 10, 200000);
  const bounds = networkBounds(net);
  const span = Math.max(bounds.width, bounds.depth, 4000);
  const fitDist = span * 0.85;

  // Fog scaled to the network, not guessed. A fixed 26 km far plane left the whole map grey, because
  // a fitting camera sits 33 km out.
  scene.fog = new THREE.Fog(sky, fitDist * 1.6, fitDist * 4.5);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.48; // stop just above the horizon
  controls.minDistance = 200;
  controls.maxDistance = fitDist * 2.5;

  // ---------------------------------------------------------------- lights
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a2a26, 1.2));
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.8);
  sun.position.set(-0.4, 1, 0.3).multiplyScalar(10000);
  scene.add(sun);

  // ---------------------------------------------------------------- ground
  // Flat, no imagery: the rails are the subject and the ground is a surface for them to sit on.
  const groundSize = span * 1.6;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x27303a }),
  );
  ground.position.set(bounds.cx, 0, bounds.cz);
  scene.add(ground);

  // A very quiet grid: at valley scale it is texture, not structure.
  const grid = new THREE.GridHelper(groundSize, 40, 0x2f3944, 0x252d36);
  grid.position.set(bounds.cx, 0.5, bounds.cz);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.22;
  scene.add(grid);

  // Sub-surface strata: faint sheets below the ground at the depths the network actually uses.
  // Without them an underground line floats in black; with them the eye reads the tunnel as being
  // under something. Only drawn when the data has underground track at all.
  const DEPTH_SCALE = 4;
  const depths = undergroundDepths(net, DEPTH_SCALE);
  if (depths.length) {
    const strataGroup = new THREE.Group();
    for (const depth of depths) {
      const sheet = new THREE.GridHelper(groundSize, 20, 0x1f4a63, 0x16303f);
      sheet.position.set(bounds.cx, depth, bounds.cz);
      (sheet.material as THREE.Material).transparent = true;
      (sheet.material as THREE.Material).opacity = 0.5;
      strataGroup.add(sheet);
    }
    scene.add(strataGroup);
  }

  // ---------------------------------------------------------------- static geometry
  const built: BuiltNetwork = buildNetwork(net, scene, DEPTH_SCALE);

  // ---------------------------------------------------------------- trains
  // Point sprites, not boxes: an 18 m car is far under a pixel at valley scale.
  const trainGeo = new THREE.BufferGeometry();
  const trainPos = new Float32Array(MAX_TRAINS * 3);
  const trainCol = new Float32Array(MAX_TRAINS * 3);
  trainGeo.setAttribute('position', new THREE.BufferAttribute(trainPos, 3).setUsage(THREE.DynamicDrawUsage));
  trainGeo.setAttribute('color', new THREE.BufferAttribute(trainCol, 3).setUsage(THREE.DynamicDrawUsage));
  trainGeo.setDrawRange(0, 0);

  // A soft round dot, made once. A square point looks like debris.
  const dot = makeDotTexture();
  const trainPoints = new THREE.Points(
    trainGeo,
    new THREE.PointsMaterial({
      size: 9,
      sizeAttenuation: false, // pixels, whatever the distance
      map: dot,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.05,
    }),
  );
  trainPoints.frustumCulled = false;
  trainPoints.renderOrder = 6;
  scene.add(trainPoints);

  const speed: Map<string, SpeedEntry> = new Map();
  const colour = new THREE.Color();
  let currentTrains: Train[] = [];

  function paintTrains() {
    const n = Math.min(currentTrains.length, MAX_TRAINS);
    for (let i = 0; i < n; i++) {
      const t = currentTrains[i];
      trainPos[i * 3] = t.x;
      trainPos[i * 3 + 1] = exaggerateY(t.y, DEPTH_SCALE) + DOT_LIFT;
      trainPos[i * 3 + 2] = t.z;
      colour.set(t.line.color);
      trainCol[i * 3] = colour.r;
      trainCol[i * 3 + 1] = colour.g;
      trainCol[i * 3 + 2] = colour.b;
    }
    trainGeo.setDrawRange(0, n);
    trainGeo.attributes.position.needsUpdate = true;
    trainGeo.attributes.color.needsUpdate = true;
  }

  // ---------------------------------------------------------------- camera
  function fit() {
    const pitch = THREE.MathUtils.degToRad(55);
    camera.position.set(
      bounds.cx + fitDist * Math.cos(pitch) * 0.2,
      fitDist * Math.sin(pitch),
      bounds.cz + fitDist * Math.cos(pitch),
    );
    controls.target.set(bounds.cx, 0, bounds.cz);
    controls.update();
  }
  fit();

  // ---------------------------------------------------------------- resize
  function resize() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    // A LineMaterial draws in pixels: without this every line goes soft after a resize.
    setStrokeResolution(built.strokeMaterials as LineMaterial[], w, h);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  // ---------------------------------------------------------------- loop
  let raf = 0;
  let disposed = false;
  let firstFrame = true;
  function frame() {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    controls.update();
    renderer.render(scene, camera);
    if (firstFrame) {
      firstFrame = false;
      opts.onReady?.();
    }
  }
  frame();

  // ---------------------------------------------------------------- picking
  const projected = new THREE.Vector3();

  /** Nearest train within 28 px, or null. */
  function pickTrain(clientX: number, clientY: number): Train | null {
    const rect = renderer.domElement.getBoundingClientRect();
    // Screen-space nearest, not a real raycast: a train inside a tunnel would be occluded by the
    // deck, and at 9 px a ray test would miss it anyway.
    let best: Train | null = null;
    let bestD = 28;
    for (const t of currentTrains) {
      projected.set(t.x, exaggerateY(t.y, DEPTH_SCALE) + DOT_LIFT, t.z).project(camera);
      if (projected.z > 1) continue;
      const sx = ((projected.x + 1) / 2) * rect.width;
      const sy = ((1 - projected.y) / 2) * rect.height;
      const d = Math.hypot(sx - (clientX - rect.left), sy - (clientY - rect.top));
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Nearest station within 22 px, or null. */
  function pickStation(clientX: number, clientY: number): Station | null {
    const rect = renderer.domElement.getBoundingClientRect();
    let best: Station | null = null;
    let bestD = 22;
    for (const marker of built.stations) {
      projected.copy(marker.pos).project(camera);
      if (projected.z > 1) continue;
      const sx = ((projected.x + 1) / 2) * rect.width;
      const sy = ((1 - projected.y) / 2) * rect.height;
      const d = Math.hypot(sx - (clientX - rect.left), sy - (clientY - rect.top));
      if (d < bestD) {
        bestD = d;
        best = marker.station;
      }
    }
    return best;
  }

  const onClick = (e: PointerEvent) => {
    const train = pickTrain(e.clientX, e.clientY);
    if (train) {
      opts.onPick?.(train);
      return;
    }
    const station = pickStation(e.clientX, e.clientY);
    if (station) opts.onStation?.(station);
  };
  renderer.domElement.addEventListener('click', onClick);

  // ---------------------------------------------------------------- api
  return {
    setTime(seconds, weekday) {
      currentTrains = trainsAt(net.lines, seconds, weekday, speed);
      pruneSpeed(speed);
      paintTrains();
    },
    fit,
    resize,
    trains: () => currentTrains,
    setLineVisible(id, visible) {
      const g = built.groups.get(id);
      if (g) g.visible = visible;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('click', onClick);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
      dot.dispose();
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

/**
 * The distinct depths the network runs at below ground, deepest first.
 *
 * Used for the strata sheets. Rounded to 2 m so a set of near-identical OSM layer values collapses
 * into one sheet instead of drawing a dozen grids a metre apart.
 */
function undergroundDepths(net: Network, depthScale: number): number[] {
  const seen = new Set<number>();
  for (const line of net.lines) {
    for (const dir of line.directions) {
      for (const [, y] of dir.path) {
        if (y >= -1) continue;
        seen.add(Math.round(exaggerateY(y, depthScale) / 2) * 2);
      }
    }
  }
  return [...seen].sort((a, b) => a - b).slice(0, 4);
}

/** A soft white dot on transparent, for the train points. */
function makeDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.95)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export { stationPoints } from './build';
export type { Train };
