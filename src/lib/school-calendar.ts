// School calendar logic over src/data/school-calendar.ts - pure, dates are ISO
// yyyy-mm-dd in Malaysian time (the page passes todayMY()).
// Check: bun scripts/check-school-calendar.ts
import { STATES, SCHOOL_CALENDAR, type Day, type Calendar, type Group, type StateId } from "../data/school-calendar";

export const isState = (id: string): id is StateId => STATES.some((n) => n.id === id);

export const calendarFor = (year: number): Calendar | undefined => SCHOOL_CALENDAR.find((k) => k.year === year);

export function groupOf(state: StateId, k: Calendar): Group {
  return k.group.A.includes(state) ? "A" : "B";
}

export const appliesTo = (h: Day, state: StateId) =>
  (!h.only || h.only.includes(state)) && !h.except?.includes(state);

/** Whole days from `from` to `to` (both ISO dates). */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export interface Holiday {
  name: string;
  start: string;
  end: string;
  /** 0 while the break is on. */
  daysLeft: number;
}

/** Every break for a state, in date order: school holidays + festive breaks that have a KPM extra day. */
export function breaksFor(state: StateId): Omit<Holiday, "daysLeft">[] {
  return SCHOOL_CALENDAR.flatMap((k) => {
    const g = groupOf(state, k);
    const school = k.block[g].filter((b) => b.kind === "cuti");
    const festive = k.festival.flatMap((p) => {
      const extra = p.extra[g].filter((h) => appliesTo(h, state));
      if (!extra.length) return []; // festival inside a school holiday, or no school day off
      const dates = [...p.days.filter((h) => appliesTo(h, state)), ...extra].map((h) => h.date).sort();
      return [{ name: p.name, start: dates[0], end: dates.at(-1)! }];
    });
    return [...school, ...festive].map(({ name, start, end }) => ({ name, start, end }));
  }).sort((a, b) => a.start.localeCompare(b.start));
}

/** The break on today, else the next one; null past the last published year. */
export function nextBreak(state: StateId, today: string): Holiday | null {
  const b = breaksFor(state).find((x) => x.end >= today);
  return b ? { ...b, daysLeft: Math.max(0, daysBetween(today, b.start)) } : null;
}
