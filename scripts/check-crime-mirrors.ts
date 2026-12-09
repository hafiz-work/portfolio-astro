// bun scripts/check-crime-mirrors.ts - drunk-driver form helpers mirror the API: src/lib/mykad.ts = hono-workers
// src/utils/mykad.ts (IC -> date of birth -> age), isSafeSourceUrl = validators/crime.ts, addMonths = services/crime-drunk-drivers.ts.
import { expect } from "bun:test";
import { ageOn, dobFromIc, isRealDate } from "../src/lib/mykad";
import * as api from "../../hono-workers/src/utils/mykad";
import { addMonths, isSafeSourceUrl } from "../src/lib/crime";
import { addMonths as apiAddMonths } from "../../hono-workers/src/services/crime-drunk-drivers";
import { isSafeSourceUrl as apiSafeUrl } from "../../hono-workers/src/validators/crime";
import { CATEGORIES } from "../src/lib/crime-cases";
import { CRIME_CATEGORIES } from "../../hono-workers/src/services/crime-categories";

const today = new Date("2026-10-25");
const ics = ["900101145678", "900101-14-5678", "050315101234", "261024101234", "270101101234", "901332145678", "900230145678", "abc"];
for (const ic of ics) expect(dobFromIc(ic, today)).toBe(api.dobFromIc(ic.replace(/[\s-]/g, ""), today));
expect(dobFromIc("900101-14-5678", today)).toBe("1990-01-01");
expect(dobFromIc("050315101234", today)).toBe("2005-03-15");
expect(dobFromIc("270101101234", today)).toBe("1927-01-01"); // a year after this year's two digits = 1900s

const pairs: [string, string][] = [["1990-01-03", "2026-01-02"], ["1990-01-02", "2026-01-02"], ["2024-02-29", "2025-02-28"], ["2027-01-01", "2026-01-02"]];
for (const [dob, on] of pairs) expect(ageOn(dob, on)).toBe(api.ageOn(dob, on));
expect(ageOn("1990-01-03", "2026-01-02")).toBe(35);

for (const d of ["2026-13-01", "2026-02-30", "2024-02-29", "2026-1-01"]) expect(isRealDate(d)).toBe(api.isRealDate(d));
const urls = ["https://news.example/a?b=1", "http://news.example/a", "https://user:pw@news.example/a", "https://127.0.0.1/a",
  "https://localhost/a", "javascript:alert(1)", "https://news.example/a b", "https://www.bharian.com.my/berita/kes/2026/01/1"];
for (const u of urls) expect(isSafeSourceUrl(u), u).toBe(apiSafeUrl(u));
expect(isSafeSourceUrl("http://news.example/a")).toBe(false);
for (const [from, n] of [["2026-03-04", 60], ["2026-01-31", 1], ["2024-01-31", 1], ["2026-11-15", 2], ["2026-05-31", 0]] as const)
  expect(addMonths(from, n)).toBe(apiAddMonths(from, n));
// Case form fields (lib/crime-cases.ts CATEGORIES) = the API's categories and fact specs (services/crime-categories.ts).
expect(Object.keys(CATEGORIES).sort()).toEqual(Object.keys(CRIME_CATEGORIES).sort());
for (const [code, api] of Object.entries(CRIME_CATEGORIES)) {
  for (const side of ["caseFacts", "chargeFacts"] as const) {
    const ui = CATEGORIES[code][side];
    const specs = api[side] as Record<string, { type: string; values?: readonly string[] }>;
    expect(ui.map((f) => [f.key, f.type]), `${code}.${side}`).toEqual(Object.entries(specs).map(([k, s]) => [k, s.type]));
    for (const f of ui) if (f.type === "enum") expect(f.options.map((o) => o.value), `${code}.${f.key}`).toEqual([...specs[f.key].values!]);
  }
}
console.log("check-crime-mirrors: form IC/age preview, link check and case form fields match the API");
