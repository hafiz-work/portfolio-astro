# Derma Darah - `/blood-donation`

Daily blood donations (KKM / PDN): the latest day's total by blood type and a 30-day trend.

## Files
`src/pages/blood-donation.astro`, `src/lib/blood-donation.ts`, `ui/LineChart.astro`.

## Data
data.gov.my `blood_donations`, one request of 31 days x 5 rows -> stored. Fresh 6 h / stale 4 days. A latest day
missing a blood type is rejected. `blood_donations_state` is skipped (its API has no rows, only a 12 MB CSV).

## Behaviour
- Total + A/B/AB/O in fixed order with share bars; trend values in thousands (`priceAxis` steps stop at 2).
- "Where to donate" links only to PDN's own state blood-bank page.

## Check
`bun scripts/check-blood-donation.ts`

## Next
- Derma Organ card: data.moh.gov.my `organ_pledges` (daily) + `organ_pledges_state` - a small "Ikrar derma organ"
  card + 30-day trend, link to NTRC's pledge page. Small, low priority.
