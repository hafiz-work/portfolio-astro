import React, { useEffect, useRef, useState } from "react";
import { RotateCcw, SquarePen } from "lucide-react";
import { formatMyt } from "../../lib/date-my";
import { createTurnstile } from "../../lib/turnstile";
import { ASK_MAX_CHARS, AskError, tanyaService, type AskTurn } from "../../lib/tanya";
import { ChatComposer } from "../admin/ai-chat/ChatComposer";
import { AssistantAvatar, ChatMessageRow, ThinkingRow } from "../admin/ai-chat/ChatMessageRow";

// The chat inside the floating Tanya AI bubble (docs/features/tanya.md). The chat lives in sessionStorage for this
// tab only; the server keeps just the visitor's questions (masked), never the replies.

const KEY = "tanya-chat";
const PRESETS = [
  "Projek apa yang pernah dibina?",
  "Tech stack utama?",
  "Pengalaman kerja?",
  "Boleh diupah untuk projek freelance?",
  "What has he built with React?",
];

/** sessionStorage is untrusted input: keep only well-formed turns. */
const load = (): AskTurn[] => {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v)
      ? v.filter((t): t is AskTurn => (t?.role === "user" || t?.role === "assistant") && typeof t.content === "string")
      : [];
  } catch {
    return [];
  }
};

/** retry = show "Cuba lagi" (after `until`, a countdown); blocked = no point asking again today. */
interface Problem {
  text: string;
  retry: boolean;
  blocked: boolean;
  until?: number;
}

const GENERIC = "Tak dapat jawab sekarang. Cuba lagi sebentar.";
const resetText = (iso: string | null) => (iso ? ` Dibuka semula ${formatMyt(iso)} (waktu Malaysia).` : " Cuba lagi esok.");

/** null = ask_closed: the bubble switches to its closed state instead. */
const problemOf = (e: unknown): Problem | null => {
  const err = e instanceof AskError ? e : null;
  switch (err?.code) {
    case "ask_closed":
      return null;
    case "ask_rate":
      return { text: "Terlalu banyak soalan dalam masa singkat.", retry: true, blocked: false, until: Date.now() + (err.retryAfter ?? 60) * 1000 };
    case "ask_limit":
      return { text: `Had soalan untuk hari ini sudah dicapai.${resetText(err.resetAt)}`, retry: false, blocked: true };
    case "captcha_failed":
      return { text: "Semakan keselamatan gagal. Cuba lagi.", retry: true, blocked: false };
    case "account_banned":
      return { text: "Akaun anda disekat daripada menggunakan Tanya AI.", retry: false, blocked: true };
    case "not_found":
      return { text: "Tanya AI sedang ditutup buat masa ini.", retry: false, blocked: true };
    case "invalid_body":
      return { text: "Soalan ini tak dapat dihantar.", retry: false, blocked: false };
    default: // ask_failed, ai_unavailable, network
      return { text: GENERIC, retry: true, blocked: false };
  }
};

