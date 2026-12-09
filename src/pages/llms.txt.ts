import type { APIRoute } from "astro";
import { APPS } from "../data/showcase-apps";

export const prerender = true;

// Built from APPS so the AI-crawler summary never falls behind the showcase (gated apps left out).
const SITE = "https://hafizbahtiar.com";
const apps = APPS.filter((a) => !a.gate)
  .map((a) => `- [${a.title}](${SITE}${a.href}): ${a.description}`)
  .join("\n");

const BODY = `# Hafiz Bahtiar (hafizbahtiar.com)

> Hafiz Bahtiar (also written "hafizbahtiar") is a backend and Flutter developer based in Kuala Lumpur, Malaysia, with 6+ years shipping production software: APIs on Node.js, Hono and Cloudflare Workers, and mobile apps in Flutter. hafizbahtiar.com is his personal portfolio and blog.

Not to be confused with other people named "Hafiz Bakhtiar" (with a "k").

## Pages

- [Home](https://hafizbahtiar.com/): who he is, stack, experience, contact
- [Projects](https://hafizbahtiar.com/projects): production systems - marketplaces, government platforms, logistics tooling, offline-first mobile apps
- [Blog](https://hafizbahtiar.com/blog): notes on backend systems, Flutter and shipping production software
- [Quotes](https://hafizbahtiar.com/quotes): a small collection of quotes
- [Showcase](https://hafizbahtiar.com/showcase): small free apps hosted on the site
- [Resume (PDF)](https://hafizbahtiar.com/resume.pdf)

## Showcase apps (Malay, Malaysian public data)

${apps}

## Profiles

- [GitHub](https://github.com/hafizbahtiar)
- [LinkedIn](https://www.linkedin.com/in/hafizbahtiar/)
- Email: hafiz@hafizbahtiar.com
`;

export const GET: APIRoute = () =>
  new Response(BODY, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
