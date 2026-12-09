// PCB (Potongan Cukai Bulanan / MTD) for normal remuneration, per LHDN's computerized-calculation
// specification (src/data/mtd/2026.ts; page refs there). Pure, all amounts in integer sen.
// Scope: resident, the same wage every month from January, allowable deductions (TP1, LP) per month, and one
// additional remuneration (bonus) in the requested month only (5-step formula, spec p.12-13). No TP3 / BIK.
import { MTD_2026 } from "../data/mtd/2026";

export type DataMtd = typeof MTD_2026;
export type Category = 1 | 2 | 3;

export interface InputMtd {
  salarySen: number; // Y1: monthly normal remuneration (taxable part only)
  epfSen: number; // K1: employee EPF on that wage (src/lib/epf.ts)
  month: number; // 1-12: month being paid
  category: Category; // 1 single, 2 spouse not working, 3 spouse working / divorced / widowed / single with adopted child
  child?: { regular?: number; ipt?: number; oku?: number; okuIpt?: number };
  oku?: boolean; // DU
  spouseOku?: boolean; // SU
  zakatSen?: number; // zakat deducted every month
  lpSen?: number[]; // allowable deductions (TP1) by month, index 0 = January; earlier months add up as ΣLP
  bonus?: { salarySen: number; epfSen: number }; // Yt and Kt: additional remuneration paid in `bulan`, and its EPF
}

// Term 2: 1-4 sen up to 5, 6-9 up to 10.
export const naik5sen = (sen: number) => Math.ceil(sen / 5) * 5;

// Terms 3-5: MTD under RM10 before zakat is not deducted; after zakat, whatever is left is.
export const afterZakat = (mtdSen: number, zakatSen: number) => Math.max((mtdSen < 1_000 ? 0 : mtdSen) - zakatSen, 0);

// shortcut: the spec gives only "30% of remuneration" (p.10); Term 2's 5-sen rounding is applied too.
export const mtdNonResident = (salarySen: number, d: DataMtd = MTD_2026) =>
  naik5sen(Math.trunc((salarySen * d.nonResidentRate) / 100));

export function mtd(input: InputMtd, d: DataMtd = MTD_2026) {
  const { salarySen: Y, epfSen, month, category, child = {}, oku, spouseOku, zakatSen: zakat = 0, lpSen = [], bonus } = input;
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError(`bulan ${month}`);
  const limit = d.epfLimit * 100;
  const C =
    category === 1
      ? 0 // category 1: C = 0 (p.11)
      : (child.regular ?? 0) * d.child.regular + (child.ipt ?? 0) * d.child.ipt + (child.oku ?? 0) * d.child.oku + (child.okuIpt ?? 0) * d.child.okuIpt;
  const reliefs = 100 * (d.D + (category === 2 ? d.S : 0) + (oku ? d.DU : 0) + (spouseOku ? d.SU : 0) + d.Q * C);

  // Σ(Y−K), K, X, Z are what earlier months of this year paid; with one constant wage they are
  // rebuilt by running January up to the requested month.
  // Table 1 for a P (sen): M, R, B and the year's tax, cut to the sen (Term 1).
  const tax = (P: number) => {
    const row = d.schedule1.findLast(([M]) => P > M * 100);
    const [M, R, B13, B2] = row ? row.map((v, i) => (i === 1 ? v : v * 100)) : [0, 0, 0, 0];
    const B = category === 2 ? B2 : B13;
    return { M, R, B, yearlyTax: row ? Math.trunc(((P - M) * R) / 100) + B : 0 };
  };

  let sigmaYK = 0, K = 0, X = 0, Z = 0, sigmaLP = 0;
  for (let m = 1; ; m++) {
    const n = 12 - m;
    const LP = sigmaLP + (lpSen[m - 1] ?? 0); // ΣLP + LP1
    const K1 = Math.min(epfSen, limit - K); // K + K1 + K2·n within the yearly qualifying amount
    const K2 = n ? Math.min(Math.trunc((limit - K - K1) / n), K1) : 0;
    const P = sigmaYK + (Y - K1) + (Y - K2) * n - reliefs - LP;
    const { M, R, B, yearlyTax } = tax(P);
    const current = naik5sen(Math.max(Math.trunc((yearlyTax - (Z + X)) / (n + 1)), 0)); // Step 1[C]
    const mtdBeforeZakat = afterZakat(current, 0);
    const net = afterZakat(mtdBeforeZakat, zakat); // Step 1[D]
    if (m === month) {
      const regular = { n, K, K1, K2, X, Z, sigmaYK, sigmaLP, LP, P, M, R, B, yearlyTax, mtdBeforeZakat };
      if (!bonus || bonus.salarySen <= 0) return { ...regular, mtdSen: net, extra: null };
      // Steps 1[E]-5: the year's tax with the bonus, minus what normal pay will have paid by December.
      const yearly = X + current * (n + 1); // Step 1[E]
      const Kt = Math.min(bonus.epfSen, limit - K - K1); // Kt*: within the qualifying amount too
      const K2t = n ? Math.min(Math.trunc((limit - K - K1 - Kt) / n), K1) : 0;
      const Pt = sigmaYK + (Y - K1) + (Y - K2t) * n + (bonus.salarySen - Kt) - reliefs - LP; // Step 2[B]
      const t = tax(Pt); // Step 3
      const mtdBonus = naik5sen(Math.max(t.yearlyTax - (yearly + Z), 0)); // Step 4
      return { ...regular, mtdSen: net + mtdBonus, extra: { yearly, Kt, K2: K2t, P: Pt, ...t, mtdBonus } }; // Step 5
    }
    sigmaYK += Y - K1;
    K += K1;
    X += net;
    Z += zakat;
    sigmaLP = LP;
  }
}
