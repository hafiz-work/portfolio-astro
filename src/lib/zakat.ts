// Zakat wang simpanan (PPZ-MAIWP rules): add up the last balance of every account at the end of
// the haul year; if the total reaches the nisab, zakat is 2.5% of the whole total. Integer sen.
import { NISAB_WP, RATE_PER_MILLE, URUF_PAKAI_G, URUF_SIMPAN_G } from "../data/zakat";

export type ZakatResult = { wajib: boolean; zakatSen: number; nisabSen: number; year: number };

/** The latest published nisab row (the page says when the year has moved past it). */
export const latestNisab = () => NISAB_WP.reduce((a, b) => (b.year > a.year ? b : a));

/** 2.5% of an amount in sen; half a sen and up rounds up. */
const rate = (sen: number) => Math.floor((sen * RATE_PER_MILLE + 500) / 1000);

export type GoldPart = { wajib: boolean; valueSen: number; zakatSen: number };

/**
 * Zakat emas (PPZ-MAIWP): stored gold from 85 g and worn jewellery over 800 g, each assessed on its
 * whole weight, valued at PPZ's gold price per gram. Weights in grams, up to 2 decimals.
 */
export function zakatEmas(simpanG: number, pakaiG: number, nisab = latestNisab()) {
  const part = (g: number, wajibAt: (g: number) => boolean): GoldPart => {
    const cg = Math.round(g * 100); // centigrams keep the sum in integers
    if (!Number.isSafeInteger(cg) || cg < 0) throw new RangeError("grams");
    const valueSen = Math.round((cg * nisab.goldPerGramSen) / 100);
    const wajib = wajibAt(cg / 100);
    return { wajib, valueSen, zakatSen: wajib ? rate(valueSen) : 0 };
  };
  const simpan = part(simpanG, (g) => g >= URUF_SIMPAN_G);
  const pakai = part(pakaiG, (g) => g > URUF_PAKAI_G);
  return { simpan, pakai, zakatSen: simpan.zakatSen + pakai.zakatSen, goldPerGramSen: nisab.goldPerGramSen, year: nisab.year };
}

export function zakatSimpanan(totalSen: number, nisab = latestNisab()): ZakatResult {
  if (!Number.isSafeInteger(totalSen) || totalSen < 0) throw new RangeError("totalSen");
  const wajib = totalSen >= nisab.nisabSen;
  const zakatSen = wajib ? rate(totalSen) : 0;
  return { wajib, zakatSen, nisabSen: nisab.nisabSen, year: nisab.year };
}
