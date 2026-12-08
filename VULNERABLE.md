# VULNERABLE.md - open items

Audit of `portfolio-astro` (Astro SSR, Cloudflare Workers), 2026-10-14; re-checked 2026-10-17; full `src/` scan 2026-12-08 (its items 5, 6 and 8-12 were fixed the same day; its 7 is now 5).
Open items only - fixed findings are removed (see git history). Deploy/verification steps live in `TODO.md` → "Owner".

## ⚠️ Important - read first (for other agents)

- **The public family API is sanitized in the backend** (`hono-workers` `family-public-dto.ts`, verified in production 2026-10-17). Keep `src/lib/family-privacy.ts` as the second layer anyway and never pass raw API family data to an island.
- **Login rate limiting is server-side in code** (`/auth` router: per IP, per account, global - `hono-workers` `src/routes/v1/owner/auth.ts`). The client lockout in `LoginForm.tsx` / `admin/login.astro` is UX only; don't rely on it.
- **Any new `set:html` on API or user data must go through the sanitizer** (`bun scripts/check-sanitize.ts`). `family-chart` uses innerHTML - card text must stay escaped (`bun scripts/check-chart-data.ts`).
- **Untrusted URL/localStorage input** (calculator state, `?zone=`, `?stesen=`, `?lokasi=`, `?negeri=`…) is validated against an allow-list before use and written to `.value` / text, never HTML. Keep that rule for new params.

## Open

1. `[backend]` **Session gate is client-side.** The `session_active` cookie is a documented UX gate (`src/middleware.ts:88`, `src/lib/auth.ts:61`); this Worker cannot read the API's httpOnly cookies. Fix = backend session check / BFF (optional - by design today).
2. **`/verify-email` token can land in Workers Logs.** The token arrives in the GET URL (from the email link) and `wrangler.jsonc` persists 10% of invocation logs. Ops decision (sampling/retention), not fixable in code.
3. **`family-chart` form UI interpolates `initial_value`/`rel_label` into HTML unescaped** (`family-chart.esm.js:2041`, `:2050`, `:2058`, `:2070`, `:2086`, `:2103`; values from `:3501`/`:3544`). Latent: the configured flows only render empty placeholders with static labels. Needs an upstream patch before enabling edit-existing / `rel_reference` flows or on library upgrade.
4. **Slug `..` nuance:** `encodeURIComponent` blocks all traversal except a bare `..` slug, which still resolves one segment up (`/api/v1/`). Negligible; close fully with a `^[a-z0-9-]+$` slug whitelist if wanted.
5. **[Should fix, backend first] Strict mode for user posts hangs on a display name** (`src/pages/blog/[slug]/index.astro:70-75`).
   - **What this is:** posts by registered users render with `renderUserMarkdown` (UGC mode: no `class`, images only from our media host, no iframes); the owner's posts render with `sanitizeRichHtml`.
   - **Problem:** the switch is `post.authorName`, a display field. If the API ever sends a user post with no `authorName` (user row deleted, an empty name, a new endpoint that forgets the join), that post is rendered in owner mode: raw HTML in its markdown keeps `class` (site CSS can lay a full-screen box over hafizbahtiar.com) and `<img>` from any host (a pixel that logs every reader's IP).
   - **Fix:** backend (`hono-workers`, not on the 2026-12-08 machine) sends an explicit `userAuthored: boolean` (from `created_by_user_id`) on blog list/detail; then one line here: `const userAuthor = post.userAuthored` (+ the field in `src/types/blog.ts`). No frontend-only fix: the API has no other field that says who wrote a post.
   - **If we skip it:** UGC protection is one backend change away from silently switching off.

## Unverified against production

- The traversal fix (edge normalization).
- Backend validation of project link URLs, family `photoUrl`, and the blog publish policy - if the API already validates, the frontend fixes are defence-in-depth only.
- Scan 2026-12-08 not run in a browser (extension offline): the contact form's Turnstile after the switch to `lib/turnstile.ts`, and the copy-email buttons now on `copyText`. Check both once by hand.
- The shared token refresh (`api-client.ts`, 2026-12-08) is proven by `check-api-retry` only: confirm once in a real session - leave `/admin` idle past the access-token lifetime, reload, and stay signed in.
