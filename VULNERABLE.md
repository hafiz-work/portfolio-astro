# VULNERABLE.md - open items

Audit of `portfolio-astro` (Astro SSR, Cloudflare Workers), 2026-10-14; re-checked 2026-10-17; full `src/` scan 2026-12-08 (items 5-12).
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
5. **[Must fix] Two token refreshes at once can sign the owner out** (`src/lib/api-client.ts:23`, `:85-89`; also `src/lib/upload.ts:53`, `src/lib/crime.ts:95`).
   - **What this is:** when the short-lived access token runs out, a 401 makes the client call `/auth/refresh` once, then retry. The refresh token rotates (each refresh makes the old one useless).
   - **Problem:** "once" is per service object. There are 20 of them (`authService`, `dashboardService`, `blogService`…), each with its own `refreshTokenPromise`, and `tryRefresh()` (upload, crime photos, layouts) skips even that. On `/admin` after the access token expired, `AdminSidebar` calls `authService.me()` and the page calls `dashboardService.getOverview()` at the same moment: two refreshes with the same cookie. The second one sends a token that was just rotated away, fails, and runs `clearAuthState()` + redirect to `/admin/login` (and if the backend treats reuse as theft, the whole session is revoked). Not checked: whether hono-workers keeps a grace window for the old token.
   - **Fix:** one module-level promise in `api-client.ts`: `let refreshing: Promise<boolean> | null = null;` and `refreshAccessToken()` returns `refreshing ??= doRefresh().finally(() => (refreshing = null))`. `request()` just awaits it; `tryRefresh`, upload and crime share it for free. Add to `scripts/check-api-retry.ts`: two `Probe` instances both hit 401 together -> exactly one `/auth/refresh`.
   - **If we skip it:** random sign-outs after a few idle minutes; CLAUDE.md's "never refresh twice in parallel" rule is broken by the client itself.
6. **[Should fix] AI chat links can leave the site** (`src/lib/chat-markdown.ts:14`).
   - **What this is:** links in admin AI replies are only allowed to same-site paths (`/admin/...`).
   - **Problem:** the check is `startsWith("/") && !startsWith("//")`. `[Open race](/\evil.example/login)` passes, and browsers read `\` as `/`, so the link opens `evil.example`. The model reads untrusted text (race/crime source pages, public contact messages), so a prompt injection can plant a link that looks internal.
   - **Fix:** `if (/^\/(?![/\\])/.test(href))`. One line.
   - **If we skip it:** a phishing link inside the owner's admin, rendered as trusted UI.
7. **[Should fix] Strict mode for user posts hangs on a display name** (`src/pages/blog/[slug]/index.astro:70-75`).
   - **What this is:** posts by registered users render with `renderUserMarkdown` (UGC mode: no `class`, images only from our media host, no iframes); the owner's posts render with `sanitizeRichHtml`.
   - **Problem:** the switch is `post.authorName`, a display field. If the API ever sends a user post with no `authorName` (user row deleted, an empty name, a new endpoint that forgets the join), that post is rendered in owner mode: raw HTML in its markdown keeps `class` (site CSS can lay a full-screen box over hafizbahtiar.com) and `<img>` from any host (a pixel that logs every reader's IP).
   - **Fix:** backend sends an explicit `userAuthored: boolean` (from `created_by_user_id`) on blog list/detail; the page branches on that, never on the name.
   - **If we skip it:** UGC protection is one backend change away from silently switching off.
8. **[Should fix] Drunk-driver form uses the UTC date** (`src/pages/admin/crime/drunk-drivers/edit.astro:856`).
   - **What this is:** `today()` feeds the age preview, the "(ended)" disqualification label and `lastCheckedOn`.
   - **Problem:** it is `new Date().toISOString().slice(0, 10)`, the UTC date. Before 08:00 in Malaysia that is yesterday: "re-read sources" saves `lastCheckedOn` a day early (`:1503`), the age is one off on a birthday, "(ended)" appears a day late.
   - **Fix:** use `todayMY()` from `lib/date-my` (the other admin pages were switched to it 2026-12-08).
   - **If we skip it:** wrong dates written to the record for early-morning edits.
9. **[Nice to have] Theme script crashes when site storage is blocked** (`src/scripts/inline/theme-init.js:3`, `:21`).
   - **Problem:** `localStorage.getItem` throws when the browser blocks site data (Chrome "block all cookies", some in-app webviews). The first block stops, so a dark-system visitor gets the light theme, and the second block (admin sidebar state) never runs. `lib/theme.ts` already guards the same calls.
   - **Fix:** `let stored = null; try { stored = localStorage.getItem("theme"); } catch {}` (same for the sidebar key). The CSP hash follows the file at build.
10. **[Nice to have] Blog dates are formatted in UTC** (`src/pages/blog/index.astro:19`, `src/pages/blog/[slug]/index.astro:20`).
    - **Problem:** the Worker runs in UTC. A post with no `publishedDate` falls back to `createdAt` (a UTC timestamp), so a post written at 07:00 Malaysian time shows yesterday's date.
    - **Fix:** add `timeZone: "Asia/Kuala_Lumpur"` to both formatters (date-only `publishedDate` still shows the same day).
11. **[Nice to have] Currency converter halves the rate if BNM leaves a field empty** (`src/pages/kadar-tukaran.astro:22-23`).
    - **Problem:** `(middle ?? ((buy ?? 0) + (sell ?? 0)) / 2) / unit` - with `middle` and one side `null`, the rate is half the real one and the converter shows half the ringgit.
    - **Fix:** `r.middle ?? (r.buy != null && r.sell != null ? (r.buy + r.sell) / 2 : (r.buy ?? r.sell))`; the converter already shows "-" for no rate.
12. **[Nice to have] MARC email-verify call has no timeout** (`src/pages/verify-email.astro:47`).
    - **Problem:** if MARC's backend hangs, the request hangs until Cloudflare cuts it and the visitor gets an error page instead of "Gagal hubungi server".
    - **Fix:** `signal: AbortSignal.timeout(8000)` on that `fetch`; the existing `catch` shows the right message.

## Unverified against production

- The traversal fix (edge normalization).
- Backend validation of project link URLs, family `photoUrl`, and the blog publish policy - if the API already validates, the frontend fixes are defence-in-depth only.
- Scan 2026-12-08 not run in a browser (extension offline): the contact form's Turnstile after the switch to `lib/turnstile.ts`, and the copy-email buttons now on `copyText`. Check both once by hand.
