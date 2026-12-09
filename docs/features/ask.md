# Tanya AI - floating chat bubble

A tawk.to-style bubble, bottom-right on every public page: visitors (no account needed) ask an AI about the
portfolio only - projects, experience, tech stack, blog - starting from preset questions. Behind the owner switch
`public_chat` on `/admin/showcase-modules`. Backend: hono-workers `API_CONTRACT.md` (`/ask`, `/owner/ask/*`) and
`docs/architecture.md` §13b.

## Files
- `src/components/ask/ChatBubble.tsx` - mounted in `PublicLayout.astro` (`client:idle`,
  `transition:persist="tanya"`: an open chat survives client-side navigation). Only the button and its probe load
  with the page; `AskChat`, `ApiClient`, the markdown renderer and Turnstile load on the first open, and not at
  all in the closed state. Esc closes. Sits above the phone tab bar (z-40, under map sheets at z-50).
- `src/components/ask/AskChat.tsx` - the chat. Reuses the admin chat parts (`ChatComposer`, `ChatMessageRow`,
  `ThinkingRow`, `AssistantAvatar` -> `ChatMarkdown` / `lib/chat-markdown.ts`: DOM only, same-site links only).
- `src/lib/ask.ts` - `askService.ask()` (throws `AskError { code, retryAfter, resetAt }`) and
  `askOwnerService` (`usage()`, `questions(days)`).
- `src/components/admin/ask/AskUsage.tsx` - on `/admin/showcase-modules` under the switch: today (questions,
  people, refusals, token budget meter, limits), a 30-day table, most asked questions + words (7/30/90/180 days),
  the newest 50 questions with IP / country / user agent. Owner only (API 403 otherwise).
- `AiSettingsManager.tsx` `USE_CASE_META.public_chat` - the model is picked in `/admin/ai`.
- `formatMyt` in `lib/date-my.ts` - reset times in Asia/Kuala_Lumpur.

## Request path
The browser calls the API directly (`API_BASE_URL` = `https://api.hafizbahtiar.com/api/v1`), not through this
Worker - the `API` service binding is for SSR loaders only. So `CF-Connecting-IP`, `CF-IPCountry`, `User-Agent` and
cookies reach hono-workers untouched. `ApiClient` sends `credentials: "include"`; api. and www are same-site, so
the `ask_vid` cookie (SameSite=Lax, `Path=/api/v1/ask`) is sent. `Retry-After` is not exposed over CORS, so the
frontend reads `retryAfter` / `resetAt` from the JSON body.

## Behaviour
- **Probe** `GET /ask`: 404 = switch off -> hidden; the answer is reused for 60 s at most (sessionStorage `ask-probe`), so switching it on shows the bubble within a minute.
  200 `{ open, resetAt }`: `open` is trusted for 60 s at most (the server memoizes 60 s) and re-checked on open.
  API down = hidden, not cached.
- **Closed state** (`open: false`, or a POST answers `ask_closed`): the bubble still shows; opening it says closed
  for today, reopens at midnight (time in MYT) + `/#contact`. No composer, no Turnstile.
- **Chat**: greeting, preset chips (`PRESETS`), a privacy line. Enter sends, Shift+Enter new line. No streaming:
  "Berfikir... Ns". Copy on each reply. After each reply "N soalan lagi hari ini · set semula <time>" (hidden for
  the owner, `remaining: null`). The chat lives in sessionStorage `ask-chat` (validated on load); "Sembang baru"
  clears it. 12 turns sent, 1000 chars a message. Turnstile (action `ask`) on every request, reset after each.
- **Errors** (`problemOf`):

  | code | UI |
  |---|---|
  | `ask_rate` | countdown from `retryAfter`, then "Cuba lagi" |
  | `ask_limit` | limit reached + reset time; composer off |
  | `ask_closed` | switches the bubble to the closed state |
  | `captcha_failed` | fresh token, "Cuba lagi" |
  | `account_banned`, `not_found` | plain message; composer off |
  | `ask_failed`, `ai_unavailable`, network | "Cuba lagi" + `/#contact` |
  | `invalid_body` | generic, no retry |

## Privacy
The backend stores each answered question (the visitor's last message, emails / IC / phone masked) with IP,
country and user agent for 180 days (`ask_questions`); never the replies or the chat. Daily counters use HMAC'd,
day-scoped keys. The `ask_vid` cookie (httpOnly, 30 days) is a signed anonymous id for the daily cap. The bubble's
empty state says all this. There is no site-wide privacy page.

## Rules
- The switch, caps and Turnstile are not optional - a public LLM route is a cost/abuse target.
- Keep the bubble light: nothing but the button and the probe before the first open.
- Never put user text into the DOM as HTML (replies go through `chat-markdown.ts`).

## Next
- Streaming + Stop, if the backend route can stream.
- Owner-editable preset questions.
- A site-wide privacy page (cookies, resume downloads, Tanya AI) if one is wanted - the notice lives in the bubble.
