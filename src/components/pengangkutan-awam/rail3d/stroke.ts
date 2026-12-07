// Drawing a rail line so it reads at any zoom.
//
// The problem this solves: the guideway is about 5 m wide and the network spans 39 km, so a fitting
// camera sits 33 km out and the deck is far under one pixel. Geometry cannot fix that - a wider deck
// would look wrong up close.
//
// A three.js Line2 draws in screen pixels instead of world units, so a line is 3 px wide whether you
// are 300 m or 30 km from it. That is the same trick a printed transit map uses.
//
// Two passes make a transit line: a pale casing underneath, then the colour on top. The casing
// separates two lines that run alongside each other and keeps the colour readable on a dark ground.

import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export type StrokeOptions = {
  /** Width in CSS pixels. */
  width: number;
  isCasing: boolean;
  /** Lifted off the deck so it does not z-fight with it. */
  lift?: number;
  /**
   * Multiplier applied to negative y (underground). A 45 m tunnel drawn at true depth is invisible at
   * valley scale, so it is exaggerated - exactly as the 3D live map does. 1 disables it.
   */
  depthScale?: number;
  /** Dashed: a second line running on track another line already draws. */
  dashed?: boolean;
};

/** Apply the depth exaggeration to one y. Positive heights are left alone. */
export function exaggerateY(y: number, depthScale = 1): number {
  return y >= 0 ? y : y * depthScale;
}

/**
 * One line along a path.
 *
 * `flat` is a flat [x, y, z, x, y, z, …] array, which is what LineGeometry wants; converting from
 * Vector3 here keeps that detail out of the caller.
 */
export function strokeFromPoints(
  points: { x: number; y: number; z: number }[],
  colour: THREE.Color,
  opts: StrokeOptions,
): { line: Line2; material: LineMaterial } | null {
  if (points.length < 2) return null;
  const flat: number[] = [];
  const lift = opts.lift ?? 6;
  const depthScale = opts.depthScale ?? 1;
  // The real y is kept, including negative. Flattening it here is what made every line look like it
  // ran at ground level: a tunnel at -12 m was drawn at +6 m, the same as a viaduct.
  for (const p of points) flat.push(p.x, exaggerateY(p.y, depthScale) + lift, p.z);
  return stroke(flat, colour, opts);
}

/** The same, from an already-flat [x, y, z, …] array. */
export function stroke(
  flat: number[],
  colour: THREE.Color,
  opts: StrokeOptions,
): { line: Line2; material: LineMaterial } | null {
  if (flat.length < 6) return null;

  const geometry = new LineGeometry();
  geometry.setPositions(flat);

  const material = new LineMaterial({
    color: opts.isCasing ? 0xffffff : colour.getHex(),
    linewidth: opts.width,
    transparent: true,
    opacity: opts.isCasing ? 0.55 : 1,
    // Kept depth-tested: a line behind a building or under the ground should still occlude, or the
    // map stops reading as 3D.
    depthTest: true,
    worldUnits: false,
    dashed: opts.dashed ?? false,
    dashSize: 90, // metres along the track
    gapSize: 90,
  });
  // A LineMaterial draws in pixels, so it needs the pixel size of the viewport. Callers must update
  // this on resize or every line goes soft and the wrong width.
  material.resolution.set(
    typeof innerWidth === 'number' ? innerWidth : 1,
    typeof innerHeight === 'number' ? innerHeight : 1,
  );

  const line = new Line2(geometry, material);
  line.computeLineDistances();
  line.renderOrder = opts.isCasing ? 3 : 4;
  return { line, material };
}

/** Update every resolution at once, on resize. */
export function setStrokeResolution(materials: LineMaterial[], width: number, height: number) {
  for (const m of materials) m.resolution.set(width, height);
}
