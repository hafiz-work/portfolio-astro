# Quotes - `/quotes`, admin `/admin/quotes` + `/admin/quote-tags`, own quotes `/account/quotes`

A curated quotes collection with a shared tag taxonomy; registered users can submit (moderated).

## Files
- Public: `src/pages/quotes.astro` (SSR, `getPublicQuotes`; API order = newest first, kept as is),
  `src/lib/quotes.ts` (`categoryLabel`, `sortCategories`).
- Admin: `src/pages/admin/quotes/`, `src/pages/admin/quote-tags/` (`QuotesTable`, `QuoteTagsManager`).
- Users: `/account/quotes` (`MyQuotes`, `QuoteForm`) - see [account](account.md).
- Tidy: `src/lib/quote-text.ts`.

## Behaviour
- Each quote: copy (text + author + link), share (Web Share API, else copies the link), link. Author names
  link to `/u/<username>` (`profileHref`).
- Before saving (account + admin forms) `quote-text.ts` tidies: spaces collapsed, first letter upper, ALL-CAPS
  text to sentence case, all-upper/all-lower authors to Title Case, tag names lowercase + first letter upper.

## Rules
- Never a blanket lowercase of quote text (proper nouns).
- The backend applies the same rules (`validators/quotes.ts`, `utils/text-case.ts`) - change both together.

## Check
`bun scripts/check-quote-text.ts`
