import React, { Suspense, lazy, useEffect, useState } from "react";
import { MessageCircle, MoonStar, X } from "lucide-react";
import { API_BASE_URL } from "../../lib/config";
import { formatMyt } from "../../lib/date-my";

// The floating "Tanya AI" bubble on public pages (docs/features/tanya.md). Only this button and its probe load with
// the page; the chat, markdown renderer, ApiClient and Turnstile load on the first open (and not at all while closed).

const TanyaChat = lazy(() => import("./TanyaChat").then((m) => ({ default: m.TanyaChat })));
const PROBE = "tanya-probe";
/** The server memoizes the probe 60 s; `open` is never trusted for longer. */
const OPEN_TTL_MS = 60_000;
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** enabled false = switch off (hidden for this tab session). open false = today's budget is used up. */
interface Probe {
  enabled: boolean;
  open: boolean;
  resetAt: string | null;
  at: number;
}

const readCache = (): Probe | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(PROBE) ?? "null");
    return v && typeof v.enabled === "boolean" && typeof v.open === "boolean" && typeof v.at === "number" ? v : null;
  } catch {
    return null;
  }
};
const writeCache = (p: Probe) => {
  try {
    sessionStorage.setItem(PROBE, JSON.stringify(p));
  } catch {
    // blocked storage: probe again next page
  }
};

/** GET /ask: 404 = switch off; 200 { open, resetAt }. API down = null (hidden, not cached, the next page tries again). */
async function probe(force = false): Promise<Probe | null> {
  const cached = readCache();
  if (cached && !force && (!cached.enabled || Date.now() - cached.at < OPEN_TTL_MS)) return cached;
  const res = await fetch(`${API_BASE_URL}/ask`).catch(() => null);
  if (!res || (!res.ok && res.status !== 404)) return cached?.enabled ? cached : null;
  const data = res.ok ? (await res.json().catch(() => null))?.data : null;
  const p: Probe = {
    enabled: !!data?.enabled,
    open: data?.open === true,
    resetAt: typeof data?.resetAt === "string" ? data.resetAt : null,
    at: Date.now(),
  };
  writeCache(p);
  return p;
}

const loadTurnstile = () => {
  if (document.querySelector(`script[src="${TURNSTILE_SRC}"]`)) return;
  const s = document.createElement("script");
  s.src = TURNSTILE_SRC;
  s.async = true;
  document.head.appendChild(s);
};

function ClosedState({ resetAt }: { resetAt: string | null }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <MoonStar className="h-6 w-6 text-gray-400" aria-hidden="true" />
      <p className="text-sm/6 font-medium text-gray-950 dark:text-white">Tanya AI ditutup untuk hari ini.</p>
      <p className="text-sm/6 text-gray-600 dark:text-gray-400">
        Dibuka semula selepas tengah malam
        {resetAt && <> ({formatMyt(resetAt)} waktu Malaysia)</>}.
      </p>
      <a href="/#contact" className="link text-sm">Hubungi Hafiz terus</a>
    </div>
  );
}

export function ChatBubble({ siteKey }: { siteKey: string }) {
  const [state, setState] = useState<Probe | null>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    void probe().then(setState);
  }, []);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  if (!state?.enabled) return null;

  const toggle = async () => {
    if (open) return setOpen(false);
    // A stale "open" is checked again before the chat (and Turnstile) load.
    const fresh = (await probe()) ?? state;
    setState(fresh);
    if (!fresh.enabled) return;
    if (fresh.open) {
      loadTurnstile();
      setMounted(true);
    }
    setOpen(true);
  };

  const closedForToday = (resetAt: string | null) => {
    const p = { ...state, open: false, resetAt: resetAt ?? state.resetAt, at: Date.now() };
    writeCache(p);
    setState(p);
  };

  return (
    <div className="fixed right-4 bottom-6 z-40 flex flex-col items-end gap-3 max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:right-6">
      {open && !state.open && (
        <Panel onClose={() => setOpen(false)}>
          <ClosedState resetAt={state.resetAt} />
        </Panel>
      )}
      {mounted && (
        // Kept mounted while hidden so the chat and its Turnstile widget survive closing the panel.
        <Panel onClose={() => setOpen(false)} hidden={!open || !state.open}>
          <Suspense fallback={<p className="p-4 text-sm text-gray-500">Memuatkan...</p>}>
            <TanyaChat siteKey={siteKey} onClosed={closedForToday} />
          </Suspense>
        </Panel>
      )}
      <button
        type="button"
        onClick={() => void toggle()}
        aria-expanded={open}
        aria-label={open ? "Tutup Tanya AI" : "Buka Tanya AI"}
        className="grid h-12 w-12 place-items-center rounded-full bg-gray-950 text-white shadow-lg transition-colors hover:bg-gray-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-white dark:text-gray-950 dark:hover:bg-gray-200"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
      </button>
    </div>
  );
}

function Panel({ children, onClose, hidden }: { children: React.ReactNode; onClose: () => void; hidden?: boolean }) {
  return (
    <section
      role="dialog"
      aria-label="Tanya AI"
      hidden={hidden}
      className="flex h-[min(36rem,calc(100dvh-10rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl bg-canvas shadow-2xl ring-1 ring-gray-950/10 dark:bg-pub-dark dark:ring-white/10"
    >
      <header className="flex items-center justify-between border-b border-gray-950/5 px-4 py-3 dark:border-white/10">
        <div>
          <p className="text-sm font-semibold text-gray-950 dark:text-white">Tanya AI</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">Tentang projek & pengalaman Hafiz</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="rounded-full p-1.5 text-gray-500 hover:bg-gray-950/5 dark:text-gray-400 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      {children}
    </section>
  );
}
