// Zakat wang simpanan (PPZ-MAIWP rules): add up the last balance of every account at the end of
// the haul year; if the total reaches the nisab, zakat is 2.5% of the whole total. Integer sen.
import { NISAB_WP, RATE_PER_MILLE } from "../data/zakat";

export type ZakatResult = { wajib: boolean; zakatSen: number; nisabSen: number; year: number };

/** The latest published nisab row (the page says when the year has moved past it). */
export const latestNisab = () => NISAB_WP.reduce((a, b) => (b.year > a.year ? b : a));

export function zakatSimpanan(totalSen: number, nisab = latestNisab()): ZakatResult {
  if (!Number.isSafeInteger(totalSen) || totalSen < 0) throw new RangeError("totalSen");
  const wajib = totalSen >= nisab.nisabSen;
  // Half a sen and up rounds up.
  const zakatSen = wajib ? Math.floor((totalSen * RATE_PER_MILLE + 500) / 1000) : 0;
  return { wajib, zakatSen, nisabSen: nisab.nisabSen, year: nisab.year };
}
