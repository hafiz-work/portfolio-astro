// Zakat simpanan (savings) nisab, Wilayah Persekutuan only - hand-copied from PPZ-MAIWP's own
// "Arkib Nisab Tahunan" (https://www.zakat.com.my/info-zakat/arkib-nisab-tahunan/, read 2026-12-08):
// 2026 "Nisab Emas RM33,996.00", "Harga Emas per gram RM399.95" (85 g x 399.95 = 33,995.75).
// Other states set their own nisab and rules - never reuse this value for them; add a state only
// from its own zakat authority's published figure. Add next year's row when PPZ-MAIWP posts it
// (early in the year); `bun scripts/check-zakat.ts` fails once the Malaysian year passes the latest row.

export const ZAKAT_SOURCE = "https://www.zakat.com.my/info-zakat/arkib-nisab-tahunan/";
export const ZAKAT_RULES = "https://www.zakat.com.my/info-zakat/jenis-jenis-zakat/zakat-wang-simpanan/";

/** Nisab in sen and PPZ-MAIWP's gold price per gram in sen, by Gregorian year. */
export const NISAB_WP: { year: number; nisabSen: number; goldPerGramSen: number; verified: string }[] = [
  { year: 2026, nisabSen: 3_399_600, goldPerGramSen: 39_995, verified: "2026-12-08" },
];

/** Zakat on savings: 2.5% (PPZ-MAIWP, "Kadar Zakat 2.5%"). */
export const RATE_PER_MILLE = 25;
