# Blog - `/blog`, `/blog/<slug>`, admin `/admin/blog`, own posts `/account/blog`

Posts by the owner and by registered users (moderated).

## Files
- Public: `src/pages/blog/index.astro`, `src/pages/blog/[slug]/index.astro` (SSR, `getPublicPosts` /
  `getPublicPostBySlug` in `src/lib/public-content.ts` - cache-friendly, null on 404 or API down).
- Admin: `src/pages/admin/blog/` (`BlogPostsTable`, `BlogPostForm.astro` with `DatePicker`).
- Users: `/account/blog` (`MyPosts`, `?new=1` opens the editor) - see [account](account.md); moderation in
  `/admin/moderation`.
- Types: `src/types/blog.ts` (`coverImageUrl` = per-post social card; the OG image falls back to the site one).

## Behaviour
- List mirrors tailwindcss.com/blog: one hairline row per post (date | title, excerpt, read more).
- Dates in Malaysian time (`timeZone: "Asia/Kuala_Lumpur"`): the Worker runs in UTC; `createdAt` ends in `Z`,
  `publishedDate` is date-only.
- Author names link to the public profile (`profileHref`, `/u/<username>`).

## Rules
- Owner posts render with `sanitizeRichHtml`; user posts with `renderUserMarkdown` (UGC mode: no `class`,
  images only from our media host, no iframes). Check: `bun scripts/check-sanitize.ts`.
- Open risk: the switch is `post.authorName` - see `VULNERABLE.md` #5 (needs a backend `userAuthored` flag).

## Next
- Cover image on the `/blog` cards and the post hero (today the social card only) - `TODO.md`.
