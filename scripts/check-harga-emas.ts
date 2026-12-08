// Offline check for src/lib/harga-emas.ts (BNM Kijang Emas rows -> price days).
// Run: bun scripts/check-harga-emas.ts
// Fixture: real rows from api.bnm.gov.my/public/kijang-emas/year/2026/month/12, fetched 2026-12-08.
import { expect } from "bun:test";
import { parseDays, perGram } from "../src/lib/harga-emas.ts";

const rows = [
  { effective_date: "2026-12-07", one_oz: { buying: 16283, selling: 16962 }, half_oz: { buying: 8141, selling: 8641 }, quarter_oz: { buying: 4071, selling: 4400 } },
  { effective_date: "2026-12-08", one_oz: { buying: 16028, selling: 16698 }, half_oz: { buying: 8014, selling: 8507 }, quarter_oz: { buying: 4007, selling: 4332 } },
  { effective_date: "2026-12-04", one_oz: { buying: 15882, selling: 16545 }, half_oz: { buying: 7941, selling: 8428 }, quarter_oz: { buying: 3971, selling: 4292 } },
];

// Sorted oldest first, duplicates (the two months overlapping) collapsed.
const days = parseDays([...rows, rows[0]])!;
expect(days.map((d) => d.date)).toEqual(["2026-12-04", "2026-12-07", "2026-12-08"]);
expect(days.at(-1)!.one_oz).toEqual({ buying: 16028, selling: 16698 });

// Any bad row rejects the whole answer (it is never cached).
expect(parseDays([...rows, { ...rows[0], effective_date: "8/12/2026" }])).toBeNull();
expect(parseDays([...rows, { ...rows[0], half_oz: { buying: 0, selling: 8641 } }])).toBeNull();
expect(parseDays([...rows, { ...rows[0], quarter_oz: { buying: 4500, selling: 4400 } }])).toBeNull();
expect(parseDays([{ ...rows[0], one_oz: undefined }])).toBeNull();
expect(parseDays([])).toBeNull();

// 1 oz troy = 31.1034768 g: RM 16,698 a coin -> RM 536.85 a gram.
expect(perGram(16698, 1).toFixed(2)).toBe("536.85");
expect(perGram(4332, 0.25).toFixed(2)).toBe("557.11");

console.log("harga-emas: ok");
