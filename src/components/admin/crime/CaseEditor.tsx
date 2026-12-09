import React, { useEffect, useMemo, useState } from "react";
import { Globe, LoaderCircle, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { AdminBadge } from "../../ui/admin/primitives";
import { EvidencePhotos, type PhotoApi } from "./EvidencePhotos";
import { CATEGORIES, categoryUi, crimeCasesService, toBody, type FactField } from "../../../lib/crime-cases";
import { LOW_SUPPORT, applyDraft, draftPicks, newRef, type Pick } from "../../../lib/crime-case-draft";
import { addMonths, isSafeSourceUrl } from "../../../lib/crime";
import { ageOn, dobFromIc } from "../../../lib/mykad";
import { confirmDialog, formatErrorMessage, showToast } from "../../../lib/admin-ui";
import type {
  CaseAppeal, CaseBody, CaseCharge, CaseDraft, CasePerson, CaseSource, CrimeCase, Evidence, FactValue,
} from "../../../types/crime-cases";

// /admin/crime/cases/edit (?id= to edit, ?category= for a new one). One form for the whole case: people, every charge
// per accused with its appeals, lawyers, sources, photos; the AI draft fills it after the owner ticks what is right.
// Save sends the whole case (PUT replaces every child list - backend services/crime-cases.ts).

const TABS = [
  { id: "case", label: "Case" },
  { id: "sources", label: "Sources & AI" },
  { id: "people", label: "People" },
  { id: "charges", label: "Charges" },
  { id: "lawyers", label: "Lawyers" },
  { id: "photos", label: "Photos" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const CHARGE_STATUSES = [
  { value: "charged", label: "Charged" },
  { value: "on_trial", label: "On trial" },
  { value: "convicted", label: "Convicted" },
  { value: "acquitted", label: "Acquitted" },
  { value: "dnaa", label: "DNAA (discharged, not acquitted)" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "amended", label: "Amended (replaced by a newer charge)" },
];
const APPEAL_OUTCOMES = [
  { value: "pending", label: "Pending" },
  { value: "dismissed", label: "Dismissed (decision stands)" },
  { value: "partly_allowed", label: "Partly allowed (sentence changed)" },
  { value: "allowed", label: "Allowed (appellant won)" },
];
const VICTIM_OUTCOMES = [
  { value: "killed", label: "Killed" },
  { value: "seriously_injured", label: "Seriously injured" },
  { value: "injured", label: "Injured" },
  { value: "unhurt", label: "Unhurt" },
];
const SOURCE_KINDS = [
  { value: "news", label: "News" },
  { value: "court_record", label: "Court record" },
  { value: "judgment", label: "Judgment" },
  { value: "other", label: "Other" },
];
const STATUS_LABEL: Record<string, string> = {
  charged: "Charged", on_trial: "On trial", convicted: "Convicted", under_appeal: "Under appeal", closed: "Closed",
};
const DECIDED = new Set(["convicted", "acquitted", "dnaa"]);

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const today = () => new Date().toISOString().slice(0, 10);

const blankPerson = (role: CasePerson["role"]): CasePerson => ({
  ref: newRef(), role, fullName: null, description: null, nameDisclosed: true, icNumber: null, dateOfBirth: null,
  age: null, outcome: null, notes: null,
});
const blankCharge = (person: string, law: string): CaseCharge => ({
  ref: newRef(), person, law, section: null, description: null, court: null, caseNumber: null, chargedOn: null, plea: null,
  status: "charged", decidedOn: null, replacedBy: null, sentence: null, prisonMonths: null, fineRm: null,
  whippingStrokes: null, facts: {}, appeals: [],
});
const blankCase = (category: string): CaseBody => ({
  category, title: null, incidentDate: null, location: null, details: null, facts: {}, published: false,
  lastCheckedOn: null, people: [blankPerson("accused")], charges: [], lawyers: [], sources: [],
});
const personLabel = (p: CasePerson, i: number) => p.fullName || p.description || `${p.role === "accused" ? "Accused" : "Victim"} ${i + 1}`;
const chargeLabel = (c: CaseCharge) => `${c.section ? `s.${c.section} ` : ""}${c.law || "(no law)"}`;

// ---- small inputs (null = empty) ----
function Field({ label, help, wide, children }: { label: string; help?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <label className="admin-label block">
        {label}
        <div className="mt-1 font-normal">{children}</div>
      </label>
      {help && <p className="admin-help">{help}</p>}
    </div>
  );
}
const Txt = ({ value, onChange, placeholder, area }: { value: string | null; onChange: (v: string | null) => void; placeholder?: string; area?: boolean }) =>
  area ? (
    <textarea className="admin-input" rows={4} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value.trim() ? e.target.value : null)} />
  ) : (
    <input className="admin-input" value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value.trim() ? e.target.value : null)} />
  );
