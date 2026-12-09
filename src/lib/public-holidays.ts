// Public holiday logic over src/data/public-holidays.ts - pure, ISO dates in Malaysian time
// (the page passes todayMY()). Check: bun scripts/check-public-holidays.ts
import { PUBLIC_HOLIDAYS, type PublicHoliday, type HolidayYear } from "../data/public-holidays";
import type { StateId } from "../data/school-calendar";
import { appliesTo, daysBetween } from "./school-calendar";

export const yearFor = (year: number): HolidayYear | undefined => PUBLIC_HOLIDAYS.find((t) => t.year === year);

export const holidaysFor = (state: StateId, year: number): PublicHoliday[] =>
  yearFor(year)?.holiday.filter((c) => appliesTo(c, state)) ?? [];

/** Today's holiday(s), else the next date with one; null past the last published year. */
export function nextHoliday(state: StateId, today: string): { date: string; names: string[]; daysLeft: number } | null {
  const all = PUBLIC_HOLIDAYS.flatMap((t) => holidaysFor(state, t.year));
  const date = all.find((c) => c.date >= today)?.date;
  if (!date) return null;
  return { date, names: all.filter((c) => c.date === date).map((c) => c.name), daysLeft: daysBetween(today, date) };
}
