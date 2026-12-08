# portfolio-astro

Personal portfolio, blog and a set of small Malaysian public-data apps ("Showcase": prayer times, air quality, live public transport, calculators and more).

**Stack:** Astro (server output) + React islands + Tailwind CSS v4, deployed to Cloudflare Workers.
The API is a separate repo, `hono-workers` (Hono on Cloudflare Workers + D1); this site has no database of its own.

## Setup

```bash
npm install
cp .env.example .env.development   # then fill in - see the comments in the file
npm run dev                        # http://localhost:4321
```

| Variable | Used for |
|---|---|
| `PUBLIC_API_URL` | The `hono-workers` API (`http://localhost:8787/api/v1` locally). |
| `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile on sign-up / login / reset (public key; use the test key locally). |
| `MARC_API_URL` | Server-only, for the email verification page. |

Most Showcase apps call public Malaysian sources directly (data.gov.my, JAKIM, BNM, MET...) and work without the API. Pages that need it (blog, projects, account, admin) show errors or fallbacks while it isn't running; `ECONNREFUSED` during a build is expected for the same reason.

## Commands

```bash
npm run dev       # dev server
npm run build     # production build - also the type check; run it before every change is called done
npm run preview   # serve the build locally
npm run deploy    # wrangler deploy --minify (Cloudflare Workers)
```

There is no test runner. Each area has a self-check script run with Bun, e.g. `bun scripts/check-sanitize.ts`, `bun scripts/check-rail-route.ts`; each feature doc lists its own.

Generated data (brand assets, KWSP tables, transit shapes, masjid/cuaca lists) comes from the scripts in `scripts/` and is never edited by hand.

## Docs

- `CLAUDE.md` - architecture, conventions, shared code, rules. Start here.
- `docs/features/` - one file per feature (each Showcase app, blog, account, family, admin, AI…): files, data
  sources, behaviour, rules, checks and what is next. Index: `docs/features/README.md`.
- `STYLE.md` - the design system (palette, type, layout rules).
- `TODO.md` - open work and owner tasks. `IDEA.md` - features not built yet. `VULNERABLE.md` - security notes.
- `OPEN-API.md` - research on Malaysian open-data APIs. `docs/sources/` - copies of official source documents.
