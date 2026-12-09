import { API_BASE_URL } from "./config";
import { ApiClient } from "./api-client";
import { REASONING_LABEL, type AiModel, type Reasoning } from "./ai-settings";

// The owner's admin AI chat (backend /owner/ai-chat/*, hono-workers docs/plans/ai/owner-tools.md). Chats are saved on
// the server and the tools run there too (the same ones as the Telegram owner chat): this page sends only a new message,
// "resume", or Apply / Reject on a waiting write. A new tool = backend only.

export type ToolKind = "read" | "write";
export type CallStatus = "pending" | "done" | "applied" | "rejected" | "failed" | "expired";

export interface ChatToolCall {
  id: string;
  name: string;
  /** JSON text from the model - each runner checks it before use. */
  arguments: string;
  kind: ToolKind;
  status: CallStatus;
  result: string | null;
  target: string | null;
  /** A waiting write's card (what Apply would change), from the server. */
  card?: string | null;
}

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** Replies only: the model that answered and what it cost. */
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  toolCalls: ChatToolCall[];
}

/** What a chat runs on. reasoning null = the model's own default. */
export interface ChatChoice {
  provider: string;
  model: string;
  reasoning: Reasoning | null;
}

export interface ChatSession extends ChatChoice {
  id: string;
  title: string;
  subject: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatModuleClient {
  /** Backend module id ("portfolio.crime_drunk_drivers"). */
  id: string;
  /** URL part: /admin/ai/chat/<slug>. */
  slug: string;
  label: string;
  /** Where "back to the module" goes. */
  home: string;
  /** Examples on an empty chat. */
  examples: string[];
}

export interface ChatProviderOption {
  id: string;
  label: string;
  configured: boolean;
  /** Whose key pays: "platform" today; "own" once bring-your-own-key lands. */
  keySource: "platform" | "own";
  /** null = the list could not be fetched. */
  models: AiModel[] | null;
}

export interface ChatOptions {
  providers: ChatProviderOption[];
  reasoning: Reasoning[];
  /** What a new chat starts on (the admin_chat setting in /admin/ai). */
  default: ChatChoice;
}

const BASE = "owner/ai-chat";

class AiChatService extends ApiClient {
  constructor() {
    super(API_BASE_URL);
  }

  async sessions(moduleId: string): Promise<ChatSession[]> {
    return (await this.get<ChatSession[]>(`${BASE}/sessions?module=${encodeURIComponent(moduleId)}`)) ?? [];
  }

  async options(): Promise<ChatOptions> {
    return (await this.get<ChatOptions>(`${BASE}/options`))!;
  }

  async create(moduleId: string, choice: ChatChoice, subject?: string | null): Promise<ChatSession> {
    return (await this.post<ChatSession>(`${BASE}/sessions`, { module: moduleId, subject: subject ?? null, ...choice }))!;
  }

  getSession(id: string): Promise<(ChatSession & { module: string; messages: ChatMessage[] }) | null> {
    return this.get(`${BASE}/sessions/${id}`);
  }

  /** Rename and / or switch provider, model or reasoning - the next reply uses it. Throws ApiError (unknown_model ...). */
  async update(id: string, set: Partial<ChatChoice> & { title?: string }): Promise<ChatSession> {
    return (await this.patch<ChatSession>(`${BASE}/sessions/${id}`, set))!;
  }

  async remove(id: string): Promise<void> {
    await this.delete(`${BASE}/sessions/${id}`);
  }

  /** The server runs the turn (reads, model, more reads ...) and answers the whole chat. Throws ApiError with
   * `data.code`: ai_busy / ai_failed (resume), ai_turn_over, ai_unavailable, waiting_for_owner ... */
  async turn(id: string, body: { message: string } | { resume: true }): Promise<ChatMessage[]> {
    return (await this.post<{ messages: ChatMessage[] }>(`${BASE}/sessions/${id}/turn`, body))!.messages;
  }

  /** Apply or Reject one waiting write; the server saves it and lets the model go on. call_closed = already answered. */
  async decide(id: string, callId: string, decision: "apply" | "reject"): Promise<ChatMessage[]> {
    return (await this.post<{ messages: ChatMessage[] }>(`${BASE}/sessions/${id}/calls/${encodeURIComponent(callId)}`, { decision }))!.messages;
  }
}

export const aiChatService = new AiChatService();

/** "update_case" + {"id":12} -> "update case #12" - the thread's line for a call. */
export const callLabel = (name: string, argsJson: string) => {
  let id: unknown;
  try {
    id = (JSON.parse(argsJson) as { id?: unknown })?.id;
  } catch {
    /* no id */
  }
  return `${name.replace(/_/g, " ")}${typeof id === "number" ? ` #${id}` : ""}`;
};

/** "deepseek/deepseek-v4.1-flash" -> "deepseek-v4.1-flash". */
export const shortModel = (id: string) => id.split("/").pop() ?? id;
/** 12345 -> "12.3k". */
export const formatTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
export const levelText = (r: Reasoning | null) => (r ? REASONING_LABEL[r] : "model default");
