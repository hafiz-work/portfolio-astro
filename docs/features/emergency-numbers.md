# Nombor Kecemasan - `/emergency-numbers`

Emergency and help numbers in one searchable page: call, copy or save as a contact.

## Files
- `src/pages/emergency-numbers.astro` (prerendered), data + `vcard()` in `src/data/emergency-numbers.ts`, static vCards at
  `/emergency-numbers/<group>-<n>.vcf` (`src/pages/emergency-numbers/`).

## Data
- Each number copied from the agency's own site with `source` + `verified` (shown next to it, dd/mm/yyyy).
- Highway hotlines (21 numbers for 33 highways, grouped by number): Lembaga Lebuhraya Malaysia's directory
  `llm.gov.my/awam/highway[/8|/16|/24|/32]`.
- Insurer/takaful roadside lines (group `insurans`: AIA, Allianz, Etiqa, Kurnia, MSIG, Takaful Malaysia, Zurich)
  and bank fraud / lost-card lines (group `bank`: AmBank, Bank Islam, CIMB, Hong Leong, Public Bank, RHB, UOB)
  from each company's own site. The data file's header comment lists who was left out and why (PIAM Accident
  Assist 15500 ended 2022; Maybank's site blocks automated reads).

## Behaviour
- A danger `Alert` for 999 at the top; highway breakdown tips; "Lapor nombor salah" (mailto).
- `tel:` buttons (`telHref`: ordinary lines as +60, short codes / 1-800 as is); the whole card is the call target
  via a stretched link, other links sit above it with `relative z-10`; "Salin" for desktops; "Simpan" downloads
  the vCard 3.0.
- Search + filter chips (Semua + each group's `short` label) combine; `#<group id>` picks a chip; clicks update
  it with `replaceState`. `+60…` numbers are accepted as written and de-duplicated against `0…`.

## Rules
- **Never add a number without an official source** (no news or directory sites).
- The vCard slug is the position in the group: reordering changes URLs.

## Check
`bun scripts/check-emergency-numbers.ts` - fails when an entry is older than 6 months; re-check those against their source.

## Next
- Verify and add Talian HEAL 15555 (KKM), MCMC aduan, more highway operators (KL-Karak/LPT1, LDP, SPRINT, DUKE,
  WCE, LEKAS…) - official sources only.
