// Station names, as DOM elements positioned over the canvas.
//
// Why DOM and not sprites: text drawn into a texture is blurry at any zoom but one, and needs a
// canvas per name. A div is crisp at every pixel ratio, costs one element, and inherits the page's
// font.
//
// The cost is that every visible label is a layout box, so this module does two things carefully:
// it only ever keeps a fixed pool of elements, and it culls hard by distance and by overlap.

import * as THREE from 'three';
import type { Station } from './network';

export type LabelPoint = {
  name: string;
  x: number;
  y: number;
  z: number;
  /** Line codes at this station, for the coloured dots. */
  lines: string[];
  /** True when the platform is underground. */
  under: boolean;
  /** Interchange or end of a line: named first when names compete for space. */
  major?: boolean;
  /** labelKey(name): how a station name is matched (case, spaces and punctuation ignored). */
  key: string;
};

/** The match key for a station name: "KL Sentral", "kl sentral · KJ15" -> "klsentral". */
export const labelKey = (name: string) => name.toLowerCase().split(' · ')[0].replace(/[^a-z0-9]/g, '');

export type LabelOptions = {
  /** Elements to keep. Beyond this the nearest are shown and the rest hidden. */
  max?: number;
  /** Called when a label is clicked. */
  onPick?: (point: LabelPoint) => void;
};

export type Labels = {
  /** Reproject every label for the current camera. Call at most every second frame. `only`
   * (labelKey -> rank, 0 first): show just these stations - a planned journey's - best rank first. */
  update: (camera: THREE.Camera, only?: Map<string, number> | null) => void;
  /** Hide every label until the next update(). */
  hide: () => void;
  dispose: () => void;
};

type Entry = { el: HTMLDivElement; point: LabelPoint };

// A div per label is the right shape here (three.js wants a title), but the engine has a fixed pool
// and this is the only allocation: one Vector3 for projection, reused every frame.
const scratch = new THREE.Vector3();

/**
 * A pool of label elements over `host`.
 *
 * `host` must be positioned (relative/absolute) and must not clip, or a label near the edge is cut
 * off instead of sliding out of view.
 */
