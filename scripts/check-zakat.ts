// Offline check for src/lib/zakat.ts + src/data/zakat.ts. Run: bun scripts/check-zakat.ts
// Cases from PPZ-MAIWP's own zakat wang simpanan page (read 2026-12-08).
import { expect } from "bun:test";
import { NISAB_WP } from "../src/data/zakat.ts";
import { latestNisab, zakatSimpanan } from "../src/lib/zakat.ts";
import { todayMY } from "../src/lib/date-my.ts";

// The data row agrees with its own working: 85 g x gold price, to the ringgit.
for (const n of NISAB_WP) expect(Math.abs(85 * n.goldPerGramSen - n.nisabSen)).toBeLessThan(100);

// PPZ example: last balance RM91,000.00 -> RM2,275.00.
expect(zakatSimpanan(9_100_000)).toEqual({ wajib: true, zakatSen: 227_500, nisabSen: 3_399_600, year: 2026 });
// Exactly the nisab is wajib; one sen under is not.
expect(zakatSimpanan(3_399_600).zakatSen).toBe(84_990);
expect(zakatSimpanan(3_399_599)).toMatchObject({ wajib: false, zakatSen: 0 });
// Rounding: 2.5% of RM40,000.30 = RM1,000.0075 -> RM1,000.01.
expect(zakatSimpanan(4_000_030).zakatSen).toBe(100_001);
expect(() => zakatSimpanan(-1)).toThrow();
expect(() => zakatSimpanan(1.5)).toThrow();

// Stale data: fail once the Malaysian year is past the latest published nisab.
const year = Number(todayMY().slice(0, 4));
if (year > latestNisab().year)
  throw new Error(`zakat: no ${year} nisab - add PPZ-MAIWP's figure to src/data/zakat.ts (${latestNisab().year} is the latest)`);

console.log("zakat: ok");
