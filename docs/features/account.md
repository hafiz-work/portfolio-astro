# Account - `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/account/*`, `/u/<username>`

Registered users: sign in, profile, own blog posts and quotes, settings, a public profile page.

## Files
- Layout: `src/layouts/AccountLayout.astro`, built on **shadcn/ui** (React islands in `src/components/account/`).
  - Variant `auth` -> `AuthShell.tsx` (login-02 style split).
  - Variant `app` -> `AccountShell.tsx` (`client:load`), shadcn **sidebar-07**: `SidebarProvider` >
    `AccountSidebar.tsx` (`collapsible="icon"`: brand, `ACCOUNT_LINKS` from `account-nav.ts`, NavUser menu with
    Admin if `admin.access` + Sign out) + `SidebarInset` (h-16 bar: `SidebarTrigger` + Breadcrumb, then the page
    in an `@container` column - pages switch columns by its width, `@4xl:grid-cols-…`).
- Pages: `/account` dashboard (`AccountDashboard.tsx`: stat cards, recent posts/quotes, moderation history;
  `homeFor` lands users here), `/account/profile` (`AccountProfile.tsx`), `/account/blog` (`?new=1` opens the
  editor), `/account/quotes`, `/account/settings` (`AccountSettings.tsx`, from the user menu: Public profile
  section - username + public Switch, server errors on the field - and password change).
- Public profile: `src/pages/u/[username].astro` (`getPublicProfile` in `public-content.ts`, local DTO, 404 for
  anything non-public, lowercase 301). Username rules mirror the backend in `src/lib/username.ts`.
- Shared: `PasswordStrength.tsx` (Weak->Strong meter + checklist, Register uses it too), `StatusBadge.tsx` (one
  status -> tone map), `ConfirmDialog.tsx`, `FormGuard.tsx`, `AccountDataTable.tsx`.

## Behaviour
- Sidebar = Dashboard / Blog posts / Quotes (`/account` matches exactly, the others by prefix). Collapsed state
  in the `sidebar_state` cookie (read in the layout for SSR); below md the Sidebar is its own Sheet.
- Lists (own posts, own quotes, moderation history) use `AccountDataTable` - shadcn `Table` + TanStack: sorting,
  filter over 5 rows, pagination, `meta.className` per column, `empty={{ title, description, icon, action }}`
  inside the table body, "No matches" + Clear filter built in, `loading` = skeleton rows.
- Confirmations: `confirm({ title, description, confirmLabel, destructive })` (one AlertDialog, `ConfirmHost`
  mounted by `AccountShell`, callable from any island) - sign out, delete.
- Edit/new screens: `useFormGuard(dirty)` + `BackButton` - while dirty, ClientRouter navigation asks "Discard
  changes?" (cancels `astro:before-preparation`), reload/close gets the browser prompt, Back/Cancel go through
  `leave(fn)`.
- Password reset: "Forgot password?" -> `/forgot-password` (`RegisterForm` mode `forgot`, Turnstile action
  `reset`) -> emailed `/reset-password?token=` (`ResetPasswordForm.tsx`: token dropped from the address bar,
  single use, ends every session).
- One sign-in page for everyone: `/login` sends `admin.access` users to `/admin`, others to `/account` (`homeFor`). Signed-out `/admin/*` and `/account/*` redirect to `/login`; the old `/admin/login` 301s there (query kept). Notices ride the URL: `?session=unrevoked`, `?password=changed`.

## Rules
- `AccountShell` is the only session guard and `/me` caller (passes `me` down). Never call refresh or `/me`
  twice in parallel - the refresh token rotates (see `CLAUDE.md`).
- State colours are tokens (`destructive` / `warning` / `success` in `shadcn.css`) - no raw red/amber/emerald.
  No border lines in the layout chrome or menus. Colours stay gray/sky; shadcn token classes only inside
  `src/components/shadcn/` and `src/components/account/`.
- Islands also render on the server: read `window`/`location` only inside effects.
- `npx shadcn add` imports `cn` from a bogus `"cn"` package: point it at `@/lib/utils` and revert the added
  `cn` dependency. Never run `shadcn init`.

## Check
`bun scripts/check-username.ts`

## Next
- Owner decision: keep signing in with the username, or email only (a public username is then a known login
  name) - `TODO.md`.
