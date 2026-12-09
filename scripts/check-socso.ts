// bun scripts/check-socso.ts - SOCSO (Act 4, with Lindung 24) and EIS (Act 800) against PERKESO's tables
// (docs/sources/socso/, see scripts/socso/contributions.py) and a payroll.my cross-check.
import { expect } from "bun:test";
import { socso } from "../src/lib/socso";

const rm = (sen: number) => sen / 100;
const pick = (r: ReturnType<typeof socso>) => [r.employer, r.employee, r.sipEmployer, r.sipEmployee].map(rm);

// Official rows, as printed (FAQ Lampiran 1 / Act 800 image), June 2026 onwards. [wage RM, SOCSO er, ee, EIS each].
const OFFICIAL: [number, number, number, number][] = [
  [30, 0.4, 0.3, 0.05], // row 1: RM0.40, RM0.10 + RM0.20, 5 sen
  [30.01, 0.7, 0.5, 0.1], // row 2
  [5000, 86.65, 61.9, 9.9], // row 54: RM86.65, RM24.75 + RM37.15, RM9.90
  [5000.01, 88.35, 63.1, 10.1], // row 55
  [6000, 104.15, 74.4, 11.9], // row 64: RM104.15, RM29.75 + RM44.65, RM11.90
  [20000, 104.15, 74.4, 11.9], // row 65: over RM6,000 = the ceiling row
];
for (const [salary, er, ee, sip] of OFFICIAL) {
  expect(pick(socso(Math.round(salary * 100), "citizen", false, 6)), `official RM${salary}`).toEqual([er, ee, sip, sip]);
}
// Second category (60+ / foreign): row 64 RM74.40 employer, RM44.65 SKBBK employee; no EIS.
expect(pick(socso(600_000, "citizen", true, 6)), "60+ RM6,000").toEqual([74.4, 44.65, 0, 0]);
// Before June 2026 there is no SKBBK: first category RM5,000 employee = invalidity RM24.75 only; second = RM0.
expect(pick(socso(500_000, "citizen", false, 5)), "May RM5,000").toEqual([86.65, 24.75, 9.9, 9.9]);
expect(socso(500_000, "foreign", false, 5).employee, "May foreign employee").toBe(0);
expect(pick(socso(0, "citizen", false, 6)), "no wage").toEqual([0, 0, 0, 0]);

// payroll.my (HR.my, not PERKESO), fetched 2026-11-02 with "2026 Jun": SOCSO category "Employment Injury & Invalidity
// & Lindung 24" + EIS for a citizen under 60, "Employment Injury & Lindung 24" without EIS for 60+ and foreign.
// [status, 60+, wage RM, SOCSO er, SOCSO ee, EIS er, EIS ee] - all 27 equal ours.
const PAYROLL_MY: ["citizen" | "foreign", boolean, number, number, number, number, number][] = [
  ["citizen", false, 25, 0.4, 0.3, 0.05, 0.05],
  ["citizen", false, 1500, 25.35, 18.1, 2.9, 2.9],
  ["citizen", false, 3000, 51.65, 36.9, 5.9, 5.9],
  ["citizen", false, 4950, 86.65, 61.9, 9.9, 9.9],
  ["citizen", false, 5000, 86.65, 61.9, 9.9, 9.9],
  ["citizen", false, 5000.5, 88.35, 63.1, 10.1, 10.1],
  ["citizen", false, 5950, 104.15, 74.4, 11.9, 11.9],
  ["citizen", false, 6000, 104.15, 74.4, 11.9, 11.9],
  ["citizen", false, 8000, 104.15, 74.4, 11.9, 11.9],
  ["citizen", true, 25, 0.3, 0.2, 0, 0],
  ["citizen", true, 1500, 18.1, 10.85, 0, 0],
  ["citizen", true, 3000, 36.9, 22.15, 0, 0],
  ["citizen", true, 4950, 61.9, 37.15, 0, 0],
  ["citizen", true, 5000, 61.9, 37.15, 0, 0],
  ["citizen", true, 5000.5, 63.1, 37.85, 0, 0],
  ["citizen", true, 5950, 74.4, 44.65, 0, 0],
  ["citizen", true, 6000, 74.4, 44.65, 0, 0],
  ["citizen", true, 8000, 74.4, 44.65, 0, 0],
  ["foreign", false, 25, 0.3, 0.2, 0, 0],
  ["foreign", false, 1500, 18.1, 10.85, 0, 0],
  ["foreign", false, 3000, 36.9, 22.15, 0, 0],
  ["foreign", false, 4950, 61.9, 37.15, 0, 0],
  ["foreign", false, 5000, 61.9, 37.15, 0, 0],
  ["foreign", false, 5000.5, 63.1, 37.85, 0, 0],
  ["foreign", false, 5950, 74.4, 44.65, 0, 0],
  ["foreign", false, 6000, 74.4, 44.65, 0, 0],
  ["foreign", false, 8000, 74.4, 44.65, 0, 0],
];
for (const [status, age60, salary, ...expected] of PAYROLL_MY) {
  expect(pick(socso(Math.round(salary * 100), status, age60, 11)), `payroll.my ${status} ${age60 ? "60+" : ""} RM${salary}`).toEqual(expected);
}
console.log("check-perkeso: ok", `${OFFICIAL.length} official rows`, `${PAYROLL_MY.length} payroll.my cases`);
