// bun scripts/check-epf.ts - KWSP contributions vs the Third Schedule PDF (October 2025 wages).
import { expect } from "bun:test";
import { THIRD_SCHEDULE } from "../src/data/epf/2025-10";
import { contribution } from "../src/lib/epf";

const rm = (n: number) => Math.round(n * 100);
const sen = (r: ReturnType<typeof contribution>) => [r.share, r.employer, r.employee];

// Rows read off the PDF (2026-10-14).
expect(sen(contribution(rm(10), "citizen", false)), "A RM10 = NIL").toEqual(["A", 0, 0]);
expect(sen(contribution(rm(10.01), "citizen", false)), "A RM10.01").toEqual(["A", 300, 300]);
expect(sen(contribution(rm(5000), "citizen", false)), "A RM5,000 (13%)").toEqual(["A", 65000, 55000]);
expect(sen(contribution(rm(5000.01), "pr", false)), "A RM5,000.01 (12%)").toEqual(["A", 61200, 56100]);
expect(sen(contribution(rm(5500), "citizen", false)), "A RM5,500 (LHDN Exhibit 5 KWSP)").toEqual(["A", 66000, 60500]);
expect(sen(contribution(rm(20000), "citizen", false)), "A RM20,000").toEqual(["A", 240000, 220000]);
expect(sen(contribution(rm(5000), "pr", true)), "C RM5,000").toEqual(["C", 32500, 27500]);
expect(sen(contribution(rm(20000), "citizen", true)), "E RM20,000").toEqual(["E", 80000, 0]);
// Above RM20,000: 12% / 11% of wages, rounded up to the ringgit.
expect(sen(contribution(rm(25000), "citizen", false)), "A RM25,000").toEqual(["A", 300000, 275000]);
expect(sen(contribution(rm(20000.01), "citizen", false)), "A RM20,000.01").toEqual(["A", 240100, 220100]);
expect(sen(contribution(rm(3000), "foreign", false)), "F RM3,000").toEqual(["F", 6000, 6000]);
expect(sen(contribution(rm(3010), "foreign", true)), "F RM3,010 rounds up").toEqual(["F", 6100, 6100]);
// Part F total = 4% of wages rounded up once (RM61), not the two rounded-up shares (RM62).
expect(contribution(rm(1525), "foreign", false).total, "F RM1,525 total").toBe(6100);
expect(contribution(rm(5000), "citizen", false).total, "A RM5,000 total").toBe(120000);

// Every band = each share of the band's upper bound rounded up to the ringgit - the rule
// lib/epf.ts follows above RM20,000. A/C rates drop at RM5,000.
const rates = { A: [[1300, 1100], [1200, 1100]], C: [[650, 550], [600, 550]], E: [[400, 0], [400, 0]] };
for (const [part, rows] of Object.entries(THIRD_SCHEDULE)) {
  let prev = 0;
  for (const [hulu, er, ee] of rows) {
    if (prev >= 1000) {
      const [rer, ree] = rates[part as keyof typeof rates][hulu > 500_000 ? 1 : 0];
      const up = (bp: number) => Math.ceil((hulu * bp) / 1_000_000) * 100;
      expect([er, ee], `Part ${part} band to ${hulu / 100}`).toEqual([up(rer), up(ree)]);
    }
    prev = hulu;
  }
}
// Part A note (p.12): RM4,000 wage + RM3,000 bonus -> employer 13% x RM7,000 = RM910 (table would give 12% = RM840);
// employee from the table (RM6,900.01-RM7,000 band = RM770). Without a bonus the table applies as usual.
expect(contribution(700_000, "citizen", false, 400_000), "bonus 13% note").toEqual({ share: "A", employer: 91_000, employee: 77_000, total: 168_000 });
expect(contribution(700_000, "citizen", false).employer, "no bonus: 12% table").toBe(84_000);
expect(contribution(700_000, "citizen", false, 600_000).employer, "wage already over RM5,000: table").toBe(84_000);
console.log("check-kwsp: ok", Object.entries(THIRD_SCHEDULE).map(([p, r]) => `${p}:${r.length}`).join(" "));