export function TanyaChat({ siteKey, onClosed }: { siteKey: string; onClosed: (resetAt: string | null) => void }) {
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [quota, setQuota] = useState<{ remaining: number; resetAt: string | null } | null>(null);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(0);
  const turnstile = useRef<ReturnType<typeof createTurnstile> | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTurns(load());
    turnstile.current = createTurnstile("turnstile-tanya", siteKey, "ask");
  }, [siteKey]);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(turns));
    } catch {
      // blocked storage: the chat just won't survive a reload
    }
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  // One clock for the thinking row and the ask_rate countdown.
  const ticking = busy || (problem?.until ?? 0) > now;
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [ticking]);

  const send = async (history: AskTurn[]) => {
    setBusy(true);
    setProblem(null);
    setStarted(Date.now());
    setNow(Date.now());
    try {
      const token = (await turnstile.current?.execute()) ?? "";
      const res = await tanyaService.ask(history, token);
      setTurns([...history, { role: "assistant", content: res.reply || "Maaf, tiada jawapan." }]);
      setQuota(res.remaining === null ? null : { remaining: res.remaining, resetAt: res.resetAt });
    } catch (e) {
      const p = problemOf(e);
      if (e instanceof AskError && e.code === "ask_limit") setQuota((q) => q && { remaining: 0, resetAt: e.resetAt ?? q.resetAt });
      if (p) setProblem(p);
      else onClosed(e instanceof AskError ? e.resetAt : null);
    } finally {
      // Tokens are single-use: a fresh one for the next try (captcha_failed included).
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  const ask = (text: string) => {
    const content = text.trim().slice(0, ASK_MAX_CHARS);
    if (!content || busy) return;
    const history = [...turns, { role: "user" as const, content }];
    setTurns(history);
    setInput("");
    void send(history);
  };

  const lastIsUser = turns.at(-1)?.role === "user";
  const wait = problem?.until ? Math.max(0, Math.ceil((problem.until - now) / 1000)) : 0;
  const blocked = !!problem?.blocked;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={list} className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 scrollbar-thin">
      {turns.length === 0 ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <AssistantAvatar />
            <p className="text-sm/6 text-gray-800 dark:text-gray-200">
              Hai! Tanya apa-apa tentang projek, pengalaman atau tech stack Hafiz.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((q) => (
              <button key={q} type="button" onClick={() => ask(q)} className="btn-pill btn-pill-ghost px-3 py-1 text-xs/5 font-normal">
                {q}
              </button>
            ))}
          </div>
          <p className="text-xs/5 text-gray-500 dark:text-gray-400">
            Privasi: setiap soalan anda (e-mel, nombor IC dan telefon disorok) disimpan bersama alamat IP, negara dan
            pelayar selama 180 hari untuk penambahbaikan dan kawalan penyalahgunaan. Jawapan dan sembang penuh tidak
            disimpan. Kuki keselamatan <code>ask_vid</code> (30 hari) mengira had soalan harian anda.
          </p>
        </div>
      ) : (
        <div className="space-y-6" aria-live="polite">
          {turns.map((t, i) => (
            <ChatMessageRow
              key={i}
              last={i === turns.length - 1}
              message={{ id: i, role: t.role, content: t.content, createdAt: "", toolCalls: [] }}
            />
          ))}
        </div>
      )}

      {busy && <ThinkingRow seconds={Math.max(0, Math.round((now - started) / 1000))} />}
      {problem && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-600 dark:text-red-400">
          <span>{problem.text}</span>
          {lastIsUser && problem.retry && (
            <button type="button" disabled={wait > 0} onClick={() => void send(turns)} className="btn-pill btn-pill-ghost px-3 py-1 text-xs/5 tabular-nums">
              <RotateCcw className="h-3.5 w-3.5" /> {wait > 0 ? `Cuba lagi dalam ${wait}s` : "Cuba lagi"}
            </button>
          )}
          <a href="/#contact" className="link">Hubungi saya</a>
        </div>
      )}
      </div>

      <div className="p-3 pt-0">
        <div id="turnstile-tanya" />
        <ChatComposer
          value={input}
          onChange={(v) => setInput(v.slice(0, ASK_MAX_CHARS))}
          onSubmit={() => ask(input)}
          disabled={busy || blocked || wait > 0}
          placeholder="Tanya tentang projek, pengalaman, tech stack..."
          tools={
            turns.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setTurns([]);
                  setProblem(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs text-gray-500 hover:bg-gray-950/5 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-white/10"
              >
                <SquarePen className="h-3.5 w-3.5" /> Sembang baru
              </button>
            )
          }
          note={
            <>
              {quota && (
                <span className="block font-medium text-gray-600 tabular-nums dark:text-gray-300">
                  {quota.remaining} soalan lagi hari ini
                  {quota.resetAt && <> · set semula {formatMyt(quota.resetAt)}</>}
                </span>
              )}
              Jawapan AI boleh silap. Soalan disimpan untuk penambahbaikan.
            </>
          }
        />
      </div>
    </div>
  );
}
