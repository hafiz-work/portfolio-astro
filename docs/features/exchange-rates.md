# Kadar Tukaran - `/exchange-rates`

BNM exchange rates for ~27 currencies, a converter, and the OPR.

## Files
`src/pages/exchange-rates.astro`, `src/lib/exchange-rates.ts` (`getOpr`), `Combobox` (currencies), `calc-state.ts`.

## Data
- BNM open API (header `Accept: application/vnd.BNM.API.v1+json`), all currencies in one request -> Frankfurter
  (ECB) -> open.er-api.com (needs the "Rates By Exchange Rate API" link) -> stored. Colo-cached 30 min.
- OPR: BNM `/public/opr` (same header), fresh 12 h / stale 60 days; hidden if unavailable.

## Behaviour / rules
- Rates are RM per `unit` (1 or 100 - JPY, THB, IDR… are per 100). The converter uses the middle rate; with one
  side missing it uses the other side (never half), with nothing it shows "-".
- Amount + currency kept like the calculators (`calc-state.ts`).

## Next
- Base Rate / BLR per bank under the OPR: `https://api.bnm.gov.my/public/base-rate` (verified 2026-10-21) - one
  table sorted by bank, same source/stale labelling. Tiny.
