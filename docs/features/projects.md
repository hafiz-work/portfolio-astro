# Projects - `/projects`, `/projects/<slug>`, admin `/admin/projects`

Recruiter-facing case studies, authored in the admin project CMS.

## Files
- Public: `src/pages/projects/index.astro`, `src/pages/projects/[slug]/index.astro` (SSR),
  `src/pages/projects/[slug]/privacy.astro` + `terms.astro` (prerendered per-project app policies),
  `src/layouts/ProjectLayout.astro`.
- Data: `getPublicProjects`, `getPublicProjectDetail`, `getPublicProjectPolicy` in `src/lib/public-content.ts`
  (`curateProject` = the curated fallback shape).
- Admin: `src/pages/admin/projects/` + `ProjectEditor` (`src/components/admin/projects/`), tabs
  Basics -> Case Study -> Media -> Tech Stack -> Links & SEO -> Publish; managers in
  `src/components/admin/projects/managers/` (Features, Links, Media, Sections, Tech).
- Policies: `/admin/policies` (privacy/terms text per project), rendered with `renderRichText`.

## Behaviour
- Detail page: sections, media strip (admin drag order), features (`featureIcon`), tech chips (structured
  tech stacks -> legacy `technologies` -> tags), CTAs from structured `project_links` (active + public only).
- Rich text goes through `sanitizeRichHtml` (`src/lib/sanitize.ts`).
- AI writing help on the editor fields: see [ai](ai.md) (`useAiField`, Case Study fields autosave on Use).

## Rules
- Confidential projects never send or show the client's name (public page and AI prompts).
- Images: `.astro` files use `<Image>` from `astro:assets`; uploads go to R2 (`remote: true` binding - local
  uploads write the real bucket; private assets never under `images/`).
