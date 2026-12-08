// Zakat simpanan (savings) nisab and zakat emas (gold) uruf, Wilayah Persekutuan only - hand-copied from PPZ-MAIWP's own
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

export const ZAKAT_GOLD_RULES = "https://www.zakat.com.my/info-zakat/jenis-jenis-zakat/zakat-emas/";

/**
 * Zakat emas, WP (PPZ-MAIWP zakat emas page, read 2026-12-08). Two separate assessments, each on
 * the WHOLE weight once its uruf is met (their examples: 200 g stored -> 200 x price x 2.5%;
 * 900 g worn -> 900 x price x 2.5%, not just the 100 g over):
 * stored gold (incl. unworn jewellery) "menyamai atau melebihi nisab 85 gram"; worn jewellery
 * "melebihi 800 gram". Valued at PPZ's gold price per gram for the year (NISAB_WP), gross weight.
 */
export const URUF_SIMPAN_G = 85;
export const URUF_PAKAI_G = 800;

/** Zakat on savings and gold: 2.5% (PPZ-MAIWP, "Kadar Zakat 2.5%"). */
export const RATE_PER_MILLE = 25;

/**
 * Where people outside WP check their own state's nisab and method (they differ: Pulau Pinang and
 * Pahang use the lowest balance in the haul year, WP the last). Links only - no figures until a
 * state's nisab AND savings method are confirmed on its own site. Checked 2026-12-08; `href`
 * left out where the official site was unreachable (Kedah: broken TLS certificate; Perak: 404).
 */
export const ZAKAT_NEGERI: { negeri: string; body: string; href?: string }[] = [
  { negeri: "Johor", body: "Majlis Agama Islam Negeri Johor", href: "https://www.maij.gov.my/" },
  { negeri: "Kedah", body: "Lembaga Zakat Negeri Kedah" },
  { negeri: "Kelantan", body: "Majlis Agama Islam dan Adat Istiadat Melayu Kelantan", href: "https://www.e-maik.my/" },
  { negeri: "Melaka", body: "Pusat Zakat Melaka", href: "https://www.izakat.com/" },
  { negeri: "Negeri Sembilan", body: "Majlis Agama Islam Negeri Sembilan", href: "https://portal.mains.gov.my/" },
  { negeri: "Pahang", body: "Pusat Kutipan Zakat Pahang", href: "https://zakatpahang.my/" },
  { negeri: "Perak", body: "Majlis Agama Islam dan Adat Melayu Perak" },
  { negeri: "Perlis", body: "Majlis Agama Islam dan Adat Istiadat Melayu Perlis", href: "https://www.maips.gov.my/" },
  { negeri: "Pulau Pinang", body: "Zakat Pulau Pinang (MAINPP)", href: "https://zakat.mainpp.gov.my/" },
  { negeri: "Sabah", body: "Pusat Zakat Sabah", href: "https://zakat.sabah.gov.my/" },
  { negeri: "Sarawak", body: "Tabung Baitulmal Sarawak", href: "https://www.tbs.org.my/" },
  { negeri: "Selangor", body: "Lembaga Zakat Selangor", href: "https://www.zakatselangor.com.my/" },
  { negeri: "Terengganu", body: "Majlis Agama Islam dan Adat Melayu Terengganu (MAIDAM)", href: "https://maidam.gov.my/" },
];
