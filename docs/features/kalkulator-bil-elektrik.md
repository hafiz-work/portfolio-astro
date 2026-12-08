# Kalkulator Bil Elektrik - `/kalkulator-bil-elektrik`

TNB Tarif Domestik Am (Semenanjung) from 1 Jul 2025 for one calendar month of kWh.

## Files
`src/pages/kalkulator-bil-elektrik.astro` (prerendered, calculated in the browser), `src/lib/bil-elektrik.ts`
(integer sen), `src/data/tarif-elektrik.ts` (hand-written: rates, EEI tiers, the 800 kWh Sep-Dec 2026 threshold,
AFA by usage month). Sources + sha256: `docs/sources/tnb/`.

## Rules
- Rounding and the ST / non-ST split follow TNB's own calculator (mytnb.com.my/tariff).
- Add a row to `AFA` each month when TNB announces it - forecasts are never used; months without an AFA don't
  appear in the picker.
- Inputs in the URL + localStorage (`calc-state.ts`).

## Check
`bun scripts/check-bil-elektrik.ts` (TNB's 300/600/1000/1501 kWh posters + the guide's sample bill)
