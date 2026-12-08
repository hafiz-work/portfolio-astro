# Kalkulator Cukai Jalan - `/kalkulator-cukai-jalan`

Yearly road tax (LKM) for private cars (AB/AC/AD/AE) and motorcycles (AA): petrol/diesel by cc or EV by kW, per
region (Semenanjung, Langkawi, Pangkor, Sabah, Labuan, Sarawak).

## Files
`src/pages/kalkulator-cukai-jalan.astro` (prerendered, calculated in the browser), `src/lib/cukai-jalan.ts` (pure,
integer sen, shows the band + working), `src/data/cukai-jalan.ts` (hand-copied in sen from JPJ's two guides; PDFs +
sha256 in `docs/sources/jpj/`).

## Rules
- Cases JPJ doesn't print or state clearly (motorcycles 150cc and below, hybrids, EVs in Pangkor…) are refused with
  a reason, never guessed.
- Inputs in the URL + localStorage (`calc-state.ts`).

## Check
`bun scripts/check-cukai-jalan.ts`
