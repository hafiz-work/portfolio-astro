import React from "react";
import { Check, LoaderCircle, PencilLine, X } from "lucide-react";
import type { ChatToolCall } from "../../../lib/ai-chat";

const STATUS: Record<string, { text: string; className: string }> = {
  pending: { text: "Waiting for you", className: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  applied: { text: "Applied", className: "admin-pill-ok" },
  rejected: { text: "Rejected", className: "admin-pill-muted" },
  expired: { text: "Not applied", className: "admin-pill-muted" },
  failed: { text: "Failed", className: "bg-red-500/10 text-red-700 dark:text-red-300" },
};

/** One tool call under a reply (run by the server): a status chip for a read, a card with Apply / Reject for a write. */
export function ToolCallCard(p: {
  call: ChatToolCall;
  label: string;
  /** The owner's answer is being sent. */
  deciding: boolean;
  onApply: () => void;
  onReject: () => void;
}) {
  const { call, label } = p;
  if (call.kind === "read") {
    const failed = call.status === "failed" || call.status === "expired";
    return (
      <span
        title={failed && call.result ? call.result : undefined}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 ${failed ? "text-red-700 ring-red-500/20 dark:text-red-300" : "text-gray-600 ring-gray-950/10 dark:text-gray-300 dark:ring-white/10"}`}
      >
        {call.status === "pending" ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" /> : failed ? <X className="h-3.5 w-3.5 shrink-0" /> : <Check className="h-3.5 w-3.5 shrink-0 text-sky-600" />}
        <span className="truncate">{label}{failed && call.result ? ` - ${call.result}` : ""}</span>
      </span>
    );
  }
  const open = call.status === "pending";
  const status = STATUS[call.status] ?? STATUS.failed;
  // Waiting: the server's card (what Apply changes). Answered: the save's result.
  const body = open ? call.card : call.result;
  return (
    <div className={`max-w-2xl overflow-hidden rounded-xl ring-1 ${open ? "ring-amber-500/40" : "ring-gray-950/10 dark:ring-white/10"}`}>
      <div className="flex items-center gap-2 border-b border-gray-950/5 bg-gray-950/2 px-4 py-2.5 dark:border-white/10 dark:bg-white/3">
        <PencilLine className="h-4 w-4 shrink-0 text-gray-500" />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-950 dark:text-white">{label}</p>
        <span className={`admin-pill shrink-0 ${status.className}`}>{status.text}</span>
      </div>
      <div className="space-y-3 px-4 py-3">
        {body && (
          <div className={`text-sm whitespace-pre-wrap wrap-anywhere ${call.status === "failed" ? "text-red-600 dark:text-red-400" : "text-gray-700 dark:text-gray-300"}`}>
            {body}
          </div>
        )}
        {open && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={p.onReject} disabled={p.deciding} className="admin-btn admin-btn-secondary">
              Reject
            </button>
            <button type="button" onClick={p.onApply} disabled={p.deciding} className="admin-btn admin-btn-primary">
              {p.deciding ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Apply
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