const Num = ({ value, onChange, step = 1, min, max }: { value: number | null; onChange: (v: number | null) => void; step?: number; min?: number; max?: number }) => (
  <input className="admin-input" type="number" step={step} min={min} max={max} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
);
const DateIn = ({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) => (
  <input className="admin-input" type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />
);
function Sel<T extends string>({ value, onChange, options, empty, disabled }: { value: T | null; onChange: (v: T | null) => void; options: { value: string; label: string }[]; empty?: string; disabled?: boolean }) {
  return (
    <select className="admin-input" disabled={disabled} value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as T | null)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
function FactInput({ field, value, onChange }: { field: FactField; value: FactValue | undefined; onChange: (v: FactValue) => void }) {
  if (field.type === "enum") return <Sel value={(value as string) ?? null} onChange={onChange} options={field.options} empty="-" />;
  if (field.type === "date") return <DateIn value={(value as string) ?? null} onChange={onChange} />;
  return <Num value={(value as number) ?? null} onChange={onChange} step={field.step} min={field.min} max={field.max} />;
}
const Support = ({ e }: { e: { support?: number | null } }) =>
  e.support === undefined ? null : e.support === null ? <AdminBadge variant="neutral">Clef -</AdminBadge> : (
    <AdminBadge variant={e.support < LOW_SUPPORT ? "warning" : "success"}>Clef {Math.round(e.support * 100)}%</AdminBadge>
  );
const Remove = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button type="button" className="admin-btn admin-btn-secondary px-2! py-1!" onClick={onClick} aria-label={label} title={label}>
    <Trash2 className="h-3.5 w-3.5" />
  </button>
);

// ---- the editor ----
export function CaseEditor() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const [id, setId] = useState<number | null>(() => Number(params.get("id")) || null);
  const [body, setBody] = useState<CaseBody>(() => blankCase(CATEGORIES[params.get("category") ?? ""] ? params.get("category")! : "drunk_driving"));
  const [saved, setSaved] = useState<CrimeCase | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("case");
  const cat = categoryUi(body.category);

  useEffect(() => {
    if (!id) return;
    crimeCasesService.getById(id)
      .then((c) => { if (c) { setSaved(c); setBody(toBody(c)); } else showToast({ type: "error", title: "Not found", message: `Case ${id} does not exist.` }); })
      .catch((e) => showToast({ type: "error", title: "Load failed", message: formatErrorMessage(e, "Could not load the case.", {}).message }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const edit = (fn: (d: CaseBody) => void) => {
    setBody((prev) => { const d = structuredClone(prev); fn(d); return d; });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = id ? await crimeCasesService.update(id, body) : await crimeCasesService.create(body);
      if (!r) throw new Error("Empty reply");
      setSaved(r);
      setBody(toBody(r));
      setId(r.id);
      setDirty(false);
      history.replaceState(null, "", `?id=${r.id}`);
      showToast({ type: "success", title: "Saved", message: r.published ? "Saved and published." : "Saved (not published)." });
    } catch (error) {
      showToast({ type: "error", title: "Save failed", message: formatErrorMessage(error, "Could not save the case.", {}).message });
    } finally {
      setSaving(false);
    }
  };

  const accused = body.people.filter((p) => p.role === "accused");
  const victims = body.people.filter((p) => p.role === "victim");
  const standing = (ref: string) => saved?.people.find((p) => p.ref === ref)?.standing ?? null;
  const counts: Partial<Record<Tab, number>> = {
    sources: body.sources.length, people: body.people.length, charges: body.charges.length, lawyers: body.lawyers.length,
  };

  const removePerson = async (p: CasePerson) => {
    const own = body.charges.filter((c) => c.person === p.ref).length;
    if (own && !(await confirmDialog({ title: "Remove accused", message: `Also removes their ${own} charge(s). Saved only when you save the case.`, confirmText: "Remove", variant: "danger" }))) return;
    edit((d) => {
      d.people = d.people.filter((x) => x.ref !== p.ref);
      const gone = new Set(d.charges.filter((c) => c.person === p.ref).map((c) => c.ref));
      d.charges = d.charges.filter((c) => c.person !== p.ref);
      d.charges.forEach((c) => { if (c.replacedBy && gone.has(c.replacedBy)) c.replacedBy = null; });
      d.lawyers.forEach((l) => { if (l.person === p.ref) l.person = null; });
    });
  };

  if (loading) return <div className="admin-card flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {saved && <AdminBadge variant="neutral">{STATUS_LABEL[saved.status] ?? saved.status}</AdminBadge>}
        {body.published ? <AdminBadge variant="success" dot>Published</AdminBadge> : <AdminBadge variant="warning" dot>Draft</AdminBadge>}
        {dirty && <span className="admin-help">Unsaved changes</span>}
        <button type="button" className="admin-btn admin-btn-primary ml-auto" disabled={saving} onClick={() => void save()}>
          {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {id ? "Save case" : "Create case"}
        </button>
      </div>

      <div className="border-b border-gray-950/5 dark:border-white/10">
        <div className="-mb-px flex overflow-x-auto" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className="inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-gray-400 transition-colors hover:text-gray-600 aria-selected:border-sky-500 aria-selected:text-gray-950 dark:hover:text-gray-300 dark:aria-selected:text-white">
              {t.label}
              {counts[t.id] ? <span className="rounded-full bg-gray-950/5 px-1.5 text-xs/5 text-gray-600 dark:bg-white/10 dark:text-gray-300">{counts[t.id]}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {tab === "case" && (
        <section className="admin-card space-y-4">
          <h3 className="admin-card-title">Case</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" help={id ? "Fixed once saved." : undefined}>
              <Sel disabled={!!id} value={body.category} onChange={(v) => edit((d) => { d.category = v ?? d.category; d.facts = {}; d.charges.forEach((c) => { c.facts = {}; }); })}
                options={Object.entries(CATEGORIES).map(([value, c]) => ({ value, label: c.label }))} />
            </Field>
            <Field label="Title" help="Private working title (optional).">
              <Txt value={body.title} onChange={(v) => edit((d) => { d.title = v; })} />
            </Field>
            <Field label="Incident date"><DateIn value={body.incidentDate} onChange={(v) => edit((d) => { d.incidentDate = v; })} /></Field>
            <Field label="Location"><Txt value={body.location} onChange={(v) => edit((d) => { d.location = v; })} /></Field>
            <Field label="Details" wide><Txt area value={body.details} onChange={(v) => edit((d) => { d.details = v; })} /></Field>
            {cat.caseFacts.map((f) => (
              <Field key={f.key} label={f.label} help={f.type === "number" ? f.unit : undefined}>
                <FactInput field={f} value={body.facts[f.key]} onChange={(v) => edit((d) => { d.facts[f.key] = v; })} />
              </Field>
            ))}
            <Field label="Last checked" help="When you last confirmed the case's standing (re-check every 90 days).">
              <div className="flex gap-2">
                <DateIn value={body.lastCheckedOn} onChange={(v) => edit((d) => { d.lastCheckedOn = v; })} />
                <button type="button" className="admin-btn admin-btn-secondary" onClick={() => edit((d) => { d.lastCheckedOn = today(); })}>Today</button>
              </div>
            </Field>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={body.published} onChange={(e) => edit((d) => { d.published = e.target.checked; })} />
            <span>
              Published
              <span className="admin-help block">
                Needs a non-court source and a named accused with a conviction (with its case number) no appeal quashed.
                {cat.publicPath && <> Only that person's name, an IC mask, the conviction date, the charge and the sources appear on <a className="admin-link" href={cat.publicPath} target="_blank" rel="noopener">{cat.publicPath}</a>.</>}
              </span>
            </span>
          </label>
        </section>
      )}

      {tab === "sources" && (
        <>
          <section className="admin-card space-y-4">
            <h3 className="admin-card-title">Sources</h3>
            {body.sources.map((s, i) => (
              <div key={i} className="admin-subcard grid gap-3 sm:grid-cols-[1fr_10rem_auto]">
                <input className="admin-input" value={s.url} placeholder="https://…" aria-label={`Source ${i + 1} link`}
                  onChange={(e) => edit((d) => { d.sources[i].url = e.target.value.trim(); })} />
                <Sel value={s.kind} onChange={(v) => edit((d) => { d.sources[i].kind = (v ?? "news") as CaseSource["kind"]; })} options={SOURCE_KINDS} />
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-sm"><input type="radio" name="primary-source" checked={s.primary}
                    onChange={() => edit((d) => { d.sources.forEach((x, j) => { x.primary = j === i; }); })} /> Main</label>
                  <Remove label={`Remove source ${i + 1}`} onClick={() => edit((d) => { d.sources.splice(i, 1); })} />
                </div>
                <input className="admin-input sm:col-span-2" value={s.title ?? ""} placeholder="Title (optional)"
                  onChange={(e) => edit((d) => { d.sources[i].title = e.target.value.trim() ? e.target.value : null; })} />
                <DateIn value={s.publishedOn} onChange={(v) => edit((d) => { d.sources[i].publishedOn = v; })} />
                {s.url && !isSafeSourceUrl(s.url) && <p className="admin-error sm:col-span-3">https links to a website only.</p>}
              </div>
            ))}
            <button type="button" className="admin-btn admin-btn-secondary" disabled={body.sources.length >= 10}
              onClick={() => edit((d) => { d.sources.push({ url: "", kind: "news", title: null, publishedOn: null, primary: d.sources.length === 0 }); })}>
              <Plus className="h-4 w-4" /> Add source
            </button>
            <p className="admin-help">Up to 10. None marked main = the first non-court one. Court records and judgments are never shown publicly.</p>
          </section>
          <DraftPanel body={body} onApply={(next) => { setBody(next); setDirty(true); }} />
        </>
      )}

      {tab === "people" && (
        <>
          <section className="admin-card space-y-4">
            <h3 className="admin-card-title">Accused</h3>
            {accused.map((p, i) => {
              const dob = p.dateOfBirth ?? (p.icNumber ? dobFromIc(p.icNumber) : null);
              const age = dob && body.incidentDate ? ageOn(dob, body.incidentDate) : null;
              const set = (fn: (x: CasePerson) => void) => edit((d) => { fn(d.people.find((x) => x.ref === p.ref)!); });
              return (
                <div key={p.ref} className="admin-subcard space-y-3">
                  <div className="flex items-center gap-2">
                    <strong className="text-sm">{personLabel(p, i)}</strong>
                    {standing(p.ref) && <AdminBadge variant="neutral">{STATUS_LABEL[standing(p.ref)!]}</AdminBadge>}
                    <span className="ml-auto" />
                    {accused.length > 1 && <Remove label={`Remove ${personLabel(p, i)}`} onClick={() => void removePerson(p)} />}
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={p.nameDisclosed} onChange={(e) => set((x) => { x.nameDisclosed = e.target.checked; })} />
                    Name disclosed (an undisclosed accused is never listed)
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={p.nameDisclosed ? "Full name" : "Working label"}><Txt value={p.fullName} onChange={(v) => set((x) => { x.fullName = v; })} /></Field>
                    <Field label="Description" help="How the reports describe them while unnamed."><Txt value={p.description} onChange={(v) => set((x) => { x.description = v; })} /></Field>
                    <Field label="IC number" help="Owner-only; the public sees a mask."><Txt value={p.icNumber} onChange={(v) => set((x) => { x.icNumber = v; })} /></Field>
                    <Field label="Date of birth" help={!p.dateOfBirth && dob ? `From the IC: ${dob}` : undefined}><DateIn value={p.dateOfBirth} onChange={(v) => set((x) => { x.dateOfBirth = v; })} /></Field>
                    <Field label="Age at incident" help={p.age === null && age !== null ? `Worked out: ${age}` : undefined}><Num value={p.age} min={0} max={130} onChange={(v) => set((x) => { x.age = v; })} /></Field>
                    <Field label="Notes"><Txt value={p.notes} onChange={(v) => set((x) => { x.notes = v; })} /></Field>
                  </div>
                </div>
              );
            })}
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => edit((d) => { d.people.push(blankPerson("accused")); })}>
              <Plus className="h-4 w-4" /> Add accused
            </button>
          </section>
          <section className="admin-card space-y-4">
            <h3 className="admin-card-title">Victims</h3>
            {victims.map((p, i) => {
              const set = (fn: (x: CasePerson) => void) => edit((d) => { fn(d.people.find((x) => x.ref === p.ref)!); });
              return (
                <div key={p.ref} className="admin-subcard grid gap-3 sm:grid-cols-3">
                  <Field label="Name"><Txt value={p.fullName} onChange={(v) => set((x) => { x.fullName = v; })} /></Field>
                  <Field label="Outcome"><Sel value={p.outcome} onChange={(v) => set((x) => { x.outcome = v; })} options={VICTIM_OUTCOMES} empty="-" /></Field>
                  <Field label="Age"><Num value={p.age} min={0} max={130} onChange={(v) => set((x) => { x.age = v; })} /></Field>
                  <Field label="IC number"><Txt value={p.icNumber} onChange={(v) => set((x) => { x.icNumber = v; })} /></Field>
                  <Field label="Date of birth"><DateIn value={p.dateOfBirth} onChange={(v) => set((x) => { x.dateOfBirth = v; })} /></Field>
                  <div className="flex items-end gap-2">
                    <div className="flex-1"><Field label="Notes"><Txt value={p.notes} onChange={(v) => set((x) => { x.notes = v; })} /></Field></div>
                    <Remove label={`Remove victim ${i + 1}`} onClick={() => edit((d) => { d.people = d.people.filter((x) => x.ref !== p.ref); })} />
                  </div>
                </div>
              );
            })}
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => edit((d) => { d.people.push(blankPerson("victim")); })}>
              <Plus className="h-4 w-4" /> Add victim
            </button>
            <p className="admin-help">Victims are never public.</p>
          </section>
        </>
      )}

      {tab === "charges" && accused.map((p, pi) => {
        const own = body.charges.filter((c) => c.person === p.ref);
        return (
          <section key={p.ref} className="admin-card space-y-4">
            <h3 className="admin-card-title">Charges - {personLabel(p, pi)}</h3>
            {own.map((c, ci) => {
              const set = (fn: (x: CaseCharge) => void) => edit((d) => { fn(d.charges.find((x) => x.ref === c.ref)!); });
              const quashed = saved?.charges.find((x) => x.ref === c.ref)?.quashed;
              const months = c.facts.licenceDisqualifiedMonths, from = c.facts.licenceDisqualifiedFrom;
              return (
                <div key={c.ref} className="admin-subcard space-y-3">
                  <div className="flex items-center gap-2">
                    <strong className="text-sm">{ci + 1}. {chargeLabel(c)}</strong>
                    {quashed && <AdminBadge variant="danger">Quashed on appeal</AdminBadge>}
                    <span className="ml-auto" />
                    <Remove label={`Remove charge ${ci + 1}`} onClick={() => edit((d) => {
                      d.charges = d.charges.filter((x) => x.ref !== c.ref);
                      d.charges.forEach((x) => { if (x.replacedBy === c.ref) x.replacedBy = null; });
                    })} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Law"><Txt value={c.law} onChange={(v) => set((x) => { x.law = v ?? ""; })} /></Field>
                    <Field label="Section"><Txt value={c.section} placeholder="45A(1)" onChange={(v) => set((x) => { x.section = v; })} /></Field>
                    <Field label="Case number"><Txt value={c.caseNumber} onChange={(v) => set((x) => { x.caseNumber = v; })} /></Field>
                    <Field label="Description" wide><Txt value={c.description} onChange={(v) => set((x) => { x.description = v; })} /></Field>
                    <Field label="Court"><Txt value={c.court} onChange={(v) => set((x) => { x.court = v; })} /></Field>
                    <Field label="Charged on"><DateIn value={c.chargedOn} onChange={(v) => set((x) => { x.chargedOn = v; })} /></Field>
                    <Field label="Plea"><Sel value={c.plea} onChange={(v) => set((x) => { x.plea = v; })} options={[{ value: "guilty", label: "Guilty" }, { value: "not_guilty", label: "Not guilty (claimed trial)" }]} empty="-" /></Field>
                    <Field label="Status">
                      <Sel value={c.status} onChange={(v) => set((x) => {
                        x.status = v ?? "charged";
                        if (x.status !== "amended") x.replacedBy = null;
                        if (x.status !== "convicted" && x.status !== "acquitted") x.appeals = [];
                      })} options={CHARGE_STATUSES} />
                    </Field>
                    <Field label="Decided on" help={DECIDED.has(c.status) && !c.decidedOn ? "Needed for this status." : undefined}>
                      <DateIn value={c.decidedOn} onChange={(v) => set((x) => { x.decidedOn = v; })} />
                    </Field>
                    {c.status === "amended" && (
                      <Field label="Replaced by">
                        <Sel value={c.replacedBy} onChange={(v) => set((x) => { x.replacedBy = v; })} empty="-"
                          options={own.filter((x) => x.ref !== c.ref).map((x) => ({ value: x.ref, label: chargeLabel(x) }))} />
                      </Field>
                    )}
                    <Field label="Sentence" wide><Txt value={c.sentence} onChange={(v) => set((x) => { x.sentence = v; })} /></Field>
                    <Field label="Prison (months)"><Num value={c.prisonMonths} min={0} onChange={(v) => set((x) => { x.prisonMonths = v; })} /></Field>
                    <Field label="Fine (RM)"><Num value={c.fineRm} min={0} step={0.01} onChange={(v) => set((x) => { x.fineRm = v; })} /></Field>
                    <Field label="Whipping (strokes)"><Num value={c.whippingStrokes} min={0} max={24} onChange={(v) => set((x) => { x.whippingStrokes = v; })} /></Field>
                    {cat.chargeFacts.map((f) => (
                      <Field key={f.key} label={f.label}
                        help={f.key === "licenceDisqualifiedFrom" && typeof months === "number" && typeof from === "string" ? `Until ${addMonths(from, months)}` : undefined}>
                        <FactInput field={f} value={c.facts[f.key]} onChange={(v) => set((x) => { x.facts[f.key] = v; })} />
                      </Field>
                    ))}
                  </div>
                  {(c.status === "convicted" || c.status === "acquitted") && (
                    <div className="space-y-2">
                      <p className="admin-label">Appeals</p>
                      {c.appeals.map((a, ai) => {
                        const setA = (fn: (x: CaseAppeal) => void) => set((x) => { fn(x.appeals[ai]); });
                        return (
                          <div key={ai} className="grid gap-3 rounded-lg border border-gray-950/5 p-3 sm:grid-cols-3 dark:border-white/10">
                            <Field label="By"><Sel value={a.appellant} onChange={(v) => setA((x) => { x.appellant = v ?? "defence"; })} options={[{ value: "defence", label: "Defence" }, { value: "prosecution", label: "Prosecution" }]} /></Field>
                            <Field label="Outcome"><Sel value={a.outcome} onChange={(v) => setA((x) => { x.outcome = v ?? "pending"; })} options={APPEAL_OUTCOMES} /></Field>
                            <Field label="Court"><Txt value={a.court} onChange={(v) => setA((x) => { x.court = v; })} /></Field>
                            <Field label="Filed on"><DateIn value={a.filedOn} onChange={(v) => setA((x) => { x.filedOn = v; })} /></Field>
                            <Field label="Decided on"><DateIn value={a.decidedOn} onChange={(v) => setA((x) => { x.decidedOn = v; })} /></Field>
                            <div className="flex items-end gap-2">
                              <div className="flex-1"><Field label="Notes"><Txt value={a.notes} onChange={(v) => setA((x) => { x.notes = v; })} /></Field></div>
                              <Remove label={`Remove appeal ${ai + 1}`} onClick={() => set((x) => { x.appeals.splice(ai, 1); })} />
                            </div>
                          </div>
                        );
                      })}
                      {c.appeals.length < 5 && (
                        <button type="button" className="admin-btn admin-btn-secondary"
                          onClick={() => set((x) => { x.appeals.push({ appellant: "defence", court: null, filedOn: null, decidedOn: null, outcome: "pending", notes: null }); })}>
                          <Plus className="h-4 w-4" /> Add appeal
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => edit((d) => { d.charges.push(blankCharge(p.ref, cat.defaultLaw)); })}>
              <Plus className="h-4 w-4" /> Add charge
            </button>
            <p className="admin-help">Oldest first. An amended charge stays, marked "Amended" and pointing at the charge that replaced it.</p>
          </section>
        );
      })}

      {tab === "lawyers" && (
        <section className="admin-card space-y-4">
          <h3 className="admin-card-title">Lawyers</h3>
          {body.lawyers.map((l, i) => (
            <div key={i} className="admin-subcard grid gap-3 sm:grid-cols-[1fr_10rem_1fr_1fr_auto] sm:items-end">
              <Field label="Name"><Txt value={l.name} onChange={(v) => edit((d) => { d.lawyers[i].name = v ?? ""; })} /></Field>
              <Field label="Side"><Sel value={l.role} onChange={(v) => edit((d) => { d.lawyers[i].role = v; if (v !== "defence") d.lawyers[i].person = null; })}
                options={[{ value: "defence", label: "Defence" }, { value: "prosecution", label: "Prosecution (TPR)" }]} empty="-" /></Field>
              <Field label="Firm"><Txt value={l.firm} onChange={(v) => edit((d) => { d.lawyers[i].firm = v; })} /></Field>
              <Field label="Acts for">
                <Sel value={l.person} onChange={(v) => edit((d) => { d.lawyers[i].person = v; })} empty="-"
                  options={l.role === "defence" ? accused.map((p, pi) => ({ value: p.ref, label: personLabel(p, pi) })) : []} />
              </Field>
              <Remove label={`Remove lawyer ${i + 1}`} onClick={() => edit((d) => { d.lawyers.splice(i, 1); })} />
            </div>
          ))}
          <button type="button" className="admin-btn admin-btn-secondary" disabled={body.lawyers.length >= 10}
            onClick={() => edit((d) => { d.lawyers.push({ name: "", role: null, firm: null, person: null }); })}>
            <Plus className="h-4 w-4" /> Add lawyer
          </button>
        </section>
      )}

      {/* Mounted always (hidden off-tab) so photos picked before the first save upload once the case has an id. */}
      <div hidden={tab !== "photos"}>
        <EvidencePhotos api={photoApi} id={id} sourceUrls={() => body.sources.map((s) => s.url)} />
      </div>
    </div>
  );
}

const photoApi: PhotoApi = {
  photos: (id) => crimeCasesService.photos(id),
  uploadPhotos: (id, files) => crimeCasesService.uploadPhotos(id, files),
  removePhoto: (id, photoId) => crimeCasesService.removePhoto(id, photoId),
  photoUrl: (id, photoId) => crimeCasesService.photoUrl(id, photoId),
  sourceImages: (urls) => crimeCasesService.sourceImages(urls),
};

// ---- AI draft: run, review (tick / untick), fill ----
function DraftPanel({ body, onApply }: { body: CaseBody; onApply: (next: CaseBody) => void }) {
  const [busy, setBusy] = useState<"links" | "search" | null>(null);
  const [draft, setDraft] = useState<CaseDraft | null>(null);
  const [pick, setPick] = useState<Pick>({});
  const named = body.people.find((p) => p.role === "accused" && p.nameDisclosed && p.fullName)?.fullName
    ?? body.people.find((p) => p.role === "victim" && p.fullName)?.fullName;
  const [query, setQuery] = useState("");
  const urls = body.sources.map((s) => s.url.trim()).filter(isSafeSourceUrl).slice(0, 5);

  const run = async (search: boolean) => {
    if (!urls.length) {
      showToast({ type: "warning", title: "No sources", message: "Add at least one https source link first." });
      return;
    }
    setBusy(search ? "search" : "links");
    try {
      const q = search ? (query.trim() || (named ? `"${named}"` : "")) : "";
      const d = await crimeCasesService.extract(body.category, urls, q.length >= 3 ? q : undefined);
      setDraft(d);
      setPick(draftPicks(d));
    } catch (error) {
      showToast({ type: "error", title: "AI draft failed", message: formatErrorMessage(error, "The AI draft failed.", {}).message });
    } finally {
      setBusy(null);
    }
  };

  const Row = ({ k, label, value, e }: { k: string; label: string; value: React.ReactNode; e: Evidence }) => (
    <li className="flex gap-3 py-2">
      <input type="checkbox" className="mt-1" checked={!!pick[k]} onChange={(ev) => setPick((p) => ({ ...p, [k]: ev.target.checked }))} aria-label={`Use ${label}`} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500 dark:text-gray-400">{label}</span>
          <span className="font-medium text-gray-950 dark:text-white">{value}</span>
          <Support e={e} />
        </div>
        <p className="text-xs text-gray-500 italic dark:text-gray-400">
          "{e.quote}" - <a className="admin-link not-italic" href={e.source} target="_blank" rel="noopener">{host(e.source)}</a>
        </p>
      </div>
    </li>
  );
  const facts = categoryUi(body.category);
  const factLabel = (k: string) => [...facts.caseFacts, ...facts.chargeFacts].find((f) => f.key === k)?.label ?? k;

  return (
    <section className="admin-card space-y-4">
      <h3 className="admin-card-title">AI draft</h3>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="admin-btn admin-btn-secondary" disabled={!!busy} onClick={() => void run(false)}>
          {busy === "links" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Fill from sources (AI)
        </button>
        <input className="admin-input max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={named ? `"${named}"` : "Search query (a quoted name)"} aria-label="Web search query" />
        <button type="button" className="admin-btn admin-btn-secondary" disabled={!!busy} onClick={() => void run(true)}>
          {busy === "search" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />} Search the web (AI)
        </button>
      </div>
      <p className="admin-help">
        Reads the first 5 source links (plus the best same-case search results) and drafts every accused, charge, appeal,
        victim and lawyer. Each value comes with the quote the API found on the page - untick what is wrong. IC and date of
        birth start unticked; low Clef scores start unticked. Nothing is saved until you save the case.
      </p>

      {draft && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="admin-help">Model {draft.model}</span>
            <span className="ml-auto" />
            <button type="button" className="admin-btn admin-btn-primary" onClick={() => { onApply(applyDraft(body, draft, pick)); showToast({ type: "success", title: "Form filled", message: "Check each tab, then save." }); }}>
              Fill form
            </button>
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setDraft(null)} aria-label="Close the draft"><X className="h-4 w-4" /></button>
          </div>

          <ul className="divide-y divide-gray-950/5 dark:divide-white/10">
            {Object.entries(draft.case).map(([k, v]) => <Row key={k} k={`case.${k}`} label={k} value={v!.value} e={v!} />)}
            {Object.entries(draft.facts).map(([k, v]) => <Row key={k} k={`facts.${k}`} label={factLabel(k)} value={String(v.value)} e={v} />)}
            {draft.people.map((p) => (
              <React.Fragment key={p.ref}>
                <Row k={`person.${p.ref}`} label={p.role === "accused" ? "Accused" : "Victim"}
                  value={[p.fullName ?? p.description ?? "unnamed", p.age !== null ? `${p.age} th` : null, p.outcome].filter(Boolean).join(", ")} e={p} />
                {p.icNumber && p.icEvidence && <Row k={`person.${p.ref}.ic`} label="  IC" value={p.icNumber} e={p.icEvidence} />}
                {p.dateOfBirth && p.dateOfBirthEvidence && <Row k={`person.${p.ref}.dob`} label="  Date of birth" value={p.dateOfBirth} e={p.dateOfBirthEvidence} />}
              </React.Fragment>
            ))}
            {draft.charges.map((c) => (
              <React.Fragment key={c.ref}>
                <Row k={`charge.${c.ref}`} label={`Charge (${draft.people.find((p) => p.ref === c.person)?.fullName ?? c.person})`}
                  value={[chargeLabel(c), c.status, c.decidedOn, c.sentence, c.replacedBy ? `replaced by ${chargeLabel(draft.charges.find((x) => x.ref === c.replacedBy) ?? c)}` : null,
                  ...Object.entries(c.facts).map(([k, v]) => `${factLabel(k)}: ${v}`)].filter(Boolean).join(" · ")} e={c} />
                {c.appeals.map((a, i) => (
                  <Row key={i} k={`charge.${c.ref}.appeal.${i}`} label="  Appeal" value={[a.appellant, a.outcome, a.court, a.decidedOn ?? a.filedOn].filter(Boolean).join(" · ")} e={a} />
                ))}
              </React.Fragment>
            ))}
            {draft.lawyers.map((l, i) => <Row key={i} k={`lawyer.${i}`} label="Lawyer" value={[l.name, l.role, l.firm].filter(Boolean).join(" · ")} e={l} />)}
          </ul>

          {draft.sources.some((s) => s.found) && (
            <div className="space-y-1">
              <p className="admin-label">Web search pages</p>
              {draft.sources.filter((s) => s.found).map((s) => (
                <label key={s.url} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" disabled={!s.ok || !!s.dropped} checked={!!pick[`source.${s.url}`]}
                    onChange={(e) => setPick((p) => ({ ...p, [`source.${s.url}`]: e.target.checked }))} />
                  <a className="admin-link truncate" href={s.url} target="_blank" rel="noopener">{s.title || host(s.url)}</a>
                  <span className="admin-help">
                    {!s.ok ? s.error : s.dropped === "other_case" ? "another case - not read" : s.dropped === "extra" ? "not read (only the best 3)" : "read - add as a source"}
                  </span>
                </label>
              ))}
            </div>
          )}
          {draft.sources.some((s) => !s.found && !s.ok) && (
            <p className="admin-error">Could not read: {draft.sources.filter((s) => !s.found && !s.ok).map((s) => `${host(s.url)} (${s.error})`).join(", ")}</p>
          )}
          {draft.conflicts.length > 0 && (
            <div className="space-y-1">
              <p className="admin-label">Sources disagree</p>
              {draft.conflicts.map((c, i) => <p key={i} className="text-sm">{c.field}: {c.note}</p>)}
            </div>
          )}
          {draft.documentLinks.length > 0 && (
            <div className="space-y-1">
              <p className="admin-label">Court document links on the pages</p>
              {draft.documentLinks.map((l) => <p key={l.url} className="text-sm"><a className="admin-link" href={l.url} target="_blank" rel="noopener">{l.text || l.url}</a></p>)}
            </div>
          )}
          {draft.rejected.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer admin-help">{draft.rejected.length} item(s) the API refused</summary>
              <ul className="mt-2 space-y-1">{draft.rejected.map((r, i) => <li key={i}><code>{r.field}</code>: {r.reason}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
