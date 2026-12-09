// KWSP (EPF) contribution for one month's wages, per the Third Schedule effective October 2025
// wages (docs/sources/epf/third-schedule-2025-10-01.pdf). All amounts in sen.
import { THIRD_SCHEDULE } from "../data/epf/2025-10";

/** "pr" also covers non-citizens registered with KWSP before 1 August 1998 (Parts A/C). */
export type StatusEpf = "citizen" | "pr" | "foreign";
export type Share = "A" | "C" | "E" | "F";

// Basis points [employer, employee] for wages above RM20,000 (A/C/E) and for Part F at any wage.
const RATES: Record<Share, [number, number]> = { A: [1200, 1100], C: [600, 550], E: [400, 0], F: [200, 200] };

export function share(status: StatusEpf, age60: boolean): Share {
  if (status === "foreign") return "F";
  if (!age60) return "A";
  return status === "citizen" ? "E" : "C";
}

/** gajiBiasaSen: the normal monthly wage when `gajiSen` includes a bonus (Part A note below). */
export interface Contribution { share: Share; employer: number; employee: number; total: number }

export function contribution(salarySen: number, status: StatusEpf, age60: boolean, regularSalarySen = salarySen): Contribution {
  const b = share(status, age60);
  // Part A note (Third Schedule p.12): a bonus that takes a RM5,000-and-below wage over RM5,000 that month -
  // employer pays 13% of the month's wages, rounded up to the next ringgit; the employee share follows the table.
  if (b === "A" && regularSalarySen <= 500_000 && salarySen > 500_000) {
    const employee = contribution(salarySen, status, age60).employee;
    const employer = Math.ceil((salarySen * 13) / 10_000) * 100;
    return { share: b, employer, employee, total: employer + employee };
  }
  // Up to RM20,000 the Act requires the band amounts, not an exact percentage.
  if (b !== "F" && salarySen <= 2_000_000) {
    const [, employer, employee] = THIRD_SCHEDULE[b].find(([hulu]) => salarySen <= hulu)!;
    return { share: b, employer, employee, total: employer + employee };
  }
  // shortcut: the Act rounds "the total contribution" up to the next ringgit without saying how
  // the split is rounded; each share is rounded up, as every band in the schedule does - confirm with KWSP.
  const [er, ee] = RATES[b];
  const naik = (bp: number) => Math.ceil((salarySen * bp) / 1_000_000) * 100;
  const [employer, employee] = [naik(er), naik(ee)];
  // Part F has no bands to follow, so its total is the Act's wording: the 4% total rounded up.
  return { share: b, employer, employee, total: b === "F" ? naik(er + ee) : employer + employee };
}
