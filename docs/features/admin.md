# Admin - `/admin/*`

The owner's back office. `PrivateLayout.astro` (`AdminSidebar`, `AdminNavbar`) follows the site theme -
never re-add a locked `dark` class; every admin class needs a light and a `dark:` variant. Atoms: `.admin-*`
in `src/styles/index.css`; helpers in `src/lib/admin-ui.ts` (`showToast`, `confirmDialog`, form normalisers,
`adminTime`). Sign-in: `/login` (shared with accounts; `docs/features/account.md`).

## Modules
| Route | What | Notes |
|---|---|---|
| `/admin` | Overview | `resumeDownloads` count |
| `/admin/projects`, `/admin/policies` | Project CMS, per-project privacy/terms | [projects](projects.md) |
| `/admin/blog` | Posts | [blog](blog.md) |
| `/admin/quotes`, `/admin/quote-tags` | Quotes + tags | [quotes](quotes.md) |
| `/admin/experiences` | Work history | `DateInput` (dd/mm/yyyy) + `ExperienceMapPicker` |
| `/admin/tech-stacks` | Tech stack ("skills") | `TechStacksManager` |
| `/admin/family` | Family tree builder | [family](family.md) |
| `/admin/contact` | Contact form messages | `ContactsTable` |
| `/admin/subscriptions` | Subscriptions | `SubscriptionsTable` |
| `/admin/moderation` | User posts/quotes: reject / restore / delete | `ModerationManager` |
| `/admin/users` | Accounts | `UsersManager` |
| `/admin/roles` | RBAC roles | list `RolesTable`, `new` + `edit?code=` `RoleForm`, `view?code=` `RoleDetail`; backend `GET /owner/roles/:code` |
| `/admin/app-access` | Who holds which role in other apps (`nubi` = Nubi Sport) | owner only, see below |
| `/admin/nubi/races` | Nubi Sport races | `RacesTable` |
| `/admin/crime/cases` | Crime cases (every category; Pemandu Mabuk today) | [drunk-driving-cases](drunk-driving-cases.md) |
| `/admin/showcase-modules` | Owner switches (gated Showcase apps, System group) + Tanya AI usage ([ask](ask.md)) | backend `FEATURES`, `/owner/ask/*` |
| `/admin/ai`, `/admin/ai/chat/<slug>` | AI models, AI chat | [ai](ai.md) |
| `/admin/settings`, `/admin/profile`, `/admin/system` | Settings, profile, audit log | `systemService.getLogs()` |

## App Access (`AppAccessManager` + `src/lib/app-access.ts`)
- Backend `/owner/apps/*`. User picker = `/owner/users/search/:q` as an autocomplete combobox (debounced,
  ↑ ↓ Enter Esc, only eligible non-members selectable; backend matches literally, newest 20).
- Changing a member's role is a draft: the row's actions swap to a round Update (`AdminAction
  variant="primary"`) + Undo; Update asks `confirmDialog` first.
- Owner only: sidebar + page gate on `roles.assign` (never grantable). The portfolio's own roles stay on
  Roles/Users.

## Rules
- Admin data tables: `DataTable` (TanStack). React selects: `Select.tsx` (its menu is `position: fixed`, so
  table/card overflow can't clip it).
- Never run remote D1 migrations or deploy - owner's job.
