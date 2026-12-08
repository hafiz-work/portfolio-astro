import { API_BASE_URL } from "./config";
import { ApiClient, ApiError } from "./api-client";

// Tanya AI bubble - visitors ask the AI about the portfolio (docs/features/tanya.md; backend hono-workers
// API_CONTRACT.md /ask). The browser keeps the chat and sends the last few turns each time. The bubble's probe lives
// in ChatBubble.tsx on purpose: this module pulls in ApiClient, which must not load before the first open.

export interface AskTurn {
  role: "user" | "assistant";
  content: string;
}

export const ASK_MAX_CHARS = 1000;
/** Turns sent per request (the backend caps it too). */
export const ASK_MAX_TURNS = 12;

export type AskCode =
  | "not_found"
  | "ask_rate"
  | "invalid_body"
  | "captcha_failed"
  | "account_banned"
  | "ask_limit"
  | "ask_closed"
  | "ai_unavailable"
  | "ask_failed";

const CODES = new Set<string>([
  "not_found", "ask_rate", "invalid_body", "captcha_failed", "account_banned", "ask_limit", "ask_closed",
  "ai_unavailable", "ask_failed",
]);

/** A refused / failed ask. `code` null = no API answer (network) or an unknown code. Times come from the body: Retry-After isn't exposed over CORS. */
export class AskError extends Error {
  constructor(
    message: string,
    readonly code: AskCode | null,
    readonly retryAfter: number | null,
    readonly resetAt: string | null,
  ) {
    super(message);
    this.name = "AskError";
  }
}

const toAskError = (e: unknown): AskError => {
  const body = e instanceof ApiError ? e.data : null;
  const code = typeof body?.code === "string" && CODES.has(body.code) ? (body.code as AskCode) : null;
  const retry = Number(body?.retryAfter);
  const resetAt = typeof body?.resetAt === "string" && !Number.isNaN(Date.parse(body.resetAt)) ? body.resetAt : null;
  return new AskError(e instanceof Error ? e.message : String(e), code, retry > 0 ? retry : null, resetAt);
};

export interface AskReply {
  reply: string;
  /** Questions left today; null for the owner. */
  remaining: number | null;
  resetAt: string | null;
}

class TanyaService extends ApiClient {
  constructor() {
    super(API_BASE_URL);
  }

  /** Throws AskError. */
  async ask(messages: AskTurn[], captchaToken: string): Promise<AskReply> {
    try {
      const res = await this.post<AskReply>("ask", { messages: messages.slice(-ASK_MAX_TURNS), captchaToken });
      return {
        reply: res?.reply ?? "",
        remaining: typeof res?.remaining === "number" ? res.remaining : null,
        resetAt: res?.resetAt ?? null,
      };
    } catch (e) {
      throw toAskError(e);
    }
  }
}

export const tanyaService = new TanyaService();

// ---- owner views (GET /owner/ask/*, owner role only) ----

export interface AskUsageDay {
  day: string;
  questions: number;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  refusedLimit: number;
  refusedClosed: number;
  refusedCaptcha: number;
}

export interface AskUsage {
  today: string;
  resetAt: string;
  peopleToday: number;
  limits: { visitor: number; user: number; ip: number; tokensPerDay: number; alertAt: number };
  /** Last 30 Malaysian days, newest first; days with no row are missing. */
  days: AskUsageDay[];
}

export interface AskQuestions {
  since: string;
  total: number;
  top: { question: string; count: number; lastAskedAt: string | null }[];
  words: { word: string; count: number }[];
  recent: {
    id: number;
    question: string;
    turn: number;
    cached: boolean;
    signedIn: boolean;
    ipAddress: string | null;
    country: string | null;
    userAgent: string | null;
    createdAt: string | null;
  }[];
}

export const ASK_QUESTION_DAYS = [7, 30, 90, 180] as const;

class TanyaOwnerService extends ApiClient {
  constructor() {
    super(API_BASE_URL);
  }

  async usage(): Promise<AskUsage> {
    return (await this.get<AskUsage>("owner/ask/usage"))!;
  }

  async questions(days: number): Promise<AskQuestions> {
    return (await this.get<AskQuestions>(`owner/ask/questions?days=${days}`))!;
  }
}

export const tanyaOwnerService = new TanyaOwnerService();
