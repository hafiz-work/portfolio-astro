import React, { useEffect, useState } from "react";
import { FlaskConical, RefreshCw, RotateCcw, Save } from "lucide-react";
import { Select } from "../../ui/Select";
import {
  REASONING,
  REASONING_LABEL,
  aiSettingsError,
  aiSettingsService,
  type AiModel,
  type AiModelList,
  type AiRoute,
  type AiTestResult,
  type Feature,
  type Reasoning,
} from "../../../lib/ai-settings";
import { authService, can } from "../../../lib/auth";
import { adminTime, confirmDialog, showToast } from "../../../lib/admin-ui";
import { FeaturesCard } from "../FeatureSwitches";

// /admin/ai: model + reasoning effort per backend AI use case. Owner only - same gate as
// App Access (roles.assign is never grantable). The backend's /owner/ai gate is the real wall.

const when = adminTime;
const ctx = (n: number | null) => (n === null ? "" : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}K`);
const endpointLabel = (endpoint: string) => endpoint.replace(/^\//, "");
const endpointsOf = (m: AiModel): string[] => (Array.isArray(m.supportedEndpoints) ? m.supportedEndpoints : []);
const endpointsHint = (m: AiModel) => {
  const endpoints = endpointsOf(m);
  return endpoints.length ? endpoints.map(endpointLabel).join(" + ") : "no endpoint info";
};
const USE_CASE_META: Record<string, { app: string; label: string; description: string }> = {
  default: {
    app: "Portfolio",
    label: "Default assistant",
    description: "General assistant for the portfolio and shared platform.",
  },
  content: {
    app: "Portfolio",
    label: "Admin writing",
    description: "Writing help for admin form fields (projects and blog).",
  },
  nubi_chat: {
    app: "Nubi Sport",
    label: "NUNI · Pembantu AI",
    description: "Member-facing running, training and sport-health chat. Uses the Nubi tool set.",
  },
  crime_extract: {
    app: "Portfolio",
    label: "Drunk-driver draft",
    description: "Reads the source links of a drunk-driver record and drafts its fields with quotes (verified by the API).",
  },
  race_extract: {
    app: "Portfolio",
    label: "Nubi race draft",
    description: "Reads a race organiser's page and drafts the Nubi race (quotes verified by the API, Clef checks for duplicates).",
  },
  public_chat: {
    app: "Portfolio",
    label: "Tanya AI",
    description: "Public portfolio chat bubble on hafizbahtiar.com; anonymous visitors, layered limits.",
  },
  admin_chat: {
    app: "Portfolio",
    label: "Admin AI chat",
    description: "The owner's chat (/admin/ai/chat/... and the Telegram owner chat): finds, creates and updates records with server-run tools; every change waits for Apply.",
  },
};
const DEFAULT = "default"; // Select value for "no reasoning_effort sent"
const fail = (title: string, e: unknown) => showToast({ type: "error", title, message: aiSettingsError(e) });

export function AiSettingsManager() {
  const [allowed, setAllowed] = useState(false);
  const [list, setList] = useState<AiModelList | null>(null);
  const [routes, setRoutes] = useState<AiRoute[]>([]);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<"models" | "features">("models");

  const loadModels = async (refresh = false) => {
    setRefreshing(true);
    try {
      setList(await aiSettingsService.models(refresh));
    } catch (e) {
      fail("Model list failed", e);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void (async () => {
      if (!can(await authService.me(), "roles.assign")) {
        window.location.replace("/admin");
        return;
      }
      setAllowed(true);
      try {
        setRoutes(await aiSettingsService.routes());
        // Showcase switches live on /admin/showcase-modules.
        setFeatures((await aiSettingsService.features()).filter((f) => f.group !== "showcase"));
      } catch (e) {
        setLoadError(aiSettingsError(e));
      }
      await loadModels();
    })();
  }, []);

  if (!allowed) return <p className="admin-help">Checking access…</p>;
  if (loadError) return <p className="admin-error">Couldn't load AI settings: {loadError}</p>;

  const usable = list?.models.filter((m) => m.usable).length ?? 0;
  const messagesOnly = list?.models.filter((m) => endpointsOf(m).includes("/messages")).length ?? 0;
  return (
    <div className="space-y-6">
      {/* Same tab style as the project editor. Showcase switches have their own page (/admin/showcase-modules). */}
      <div className="border-b border-gray-950/5 dark:border-white/10">
        <div className="flex -mb-px overflow-x-auto">
          {([["models", "Models"], ["features", "Features"]] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
              className={`inline-flex shrink-0 items-center px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${tab === id ? "border-sky-500 text-gray-950 dark:text-white" : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === "features" && (features.length > 0
        ? <FeaturesCard features={features} onSaved={(n) => setFeatures((prev) => prev.map((f) => (f.code === n.code ? n : f)))} />
        : <p className="admin-help">No AI switches.</p>)}
      {tab === "models" && <>
        <div className="admin-card flex flex-wrap items-center justify-between gap-3">
          <p className="admin-help">
            {list
              ? `${list.models.length} models from Command Code · ${usable} chat-ready · ${messagesOnly} /messages-only · fetched ${when(list.fetchedAt)}`
              : "Loading the Command Code model list…"}
          </p>
          <button type="button" className="admin-btn admin-btn-secondary" onClick={() => void loadModels(true)} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh list
          </button>
          {list?.stale && (
            <p className="admin-error w-full">Command Code didn't answer - this is the last list the backend fetched.</p>
          )}
        </div>
        {routes.map((r) => (
          <RouteCard key={r.useCase} route={r} list={list} onSaved={(n) => setRoutes((prev) => prev.map((x) => (x.useCase === n.useCase ? n : x)))} />
        ))}
      </>}
    </div>
  );
}

