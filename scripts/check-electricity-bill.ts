// bun scripts/check-electricity-bill.ts - TNB domestic bill vs TNB's own worked examples.
// Expected figures are copied from the sources in docs/sources/tnb (see SHA256SUMS there).
import { expect } from "bun:test";
import { TEMPORARY_THRESHOLD } from "../src/data/electricity-tariffs";
import { calcBill, monthParam } from "../src/lib/electricity-bill";

type Want = Partial<Record<"tenaga" | "afa" | "kapasiti" | "rangkaian" | "runcit" | "eei" | "kwtbb" | "cukai" | "jumlah", number>>;
const check = (name: string, b: ReturnType<typeof calcBill>, want: Want) => {
  const got: Record<string, number> = {
    energy: b.energy.nonSt + b.energy.st,
    afa: b.afa.nonSt + b.afa.st,
    capacity: b.capacity.nonSt + b.capacity.st,
    network: b.network.nonSt + b.network.st,
    retail: b.retail.nonSt + b.retail.st,
    eei: b.eei,
    kwtbb: b.kwtbb,
    tax: b.tax,
    total: b.total,
  };
  for (const [k, v] of Object.entries(want)) expect(got[k], `${name} ${k} (sen)`).toBe(v);
};

// "Fahami. Guna. Nikmati." posters (mytnb.com.my/tariff/PDF/fahami-guna-nikmati-penggunaan-*-kwj.pdf,
// one page each), 600 kWh protection threshold. AFA rate is the one the poster's own AFA line implies.
const p600 = { threshold: 600 };
check("300 kWh poster", calcBill(300, { ...p600, afa: 380 }), {
  energy: 8109, afa: 0, capacity: 1365, network: 3855, retail: 0, eei: -6750, kwtbb: 0, tax: 0, total: 6579,
});
check("600 kWh poster", calcBill(600, { ...p600, afa: 380 }), {
  energy: 16218, afa: 0, capacity: 2730, network: 7710, retail: 0, eei: -5400, kwtbb: 340, tax: 0, total: 21598,
});
// 1,000 kWh poster: AFA line 35.90 = 1000 x 3.59 sen. Its ST line reads 16.06 but its own
// total RM508.24 only adds up with 16.01 - the total is asserted, the misprinted line is not.
check("1000 kWh poster", calcBill(1000, { ...p600, afa: 359 }), {
  energy: 27030, afa: 3590, capacity: 4550, network: 12850, retail: 1000, eei: -500, kwtbb: 703, total: 50824,
});
// 1,501 kWh poster: whole bill at 37.03 sen once usage passes 1,500 kWh; AFA 57.04 = 1501 x 3.80 sen.
check("1501 kWh poster", calcBill(1501, { ...p600, afa: 380 }), {
  energy: 55582, afa: 5704, capacity: 6830, network: 19288, retail: 1000, eei: 0, kwtbb: 1307, tax: 4277, total: 93988,
});

// Guide to Electricity Tariff (guide-to-electricity-tariff.pdf), printed p.29 / PDF p.31: sample bill,
// Domestik Am, 625 kWh, 600 kWh threshold. Its AFA is split over two calendar months (not modelled
// here), so only the AFA-independent lines are asserted: the ST / non-ST split per line and KWTBB.
{
  const b = calcBill(625, { ...p600, afa: 0 });
  expect(b.kwhSt, "sample bill kWh subject to ST").toBe(25);
  expect(b.energy.nonSt, "sample bill energy non-ST").toBe(16218); expect(b.energy.st, "sample bill energy ST").toBe(676);
  expect(b.capacity.nonSt, "sample bill capacity non-ST").toBe(2730); expect(b.capacity.st, "sample bill capacity ST").toBe(114);
  expect(b.network.nonSt, "sample bill network non-ST").toBe(7710); expect(b.network.st, "sample bill network ST").toBe(321);
  expect(b.retail.nonSt, "sample bill retail non-ST").toBe(0); expect(b.retail.st, "sample bill retail ST").toBe(1000);
  expect(b.eei, "sample bill EE incentive (-0.075 x 625)").toBe(-4688);
  expect(b.kwtbb, "sample bill KWTBB").toBe(369);
}

// Boundaries - rules from the guide (tariff schedule p.38, EEI table p.16, KWTBB/ST p.22) and the
// 18 Sep 2026 TNB press release (800 kWh protection for usage Sep-Dec 2026).
expect(calcBill(1500, { ...p600, afa: 0 }).rate.energy, "1500 kWh energy rate").toBe(2703);
expect(calcBill(1501, { ...p600, afa: 0 }).rate.energy, "1501 kWh energy rate").toBe(3703);
expect(calcBill(200, { ...p600, afa: 0 }).rate.eei, "200 kWh EEI rate").toBe(-2500);
expect(calcBill(201, { ...p600, afa: 0 }).rate.eei, "201 kWh EEI rate").toBe(-2450);
expect(calcBill(1000, { ...p600, afa: 0 }).rate.eei, "1000 kWh EEI rate").toBe(-50);
expect(calcBill(1001, { ...p600, afa: 0 }).rate.eei, "1001 kWh EEI rate").toBe(0);
expect(calcBill(300, { ...p600, afa: 0 }).kwtbb, "300 kWh no KWTBB").toBe(0);
expect(calcBill(301, { ...p600, afa: 0 }).kwtbb, "301 kWh pays KWTBB").toBeGreaterThan(0);
for (const [kwh, threshold, kena] of [[600, 600, false], [601, 600, true], [800, 800, false], [801, 800, true]] as const) {
  const b = calcBill(kwh, { threshold, afa: 361 });
  expect(b.retail.st > 0, `${kwh} kWh @${threshold} retail charge`).toBe(kena);
  expect(b.afa.nonSt + b.afa.st > 0, `${kwh} kWh @${threshold} AFA`).toBe(kena);
  expect(b.tax > 0, `${kwh} kWh @${threshold} service tax`).toBe(kena);
  expect(b.kwhSt, `${kwh} kWh @${threshold} kWh subject to ST`).toBe(kena ? 1 : 0);
}
expect(calcBill(0, { ...p600, afa: 0 }).total, "0 kWh").toBe(0);

// Month -> threshold + AFA. Press release: 800 kWh for usage Sep-Dec 2026. AFA: Jul/Aug 2026 from the
// posters above, Oct 2026 = +3.61 sen/kWh (Single Buyer AFA page, checked 2026-10-14).
expect(monthParam("2026-08")?.threshold, "Aug 2026 threshold").toBe(600);
expect(monthParam("2026-09")?.threshold, "Sep 2026 threshold").toBe(800);
expect(TEMPORARY_THRESHOLD.until, "800 kWh protection ends with Dec 2026 usage").toBe("2026-12");
expect(monthParam("2026-07")?.afa, "Jul 2026 AFA").toBe(359);
expect(monthParam("2026-08")?.afa, "Aug 2026 AFA").toBe(380);
expect(monthParam("2026-10")?.afa, "Oct 2026 AFA").toBe(361);
expect(monthParam("2027-01"), "AFA not announced yet -> no month").toBeNull();

// Input validation: whole kWh only.
for (const bad of [-1, 1.5, NaN, Infinity, 1_000_000]) expect(() => calcBill(bad, { ...p600, afa: 0 }), `rejects ${bad} kWh`).toThrow();

const b = calcBill(1000, { ...p600, afa: 359 });
console.log("check-bil-elektrik: ok", `1000 kWh = RM${(b.total / 100).toFixed(2)}`, `(ST ${(b.tax / 100).toFixed(2)})`);
