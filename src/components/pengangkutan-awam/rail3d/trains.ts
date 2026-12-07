// Turning a timetable into the trains on it.
//
// Prasarana publishes headways, not trips: "every 180 s from 06:00 to 09:00". A train's position is
// therefore derived, not tracked. This module is that derivation and nothing else - no three.js, no
// DOM - so it can be tested against recorded counts.
//
// The one thing worth understanding before reading it: a direction's `dist` is a distance along the
// path, and a service's `stops` are times. A train at time `t` is therefore found by
//   time -> which stop pair it is between -> how far between them -> metres along the path.

import { inTunnel, pointAlong, serviceKey, type Direction, type Line, type Service, type ServiceKey } from './network';

export type Train = {
  /** Stable across frames: line, direction and the scheduled departure second. */
  id: string;
  line: Line;
  dir: Direction;
  /** Metres along dir.path. */
  along: number;
  /** Index of the stop it is at (dwelling) or heading to. */
  nextStop: number;
  /** True while it sits at a platform. */
  dwelling: boolean;
  /** Smoothed km/h, 0 while dwelling. */
  kmh: number;
  x: number;
  y: number;
  z: number;
  inTunnel: boolean;
};

/** Smoothstep: a train decelerates into a stop and accelerates out. Linear looks like a toy. */
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Seconds since local midnight in Malaysia. UTC+8, no DST, so shift and read UTC fields. */
export function nowLocal(): { seconds: number; weekday: number } {
  const d = new Date(Date.now() + 8 * 3600e3);
  return {
    seconds: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  };
}

type SpeedEntry = { along: number; t: number; v: number };

/**
 * Enumerates every train in service at `seconds`, for every visible line.
 *
 * `speed` is the caller's map of previous positions; pass the same Map each frame and each train
 * carries an eased speed reading.
 */
/**
 * Departure phase, as a fraction of the headway, per line + direction index. The timetable gives
 * frequencies (windows of start/end/headway), not exact times, and Ampang + Sri Petaling windows all
 * start together - so on their shared Sentul Timur-Chan Sow Lin track every Sri Petaling train sat
 * on an Ampang one and the pair read as one 170 m train. Real trains alternate; half a headway does.
 */
// Found by search: these two leave the fewest same-heading overlaps on the shared track (10,281 -> 300
// of ~90k train samples, 06:00-23:00 every 30 s; the rest are where the lines meet at Chan Sow Lin).
export const PHASE: Record<string, number> = { 'PH-0': 0.875, 'PH-1': 0.25 };

export function trainsAt(
  lines: Line[],
  seconds: number,
  weekday: number,
  speed: Map<string, SpeedEntry> = new Map(),
): Train[] {
  const key = serviceKey(weekday);
  const prevKey = serviceKey((weekday + 6) % 7) as ServiceKey;
  const out: Train[] = [];
  const pos = { x: 0, y: 0, z: 0 };

  for (const line of lines) {
    for (let di = 0; di < line.directions.length; di++) {
      const dir = line.directions[di];

      // Today's service, then yesterday's with a +86400 offset: after midnight, the last trains of
      // the previous day are still running.
      for (const [svcKey, offset] of [
        [key, 0],
        [prevKey, 86400],
      ] as [ServiceKey, number][]) {
        const svc: Service | undefined = dir.services[svcKey];
        if (!svc) continue;
        collect(line, dir, di, svc, svcKey, seconds + offset, offset, speed, out, pos);
      }
    }
  }
  return out;
}

function collect(
  line: Line,
  dir: Direction,
  dirIndex: number,
  svc: Service,
  svcKey: ServiceKey,
  t: number,
  offset: number,
  speed: Map<string, SpeedEntry>,
  out: Train[],
  pos: { x: number; y: number; z: number },
) {
  const stops = svc.stops;
  if (stops.length < 2) return;
  const totalRun = stops[stops.length - 1][0];

  for (const window of svc.windows) {
    const [start, end, headway] = window;
    // A train is in service from its first departure until it reaches the last stop.
    if (t < start || t > end + totalRun) continue;

    const kMin = Math.max(0, Math.ceil((t - totalRun - start) / headway));
    const kMax = Math.floor((Math.min(t, end - 1) - start) / headway);
    if (kMax < kMin) continue;

    const phase = (PHASE[`${line.id}-${dirIndex}`] ?? 0) * headway;
    for (let k = kMin - 1; k <= kMax; k++) {
      const departure = start + k * headway + phase;
      if (departure < start || departure >= end) continue;
      const rel = t - departure; // seconds since the train left its first stop
      if (rel < 0 || rel > totalRun) continue;

      // Which stop pair is it between?
      let i = 0;
      while (i < stops.length - 1 && stops[i + 1][0] <= rel) i++;

      let along: number;
      let nextStop: number;
      let dwelling: boolean;

      const arriveAt = stops[i][0];
      const departFrom = stops[i][1];

      if (rel <= departFrom || i === stops.length - 1) {
        // At the platform: standing still, however long the dwell lasts.
        along = dir.stopAlong[i];
        nextStop = i;
        dwelling = true;
      } else {
        // Between this stop and the next. Progress is measured from this stop's departure to the
        // next stop's arrival, so the dwell is excluded from the movement.
        const nextArrive = stops[i + 1][0];
        const span = Math.max(1, nextArrive - departFrom);
        const f = smooth(Math.min(1, (rel - departFrom) / span));
        along = dir.stopAlong[i] + (dir.stopAlong[i + 1] - dir.stopAlong[i]) * f;
        nextStop = i + 1;
        dwelling = false;
      }
      // `arriveAt` is unused beyond ordering, but keep the read to make the intent obvious.
      void arriveAt;

      const id = `${line.id}-${dirIndex}-${svcKey}-${departure}`;

      // Speed: eased over frames so the reading does not flicker.
      let kmh = 0;
      const prev = speed.get(id);
      if (prev && t > prev.t) {
        const inst = Math.abs(along - prev.along) / (t - prev.t);
        prev.v = prev.v * 0.85 + inst * 0.15;
        prev.along = along;
        prev.t = t;
        kmh = dwelling ? 0 : Math.round(prev.v * 3.6);
      } else if (!prev) {
        speed.set(id, { along, t, v: 0 });
      }

      pointAlong(dir, along, pos);
      out.push({
        id,
        line,
        dir,
        along,
        nextStop,
        dwelling,
        kmh,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        inTunnel: inTunnel(dir, along),
      });
    }
  }
}

/** Drop stale speed entries so a long session does not grow the map without bound. */
export function pruneSpeed(speed: Map<string, SpeedEntry>, max = 4000) {
  if (speed.size <= max) return;
  speed.clear();
}