function RouteCard({ route, list, onSaved }: { route: AiRoute; list: AiModelList | null; onSaved: (r: AiRoute) => void }) {
  const [model, setModel] = useState(route.model);
  const [reasoning, setReasoning] = useState<Reasoning | null>(route.reasoning);
  const [busy, setBusy] = useState<"" | "save" | "reset" | "test">("");
  const [test, setTest] = useState<AiTestResult | null>(null);

  useEffect(() => {
    setModel(route.model);
    setReasoning(route.reasoning);
  }, [route]);
  useEffect(() => setTest(null), [model, reasoning]); // a result belongs to the choice it tested

  const dirty = model !== route.model || reasoning !== route.reasoning;
  const known = list?.models.find((m) => m.id === model);
  // Usable first; /messages-only (Claude) listed greyed out so it's clear why they're missing.
  const modelOptions = [...(list?.models ?? [])]
    .sort((a, b) => Number(b.usable) - Number(a.usable))
    .map((m) => ({
      value: m.id,
      label: m.id === route.defaultModel ? `${m.name} (default)` : m.name,
      hint: [m.id, ctx(m.contextLength), endpointsHint(m)].filter(Boolean).join(" · "),
      disabled: !m.usable,
    }));

  const run = async (kind: "save" | "reset" | "test", fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy("");
    }
  };
  const save = () =>
    run("save", async () => {
      try {
        const next = await aiSettingsService.save(route.useCase, { model, reasoning });
        if (next) onSaved(next);
        showToast({ type: "success", title: `"${route.useCase}" now uses ${model}` });
      } catch (e) {
        fail("Save failed", e);
      }
    });
  const reset = async () => {
    const ok = await confirmDialog({
      title: "Reset to default",
      message: `Go back to ${route.defaultModel} with the model's default reasoning?`,
      confirmText: "Reset",
    });
    if (!ok) return;
    await run("reset", async () => {
      try {
        const next = await aiSettingsService.reset(route.useCase);
        if (next) onSaved(next);
        showToast({ type: "success", title: "Back to the default model" });
      } catch (e) {
        fail("Reset failed", e);
      }
    });
  };
  const runTest = () =>
    run("test", async () => {
      try {
        setTest(await aiSettingsService.test(route.useCase, { model, reasoning }));
      } catch (e) {
        fail("Test failed", e);
      }
    });

  const meta = USE_CASE_META[route.useCase] ?? {
    app: "App",
    label: route.useCase,
    description: "Backend AI use case.",
  };
  return (
    <section className="admin-card space-y-4" aria-labelledby={`ai-${route.useCase}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="admin-card-title" id={`ai-${route.useCase}`}>
            {meta.app} · {meta.label}
          </h3>
          <p className="admin-help">
            <span className="font-mono">{route.useCase}</span> · {meta.description}
          </p>
          <p className="admin-help">
            Now: <span className="font-mono">{route.model}</span> · reasoning {route.reasoning ? REASONING_LABEL[route.reasoning] : "model default"}
            {route.overridden && route.updatedAt
              ? ` · set ${when(route.updatedAt)}${route.updatedBy?.displayName ? ` by ${route.updatedBy.displayName}` : ""}`
              : " · code default"}
          </p>
        </div>
        <span className={`admin-pill ${route.configured ? "admin-pill-ok" : "admin-pill-muted"}`}>
          {route.provider} · {route.configured ? "key set" : "no API key"}
        </span>
      </div>
      {!route.configured && (
        <p className="admin-error">COMMANDCODE_API_KEY isn't set on the backend - AI is off and Test won't run. Saving still works.</p>
      )}

      <div className="space-y-2">
        <Select
          className="max-w-xl"
          label="Model"
          searchable
          searchPlaceholder="Search by name, id or endpoint…"
          value={model}
          onChange={(v) => setModel(String(v))}
          options={known ? modelOptions : [{ value: model, label: model, hint: "not in the list" }, ...modelOptions]}
          placeholder={list ? "Pick a model" : "Loading models…"}
        />
        {known && (
          <div className="admin-subcard text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{known.name}</span>
              <span className="admin-help font-mono">{known.id}</span>
              {known.id === route.defaultModel && <span className="admin-pill admin-pill-ok">Default</span>}
            </div>
            <dl className="mt-2 grid gap-1.5 sm:grid-cols-2">
              <div className="flex gap-2">
                <dt className="admin-help">Context</dt>
                <dd className="font-medium">{ctx(known.contextLength) || "not advertised"}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="admin-help">Endpoints</dt>
                <dd className="font-mono text-xs">{endpointsOf(known).join(" · ") || "not advertised"}</dd>
              </div>
            </dl>
            {!known.usable && (
              <p className="admin-error mt-2">
                Not usable by this backend: it doesn't advertise /chat/completions. This backend only speaks that endpoint.
              </p>
            )}
          </div>
        )}
        {list && !known && (
          <p className="admin-error">
            <span className="font-mono">{model}</span> isn't in Command Code's list any more - pick another model.
          </p>
        )}
      </div>

      <Select
        className="w-56"
        label="Reasoning effort"
        value={reasoning ?? DEFAULT}
        onChange={(v) => setReasoning(v === DEFAULT ? null : (v as Reasoning))}
        options={[{ value: DEFAULT, label: "Model default" }, ...REASONING.map((r) => ({ value: r, label: REASONING_LABEL[r] }))]}
      />
      <p className="admin-help">
        Sent as <span className="font-mono">reasoning_effort</span>. The live model list gives context and endpoint
        support, but not per-model reasoning levels or prices - Test before saving.{" "}
        <a className="admin-link" href="https://commandcode.ai/docs/resources/pricing-limits" target="_blank" rel="noreferrer">
          Command Code pricing &amp; limits
        </a>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="admin-btn admin-btn-secondary" onClick={() => void runTest()} disabled={!!busy || !route.configured || !known?.usable}>
          <FlaskConical className="h-4 w-4" /> {busy === "test" ? "Testing…" : "Test"}
        </button>
        <button type="button" className="admin-btn admin-btn-primary" onClick={() => void save()} disabled={!!busy || !dirty || !known?.usable}>
          <Save className="h-4 w-4" /> {busy === "save" ? "Saving…" : "Save"}
        </button>
        {route.overridden && (
          <button type="button" className="admin-btn admin-btn-secondary" onClick={() => void reset()} disabled={!!busy}>
            <RotateCcw className="h-4 w-4" /> Reset to default
          </button>
        )}
        {dirty && <span className="admin-help">Unsaved changes</span>}
      </div>

      {test && (
        <div role="status" className="admin-subcard text-sm">
          {test.ok ? (
            <p>
              <span className="admin-ok">Works.</span> Replied "{test.text}" in {(test.ms / 1000).toFixed(1)} s
              · <span className="font-mono">{test.model}</span>
              {test.usage && ` · ${test.usage.inputTokens} in / ${test.usage.outputTokens} out tokens`}
            </p>
          ) : (
            <p className="admin-error">
              Failed{test.status ? ` (HTTP ${test.status})` : ""}: {test.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
