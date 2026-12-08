// The 3D rail view on a MapLibre globe.
//
// MapLibre owns the camera, the world map and the buildings (OpenFreeMap vector tiles, live; the
// building layer extruded by render_height). Our rail - decks, tunnels, stations, trains - is one
// three.js scene drawn as a MapLibre custom layer in the same WebGL context, with the camera's matrix
// taken from MapLibre each frame (geo.ts). build.ts, cars.ts, labels.ts and trains.ts never see
// MapLibre: they work in rel3d.json's local metres as before.
//
// Also on the same map: live buses (setVehicles, a GeoJSON circle layer that glides to each new
// position), the visitor's own location (showMe) and AWS terrain - hillshade always, hills raised
// only as you zoom out (our rail heights are above the street, not sea level, so close up the
// ground stays flat under it).
//
// Underground switch (setUnderground): on = the rail is drawn with the depth buffer cleared, so tunnels
// and underground stations show through the faded buildings - from above (2D) too; off = a depth-only
// plane at street level hides everything below it and the buildings occlude as in the real city.

import { focusOnContainer } from '../../../lib/map-focus';
import * as THREE from 'three';
import * as MapLibreGL from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Same worker setup as ui/map.tsx: v6 needs a real worker URL inside a bundle.
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { buildNetwork, type BuiltNetwork } from './build';
import { cab, carRotation, createCars, livery } from './cars';
import { pathLength, pointAt, type Path } from '../bus-path';
import { globeMatrix, mercatorMatrix, shelter, toLngLat, type BusStop } from './geo';
import { createLabels, labelKey, labelPointsFrom, type Labels } from './labels';
import { networkBounds, type Network, type Station } from './network';
import { exaggerateY, setStrokeResolution } from './stroke';
import { trainsAt, pruneSpeed, type Train } from './trains';

MapLibreGL.setWorkerUrl(mapLibreWorkerUrl);

/** Height above the track a train dot is drawn at, so it sits on the line, not in it. */
const DOT_LIFT = 8;
const MAX_TRAINS = 1200;
// True depth: on a tilted real map an exaggerated tunnel slides away from its street; far out the
// screen-space strokes carry the network instead.
const DEPTH_SCALE = 1;
// MapLibre's camera sits ~1.5 viewport heights out: zoom 15.4 is ~2.6 km on a 1000 px box.
/** From this zoom trains are drawn as cars, not dots. */
const CAR_ZOOM = 14.2;
/** Below this zoom the screen-space line strokes are drawn (and tunnels show through, map-style). */
const STROKE_ZOOM = 16;
const CORE = { zoom: 15.4, pitch: 60, bearing: -20 };
/** Below this zoom (or with KL out of sight) the rail layer is not drawn at all: a few pixels on a globe. */
const MIN_ZOOM = 6;
/** Below this zoom the globe's edge is in view: no UI padding, so it sits round in the middle. */
const GLOBE_ZOOM = 5;
const NO_PAD = { top: 0, right: 0, bottom: 0, left: 0 };
const ORBIT_DEG_S = 4.8; // ~75 s a turn
/** A bus moves to its new position over this long (positions arrive every 30 s). */
const GLIDE_MS = 1500;
/** From this zoom buses are 3D models, not dots. */
const BUS_ZOOM = 15;
const MAX_BUSES = 1000;
const BUS = { len: 12, height: 3.2, width: 2.55 };
/** A bus is driven on from its last position for at most this long: two missed 30 s polls. */
const PREDICT_S = 60;
/** No new position for this long: the bus is drawn grey (last known place), not driven on. */
const STALE_S = 90;
/** Seconds for the drawn bus to close half the gap to the estimate after a correction. */
const CATCH_S = 1.5;
// AWS Terrain Tiles (Mapzen terrarium encoding, public dataset, no key).
const DEM: MapLibreGL.RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 15,
  attribution: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles (AWS)</a>',
};
/** Hill height: full at zoom 11 and below, none from 14 (in quarter steps: setTerrain rebuilds the mesh). */
export const terrainExaggeration = (zoom: number) => Math.round(Math.min(1, Math.max(0, (14 - zoom) / 3)) * 4) / 4;

export type Theme = 'light' | 'dark';
// OpenFreeMap: free OSM vector tiles, no key. Attribution comes with the style.
const STYLE: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const PALETTE = {
  dark: { building: '#4b5563', sky: '#0e1520', horizon: '#1f2937', labelBg: 'rgba(6,12,18,.82)', labelFg: '#dfeaf5', labelBorder: 'rgba(255,255,255,.14)' },
  light: { building: '#e5e7eb', sky: '#dde6ee', horizon: '#f3f4f6', labelBg: 'rgba(255,255,255,.9)', labelFg: '#1f2937', labelBorder: 'rgba(3,7,18,.12)' },
} as const;

export type EngineOptions = {
  /** Called with the train under the pointer. */
  onPick?: (train: Train | null) => void;
  /** Called with the station under the pointer. Trains win a tie: they are smaller targets. */
  onStation?: (station: Station | null) => void;
  /** Called once the rail has first drawn. */
  onReady?: () => void;
  /** Where the station-name divs go; defaults to the host (the map container). */
  labelHost?: HTMLElement;
  /** Called when a station name is clicked. */
  onLabelPick?: (name: string) => void;
  theme?: Theme;
  /** Flat (top-down, no orbit) or tilted. The same map either way; setView animates between them. */
  view?: View;
  /** Called with the bus clicked on the map. */
  onVehicle?: (id: string) => void;
  /** Called with the index (in setStops' list) of the bus stop clicked. */
  onStop?: (index: number) => void;
};

/**
 * A live vehicle; label is drawn on its dot (keep it short). bearing turns the 3D model. With a
 * route (its route line) and along (metres along it where the GPS put it) the bus is driven along
 * the road between updates like a timetable train: along + speed (m/s) x seconds since `at` (unix
 * s), for up to PREDICT_S. Without, it glides straight to each new position.
 */
export type Vehicle = {
  id: string;
  lng: number;
  lat: number;
  label: string;
  bearing?: number | null;
  route?: Path | null;
  along?: number;
  speed?: number | null;
  at?: number;
};

export type View = '2d' | '3d';
/** A highlighted stretch of track (the journey planner's legs), [lng, lat] pairs. `walk`: the walk
 * between two platforms at a change, drawn dotted (colour unused). */
export type RouteLine = { coordinates: [number, number][]; color: string; walk?: boolean };
/** A station on a planned journey: its name stays on the map while the rest of the network is dimmed;
 * start, change and end also get a marker (start dot, change ring, destination pin). */
export type RouteMark = { lng: number; lat: number; name: string; kind: 'start' | 'change' | 'end' | 'stop' };

