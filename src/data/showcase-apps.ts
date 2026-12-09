// Small public apps that live on this site (each under its own route). Add one entry per app;
// /showcase lists them all, the home page shows the featured one + the next six (not gated ones).
// `featured` pins an app to the top of the list and spans the whole row.
export type ShowcaseApp = {
  title: string;
  href: string;
  description: string;
  tags: string[];
  featured?: boolean;
  /** Shown only while the owner switch behind this API path is on (HEAD probe in the page). */
  gate?: string;
};

export const APPS: ShowcaseApp[] = [
  {
    title: "Salasilah Rasulullah",
    href: "/prophet-lineage",
    description:
      "Nasab Nabi Muhammad SAW sehingga Adnan, bersama ibu, isteri, anak, cucu dan kerabat terdekat - pokok keluarga yang boleh diterokai.",
    tags: ["Sirah", "Nasab", "Ahlul Bayt"],
    featured: true,
  },
  {
    title: "Pengangkutan Awam",
    href: "/public-transport",
    description:
      "Lokasi langsung bas Rapid KL, Rapid Penang dan myBAS setiap 30 saat, garisan laluan, dan peta LRT/MRT/Monorel.",
    tags: ["GTFS Realtime", "Peta", "14 operator"],
  },
  {
    title: "Nombor Kecemasan",
    href: "/emergency-numbers",
    description:
      "999, talian lebuh raya, NSRC 997 untuk scam, sokongan emosi dan APM negeri - tekan untuk call. Setiap nombor dari laman rasmi.",
    tags: ["999", "Lebuh raya", "Scam"],
  },
  {
    title: "Waktu Solat",
    href: "/prayer-times",
    description:
      "Waktu solat hari ini untuk setiap zon JAKIM, dengan Paparan Masjid untuk skrin di masjid.",
    tags: ["JAKIM e-solat", "Paparan Masjid", "60 zon"],
  },
  {
    title: "Ramalan Cuaca",
    href: "/weather-forecast",
    description:
      "Ramalan 7 hari dari MET Malaysia untuk 440 lokasi: pagi, petang, malam dan suhu, dengan sandaran Open-Meteo.",
    tags: ["MET Malaysia", "Open-Meteo", "Cuaca"],
  },
  {
    title: "Amaran Cuaca",
    href: "/weather-warnings",
    description:
      "Amaran cuaca aktif dari MET Malaysia: ribut petir, hujan lebat, angin kencang dan laut bergelora.",
    tags: ["MET Malaysia", "data.gov.my", "Cuaca"],
  },
  {
    title: "Gempa Bumi",
    href: "/earthquakes",
    description:
      "Gempa bumi terkini dari MET Malaysia di peta dan senarai, dengan magnitud, kedalaman dan jarak dari Malaysia.",
    tags: ["MET Malaysia", "Peta", "Masa nyata"],
  },
  {
    title: "Tarikh Hijri",
    href: "/hijri-date",
    description:
      "Tukar tarikh Masihi ke Hijri dan sebaliknya, mengikut takwim JAKIM (anggaran Umm al-Qura di luar tahun semasa).",
    tags: ["Takwim", "JAKIM", "Penukar"],
  },
  {
    title: "Kompas Kiblat",
    href: "/qibla",
    description:
      "Arah kiblat dari lokasi anda dengan kompas telefon - dikira terus di peranti, tiada data dihantar.",
    tags: ["GPS", "Kompas", "Tanpa API"],
  },
  {
    title: "Kualiti Udara (IPU)",
    href: "/air-quality",
    description:
      "Indeks Pencemaran Udara terkini dari stesen Jabatan Alam Sekitar, dengan stesen terdekat anda.",
    tags: ["Jabatan Alam Sekitar", "Setiap jam", "68 stesen"],
  },
  {
    title: "Harga Minyak",
    href: "/fuel-prices",
    description:
      "Harga RON95, RON97 dan diesel minggu ini, dengan perubahan dari minggu lepas dan sejarah 12 minggu.",
    tags: ["data.gov.my", "Mingguan", "BUDI95"],
  },
  {
    title: "Kadar Tukaran",
    href: "/exchange-rates",
    description:
      "Kadar pertukaran asing rasmi Bank Negara Malaysia untuk 27 mata wang, dengan penukar RM.",
    tags: ["Bank Negara Malaysia", "27 mata wang", "Penukar RM"],
  },
  {
    title: "Derma Darah",
    href: "/blood-donation",
    description:
      "Jumlah derma darah di Malaysia semalam mengikut jenis darah A, B, AB dan O, dengan trend 30 hari. Data KKM / Pusat Darah Negara.",
    tags: ["KKM", "Kesihatan", "data.gov.my"],
  },
  {
    title: "Taska Berdaftar",
    href: "/childcare",
    description:
      "Semak sama ada taska berdaftar dengan JKM dan sehingga bila pendaftarannya sah - cari ikut nama, negeri atau daerah.",
    tags: ["JKM", "Akta 308", "Ibu bapa"],
  },
  {
    title: "Harga Emas",
    href: "/gold-price",
    description:
      "Harga Kijang Emas hari ini daripada Bank Negara Malaysia - jual dan beli balik 1, ½ dan ¼ auns, harga segram, trend 30 hari.",
    tags: ["BNM", "Kijang Emas", "Harian"],
  },
  {
    title: "Kalkulator Zakat",
    href: "/zakat-calculator",
    description:
      "Zakat wang simpanan dan zakat emas Wilayah Persekutuan mengikut nisab dan uruf rasmi PPZ-MAIWP - dikira terus di peranti, tiada jumlah dihantar.",
    tags: ["PPZ-MAIWP", "Nisab", "Tanpa API"],
  },
  {
    title: "Inflasi (IHP)",
    href: "/inflation",
    description:
      "Kadar inflasi Malaysia bulan terkini - IHP tahunan dan bulanan, mengikut 13 bahagian, dengan trend 12 bulan.",
    tags: ["DOSM", "data.gov.my", "Bulanan"],
  },
  {
    title: "Kalkulator Gaji",
    href: "/salary-calculator",
    description:
      "KWSP, PCB (spesifikasi LHDN 2026), PERKESO dengan LINDUNG 24 Jam, SIP dan gaji bersih - dikira terus di peranti, tiada data gaji dihantar.",
    tags: ["KWSP", "Jadual Ketiga", "Tanpa API"],
  },
  {
    title: "Kalkulator Bil Elektrik",
    href: "/electricity-bill-calculator",
    description:
      "Anggaran bil elektrik TNB rumah ikut tarif 1 Julai 2025: tenaga, kapasiti, rangkaian, AFA, insentif cekap tenaga, KWTBB dan cukai.",
    tags: ["TNB", "Tarif Domestik", "AFA bulanan"],
  },
  {
    title: "Kalkulator Cukai Jalan",
    href: "/road-tax-calculator",
    description:
      "Cukai jalan (LKM) setahun untuk kereta dan motosikal - petrol, diesel atau elektrik - mengikut garis panduan JPJ, dengan kiraan ditunjukkan.",
    tags: ["JPJ", "Cukai jalan", "Kenderaan elektrik"],
  },
  {
    title: "Kiraan Detik",
    href: "/countdown",
    description:
      "Berapa hari lagi ke Ramadan, Hari Raya dan hari kebesaran Islam lain, mengikut takwim JAKIM.",
    tags: ["Takwim JAKIM", "Ramadan", "Hari Raya"],
  },
  {
    title: "Cuti Umum",
    href: "/public-holidays",
    description:
      "Hari Kelepasan Am Persekutuan dan negeri bagi setiap negeri, daripada jadual rasmi Bahagian Kabinet JPM - dan berapa hari lagi ke cuti umum seterusnya.",
    tags: ["BKPP JPM", "Cuti umum", "Ikut negeri"],
  },
  {
    title: "Takwim Persekolahan",
    href: "/school-calendar",
    description:
      "Tarikh buka sekolah, cuti penggal, cuti akhir tahun dan cuti perayaan KPM mengikut negeri - Kumpulan A atau B - dan berapa hari lagi ke cuti seterusnya.",
    tags: ["KPM", "Cuti sekolah", "Kumpulan A/B"],
  },
  {
    title: "Pemandu Mabuk",
    href: "/drunk-driving-cases",
    description:
      "Kes memandu di bawah pengaruh alkohol yang telah disabitkan mahkamah, dengan pautan ke rekod atau berita bagi setiap nama.",
    tags: ["Disabitkan mahkamah", "Keselamatan jalan raya"],
    // Shown only while the owner switch is on (the API answers 200, not 404).
    gate: "crime/cases?category=drunk_driving",
  },
];

/** Featured first, list order kept otherwise. */
export const sortedApps = () => [...APPS].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
