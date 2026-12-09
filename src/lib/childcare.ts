// Registered taska (childcare centres) for /childcare - JKM's public register (IDEA.md #24).
// Plan A: jkm.gov.my/main/taska (HTML, 10 a page, the page asked for - never the whole register:
// it has no open licence, same reasoning as SISMIM in lib/mosques.ts). Then the last good copy.
// Phone, fax and email are dropped (PDPA - many operators are individuals).
// Check: bun scripts/check-childcare.ts
import { withFallback } from "./fallback";
import { normalizeAuthor } from "./quote-text";

export const PER_PAGE = 10;
export const JKM = "https://www.jkm.gov.my/main/taska";
export const JKM_SOURCE = "JKM";

/** JKM's `search_state` codes, in its own order. */
export const STATES: { code: string; name: string }[] = [
  { code: "1", name: "Johor" }, { code: "2", name: "Kedah" }, { code: "3", name: "Kelantan" },
  { code: "4", name: "Melaka" }, { code: "5", name: "Negeri Sembilan" }, { code: "6", name: "Pahang" },
  { code: "8", name: "Perak" }, { code: "9", name: "Perlis" }, { code: "7", name: "Pulau Pinang" },
  { code: "12", name: "Sabah" }, { code: "13", name: "Sarawak" }, { code: "10", name: "Selangor" },
  { code: "11", name: "Terengganu" }, { code: "14", name: "WP Kuala Lumpur" }, { code: "15", name: "WP Labuan" },
  { code: "16", name: "WP Putrajaya" },
];

export interface Childcare {
  name: string;
  /** e.g. "W/TI-018/2023" */
  noDaftar: string;
  /** ISO yyyy-mm-dd; "" when JKM printed none. */
  from: string;
  until: string;
  /** Institusi / Tempat Kerja / Komuniti … */
  category: string;
  address: string;
  lat?: number;
  lng?: number;
}

export interface List {
  total: number;
  items: Childcare[];
  /** The state's districts as JKM lists them (only when a state was asked for). */
  district: string[];
}

export interface Query {
  /** "" = every state (only with a name search). */
  state: string;
  district: string;
  name: string;
  page: number;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const iso = (d = "") => d.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, "$3-$2-$1");
const expected = (total: number, page: number) => Math.max(0, Math.min(PER_PAGE, total - (page - 1) * PER_PAGE));

/** "67 JALAN X, 58200 KUALA LUMPUR. 58200 WP Kuala Lumpur" -> drop JKM's repeated "postcode state" tail. */
function tidyAddress(s: string) {
  const a = decode(s);
  const tail = a.match(/\s(\d{5})\s+[^,.\d]+$/);
  const body = tail && a.slice(0, tail.index).includes(tail[1]) ? a.slice(0, tail.index) : a;
  // Upper first: JKM mixes "68000 AMPANG Selangor", which normalizeAuthor would leave as is.
  return normalizeAuthor(body.toUpperCase().replace(/\s+,/g, ",").replace(/[.,]$/, ""));
}

/** JKM list page HTML -> records; null unless the page holds exactly the rows its total implies. */
export function parseJkm(html: string, page: number): List | null {
  const summary = html.match(/<div class="summary">Paparan [\d,]+ - [\d,]+ daripada ([\d,]+) keputusan/);
  const total = summary ? Number(summary[1].replace(/,/g, "")) : /Tiada rekod dijumpai/.test(html) ? 0 : null;
  if (total == null) return null;
  const items = html
    .split(/<div class="col-lg-12 col-sm-6" data-key="\d+">/)
    .slice(1)
    .map((card): Childcare => {
      const p = [...card.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]);
      const reg = decode(p[0] ?? "");
      const gps = card.match(/GPS Koordinat:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/);
      const lat = gps ? Number(gps[1]) : NaN;
      const lng = gps ? Number(gps[2]) : NaN;
      // Malaysia's box; JKM has some 0,0 and swapped pairs.
      const inMy = lat > 0.8 && lat < 7.5 && lng > 99.5 && lng < 119.5;
      const period = reg.match(/Tarikh Tempoh : ([\d.]+) - ([\d.]+)/);
      return {
        name: normalizeAuthor(decode(card.match(/<h4>([\s\S]*?)<\/h4>/)?.[1] ?? "")),
        noDaftar: (reg.match(/No\. Pendaftaran : (.*?) \(/)?.[1] ?? "").replace(/\s+/g, ""),
        from: iso(period?.[1]),
        until: iso(period?.[2]),
        category: reg.match(/\)\s*-\s*(.+)$/)?.[1].trim() ?? "",
        address: tidyAddress(p[1] ?? ""),
        ...(inMy && { lat, lng }),
      };
    });
  if (items.length !== expected(total, page) || items.some((t) => !t.name)) return null;
  const select = html.match(/<select[^>]*search_district[\s\S]*?<\/select>/)?.[0] ?? "";
  const district = [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => decode(m[1]));
  return { total, items, district };
}

export async function getList(q: Query) {
  const qs = new URLSearchParams({
    search_state: q.state,
    search_district: q.district,
    search_name: q.name,
    frontendpage: "taska",
    page: String(q.page),
  });
  return withFallback<List>(
    `childcare:${q.state}:${q.district}:${q.name.toLowerCase()}:${q.page}`,
    [
      {
        name: JKM_SOURCE,
        load: async () => {
          const res = await fetch(`${JKM}?${qs}`, {
            headers: { "User-Agent": "hafizbahtiar.com/childcare" },
            signal: AbortSignal.timeout(10_000),
          });
          return res.ok ? parseJkm(await res.text(), q.page) : null;
        },
      },
    ],
    { freshS: 24 * 60 * 60, staleS: 30 * 24 * 60 * 60 },
  );
}
