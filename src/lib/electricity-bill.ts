/**
 * TNB domestic bill (Tarif Domestik Am, Peninsular Malaysia) for one calendar month of usage.
 * Integer sen throughout. Rounding and the ST / non-ST split follow TNB's own calculator
 * (mytnb.com.my/tariff, calculator-newDomestic.js): each charge is rounded to the sen separately
 * for the kWh under and over the threshold, half away from zero.
 * shortcut: one calendar month only - TNB splits a bill period that spans two months (AFA and
 * threshold per month), and taxes the whole bill when the period is under 28 days. Upgrade if
 * users ask to enter meter dates.
 */
import { AFA, TEMPORARY_THRESHOLD, EEI, TARIFFS } from "../data/electricity-tariffs";

export interface Param {
  /** AFA, 1/100 sen per kWh (negative = rebate). */
  afa: number;
  /** Protection threshold, kWh. */
  threshold: number;
}
export interface Charge {
  /** sen for the kWh at or under the threshold (not subject to ST) */
  nonSt: number;
  /** sen for the kWh over it (subject to ST) */
  st: number;
}
export interface Bill {
  kwh: number;
  kwhSt: number;
  rate: { energy: number; afa: number; eei: number };
  energy: Charge;
  afa: Charge;
  capacity: Charge;
  network: Charge;
  retail: Charge;
  eei: number;
  /** Usage charges before ST and KWTBB (TNB's "Caj Penggunaan Bulan Semasa"). */
  charge: number;
  tax: number;
  kwtbb: number;
  /** Before TNB's rounding adjustment (penggenapan). */
  total: number;
}

export const MAX_KWH = 99_999;

/** Integer n / d rounded half away from zero (d > 0). */
const rounded = (n: number, d: number) => Math.sign(n) * Math.floor((2 * Math.abs(n) + d) / (2 * d));

/** Threshold + AFA for a usage month "YYYY-MM"; null when TNB has not announced its AFA. */
export function monthParam(month: string): Param | null {
  const afa = AFA[month];
  if (afa === undefined) return null;
  const temporary = month >= TEMPORARY_THRESHOLD.from && month <= TEMPORARY_THRESHOLD.until;
  return { afa, threshold: temporary ? TEMPORARY_THRESHOLD.kwh : TARIFFS.threshold };
}

export function calcBill(kwh: number, { afa, threshold }: Param): Bill {
  if (!Number.isInteger(kwh) || kwh < 0 || kwh > MAX_KWH) throw new RangeError(`kWh mesti nombor bulat 0-${MAX_KWH}`);
  const kwhSt = Math.max(0, kwh - threshold);
  const kwhNon = kwh - kwhSt;
  const excess = kwhSt > 0;
  const per = (rate: number): Charge => ({ nonSt: rounded(kwhNon * rate, 100), st: rounded(kwhSt * rate, 100) });
  const totalCharge = (c: Charge) => c.nonSt + c.st;

  const energyRate = kwh > TARIFFS.highEnergyLimit ? TARIFFS.highEnergy : TARIFFS.energy;
  const eeiRate = EEI.find((t) => kwh <= t.until)?.rate ?? 0;
  const energy = per(energyRate);
  const charge = { energy, afa: per(excess ? afa : 0), capacity: per(TARIFFS.capacity), network: per(TARIFFS.network) };
  const retail: Charge = { nonSt: 0, st: excess ? TARIFFS.retail : 0 };
  const eei = rounded(kwh * eeiRate, 100);

  // TNB spreads the incentive over the two parts by kWh, unrounded, then rounds each subtotal.
  const parts = [...Object.values(charge), retail];
  const sumNon = parts.reduce((s, c) => s + c.nonSt, 0);
  const sumSt = parts.reduce((s, c) => s + c.st, 0);
  const subNon = kwh === 0 ? 0 : rounded(sumNon * kwh + eei * kwhNon, kwh);
  const subSt = kwh === 0 ? 0 : rounded(sumSt * kwh + eei * kwhSt, kwh);
  const tax = excess ? rounded(subSt * TARIFFS.taxPercent, 100) : 0;
  // KWTBB is on energy + capacity + network less the incentive - not AFA or the retail charge.
  const baseKwtbb = totalCharge(energy) + totalCharge(charge.capacity) + totalCharge(charge.network) + eei;
  const kwtbb = kwh > TARIFFS.kwtbbLimit ? rounded(baseKwtbb * TARIFFS.kwtbbPerThousand, 1000) : 0;

  return {
    kwh,
    kwhSt,
    rate: { energy: energyRate, afa, eei: eeiRate },
    ...charge,
    retail,
    eei,
    charge: subNon + subSt,
    tax,
    kwtbb,
    total: subNon + subSt + tax + kwtbb,
  };
}
