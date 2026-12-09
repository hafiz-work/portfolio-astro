// Offline check for src/lib/childcare.ts (JKM taska list-page parser).
// Run: bun scripts/check-childcare.ts
// Fixture: cards as JKM prints them (jkm.gov.my/main/taska, WP Kuala Lumpur + Selangor, fetched
// 2026-12-07), trimmed to the parts the parser reads.
import { expect } from "bun:test";
import { parseJkm } from "../src/lib/childcare.ts";

const card = (i: number, name: string, reg: string, address: string, gps = "") => `
<div class="col-lg-12 col-sm-6" data-key="${i}">
  <div style="margin-top:30px;"><div class="row"><div class="col-sm-10">
    <h4> ${name} </h4>
    <p>
        No. Pendaftaran : ${reg}
    </p>
    <p>${address}
    </p>
    <p>
        <span style="padding-right:50px;">Tel : 012-3557168</span>
        <span>Emel : someone@example.com</span>
    </p>
  </div><div class="col-sm-2">${gps && `<a href="http://maps.google.com/?q=${gps}" title="GPS Koordinat: ${gps}">GPS Koordinat</a>`}
  </div></div></div></div>`;
const page = (from: number, to: number, total: number, cards: string[], district = ["Kuala Lumpur"]) =>
  `<select id="x" class="search_district" name="search_district"><option value="">-- Sila pilih daerah --</option>${district
    .map((d) => `<option value="${d}">${d}</option>`)
    .join("")}</select></form><div class="row"><div class="summary">Paparan ${from} - ${to} daripada ${total} keputusan.</div>${cards.join("")}`;

const playpen = card(
  0,
  "CHILD CARE CENTRE MY PLAYPEN",
  "W/TI-018/2023 \n (Tarikh Tempoh : 27.06.2023 - 26.06.2028)\n - Institusi",
  "67 JALAN HUJAN TAMAN OUG, 58200 KUALA LUMPUR.   58200  WP Kuala Lumpur",
  " 3.071445,101.672075 ",
);
const nine = Array.from({ length: 9 }, (_, i) =>
  card(i + 1, "TASKA X", "W / TI - 008/2023 (Tarikh Tempoh : 31.01.2023 - 30.01.2028) - Tempat Kerja", "NO.42, JALAN 1/11 68000 AMPANG Selangor", "0,0"),
);

const first = parseJkm(page(1, 10, 208, [playpen, ...nine]), 1)!;
expect(first.total).toBe(208);
expect(first.district).toEqual(["Kuala Lumpur"]);
expect(first.items[0]).toEqual({
  name: "Child Care Centre My Playpen",
  noDaftar: "W/TI-018/2023",
  from: "2023-06-27",
  until: "2028-06-26",
  category: "Institusi",
  address: "67 Jalan Hujan Taman Oug, 58200 Kuala Lumpur", // JKM's repeated "58200 WP Kuala Lumpur" tail dropped
  lat: 3.071445,
  lng: 101.672075,
});
const x = first.items[1];
expect(x.noDaftar).toBe("W/TI-008/2023"); // spaces inside the number removed
expect(x.category).toBe("Tempat Kerja");
expect(x.address).toBe("No.42, Jalan 1/11 68000 Ampang Selangor"); // mixed case tidied, no repeated postcode -> kept
expect(x.lat).toBeUndefined(); // 0,0 is not in Malaysia
// Contacts are never kept (PDPA).
expect(JSON.stringify(first)).not.toContain("012-3557168");
expect(JSON.stringify(first)).not.toContain("@");

// Last page holds the remainder (208 = 20 x 10 + 8); a short page is rejected.
expect(parseJkm(page(201, 208, 208, nine.slice(0, 8)), 21)?.items.length).toBe(8);
expect(parseJkm(page(1, 10, 208, nine), 1)).toBeNull();
// No results -> total 0; a page with neither summary nor "Tiada rekod" (error page) -> null.
expect(parseJkm(`<div class="empty">Tiada rekod dijumpai.</div>`, 1)).toEqual({ total: 0, items: [], district: [] });
expect(parseJkm("<html>Maintenance</html>", 1)).toBeNull();

console.log("check-taska: ok");
