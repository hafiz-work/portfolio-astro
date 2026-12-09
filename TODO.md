# TODO - senarai semak (dikemas kini 2026-12-08)

Priorities: P0 = bug/vuln, P1 = perf/correctness, P2 = polish/cleanup, P3 = nice to have.
Fail ni senarai **kerja yang belum siap dan tugas owner** sahaja - item siap dibuang (butiran dalam git history). Susulan untuk satu feature ada dalam "Next" fail `docs/features/<feature>.md`; idea baharu dalam `IDEA.md`; isu keselamatan dalam `VULNERABLE.md`. Backend: `/Users/hafiz/Developments/hono-workers/TODO.md`.

## ⚠️ PENTING - baca dulu (untuk agent lain)

- **Jangan sekali-kali jalankan migration D1 remote** (`db:migrate:remote`) atau deploy - itu kerja owner. Data ujian dalam D1 lokal mesti dibersihkan.
- **Bila commit**, `package.json` + `package-lock.json` mesti masuk sekali (CI guna `npm ci`; lockfile lama yang hoist `htmlparser2`/`entities`/`domhandler` ke root pecahkan build remote).
- **Captcha lokal**: `PUBLIC_TURNSTILE_SITE_KEY` kosong = key **produksi** (kod sengaja `||`, bukan `??`, supaya env build kosong tak matikan captcha produksi). Untuk dev guna test key `1x00000000000000000000BB` + backend tanpa `TURNSTILE_SECRET` (atau test secret `1x0000000000000000000000000000000AA`). Challenge Turnstile tak selesai dalam browser automasi - login sebenar kena buat manusia.
- **Refresh token berputar**: setiap full page load akaun/admin = satu write D1 (`tryRefresh`). Jangan tukar navigasi dalaman jadi full reload; jangan panggil refresh/me selari.
- **Cloudflare plan Free** (disahkan owner 2026-10-15): had 100k request/hari untuk seluruh site - bila habis, semua page error. Data luar dah colo-cached (`fallback.ts`, `public-content.ts`); HTML SSR tak di-cache.
- **Jangan cache HTML widget embed** (`/prayer-times/embed`, `/air-quality/embed`): Worker tetap jalan sebelum cache (tak kurangkan invocation), dan `data-server-now`/`data-today` dalam HTML jadi basi (jam tersasar, reload berulang sekitar tengah malam).
- **Prerender tak membantu kos**: home, `/blog`, `/quotes`, `/projects` perlukan data API semasa request; app Showcase data langsung. Jangan tukar ke prerender untuk "jimat".
- **R2 binding `remote: true`**: upload lokal tulis ke bucket sebenar (perlu `wrangler login`). Aset peribadi jangan bawah prefix `images/` - route proxy hanya serve prefix itu.
- **Keselamatan (dah disemak, kekalkan)**: "Kongsi" (`BackLink`) kongsi `location.href` sahaja; state kalkulator (`calc-state.ts`) divalidasi per medan dan masuk `.value`/`checked`, bukan HTML; `public/sw.js` cache GET same-origin Showcase + `/_astro/*` sahaja (tak pernah admin/account/auth/api/POST); import `/@react-refresh` dalam `TechHeading` hanya bawah `import.meta.env.DEV`.

## Owner - deploy & dashboard (manual)

- [ ] **[P0] Tukar password produksi `users.id = 1`** - seed lama ada hash `admin123` (seed dah dibaiki, row sedia ada tak berubah).
- [ ] **[P1] Selepas deploy, sahkan**:
  - Turnstile: satu login sebenar berjaya = `TURNSTILE_SECRET` sah (`wrangler tail` tunjuk `Turnstile siteverify result:`); cuba token sama kali kedua -> ditolak; domain widget dashboard ada `localhost`/`127.0.0.1` untuk dev.
  - Had kadar login: beberapa login gagal pantas -> 429.
  - Overview admin 200 + `resumeDownloads` naik bila klik link resume; cron `0 3 * * *` terdaftar.
- [ ] **[P1] Telegram**: `bunx wrangler secret put TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`, `bun run telegram:webhook`.
- [ ] **[P3] Keputusan: login dengan username atau emel sahaja?** Profil awam `/u/{username}` dah siap; username awam = nama login yang diketahui (`docs/features/account.md`).
- [ ] **[P3] Redirect Rule www -> apex** (`www.hafizbahtiar.com/*` -> `hafizbahtiar.com`) di dashboard Cloudflare, kalau belum: middleware hanya alih HTML SSR, bukan aset statik.
- [ ] **[P2] Dashboard Cloudflare (plan Free)**: Notifications -> usage alert Workers requests hampir had harian; Security -> Bots -> Bot Fight Mode; WAF block laluan scanner (`/wp-*`, `*.php`, `/.env`, `/.git`); rate-limit rule per IP untuk `/*/embed`. Kalau satu site hos widget betul-betul besar: naik ke Paid atau widget perlukan key.

## Site

- [ ] **[P3] Nota privasi "IP download dilog"** - tiada page privasi site; pilih nota footer, page site-level, atau biar.
- [ ] **[P3] Format kod** (pilihan owner): prettier/biome sekali format - ~12 fail petik tunggal + inden 4. Refactor corak kod 2026-10-17 dah siap.
