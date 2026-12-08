# AI - `/admin/ai`, `/admin/ai/chat/<slug>`, field writing help

Owner-only AI features on the backend's AI routes (Command Code provider). Backend `/owner/ai/*` and
`/owner/ai-chat/*` in `hono-workers`.

## AI Models (`/admin/ai`, `AiSettingsManager` + `src/lib/ai-settings.ts`)
- Per backend AI use case (`AI_ROUTES`): pick the model (Command Code's live list, searchable; `/messages`-only
  Claude models greyed out) and the reasoning effort (`reasoning_effort`: model default / none / minimal /
  low / medium / high / xhigh / max - Command Code doesn't publish per-model levels; Test shows whether a model
  takes one).
- Test = one real short call, shows the provider's error as is, before Save. Reset = back to the `AI_ROUTES`
  default. The picker is `Select` with `searchable` (option `hint` / `disabled`).
- Owner only (gate `roles.assign`, like App Access).

## Admin AI chat (`/admin/ai/chat/<slug>`)
- Files: `src/components/admin/ai-chat/` - `AiChat` (page logic) + reusable `ChatComposer`, `ChatMessageRow` +
  `ThinkingRow`, `ChatSessionList` (date groups), `ModelMenu` / `ModelChoicePanel`, `ChatMarkdown`,
  `ToolCallCard`; service + types in `src/lib/ai-chat.ts` (`shortModel`, `formatTokens`, `levelText`); modules
  in `src/lib/ai-chat-modules/`.
- Layout like Claude / ChatGPT in the admin style: one centred column, plain AI text, soft user bubble, rounded
  composer with the model menu inside.
- One chat page for every module; chats saved on the server (migration 052).
- Tools run in the browser on the normal admin services: reads on their own, writes as a card (old -> new)
  waiting for Apply / Reject; all open calls' results go back in one request. No publish / delete / photo tool.
- Each chat picks provider / model / reasoning in the header (`ModelChoicePanel`, backend
  `/owner/ai-chat/options`); new chats start on the `admin_chat` setting; each reply shows model + tokens.
- New module = a runners file (`ChatModuleClient`, its `id` = the backend module id) + one line in
  `ai-chat-modules/index.ts` + the backend entry in `services/ai/chat-modules.ts`.
- Model text is rendered by `src/lib/chat-markdown.ts`: DOM only, never innerHTML; links same-site only
  (`isSitePath`, rejects `//` and `/\`). Check: `bun scripts/check-sanitize.ts`.

## AI writing help (`useAiField` in `src/components/admin/ai/AiFieldAssist.tsx`)
- Generate (fresh draft from the record's facts) / Prompt (owner's instruction applied to the current text) on
  a form field; the suggestion shows Use / Try again / Discard - never written without Use.
- Backend `POST /owner/ai/generate` on the `content` use case (model picked in `/admin/ai`).
- Context layers: system prompt -> `facts()` = the whole record as it stands in the form -> the field's brief +
  length in `services/ai/fields.ts` (`AI_FIELDS`; its `uses` facts listed first).
- Wired into `ProjectEditor` (`Field ai={aiBasic(...)}` / `aiCase(...)`; Case Study fields autosave on Use).
  New field = an `AI_FIELDS` entry + `ai=` on the Field.
- Confidential projects never send or mention the client. Owner only (no per-account limits yet).

## Next
- Public "Tanya AI" chat about the portfolio - `IDEA.md` #25.
