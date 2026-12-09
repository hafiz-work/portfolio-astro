// Old Malay URLs -> English ones (renamed 2026-12-09). The middleware answers each with a 301, keeping the rest of
// the path, the query (old param names and values translated below) and the hash, so shared links, search results,
// embeds on other sites and saved mosque screens keep working.

/** Old path prefix -> new one. Longest first, so /waktu-solat/masjid wins over /waktu-solat. */
const PATHS: [string, string][] = [
  ["/waktu-solat/paparan", "/prayer-times/display"],
  ["/waktu-solat/masjid", "/prayer-times/mosques"],
  ["/waktu-solat", "/prayer-times"],
  ["/kalkulator-bil-elektrik", "/electricity-bill-calculator"],
  ["/kalkulator-cukai-jalan", "/road-tax-calculator"],
  ["/kalkulator-gaji", "/salary-calculator"],
  ["/kalkulator-zakat", "/zakat-calculator"],
  ["/salasilah-rasulullah", "/prophet-lineage"],
  ["/pengangkutan-awam", "/public-transport"],
  ["/amaran-cuaca", "/weather-warnings"],
  ["/ramalan-cuaca", "/weather-forecast"],
  ["/takwim-sekolah", "/school-calendar"],
  ["/kadar-tukaran", "/exchange-rates"],
  ["/pemandu-mabuk", "/drunk-driving-cases"],
  ["/harga-minyak", "/fuel-prices"],
  ["/harga-emas", "/gold-price"],
  ["/tarikh-hijri", "/hijri-date"],
  ["/kiraan-detik", "/countdown"],
  ["/derma-darah", "/blood-donation"],
  ["/cuti-umum", "/public-holidays"],
  ["/kecemasan", "/emergency-numbers"],
  ["/penafian", "/disclaimer"],
  ["/inflasi", "/inflation"],
  ["/kiblat", "/qibla"],
  ["/gempa", "/earthquakes"],
  ["/taska", "/childcare"],
  ["/ipu", "/air-quality"],
];

/** Old query param name -> new, per new path. */
export const PARAMS: Record<string, Record<string, string>> = {
  "/prayer-times/display": {
    jam: "clock", saat: "seconds", angka: "numerals", tema: "theme", peringatan: "reminder", cuaca: "weather",
    masjid: "mosque", pengumuman: "announcement", latar: "background", latarm: "backgroundPortrait",
  },
  "/prayer-times/embed": { tema: "theme" },
  "/prayer-times/mosques": { daerah: "district", jenis: "kind" },
  "/air-quality": { stesen: "station" },
  "/air-quality/embed": { stesen: "station", tema: "theme" },
  "/weather-forecast": { lokasi: "location" },
  "/public-holidays": { negeri: "state", tahun: "year" },
  "/school-calendar": { negeri: "state", tahun: "year" },
  "/childcare": { negeri: "state", daerah: "district", nama: "name" },
  "/hijri-date": { masihi: "gregorian" },
  "/public-transport": { stesen: "station", laluan: "route", pandangan: "view" },
  "/exchange-rates": { jumlah: "amount", mata: "currency" },
  "/electricity-bill-calculator": { bulan: "month" },
  "/road-tax-calculator": { kenderaan: "vehicle", enjin: "engine", wilayah: "region" },
  "/salary-calculator": {
    gaji: "salary", umur60: "age60", bulan: "month", pemastautin: "resident", kategori: "category",
    "anak-biasa": "child-regular", "anak-ipt": "child-ipt", "anak-oku": "child-oku", "anak-okuipt": "child-okuipt",
    pasanganoku: "spouse-oku",
  },
};
const SHOW = { ya: "show", tidak: "hide" };
const THEME = { gelap: "dark", terang: "light" };
const BG = {
  tiada: "none", gilir: "rotate", "masjid-faisal": "faisal-mosque", "kubah-as-sakhrah": "dome-of-the-rock",
  "masjid-sheikh-zayed": "sheikh-zayed-mosque", "masjid-senja-pantulan": "dusk-reflection-mosque",
  "siling-kubah": "dome-ceiling", "masjid-nabawi": "nabawi-mosque", "masjid-langit-senja": "dusk-sky-mosque",
};
/** Old param value -> new, per new path and (new) param name. */
export const VALUES: Record<string, Record<string, Record<string, string>>> = {
  "/prayer-times/display": {
    seconds: SHOW, reminder: SHOW, weather: SHOW, theme: THEME, numerals: { rumi: "latin", arab: "arabic" },
    label: { rumi: "latin" }, ramadan: { tidak: "off" }, background: BG, backgroundPortrait: BG,
  },
  "/prayer-times/embed": { theme: THEME },
  "/air-quality/embed": { theme: THEME },
  "/salary-calculator": { status: { warganegara: "citizen", asing: "foreign" } },
  "/road-tax-calculator": {
    vehicle: { "saloon-individu": "saloon-private", "saloon-syarikat": "saloon-company", "bukan-saloon": "non-saloon", motosikal: "motorcycle" },
    region: { semenanjung: "peninsular" },
  },
};

/** The English URL for an old Malay one, or null when the path is not an old one. */
export function legacyRedirect(url: URL): string | null {
  const hit = PATHS.find(([from]) => url.pathname === from || url.pathname.startsWith(`${from}/`));
  if (!hit) return null;
  const path = hit[1] + url.pathname.slice(hit[0].length);
  const names = PARAMS[path] ?? {};
  const values = VALUES[path] ?? {};
  const q = new URLSearchParams();
  for (const [k, v] of url.searchParams) {
    const name = names[k] ?? k;
    q.append(name, values[name]?.[v] ?? v);
  }
  const query = q.toString();
  return `${path}${query ? `?${query}` : ""}${url.hash}`;
}