export function createLabels(
  host: HTMLElement,
  points: LabelPoint[],
  colours: Map<string, string>,
  opts: LabelOptions = {},
): Labels {
  const max = opts.max ?? 24;
  const entries: Entry[] = [];
  const pool: HTMLDivElement[] = [];
  let disposed = false;

  function element(index: number): HTMLDivElement {
    const existing = pool[index];
    if (existing) return existing;
    const el = document.createElement('div');
    el.style.cssText = [
      'position:absolute',
      'left:0',
      'top:0',
      'white-space:nowrap',
      'pointer-events:auto',
      'cursor:pointer',
      'font:600 11px/1.25 ui-monospace,SFMono-Regular,Menlo,monospace',
      'padding:2px 6px',
      'border-radius:4px',
      // Theme colours come from the host (engine.setTheme), so a switch needs no repaint here.
      'background:var(--l3-bg)',
      'color:var(--l3-fg)',
      'border:1px solid var(--l3-border)',
      'will-change:transform',
    ].join(';');
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const entry = entries.find((e) => e.el === el);
      if (entry) opts.onPick?.(entry.point);
    });
    pool[index] = el;
    host.appendChild(el);
    return el;
  }

  /** Rebuild the inner content only when the name or its lines change. */
  function paint(el: HTMLDivElement, point: LabelPoint) {
    const key = `${point.name}|${point.lines.join(',')}|${point.under ? 'u' : ''}`;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.replaceChildren();
    for (const code of point.lines.slice(0, 3)) {
      const dot = document.createElement('i');
      dot.style.cssText = `display:inline-block;width:6px;height:6px;border-radius:2px;margin-right:4px;vertical-align:middle;background:${colours.get(code) ?? '#8899aa'}`;
      el.appendChild(dot);
    }
    const text = document.createElement('span');
    text.textContent = point.name;
    if (point.under) text.style.opacity = '0.72';
    el.appendChild(text);
  }

  // Size from a ResizeObserver: reading clientWidth in update(), right after the last update's style
  // writes, forced a layout every frame while dragging.
  const size = { w: host.clientWidth, h: host.clientHeight };
  const ro = new ResizeObserver(() => {
    size.w = host.clientWidth;
    size.h = host.clientHeight;
  });
  ro.observe(host);

  return {
    update(camera, only) {
      if (disposed) return;
      const { w, h } = size;
      if (!w || !h) return;

      const visible: { point: LabelPoint; sx: number; sy: number; d: number; lift: boolean }[] = [];
      const cx = w / 2;
      const cy = h / 2;
      for (const point of points) {
        const rank = only ? only.get(point.key) : point.major ? 0 : 1;
        if (rank === undefined) continue;
        scratch.set(point.x, point.y, point.z);
        scratch.project(camera);
        if (scratch.z > 1) continue;
        if (scratch.x < -1 || scratch.x > 1 || scratch.y < -1 || scratch.y > 1) continue;
        visible.push({
          point,
          sx: (scratch.x * 0.5 + 0.5) * w,
          sy: (-scratch.y * 0.5 + 0.5) * h,
          // Interchanges and termini first, then nearest the middle of the view - so a whole-valley
          // view names the whole network, not just the cluster around KL city centre.
          d: rank * 1e7 + Math.hypot((scratch.x * 0.5 + 0.5) * w - cx, (-scratch.y * 0.5 + 0.5) * h - cy),
          // A journey's start / change / end carry a marker: name it above the marker, not on it.
          lift: !!only && rank === 0,
        });
      }
      visible.sort((a, b) => a.d - b.d);

      let n = 0;
      for (const v of visible) {
        if (n >= max) break;
        // Screen-space collision on each label's own width (11 px monospace = ~6.7 px a character,
        // plus padding and line dots): the higher-ranked one wins. Cheap because n is capped at max.
        const vw = labelWidth(v.point);
        let clash = false;
        for (let i = 0; i < n; i++) {
          const el = entries[i].el;
          const ex = Number(el.dataset.sx ?? 0);
          const ey = Number(el.dataset.sy ?? 0);
          if (Math.abs(ex - v.sx) < (vw + labelWidth(entries[i].point)) / 2 + 6 && Math.abs(ey - v.sy) < 22) {
            clash = true;
            break;
          }
        }
        if (clash) continue;

        const el = element(n);
        paint(el, v.point);
        el.dataset.sx = String(v.sx);
        el.dataset.sy = String(v.sy);
        if (el.style.display) el.style.display = '';
        el.style.transform = `translate(${v.sx.toFixed(1)}px, ${v.sy.toFixed(1)}px) translate(-50%, ${v.lift ? 'calc(-100% - 16px)' : '-130%'})`;
        if (!entries[n] || entries[n].el !== el) entries[n] = { el, point: v.point };
        else entries[n].point = v.point;
        n++;
      }
      for (let i = n; i < pool.length; i++) if (pool[i].style.display !== 'none') pool[i].style.display = 'none';
      entries.length = n;
    },
    hide() {
      for (const el of pool) el.style.display = 'none';
    },
    dispose() {
      disposed = true;
      ro.disconnect();
      for (const el of pool) el.remove();
      pool.length = 0;
      entries.length = 0;
    },
  };
}

/** Turn network stations into label points, one per interchange. */
function labelWidth(p: LabelPoint) {
  return p.name.length * 6.7 + 14 + Math.min(p.lines.length, 3) * 10;
}

export function labelPointsFrom(stations: Station[], linesByStop: Map<string, string[]>): LabelPoint[] {
  const seen = new Map<string, LabelPoint>();
  for (const s of stations) {
    const key = labelKey(s.name);
    const prev = seen.get(key);
    const codes = linesByStop.get(s.id) ?? [];
    if (prev) {
      for (const c of codes) if (!prev.lines.includes(c)) prev.lines.push(c);
      if (s.y < prev.y) prev.y = s.y;
      prev.under = prev.under || s.under;
      continue;
    }
    seen.set(key, {
      name: s.name.split(' · ')[0],
      x: s.x,
      y: s.y,
      z: s.z,
      lines: [...codes],
      under: s.under,
      key,
    });
  }
  return [...seen.values()];
}
