import React, { useEffect, useState } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { DataTable } from "../../ui/DataTable";
import { Select } from "../../ui/Select";
import { CellPrimary, CellSecondary, CellText } from "../../ui/admin/primitives";
import { ApiError } from "../../../lib/api-client";
import { adminTime, showToast } from "../../../lib/admin-ui";
import { formatMyt, formatIsoMs } from "../../../lib/date-my";
import {
  ASK_QUESTION_DAYS, tanyaOwnerService, type AskQuestions, type AskUsage, type AskUsageDay,
} from "../../../lib/tanya";

// Tanya AI usage on /admin/showcase-modules (docs/features/tanya.md): today, 30 days, and what visitors ask.
// Owner only - the API's /owner/ask/* gate is the real wall.

const num = (n: number) => n.toLocaleString("en");
const errText = (e: unknown) =>
  e instanceof ApiError && e.status === 403 ? "Only the owner can see Tanya AI usage." : e instanceof Error ? e.message : "Something went wrong";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="admin-subcard">
      <p className="admin-help">{label}</p>
      <p className="text-2xl font-semibold text-gray-950 tabular-nums dark:text-white">{value}</p>
      {hint && <p className="admin-help">{hint}</p>}
    </div>
  );
}

/** Tokens used today against the daily budget - one bar, the numbers printed beside it. */
function BudgetMeter({ used, budget, alertAt }: { used: number; budget: number; alertAt: number }) {
  const share = budget > 0 ? Math.min(1, used / budget) : 0;
  const warn = share >= alertAt;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="admin-label">Token budget today</span>
        <span className="text-gray-700 tabular-nums dark:text-gray-300">
          {num(used)} / {num(budget)} ({Math.round(share * 100)}%)
          {warn && <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">⚠ past {Math.round(alertAt * 100)}%</span>}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Token budget used today"
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={used}
        className="h-2 overflow-hidden rounded-full bg-gray-950/5 dark:bg-white/10"
      >
        <div
          className={`h-full rounded-full ${warn ? "bg-amber-500" : "bg-sky-500"}`}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}

const dayColumns: ColumnDef<AskUsageDay>[] = [
  {
    accessorKey: "day",
    header: "Day (MYT)",
    cell: ({ row }) => <CellPrimary>{formatIsoMs(row.original.day, { weekday: "short", day: "numeric", month: "short" })}</CellPrimary>,
  },
  { accessorKey: "questions", header: "Questions", cell: ({ row }) => <CellText>{num(row.original.questions)}</CellText> },
  {
    accessorKey: "tokens",
    header: "Tokens",
    cell: ({ row }) => (
      <div>
        <CellText>{num(row.original.tokens)}</CellText>
        <CellSecondary>{num(row.original.inputTokens)} in · {num(row.original.outputTokens)} out</CellSecondary>
      </div>
    ),
  },
  {
    id: "refused",
    header: "Refused",
    accessorFn: (d) => d.refusedLimit + d.refusedClosed + d.refusedCaptcha,
    cell: ({ row }) => {
      const d = row.original;
      return <CellText>{d.refusedLimit} limit · {d.refusedClosed} closed · {d.refusedCaptcha} captcha</CellText>;
    },
  },
];

type Recent = AskQuestions["recent"][number];
const recentColumns: ColumnDef<Recent>[] = [
  {
    accessorKey: "question",
    header: "Question",
    cell: ({ row }) => (
      <div className="min-w-0">
        <CellPrimary>{row.original.question}</CellPrimary>
        <CellSecondary>
          Turn {row.original.turn}
          {row.original.cached && " · preset cache"}
          {row.original.signedIn && " · signed in"}
        </CellSecondary>
      </div>
    ),
  },
  {
    accessorKey: "ipAddress",
    header: "Visitor",
    cell: ({ row }) => (
      <div className="min-w-0">
        <CellText>{row.original.ipAddress ?? "-"}{row.original.country ? ` · ${row.original.country}` : ""}</CellText>
        <CellSecondary>
          <span className="line-clamp-1" title={row.original.userAgent ?? ""}>{row.original.userAgent ?? "-"}</span>
        </CellSecondary>
      </div>
    ),
  },
  {
    accessorKey: "createdAt",
    header: "Asked",
    cell: ({ row }) => <CellText>{row.original.createdAt ? adminTime(row.original.createdAt) : "-"}</CellText>,
  },
];

export function TanyaUsage() {
  const [usage, setUsage] = useState<AskUsage | null>(null);
  const [questions, setQuestions] = useState<AskQuestions | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    tanyaOwnerService.usage().then(setUsage, (e) => {
      setError(errText(e));
      showToast({ type: "error", title: "Couldn't load Tanya AI usage", message: errText(e) });
    });
  }, []);

  useEffect(() => {
    setLoading(true);
    tanyaOwnerService
      .questions(days)
      .then(setQuestions, (e) => showToast({ type: "error", title: "Couldn't load the questions", message: errText(e) }))
      .finally(() => setLoading(false));
  }, [days]);

  if (error) return <div className="admin-card"><p className="admin-error">{error}</p></div>;

  const today = usage?.days.find((d) => d.day === usage.today);
  const maxWord = Math.max(1, ...(questions?.words.map((w) => w.count) ?? [1]));

  return (
    <div className="space-y-6">
      <section className="admin-card space-y-4" aria-labelledby="tanya-today">
        <div>
          <h3 className="admin-card-title" id="tanya-today">Tanya AI · today</h3>
          <p className="admin-help">
            Resets {usage ? formatMyt(usage.resetAt) : "-"} (Malaysian midnight). Counts only - never who asked.
          </p>
        </div>
        {!usage ? (
          <p className="admin-help">Loading...</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="Questions answered" value={num(today?.questions ?? 0)} />
              <Stat label="People" value={num(usage.peopleToday)} hint="Visitor ids + signed-in accounts" />
              <Stat
                label="Refused"
                value={num((today?.refusedLimit ?? 0) + (today?.refusedClosed ?? 0) + (today?.refusedCaptcha ?? 0))}
                hint={`${today?.refusedLimit ?? 0} limit · ${today?.refusedClosed ?? 0} closed · ${today?.refusedCaptcha ?? 0} captcha`}
              />
            </div>
            <BudgetMeter used={today?.tokens ?? 0} budget={usage.limits.tokensPerDay} alertAt={usage.limits.alertAt} />
            <p className="admin-help">
              Daily limits: {usage.limits.visitor} per visitor · {usage.limits.user} per signed-in account ·{" "}
              {usage.limits.ip} per IP · owner unlimited. Burst: 5 a minute.
            </p>
          </>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="tanya-days">
        <h3 className="admin-card-title" id="tanya-days">Last 30 days</h3>
        <DataTable
          columns={dayColumns}
          data={usage?.days ?? []}
          isLoading={!usage}
          emptyTitle="No questions yet"
          emptyDescription="Days appear once someone asks Tanya AI."
        />
      </section>

      <section className="admin-card space-y-4" aria-labelledby="tanya-questions">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="admin-card-title" id="tanya-questions">What visitors ask</h3>
            <p className="admin-help">
              {questions ? `${num(questions.total)} questions since ${adminTime(questions.since)}` : "Loading..."} · masked, kept 180 days.
            </p>
          </div>
          <Select
            className="w-36"
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
            options={ASK_QUESTION_DAYS.map((d) => ({ value: String(d), label: `Last ${d} days` }))}
            ariaLabel="Question window"
          />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <h4 className="admin-label">Most asked</h4>
            {questions?.top.length ? (
              <ol className="space-y-1.5 text-sm">
                {questions.top.map((t) => (
                  <li key={t.question} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-gray-800 dark:text-gray-200">{t.question}</span>
                    <span className="shrink-0 text-gray-500 tabular-nums">×{t.count}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="admin-help">{loading ? "Loading..." : "No questions in this window."}</p>
            )}
          </div>
          <div className="space-y-2">
            <h4 className="admin-label">Most used words</h4>
            {questions?.words.length ? (
              <ul className="space-y-1 text-sm">
                {questions.words.slice(0, 15).map((w) => (
                  <li key={w.word} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2">
                    <span className="truncate text-gray-800 dark:text-gray-200">{w.word}</span>
                    <span className="h-1.5 rounded-full bg-gray-950/5 dark:bg-white/10">
                      <span className="block h-full rounded-full bg-sky-500" style={{ width: `${(w.count / maxWord) * 100}%` }} />
                    </span>
                    <span className="text-right text-gray-500 tabular-nums">{w.count}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="admin-help">{loading ? "Loading..." : "No words yet."}</p>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="tanya-recent">
        <div>
          <h3 className="admin-card-title" id="tanya-recent">Newest 50 questions</h3>
          <p className="admin-help">With IP, country and browser, like resume downloads. Never the replies.</p>
        </div>
        <DataTable
          columns={recentColumns}
          data={questions?.recent ?? []}
          isLoading={loading && !questions}
          emptyTitle="No questions yet"
          emptyDescription="Answered questions appear here."
        />
      </section>
    </div>
  );
}
