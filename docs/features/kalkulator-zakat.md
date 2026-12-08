# Kalkulator Zakat - `/kalkulator-zakat`

Zakat on savings and on gold, Wilayah Persekutuan only (PPZ-MAIWP).

## Files
`src/pages/kalkulator-zakat.astro` (prerendered, calculated in the browser, no state saved - savings totals stay off
the URL), `src/lib/zakat.ts` (`zakatSimpanan`, `zakatEmas`), `src/data/zakat.ts` (nisab rows + `ZAKAT_NEGERI` links).

## Data
Nisab hand-copied from PPZ-MAIWP's Arkib Nisab Tahunan (sen + gold price per gram + verified date).

## Behaviour
- Savings: the total of every account's last balance in the haul year; wajib at or above nisab; 2.5% of the whole;
  integer sen.
- Gold: stored gold from 85 g and worn jewellery over 800 g, each on its whole weight at PPZ's gold price per gram
  (as PPZ's own examples).
- Other states: links only (`ZAKAT_NEGERI`).

## Rules
- Never reuse WP's nisab for another state, and never derive it from Kijang Emas (coin price, not PPZ's gold price).
- Add a state only when its nisab **and** method are both confirmed on its own authority's site (methods differ:
  Pulau Pinang and Pahang use the lowest balance in the year). A wrong number is a religious matter, not a typo.
- Add next year's row when PPZ-MAIWP posts it.

## Check
`bun scripts/check-zakat.ts` - fails once the Malaysian year passes the latest row (the page also shows a warning).

## Next
- Other states, each from its own zakat authority.
- Zakat Fitrah per state - `IDEA.md` #17 (waits for the 1448H rates, ~Feb 2027).