export type Engine = {
  setView: (view: View) => void;
  /** Draw a planned journey over the network (legs, walks, markers, its station names) and frame it;
   * null clears it. */
  setRoute: (lines: RouteLine[] | null, marks?: RouteMark[] | null) => void;
  setTime: (seconds: number, weekday: number) => void;
  /** Whole valley. */
  fit: () => void;
  /** City centre, close enough to see the trains as cars. */
  core: () => void;
  /** Fly to a station, then orbit it slowly until the user drags; null stops the orbit. */
  focusStation: (id: string | null) => void;
  /** Keep the camera on this train (by Train.id) as it moves; null stops. */
  followTrain: (id: string | null) => void;
  /** For each line and direction stopping at this place, the train that arrives soonest and the
   * stop's index on its direction. Directions with nothing on its way are left out. */
  nextTrainsTo: (stationId: string) => { train: Train; stop: number }[];
  setTheme: (theme: Theme) => void;
  /** Show the underground track, tunnels and stations through the (faded) buildings, or hide them. */
  setUnderground: (on: boolean) => void;
  dispose: () => void;
  trains: () => Train[];
  setLineVisible: (id: string, visible: boolean) => void;
  lineIds: () => string[];
  /** Show or hide station names. On by default. */
  setLabelsVisible: (visible: boolean) => void;
  /** False while the map is scrolled out of view: callers can skip work. */
  visible: () => boolean;
  /** Live vehicles; the first non-empty list frames them, later lists glide each one to its new spot. */
  setVehicles: (list: Vehicle[]) => void;
  /** Highlight a vehicle and fly to it; null clears the highlight. */
  focusVehicle: (id: string | null) => void;
  /** Keep the camera on this bus as it drives (orbiting it in 3D); null stops. following() reports it. */
  followVehicle: (id: string | null) => void;
  /** Mark the visitor's position and fly there. */
  showMe: (lng: number, lat: number) => void;
  /** The picked bus route's stops: a dot and name each, and a 3D shelter close up; null clears. */
  setStops: (stops: BusStop[] | null) => void;
  /** The train being followed, or null - a drag lets go of it. */
  following: () => string | null;
  /** Drop everything a view put on the map (buses, stops, route, follow, line filter) - the map and
   * camera stay, so another view can take it over without a reload. */
  reset: () => void;
  /** The box was moved in the page: fit the canvas to it. */
  resize: () => void;
  /** Pixels of the box covered by the page's UI (top bar, card column, bottom sheet): focus, follow,
   * orbit and fits centre on what is left. */
  setPadding: (p: { top: number; right: number; bottom: number; left: number }) => void;
  /** Fade the whole rail network (tracks, tunnels, stations, trains) behind a bus route. */
  setRailDim: (on: boolean) => void;
  /** Show or hide the bus stop names. */
  setStopNamesVisible: (on: boolean) => void;
  /** Camera buttons (for touch screens): zoom by dz, turn by dBearing degrees, tilt by dPitch. */
  nudge: (move: { zoom?: number; bearing?: number; pitch?: number }) => void;
  /** Back to north up. */
  north: () => void;
};

type SpeedEntry = { along: number; t: number; v: number };

