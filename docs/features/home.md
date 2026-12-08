# Home - `/`

The landing page: hero, projects, experience, blog, a Showcase section, contact.

## Files
- `src/pages/index.astro` (SSR) - data from `getPublicProjects`, `getPublicExperiences`, `getPublicPosts`
  (`src/lib/public-content.ts`).
- Showcase section: the first five `APPS` (`compact` cards) + an "All N apps" card; gated apps are skipped
  (see [showcase](showcase.md)).
- Home map (`MapCanvas`): remembers 3D/KL in localStorage `home-map`; theme pill from `MapThemeToggle`.
- Contact email: `CONTACT_EMAIL` in `src/lib/constants.ts`; copy buttons use `copyText`.

## Rules
- **Never a spinner, error banner or empty state.** `public-content.ts` loaders never throw and never return
  an empty list: API slow/down/empty -> curated fallback content. In production they go through the `API`
  service binding (Worker -> Worker, no extra request billing).
- Don't prerender it "to save cost": it needs current API data (see `TODO.md` PENTING).

## Resume
- `/resume.pdf` (`src/pages/resume.pdf.ts`) is a stable alias for the current resume (Telegram bot, shared
  links); the file stays versioned in `public/docs`, a new version only bumps `RESUME_URL`. Downloads are
  counted by the backend (`resumeDownloads` on the admin overview).
