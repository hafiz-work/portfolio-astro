// PERKESO contributions for one month's wages: Act 4 (SOCSO, with the Lindung 24 / SKBBK employee share from June
// 2026 wages) and Act 800 (EIS), from the official band tables in src/data/socso/2026-06.ts. Amounts in sen.
import { SOCSO_2026_06 as T } from "../data/socso/2026-06";
import type { StatusEpf } from "./epf";

export type SocsoKind = "first" | "second";

/** First month (of 2026) with the Lindung 24 employee share. */
export const SKBBK_MONTHS = 6;

export function socso(salarySen: number, status: StatusEpf, age60: boolean, month: number) {
  // Second category (employment injury only) for workers aged 60+ and foreign workers; EIS covers citizens and PR
  // under 60 only.
  const kind: SocsoKind = age60 || status === "foreign" ? "second" : "first";
  const sipEligible = !age60 && status !== "foreign";
  if (salarySen <= 0) return { kind, employer: 0, employee: 0, skbbk: 0, sipEmployer: 0, sipEmployee: 0, sipEligible };
  const i = T.bands.findIndex((hulu) => salarySen <= hulu * 100);
  const row = i === -1 ? T.bands.length : i; // over RM6,000 = the last row
  const skbbkApplies = month >= SKBBK_MONTHS;
  let employer: number, invalidity: number, skbbk: number;
  if (kind === "first") [employer, invalidity, skbbk] = T.first[row];
  else[[employer, skbbk], invalidity] = [T.second[row], 0];
  if (!skbbkApplies) skbbk = 0;
  const sip = sipEligible ? T.sip[row] : 0;
  return { kind, employer, employee: invalidity + skbbk, skbbk, sipEmployer: sip, sipEmployee: sip, sipEligible };
}