export function createEngine(host: HTMLElement, net: Network, opts: EngineOptions = {}): Engine {
  const o = net.origin;
  const ll = (x: number, z: number) => toLngLat(o, x, z);
  const originLL = new MapLibreGL.LngLat(o.lng, o.lat);
  const bounds = networkBounds(net);
  let theme: Theme = opts.theme ?? 'dark';
  let under = true;
  let flat = opts.view === '2d';
  // The device's "reduce motion": no auto-orbit, and flights jump (MapLibre's own rule for
  // non-essential moves). Read live, so a change applies at once. No in-page switch: this is it.
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let route: RouteLine[] | null = null;
  /** The journey's station names (labelKey -> rank: 0 start / change / end, 1 the stops between). */
  let routeLabels: Map<string, number> | null = null;
  let routeMarkers: MapLibreGL.Marker[] = [];
  const tilt = () => (flat ? { pitch: 0, bearing: 0 } : { pitch: CORE.pitch, bearing: CORE.bearing });

  // Own child: MapLibre's CSS makes its container position:relative, which collapsed the
  // absolutely-placed host to zero height.
  const mapEl = document.createElement('div');
  mapEl.style.cssText = 'width:100%;height:100%';
  host.appendChild(mapEl);
  // 2D opens on the whole network (as the old flat map did), 3D on the city centre.
  const [w0, s0] = ll(bounds.minX, bounds.maxZ);
  const [e0, n0] = ll(bounds.maxX, bounds.minZ);
  const map = new MapLibreGL.Map({
    container: mapEl,
    style: STYLE[theme],
    center: ll(1300, -500),
    ...CORE,
    ...tilt(),
    ...(flat ? { bounds: [w0, s0, e0, n0] as [number, number, number, number], fitBoundsOptions: { padding: 40 } } : {}),
    maxPitch: 80,
    minZoom: 1,
    maxZoom: 19,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true },
  });
  focusOnContainer(map);

  // ---------------------------------------------------------------- scene (local metres)
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a2a26, 1.2));
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.8);
  sun.position.set(-0.4, 1, 0.3).multiplyScalar(10000);
  scene.add(sun);
  const camera = new THREE.Camera(); // its projectionMatrix is MapLibre's, per frame

  const built: BuiltNetwork = buildNetwork(net, scene, DEPTH_SCALE);

  // Underground off: depth-only street level, drawn first, so whatever is below fails the depth test.
  const occluder = new THREE.Mesh(
    new THREE.PlaneGeometry(160000, 160000).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ colorWrite: false }),
  );
  occluder.position.set((bounds.minX + bounds.maxX) / 2, -2, (bounds.minZ + bounds.maxZ) / 2);
  occluder.renderOrder = -1;
  scene.add(occluder);


  // ---------------------------------------------------------------- labels
  const colourByCode = new Map<string, string>();
  const codesByStop = new Map<string, string[]>();
  for (const line of net.lines) {
    colourByCode.set(line.short, line.color);
    for (const s of line.stations) {
      const list = codesByStop.get(s.id) ?? [];
      if (!list.includes(line.short)) list.push(line.short);
      codesByStop.set(s.id, list);
    }
  }
  const allStations = net.lines.flatMap((l) => l.stations);
  const termini = new Set(
    net.lines.flatMap((l) =>
      l.directions.flatMap((d) => [d.stopIds[0], d.stopIds[d.stopIds.length - 1]]).map((id) => l.stations.find((s) => s.id === id)?.name.split(' · ')[0] ?? ''),
    ),
  );
  const labelHost = opts.labelHost ?? host;
  const labels: Labels = createLabels(
    labelHost,
    labelPointsFrom(allStations, codesByStop).map((p) => ({
      ...p,
      y: exaggerateY(p.y, DEPTH_SCALE),
      major: p.lines.length > 1 || termini.has(p.name),
    })),
    colourByCode,
    { max: matchMedia('(max-width: 640px)').matches ? 30 : 70, onPick: (p) => opts.onLabelPick?.(p.name) },
  );
  let labelsOn = true;
  let railDim = false;
  const paintLabels = () => {
    const pal = PALETTE[theme];
    for (const [k, v] of [['--l3-bg', pal.labelBg], ['--l3-fg', pal.labelFg], ['--l3-border', pal.labelBorder]])
      labelHost.style.setProperty(k, v);
  };
  paintLabels();

  // ---------------------------------------------------------------- trains
  // Point sprites far out (a car is under a pixel), cars close up (cars.ts).
  const trainGeo = new THREE.BufferGeometry();
  const trainPos = new Float32Array(MAX_TRAINS * 3);
  const trainCol = new Float32Array(MAX_TRAINS * 3);
  trainGeo.setAttribute('position', new THREE.BufferAttribute(trainPos, 3).setUsage(THREE.DynamicDrawUsage));
  trainGeo.setAttribute('color', new THREE.BufferAttribute(trainCol, 3).setUsage(THREE.DynamicDrawUsage));
  trainGeo.setDrawRange(0, 0);
  const dot = makeDotTexture();
  const trainPoints = new THREE.Points(
    trainGeo,
    new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.05 }),
  );
  trainPoints.frustumCulled = false;
  trainPoints.renderOrder = 6;
  scene.add(trainPoints);
  const cars = createCars(net.lines, scene);
  // Every rail material as built, so setRailDim can fade them and put them back exactly. Collected
  // before the buses join the scene: they never fade.
  const railMats: { m: THREE.Material; opacity: number; transparent: boolean }[] = [];
  scene.traverse((obj) => {
    if (obj === occluder) return;
    const mat = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) railMats.push({ m, opacity: m.opacity, transparent: m.transparent });
  });

  const speed: Map<string, SpeedEntry> = new Map();
  const hiddenLines = new Set<string>();
  const colour = new THREE.Color();
  let currentTrains: Train[] = [];
  let timeAt = 0; // performance.now() of the last setTime that ran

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
    cars.paint(currentTrains, DEPTH_SCALE);
    trainGeo.setDrawRange(0, n);
    trainGeo.attributes.position.needsUpdate = true;
    trainGeo.attributes.color.needsUpdate = true;
    map.triggerRepaint();
  }

  // ---------------------------------------------------------------- the custom layer
  let renderer: THREE.WebGLRenderer | null = null;
  let ready = false;
  let strokesOn = true;
  const res = { w: 0, h: 0 };
  const AF = new THREE.Matrix4().fromArray(mercatorMatrix(o));
  const AG = new THREE.Matrix4().fromArray(globeMatrix(o));
  const F = new THREE.Matrix4();
  const G = new THREE.Matrix4();

  const railLayer: MapLibreGL.CustomLayerInterface = {
    id: 'rail3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_m, gl) {
      // Style swaps (theme) remove and re-add the layer: one renderer for the context's lifetime.
      if (renderer) return;
      renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
    },
    render(gl, args) {
      if (!renderer) return;
      const zoom = map.getZoom();
      if (zoom < MIN_ZOOM || map.getCenter().distanceTo(originLL) > 3e6) {
        labels.hide(); // shortcut: on a zoomed-out globe KL can sit behind the horizon, so just skip it
        return;
      }
      // Both maps are linear, so blending the finished matrices = MapLibre's per-vertex blend.
      const d = args.defaultProjectionData;
      const t = d.projectionTransition;
      F.fromArray(d.fallbackMatrix).multiply(AF);
      if (t > 0) {
        G.fromArray(d.mainMatrix).multiply(AG);
        for (let i = 0; i < 16; i++) F.elements[i] = F.elements[i] * (1 - t) + G.elements[i] * t;
      }
      // MapLibre's far plane sits just past ground level (looking straight down, right under the
      // street): underground track lies beyond it. With the depth buffer cleared for us anyway,
      // compress clip z to a quarter, which pushes the far plane well below ground.
      if (under) for (const i of [2, 6, 10, 14]) F.elements[i] *= 0.25;
      camera.projectionMatrix.copy(F);
      camera.projectionMatrixInverse.copy(F).invert();

      buses.visible = zoom >= BUS_ZOOM;
      person.visible = !!meAt && zoom >= BUS_ZOOM;
      me.style.visibility = person.visible ? 'hidden' : '';
      const close = zoom >= CAR_ZOOM;
      cars.setVisible(close);
      trainPoints.visible = !close;
      const far = zoom < STROKE_ZOOM;
      if (far !== strokesOn) {
        strokesOn = far;
        for (const m of built.strokeMaterials) m.visible = far;
      }
      // Far out the map-style strokes show the whole network, underground included.
      occluder.visible = !under && !far;
      const canvas = map.getCanvas();
      if (canvas.clientWidth !== res.w || canvas.clientHeight !== res.h) {
        res.w = canvas.clientWidth;
        res.h = canvas.clientHeight;
        // A LineMaterial draws in CSS pixels: without this every line goes soft after a resize.
        setStrokeResolution(built.strokeMaterials as LineMaterial[], res.w, res.h);
      }

      if (under || exag > 0) {
        // Raised hills put the ground above our street-level rail: far out it must draw over them.
        // MapLibre may leave the depth mask off; three's state cache is reset just below.
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      renderer.resetState();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      renderer.render(scene, camera);
      // With a journey drawn only its stations are named (the network is dimmed behind it); otherwise
      // dimming hides the names with the rail.
      if (labelsOn && (routeLabels || !railDim)) labels.update(camera, routeLabels);
      if (!ready) {
        ready = true;
        opts.onReady?.();
      }
    },
  };

  // Every style load (first, and each theme swap): globe, sky, buildings, then the rail above them.
  // Our own flag: map.isStyleLoaded() is also false while any tile is still loading, which skipped
  // drawing the route and stops for good on a busy map.
  let styleReady = false;
  // Flat bus layers (route line, stop dots and shelters, bus dots) go under our 3D layer: drawn after
  // it they ignore its depth and paint over the 3D buses. Text labels stay on top.
  const under3d = (...ids: string[]) => ids.find((id) => map.getLayer(id)) ?? (map.getLayer('rail3d') ? 'rail3d' : undefined);
  map.on('style.load', () => {
    styleReady = true;
    const pal = PALETTE[theme];
    map.setProjection({ type: 'globe' });
    map.setSky({
      'sky-color': pal.sky,
      'horizon-color': pal.horizon,
      'fog-color': pal.sky,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0],
    });
    // Above every road and area, under the labels: the first symbol after the last non-symbol layer.
    // Not the style's first symbol - OpenFreeMap puts a waterway label before all the roads, and the
    // roads then painted over our rail and bus route.
    const styleLayers = map.getStyle().layers;
    const lastShape = styleLayers.findLastIndex((l) => l.type !== 'symbol');
    const firstSymbol = styleLayers[lastShape + 1]?.id;
    map.addLayer(
      {
        id: 'rail3d-buildings',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 13,
        filter: ['!=', ['get', 'hide_3d'], true], // an outline whose parts are drawn separately
        paint: {
          'fill-extrusion-color': pal.building,
          'fill-extrusion-height': ['get', 'render_height'],
          'fill-extrusion-base': ['get', 'render_min_height'],
          'fill-extrusion-opacity': under ? 0.35 : 0.9,
        },
      },
      firstSymbol,
    );
    map.addLayer(railLayer, firstSymbol);
    // Hillshade under the roads and labels; the raised terrain uses its own source (MapLibre draws
    // both better that way).
    map.addSource('dem', DEM);
    map.addSource('dem-shade', DEM);
    map.addLayer(
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'dem-shade',
        paint: {
          'hillshade-exaggeration': 0.35,
          'hillshade-shadow-color': theme === 'dark' ? '#000000' : '#6b7280',
          'hillshade-highlight-color': theme === 'dark' ? '#374151' : '#ffffff',
        },
      },
      map.getStyle().layers.find((l) => l.type === 'line')?.id,
    );
    exag = -1; // a new style has no terrain
    applyTerrain();
    drawVehicles();
    drawRoute();
    drawStops();
  });

  let exag = -1;
  function applyTerrain() {
    const next = terrainExaggeration(map.getZoom());
    if (next === exag || !map.getSource('dem')) return;
    exag = next;
    map.setTerrain(next ? { source: 'dem', exaggeration: next } : null);
  }
  map.on('zoomend', applyTerrain);

  // ---------------------------------------------------------------- vehicles
  let vehicles: Vehicle[] = [];
  let selVehicle: string | null = null;
  /** Where each vehicle is drawn now (and its heading), and where its glide started. */
  const drawnAt = new Map<string, [number, number]>();
  const drawnHeading = new Map<string, number>();
  let glideFrom = new Map<string, [number, number]>();
  let glideStart = 0;
  let framed = false;
  /** Metres along its route line each routed bus is drawn at. Only ever moves forward: when the
   * estimate ran ahead of the real bus, the drawn one waits for it rather than reversing. */
  const shownAlong = new Map<string, { route: Path; m: number }>();
  let lastDraw = 0;
  let lastData = 0;
  const staleIds = new Set<string>();
  /** `force`: something changed (positions, selection, style) - draw now. The frame loop passes false. */
  function drawVehicles(force = true) {
    if (!styleReady) return; // style.load draws them
    const now = performance.now();
    const src = map.getSource('vehicles') as MapLibreGL.GeoJSONSource | undefined;
    // setData re-indexes every point in MapLibre's worker: ~15 a second is smooth for dots and labels.
    const send = force || !src || now - lastData >= 66;
    // Far out only those dots show, so skip the frames they don't use; closer in the 3D buses move every frame.
    if (!send && map.getZoom() < BUS_ZOOM) return;
    const dt = lastDraw ? Math.min(0.5, (now - lastDraw) / 1000) : 1;
    lastDraw = now;
    const k = Math.min(1, (now - glideStart) / GLIDE_MS);
    const catchUp = 1 - Math.pow(0.5, dt / CATCH_S);
    const wall = Date.now() / 1000;
    drawnAt.clear();
    for (const v of vehicles) {
      let at: [number, number] = [v.lng, v.lat];
      let heading = v.bearing ?? drawnHeading.get(v.id) ?? 0;
      if (v.route && v.along != null && !(v.at != null && wall - v.at > STALE_S)) {
        const age = Math.min(PREDICT_S, Math.max(0, wall - (v.at ?? wall)));
        const want = Math.min(pathLength(v.route), v.along + Math.max(0, v.speed ?? 0) * age);
        let st = shownAlong.get(v.id);
        // A new route, or the estimate more than 400 m off either way: start again from it.
        if (!st || st.route !== v.route || Math.abs(want - st.m) > 400) st = { route: v.route, m: want };
        else st.m = Math.max(st.m, st.m + (want - st.m) * catchUp);
        shownAlong.set(v.id, st);
        const p = pointAt(v.route, st.m);
        at = [p.lng, p.lat];
        heading = p.bearing;
      } else {
        shownAlong.delete(v.id);
        const f = glideFrom.get(v.id);
        if (f && k < 1) at = [f[0] + (v.lng - f[0]) * k, f[1] + (v.lat - f[1]) * k];
      }
      drawnAt.set(v.id, at);
      drawnHeading.set(v.id, heading);
      if (v.at != null && wall - v.at > STALE_S) staleIds.add(v.id);
      else staleIds.delete(v.id);
    }
    paintBuses();
    if (!send) return;
    // Built only when sent: per frame it was a throwaway object for every bus.
    lastData = now;
    const data = {
      type: 'FeatureCollection' as const,
      features: vehicles.map((v) => ({
        type: 'Feature' as const,
        properties: { id: v.id, label: v.label, sel: v.id === selVehicle, stale: staleIds.has(v.id) },
        geometry: { type: 'Point' as const, coordinates: drawnAt.get(v.id)! },
      })),
    };
    if (src) return src.setData(data);
    map.addSource('vehicles', { type: 'geojson', data });
    map.addLayer(
      {
        id: 'vehicles-dot',
        type: 'circle',
        source: 'vehicles',
        maxzoom: BUS_ZOOM, // closer in, the 3D bus
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 12, 9, 15, 13],
          'circle-color': ['case', ['get', 'sel'], '#f59e0b', ['get', 'stale'], '#9ca3af', '#0284c7'],
          'circle-stroke-width': 2,
          'circle-stroke-color': theme === 'dark' ? '#030712' : '#ffffff',
        },
      },
      under3d(),
    );
    map.addLayer({
      id: 'vehicles-label',
      type: 'symbol',
      source: 'vehicles',
      minzoom: 11,
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 10, 'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': '#ffffff', 'text-halo-color': ['case', ['get', 'sel'], '#f59e0b', ['get', 'stale'], '#9ca3af', '#0284c7'], 'text-halo-width': 2 },
    });
  }
  // 3D buses: one instanced box with a bus livery (cars.ts' paint), turned to the heading, standing
  // on the street. A selected bus is tinted amber like its dot.
  const busColour = '#0284c7';
  const busTex = [livery(busColour), cab(busColour)];
  const busSide = new THREE.MeshLambertMaterial({ map: busTex[0] });
  const busFace = new THREE.MeshLambertMaterial({ map: busTex[1] });
  const buses = new THREE.InstancedMesh(
    new THREE.BoxGeometry(BUS.len, BUS.height, BUS.width),
    [busFace, busFace, new THREE.MeshLambertMaterial({ color: 0xf3f4f6 }), new THREE.MeshLambertMaterial({ color: 0x374151 }), busSide, busSide],
    MAX_BUSES,
  );
  buses.count = 0;
  buses.frustumCulled = false;
  scene.add(buses);
  const busM = new THREE.Matrix4();
  const busQ = new THREE.Quaternion();
  const busP = new THREE.Vector3();
  const busE = new THREE.Euler(0, 0, 0, 'YZX');
  const ONE = new THREE.Vector3(1, 1, 1);
  const WHITE = new THREE.Color(1, 1, 1);
  const AMBER = new THREE.Color(1, 0.72, 0.25);
  const GREY = new THREE.Color(0.55, 0.57, 0.6);
  const local = (lng: number, lat: number): [number, number] => [(lng - o.lng) * o.mPerDegLon, (o.lat - lat) * o.mPerDegLat];
  function paintBuses() {
    let n = 0;
    for (const v of vehicles) {
      const at = drawnAt.get(v.id);
      if (!at || n >= MAX_BUSES) continue;
      const [x, z] = local(at[0], at[1]);
      const b = (drawnHeading.get(v.id) ?? 0) * (Math.PI / 180);
      busQ.setFromEuler(carRotation(Math.sin(b), 0, -Math.cos(b), busE));
      busP.set(x, BUS.height / 2 + 0.3, z);
      buses.setMatrixAt(n, busM.compose(busP, busQ, ONE));
      buses.setColorAt(n, v.id === selVehicle ? AMBER : staleIds.has(v.id) ? GREY : WHITE);
      n++;
    }
    buses.count = n;
    buses.instanceMatrix.needsUpdate = true;
    if (buses.instanceColor) buses.instanceColor.needsUpdate = true;
    map.triggerRepaint();
  }

  function fitVehicles() {
    if (!vehicles.length) return false;
    const lng = vehicles.map((v) => v.lng);
    const lat = vehicles.map((v) => v.lat);
    map.fitBounds([Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)], { padding: 60, ...tilt(), maxZoom: 15, duration: 1000 });
    return true;
  }

  // ---------------------------------------------------------------- bus stops
  let stops: BusStop[] | null = null;
  let stopNames = true;
  function drawStops() {
    if (!styleReady) return; // style.load draws them
    for (const id of ['stops-shelter', 'stops-dot', 'stops-label']) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of ['stops', 'stops-3d']) if (map.getSource(id)) map.removeSource(id);
    if (!stops?.length) return;
    map.addSource('stops', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: stops.map(([lng, lat, name], i) => ({ type: 'Feature', properties: { name, i }, geometry: { type: 'Point', coordinates: [lng, lat] } })) },
    });
    map.addSource('stops-3d', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: stops.flatMap((st, i) => shelter(st).map(({ part, base, top, ring }) => ({ type: 'Feature' as const, properties: { part, base, top, i }, geometry: { type: 'Polygon' as const, coordinates: [ring] } }))),
      },
    });
    const below = under3d('vehicles-dot');
    map.addLayer(
      {
        id: 'stops-shelter',
        type: 'fill-extrusion',
        source: 'stops-3d',
        minzoom: 15,
        paint: {
          'fill-extrusion-color': ['match', ['get', 'part'], ['roof', 'sign'], '#0284c7', 'bench', '#9ca3af', theme === 'dark' ? '#d1d5db' : '#6b7280'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'top'],
        },
      },
      below,
    );
    map.addLayer(
      {
        id: 'stops-dot',
        type: 'circle',
        source: 'stops',
        maxzoom: 16,
        minzoom: 12.5, // further out the dots bury the route line
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 2.5, 15, 5], 'circle-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#0284c7' },
      },
      below,
    );
    map.addLayer(
      {
        id: 'stops-label',
        type: 'symbol',
        source: 'stops',
        minzoom: 15,
        layout: { visibility: stopNames ? 'visible' : 'none', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 10 },
        paint: { 'text-color': theme === 'dark' ? '#e5e7eb' : '#1f2937', 'text-halo-color': theme === 'dark' ? '#030712' : '#ffffff', 'text-halo-width': 1.5 },
      },
      map.getLayer('vehicles-label') ? 'vehicles-label' : undefined,
    );
  }

  // ---------------------------------------------------------------- the visitor
  const me = document.createElement('div');
  me.setAttribute('aria-label', 'Anda di sini');
  me.className = 'relative flex size-4';
  for (const c of ['absolute inline-flex size-full animate-ping rounded-full bg-sky-400 opacity-60 motion-reduce:animate-none', 'relative inline-flex size-4 rounded-full border-2 border-white bg-sky-500 shadow'])
    me.appendChild(Object.assign(document.createElement('span'), { className: c }));
  const meMarker = new MapLibreGL.Marker({ element: me });
  let meAt: [number, number] | null = null;
  // Close in, the dot becomes a person standing on the spot: legs, body, arms, head, in the sky
  // accent, on a ring that marks the spot. 5x life size (about 8.5 m): at true size a person is a
  // few pixels even at street zoom.
  const person = new THREE.Group();
  {
    const skin = new THREE.MeshLambertMaterial({ color: 0xf1c27d });
    const shirt = new THREE.MeshLambertMaterial({ color: 0x0284c7 });
    const trousers = new THREE.MeshLambertMaterial({ color: 0x1f2937 });
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, 0);
      person.add(m);
    };
    const leg = new THREE.CylinderGeometry(0.09, 0.08, 0.85, 10);
    part(leg, trousers, -0.11, 0.425);
    part(leg, trousers, 0.11, 0.425);
    part(new THREE.CylinderGeometry(0.2, 0.22, 0.65, 14), shirt, 0, 1.17);
    const arm = new THREE.CylinderGeometry(0.06, 0.055, 0.6, 8);
    part(arm, shirt, -0.28, 1.15);
    part(arm, shirt, 0.28, 1.15);
    part(new THREE.SphereGeometry(0.13, 16, 12), skin, 0, 1.64);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.05, 40),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    person.add(ring);
    person.scale.setScalar(5);
    person.visible = false;
    scene.add(person);
  }

  // The journey planner's legs: plain MapLibre lines above everything, cased so they read on both themes.
  function drawRoute() {
    if (!styleReady) return; // style.load draws it
    for (const id of ['rail3d-route', 'rail3d-route-casing', 'rail3d-route-walk']) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('rail3d-route')) map.removeSource('rail3d-route');
    if (!route?.length) return;
    map.addSource('rail3d-route', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: route.map((l) => ({ type: 'Feature', properties: { color: l.color, walk: !!l.walk }, geometry: { type: 'LineString', coordinates: l.coordinates } })),
      },
    });
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    const below = under3d('stops-shelter', 'stops-dot', 'vehicles-dot');
    // Width grows with zoom (roughly a carriageway close up), so a GTFS shape drawn 10-20 m off the
    // kerb still reads as the road it runs on instead of a thin line beside it.
    const width = (extra: number): MapLibreGL.ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 10, 2.5 + extra, 14, 6 + extra, 17, 14 + extra, 19, 30 + extra];
    const ride: MapLibreGL.FilterSpecification = ['!=', ['get', 'walk'], true];
    map.addLayer({ id: 'rail3d-route-casing', type: 'line', source: 'rail3d-route', filter: ride, layout, paint: { 'line-color': theme === 'dark' ? '#030712' : '#ffffff', 'line-width': width(3) } }, below);
    map.addLayer({ id: 'rail3d-route', type: 'line', source: 'rail3d-route', filter: ride, layout, paint: { 'line-color': ['get', 'color'], 'line-width': width(0), 'line-opacity': 0.85 } }, below);
    // A walk between platforms: dots, like a walking leg in Google Maps.
    map.addLayer(
      {
        id: 'rail3d-route-walk',
        type: 'line',
        source: 'rail3d-route',
        filter: ['==', ['get', 'walk'], true],
        layout,
        paint: { 'line-color': theme === 'dark' ? '#e5e7eb' : '#374151', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 17, 6], 'line-dasharray': [0, 2] },
      },
      below,
    );
  }
  map.on('load', () => map.triggerRepaint());

  // ---------------------------------------------------------------- camera: fly, orbit, follow
  let mode: 'none' | 'fly' | 'orbit' = 'none';
  let flyStart = 0;
  let followId: string | null = null;
  let followBus = false; // followId names a bus (Vehicle.id), not a train
  // A user pan or rotate takes the camera back (a pan also stops following); zoom keeps the orbit.
  const takeBack = (e: { originalEvent?: Event; type: string }) => {
    if (!e.originalEvent) return; // our own jumpTo/flyTo
    mode = 'none';
    if (e.type === 'dragstart') followId = null;
  };
  // jumpTo resets MapLibre's gesture handlers, so a press or wheel must never meet one: the steps
  // below hold off while any pointer is down and for a moment after a wheel tick.
  const canvasBox = map.getCanvasContainer();
  let pressed = 0;
  let wheelAt = 0;
  const onDown = () => pressed++;
  const onUp = () => (pressed = Math.max(0, pressed - 1));
  const onWheel = () => (wheelAt = performance.now());
  canvasBox.addEventListener('pointerdown', onDown, true);
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onUp, true);
  canvasBox.addEventListener('wheel', onWheel, { capture: true, passive: true });
  map.on('dragstart', takeBack);
  map.on('rotatestart', takeBack);
  map.on('pitchstart', takeBack);

  /** Interchange stops share one marker: match by place when the id has none of its own. */
  function markerFor(id: string) {
    const own = built.stations.find((m) => m.station.id === id);
    if (own) return own;
    const st = allStations.find((s) => s.id === id);
    if (!st) return undefined;
    let best = built.stations[0];
    let bestD = Infinity;
    for (const m of built.stations) {
      const dd = Math.hypot(m.pos.x - st.x, m.pos.z - st.z);
      if (dd < bestD) [best, bestD] = [m, dd];
    }
    return best;
  }
  // Wanted padding (setPadding). A flight animates padding from where it started, so one set
  // mid-flight is undone when it lands: put it back once the map stops.
  let want: { top: number; right: number; bottom: number; left: number } | null = null;
  // Zoomed out to the whole globe it goes in the middle of the box, not of the strip the UI leaves:
  // padding moves MapLibre's vanishing point, and a globe drawn off it came out off-centre and egg-shaped.
  const padNow = () => (want && map.getZoom() < GLOBE_ZOOM ? NO_PAD : want);
  const padOff = () => {
    const p = padNow();
    if (!p) return false;
    const now = map.getPadding();
    return (['top', 'right', 'bottom', 'left'] as const).some((k) => Math.abs((now[k] ?? 0) - p[k]) >= 2);
  };
  function focusStation(id: string | null) {
    const marker = id ? markerFor(id) : undefined;
    if (!marker) {
      mode = 'none';
      return;
    }
    map.flyTo({ center: ll(marker.pos.x, marker.pos.z), zoom: Math.max(map.getZoom(), 16.5), pitch: flat ? 0 : 58, duration: 1400, ...(want && { padding: want }) });
    mode = flat ? 'none' : 'fly';
    flyStart = performance.now();
  }

  let raf = 0;
  // Orbit and follow run as MapLibre animations in slices (a 30 degree turn, a 0.5 s glide), not a
  // jumpTo per frame: a user gesture simply interrupts the slice, and the next one starts once the
  // map is idle again - so zooming while focused stays smooth.
  let anim = false;
  // Zoomed out to the globe the camera also levels off (as Google Earth does) - tilted, the globe sat
  // low in the box; zooming back in puts the 3D tilt back.
  let leveled = 0; // the pitch to restore, 0 = not leveled
  map.on('moveend', () => {
    anim = false;
    if (map.isMoving()) return;
    let pitch: number | undefined;
    if (map.getZoom() < GLOBE_ZOOM && map.getPitch() > 1) [leveled, pitch] = [map.getPitch(), 0];
    else if (map.getZoom() >= GLOBE_ZOOM && leveled) [leveled, pitch] = [0, flat ? undefined : leveled];
    const pad = padOff();
    if (pad || pitch !== undefined) {
      anim = true;
      map.easeTo({ ...(pad && { padding: padNow()! }), ...(pitch !== undefined && { pitch }), duration: 300 });
    }
  });
  const linear = (k: number) => k;
  function step() {
    raf = requestAnimationFrame(step);
    const now = performance.now();
    if (onScreen && vehicles.length && (now - glideStart < GLIDE_MS || shownAlong.size)) drawVehicles(false);
    else lastDraw = 0;
    if (!onScreen || anim || pressed || now - wheelAt < 400 || map.isMoving()) return;
    if (mode === 'fly') {
      if (now - flyStart < 200) return;
      mode = 'orbit';
    }
    // Reduce motion: never orbit. Without this MapLibre made each 30 degree slice instant, and the
    // map spun 30 degrees a frame.
    const spin = mode === 'orbit' && !reduce.matches;
    if (followId) {
      const t = followBus ? undefined : currentTrains.find((x) => x.id === followId);
      const at = followBus ? drawnAt.get(followId) : t && ll(t.x, t.z);
      if (!at) followId = null; // reached its terminus, or the bus left the feed
      else {
        anim = true;
        // essential: the user asked to follow; with reduce motion a smooth pan beats an instant
        // jump every frame (a jump per frame also resets MapLibre's gesture handlers).
        map.easeTo({ center: at, bearing: spin ? map.getBearing() + ORBIT_DEG_S * 0.5 : undefined, duration: 500, easing: linear, essential: true });
        return;
      }
    }
    if (spin) {
      anim = true;
      map.easeTo({ bearing: map.getBearing() + 30, duration: (30 / ORBIT_DEG_S) * 1000, easing: linear });
    }
  }
  raf = requestAnimationFrame(step);

  // Scrolled out of view: the clock stops driving repaints (visible()), the orbit pauses.
  let onScreen = true;
  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
  });
  io.observe(host);

  // ---------------------------------------------------------------- picking
  const projected = new THREE.Vector3();
  function nearest<T>(items: T[], pos: (item: T) => THREE.Vector3, clientX: number, clientY: number, radius: number): T | null {
    const rect = map.getCanvas().getBoundingClientRect();
    let best: T | null = null;
    let bestD = radius;
    for (const item of items) {
      pos(item).project(camera);
      if (projected.z > 1) continue;
      const dd = Math.hypot(((projected.x + 1) / 2) * rect.width - (clientX - rect.left), ((1 - projected.y) / 2) * rect.height - (clientY - rect.top));
      if (dd < bestD) [best, bestD] = [item, dd];
    }
    return best;
  }
  map.on('click', (e) => {
    if (!ready) return;
    const { clientX, clientY } = e.originalEvent;
    const hit = (layers: string[]) => {
      const have = layers.filter((l) => map.getLayer(l));
      return have.length ? map.queryRenderedFeatures(e.point, { layers: have })[0] : undefined;
    };
    const bus = hit(['vehicles-dot', 'vehicles-label']);
    if (bus) return opts.onVehicle?.(String(bus.properties.id));
    if (buses.visible) {
      const near = nearest(vehicles, (v) => {
        const at = drawnAt.get(v.id) ?? [v.lng, v.lat];
        const [x, z] = local(at[0], at[1]);
        return projected.set(x, BUS.height / 2, z);
      }, clientX, clientY, 30);
      if (near) return opts.onVehicle?.(near.id);
    }
    const stop = hit(['stops-shelter', 'stops-dot', 'stops-label']);
    if (stop) return opts.onStop?.(Number(stop.properties.i));
    // Screen-space nearest, not a raycast: a 9 px train dot in a tunnel would never be hit.
    const train = nearest(currentTrains, (t) => projected.set(t.x, exaggerateY(t.y, DEPTH_SCALE) + DOT_LIFT, t.z), clientX, clientY, 28);
    if (train) return opts.onPick?.(train);
    const marker = nearest(built.stations, (m) => projected.copy(m.pos), clientX, clientY, 22);
    if (marker) opts.onStation?.(marker.station);
  });

  // ---------------------------------------------------------------- api
  return {
    setView(view) {
      if (flat === (view === '2d')) return;
      flat = view === '2d';
      mode = 'none';
      anim = true; // the next orbit/follow slice waits for this tilt to finish
      map.easeTo({ ...tilt(), duration: 1000 });
    },
    setRoute(lines, marks = null) {
      route = lines;
      drawRoute();
      routeLabels = marks?.length ? new Map(marks.map((m) => [labelKey(m.name), m.kind === 'stop' ? 1 : 0])) : null;
      for (const m of routeMarkers) m.remove();
      routeMarkers = (marks ?? []).filter((m) => m.kind !== 'stop').map((m) => new MapLibreGL.Marker({ element: routeMarker(m) }).setLngLat([m.lng, m.lat]).addTo(map));
      if (!routeLabels && railDim) labels.hide();
      map.triggerRepaint();
      const pts = lines?.flatMap((l) => l.coordinates) ?? [];
      if (!pts.length) return;
      const lng = pts.map((p) => p[0]);
      const lat = pts.map((p) => p[1]);
      mode = 'none';
      followId = null;
      map.fitBounds([Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)], { padding: 60, ...tilt(), duration: 1200 });
    },
    setTime(seconds, weekday) {
      // Zoomed out a train moves well under a pixel a frame: 15 updates a second look the same, and
      // the map idles in between instead of redrawing globe, buildings and hills every frame.
      // shortcut: assumes the live clock (a call every frame); a one-off fixed time could be skipped here.
      const now = performance.now();
      if (map.getZoom() < CAR_ZOOM && now - timeAt < 66) return;
      timeAt = now;
      currentTrains = trainsAt(net.lines, seconds, weekday, speed).filter((t) => !hiddenLines.has(t.line.id));
      pruneSpeed(speed);
      paintTrains();
    },
    fit() {
      mode = 'none';
      followId = null;
      if (fitVehicles()) return;
      const [w, s] = ll(bounds.minX, bounds.maxZ);
      const [e, n] = ll(bounds.maxX, bounds.minZ);
      map.fitBounds([w, s, e, n], { padding: 40, pitch: flat ? 0 : 40, bearing: 0, duration: 1400 });
    },
    core() {
      mode = 'none';
      followId = null;
      map.flyTo({ center: ll(1300, -500), ...CORE, ...tilt(), duration: 1400 });
    },
    focusStation(id) {
      followId = null;
      focusStation(id);
    },
    followTrain(id) {
      followId = id;
      followBus = false;
      if (!id) return;
      // Orbit the train as it goes, like a station. Go to it now: a station orbit slice can have
      // seconds left, and waiting it out looked like the button did nothing.
      mode = flat ? 'none' : 'orbit';
      const t = currentTrains.find((x) => x.id === id);
      if (!t) return;
      map.stop();
      anim = true;
      map.easeTo({ center: ll(t.x, t.z), zoom: Math.min(18, Math.max(map.getZoom(), 16.5)), pitch: flat ? 0 : Math.max(map.getPitch(), 50), duration: 1000 });
    },
    following: () => followId,
    reset() {
      vehicles = [];
      selVehicle = null;
      shownAlong.clear();
      drawnAt.clear();
      framed = false;
      followId = null;
      mode = 'none';
      stops = null;
      route = null;
      routeLabels = null;
      for (const m of routeMarkers) m.remove();
      routeMarkers = [];
      drawVehicles();
      drawStops();
      drawRoute();
      for (const id of built.groups.keys()) this.setLineVisible(id, true);
    },
    resize: () => map.resize(),
    setPadding(p) {
      want = p;
      // Mid-flight (a focus flyTo, an orbit slice): moveend applies it - an easeTo now would cancel
      // the flight. Otherwise glide, so the view doesn't jump.
      if (!padOff() || map.isMoving()) return;
      anim = true;
      map.easeTo({ padding: padNow()!, duration: 300 });
    },
    setRailDim(on) {
      for (const { m, opacity, transparent } of railMats) {
        m.opacity = on ? opacity * 0.18 : opacity;
        if (m.transparent !== (on || transparent)) {
          m.transparent = on || transparent;
          m.needsUpdate = true;
        }
      }
      railDim = on;
      if (on && !routeLabels) labels.hide(); // station names step back with the rail
      map.triggerRepaint();
    },
    setStopNamesVisible(on) {
      stopNames = on;
      if (map.getLayer('stops-label')) map.setLayoutProperty('stops-label', 'visibility', on ? 'visible' : 'none');
    },
    nudge({ zoom = 0, bearing = 0, pitch = 0 }) {
      mode = 'none'; // a turn or tilt by hand ends the station orbit (following a train goes on)
      anim = true;
      map.easeTo({ zoom: map.getZoom() + zoom, bearing: map.getBearing() + bearing, pitch: Math.min(80, Math.max(0, map.getPitch() + pitch)), duration: 350 });
    },
    north() {
      mode = 'none';
      anim = true;
      map.easeTo({ bearing: 0, duration: 500 });
    },
    setStops(list) {
      stops = list;
      drawStops();
    },
    nextTrainsTo(stationId) {
      const st = allStations.find((s) => s.id === stationId);
      if (!st) return [];
      const key = st.name.split(' · ')[0];
      const ids = new Set(allStations.filter((s) => s.name.split(' · ')[0] === key && Math.hypot(s.x - st.x, s.z - st.z) < 700).map((s) => s.id));
      const best = new Map<Train['dir'], { train: Train; stop: number; left: number }>();
      for (const t of currentTrains) {
        const k = t.dir.stopIds.findIndex((id) => ids.has(id));
        if (k < 0 || k < t.nextStop) continue; // does not stop here, or already past
        const left = t.dir.stopAlong[k] - t.along;
        if (left <= 50) continue; // at the platform or about to be: not "on its way"
        const prev = best.get(t.dir);
        if (!prev || left < prev.left) best.set(t.dir, { train: t, stop: k, left });
      }
      return [...best.values()].sort((a, b) => a.left - b.left).map(({ train, stop }) => ({ train, stop }));
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      paintLabels();
      styleReady = false;
      map.setStyle(STYLE[next], { diff: false }); // a full load re-adds our layers in style.load
    },
    setUnderground(on) {
      under = on;
      if (map.getLayer('rail3d-buildings')) map.setPaintProperty('rail3d-buildings', 'fill-extrusion-opacity', on ? 0.35 : 0.9);
      map.triggerRepaint();
    },
    trains: () => currentTrains,
    setLineVisible(id, visible) {
      const g = built.groups.get(id);
      if (g) g.visible = visible;
      if (visible) hiddenLines.delete(id);
      else hiddenLines.add(id);
      for (const sh of built.shared) sh.group.visible = sh.lines.some((l) => !hiddenLines.has(l));
      paintTrains();
    },
    lineIds: () => [...built.groups.keys()],
    setLabelsVisible(visible) {
      labelsOn = visible;
      if (!visible) labels.hide();
      map.triggerRepaint();
    },
    visible: () => onScreen,
    setVehicles(list) {
      glideFrom = new Map(drawnAt);
      vehicles = list;
      glideStart = drawnAt.size ? performance.now() : 0;
      for (const id of shownAlong.keys()) if (!list.some((v) => v.id === id)) shownAlong.delete(id);
      drawVehicles();
      if (!framed && list.length) framed = fitVehicles();
    },
    followVehicle(id) {
      followId = id;
      followBus = !!id;
      const at = id && drawnAt.get(id);
      if (!at) return;
      // Like a train: orbit it as it drives, from close enough to see the 3D bus.
      mode = flat ? 'none' : 'orbit';
      map.stop();
      anim = true;
      map.easeTo({ center: at, zoom: Math.min(18, Math.max(map.getZoom(), 16.5)), pitch: flat ? 0 : Math.max(map.getPitch(), 50), duration: 1000 });
    },
    focusVehicle(id) {
      selVehicle = id;
      drawVehicles();
      const at = id && drawnAt.get(id);
      if (!at) return;
      mode = 'none';
      followId = null;
      map.flyTo({ center: at, zoom: Math.max(map.getZoom(), 15.5), duration: 1200 });
    },
    showMe(lng, lat) {
      meMarker.setLngLat([lng, lat]).addTo(map);
      meAt = [lng, lat];
      const [x, z] = local(lng, lat);
      person.position.set(x, 0, z);
      mode = 'none';
      followId = null;
      map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15), duration: 1200 });
    },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      canvasBox.removeEventListener('pointerdown', onDown, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onUp, true);
      canvasBox.removeEventListener('wheel', onWheel, true);
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
      labels.dispose();
      dot.dispose();
      cars.dispose();
      for (const t of busTex) t.dispose();
      renderer?.dispose();
      meMarker.remove();
      for (const m of routeMarkers) m.remove();
      map.remove();
      mapEl.remove();
    },
  };
}

/**
 * A journey marker's element: start = a sky dot ringed white, change = a white ring (get off, walk,
 * get on), end = a sky disc with a pin. Decorative - the station names and the steps list say the same in text -
 * and click-through, so the map under it still picks stations.
 */
function routeMarker(m: RouteMark): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.pointerEvents = 'none';
  // Centred on the station (the name sits above it - labels.ts lifts journey names clear of it).
  el.style.cssText +=
    m.kind === 'end'
      ? ';display:grid;place-items:center;width:24px;height:24px;border-radius:9999px;background:#0284c7;border:2px solid #fff;box-shadow:0 1px 4px rgb(0 0 0/.5)'
      : m.kind === 'start'
        ? ';width:16px;height:16px;border-radius:9999px;background:#0284c7;border:3px solid #fff;box-shadow:0 1px 3px rgb(0 0 0/.5)'
        : ';width:14px;height:14px;border-radius:9999px;background:#fff;border:3px solid #111827;box-shadow:0 1px 3px rgb(0 0 0/.4)';
  // lucide map-pin, white, in the destination disc.
  if (m.kind === 'end')
    el.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" stroke="#0284c7" stroke-width="2"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>';
  return el;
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

export type { Train };
