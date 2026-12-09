// Kijang Emas (Malaysia's official gold bullion coin) prices for /gold-price: Bank Negara Malaysia's
// open API, this month + last month (two requests, ~40 business days) -> today's prices, the change
// from the previous price day and a 30-day trend. No other official source -> stored copy only.
import { addMonths, todayMY } from "./date-my";
import { getJson, withFallback } from "./fallback";

const BNM = "https://api.bnm.gov.my/public/kijang-emas";
const BNM_ACCEPT = { Accept: "application/vnd.BNM.API.v1+json" };
export const GRAM_PER_OZ = 31.1034768;

export type Size = "one_oz" | "half_oz" | "quarter_oz";
export const SIZES: { key: Size; label: string; oz: number }[] = [
  { key: "one_oz", label: "1 auns", oz: 1 },
  { key: "half_oz", label: "½ auns", oz: 0.5 },
  { key: "quarter_oz", label: "¼ auns", oz: 0.25 },
];

/** RM per coin: BNM buys back at `buying`, sells to the public at `selling`. */
export type Price = { buying: number; selling: number };
export type Day = { date: string } & Record<Size, Price>;
export interface GoldPrice {
  today: Day;
  previous: Day | null;
  /** Oldest first, up to 30 price days ending today. */
  trend: Day[];
  source: string;
  stale: boolean;
}

const okPrice = (p: unknown): p is Price =>
  !!p && typeof p === "object" &&
  [(p as Price).buying, (p as Price).selling].every((n) => typeof n === "number" && n > 0) &&
  (p as Price).selling >= (p as Price).buying;

/** BNM rows -> price days, oldest first. Any malformed row rejects the lot (never cached). */
export function parseDays(rows: unknown[]): Day[] | null {
  const days: Day[] = [];
  for (const r of rows) {
    const d = r as Partial<Day> & { effective_date?: unknown };
    if (typeof d?.effective_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.effective_date)) return null;
    if (!SIZES.every((s) => okPrice(d[s.key]))) return null;
    days.push({ date: d.effective_date, one_oz: d.one_oz!, half_oz: d.half_oz!, quarter_oz: d.quarter_oz! });
  }
  const unique = [...new Map(days.map((d) => [d.date, d])).values()].sort((a, b) => a.date.localeCompare(b.date));
  return unique.length ? unique : null;
}

export async function getGoldPrice(): Promise<GoldPrice | null> {
  const got = await withFallback<Day[]>(
    "gold-price",
    [
      {
        name: "Bank Negara Malaysia",
        load: async () => {
          const today = todayMY();
          const months = [addMonths(today, -1), today].map((iso) => iso.slice(0, 7).split("-"));
          const pages = await Promise.all(
            months.map(([y, m]) => getJson<{ data?: unknown }>(`${BNM}/year/${y}/month/${Number(m)}`, { headers: BNM_ACCEPT })),
          );
          if (pages.some((p) => !Array.isArray(p?.data))) return null;
          return parseDays(pages.flatMap((p) => p!.data as unknown[]));
        },
      },
    ],
    // BNM sets the day's price once, ~9:30; fresh 1 h catches it the same morning.
    { freshS: 60 * 60, staleS: 7 * 24 * 60 * 60 },
  );
  if (!got) return null;
  const days = got.data;
  return {
    today: days.at(-1)!,
    previous: days.at(-2) ?? null,
    trend: days.slice(-30),
    source: got.source,
    stale: got.stale,
  };
}

/** RM per gram of a coin's price (1 oz troy = 31.1034768 g). */
export const perGram = (rm: number, oz: number) => rm / (oz * GRAM_PER_OZ);
