# Salasilah Rasulullah - `/prophet-lineage`

The Prophet's family tree from classical sirah, on the public family-tree explorer.

## Files
`src/pages/prophet-lineage.astro` (prerendered), `src/data/prophet-lineage.ts`, rendered with `FamilyExplorer`
(`initialView="center"`, opens focused on the Prophet) - see [family](family.md).

## Data
Hand-typed from classical sirah (Ibn Hisham, Ibn Sa'd); no API, no fallback. Covers nasab to Adnan, mother,
grandmother, uncles, Ali's parents, 11 wives, 7 children, grandchildren via Zainab / Ruqaiyah / Fatimah, and
Mariyah (Ibrahim's mother; no spouse link - disputed status).

## Rules
- Not shown (sources disagree): lineage past Adnan, Muhsin ibn Ali.
- Year-only birth/death strings show as a year for deceased people too (`PersonDetailPanel`).

## Check
`bun scripts/check-prophet-lineage.ts` - ids, links, parent cycles, connectivity, the chain to Adnan, and the golden
wife / child / grandchild lists.
