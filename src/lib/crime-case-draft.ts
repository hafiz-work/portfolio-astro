// The case AI draft -> the case form (CaseEditor.tsx): which items start ticked, and merging the ticked ones into the
// form. Pure, so scripts/check-crime-case-draft.ts runs it against the API's validator.
import type { CaseAppeal, CaseBody, CaseCharge, CaseDraft, Evidence } from "../types/crime-cases";

/** Under this Clef score a draft item starts unticked (same as the drunk-driver form). */
export const LOW_SUPPORT = 0.7;

let seq = 0;
/** A form-side ref (the API keeps any 1-40 chars and answers p<id> / c<id>). */
export const newRef = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export type Pick = Record<string, boolean>;
const startTicked = (e: { support?: number | null }) => e.support == null || e.support >= LOW_SUPPORT;

export function draftPicks(d: CaseDraft): Pick {
  const p: Pick = {};
  for (const [k, v] of Object.entries(d.case)) p[`case.${k}`] = startTicked(v!);
  for (const [k, v] of Object.entries(d.facts)) p[`facts.${k}`] = startTicked(v);
  for (const x of d.people) {
    p[`person.${x.ref}`] = startTicked(x);
    p[`person.${x.ref}.ic`] = false; // IC + date of birth: owner ticks them on purpose
    p[`person.${x.ref}.dob`] = false;
  }
  for (const c of d.charges) {
    p[`charge.${c.ref}`] = startTicked(c);
    c.appeals.forEach((a, i) => { p[`charge.${c.ref}.appeal.${i}`] = startTicked(a); });
  }
  d.lawyers.forEach((l, i) => { p[`lawyer.${i}`] = startTicked(l); });
  for (const s of d.sources) if (s.found && s.ok && !s.dropped) p[`source.${s.url}`] = true;
  return p;
}

/** Ticked draft items into the case: an accused / victim with the same name and a charge with the same law + section of
 *  the same accused are updated, not added twice. */
export function applyDraft(body: CaseBody, d: CaseDraft, pick: Pick): CaseBody {
  const s: CaseBody = structuredClone(body);
  const strip = <T extends object>(o: T) => {
    const { source: _s, quote: _q, support: _p, ...rest } = o as T & Evidence;
    return rest;
  };
  for (const [k, v] of Object.entries(d.case)) if (pick[`case.${k}`]) (s as unknown as Record<string, unknown>)[k] = v!.value;
  for (const [k, v] of Object.entries(d.facts)) if (pick[`facts.${k}`]) s.facts[k] = v.value;

  const people = new Map<string, string>();
  for (const x of d.people) {
    if (!pick[`person.${x.ref}`]) continue;
    const ic = pick[`person.${x.ref}.ic`] ? x.icNumber : null;
    const dob = pick[`person.${x.ref}.dob`] ? x.dateOfBirth : null;
    const same = x.fullName ? s.people.find((p) => p.role === x.role && norm(p.fullName) === norm(x.fullName)) : undefined;
    // A new case's blank first accused is filled, not left empty beside the draft's.
    const blank = s.people.find((p) => p.role === x.role && !p.fullName && !p.description && !p.icNumber);
    const into = same ?? blank;
    if (into) {
      into.fullName ??= x.fullName;
      into.description ??= x.description;
      into.nameDisclosed = into.fullName !== null;
      into.age ??= x.age;
      into.outcome ??= x.outcome;
      into.notes ??= x.notes;
      into.icNumber ??= ic;
      into.dateOfBirth ??= dob;
      people.set(x.ref, into.ref);
    } else {
      const ref = newRef();
      const { icEvidence: _i, dateOfBirthEvidence: _d, ...p } = strip(x) as typeof x;
      s.people.push({ ...p, ref, icNumber: ic, dateOfBirth: dob });
      people.set(x.ref, ref);
    }
  }

  const charges = new Map<string, string>();
  for (const c of d.charges) {
    const person = people.get(c.person);
    if (!pick[`charge.${c.ref}`] || !person) continue;
    const appeals = c.appeals.filter((_, i) => pick[`charge.${c.ref}.appeal.${i}`]).map((a) => strip(a) as CaseAppeal);
    const same = s.charges.find((x) => x.person === person && norm(x.law) === norm(c.law) && x.section && norm(x.section) === norm(c.section));
    const { appeals: _a, replacedBy: _r, ref: _ref, person: _p, ...fields } = strip(c) as typeof c;
    if (same) {
      for (const [k, v] of Object.entries(fields)) if (v !== null && k !== "facts") (same as unknown as Record<string, unknown>)[k] = v;
      same.facts = { ...same.facts, ...c.facts };
      for (const a of appeals) {
        const old = same.appeals.find((x) => x.appellant === a.appellant && (x.court === a.court || !x.court || !a.court));
        if (old) Object.assign(old, Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null)));
        else same.appeals.push(a);
      }
      charges.set(c.ref, same.ref);
    } else {
      const ref = newRef();
      s.charges.push({ ...fields, ref, person, replacedBy: null, appeals } as CaseCharge);
      charges.set(c.ref, ref);
    }
  }
  for (const c of d.charges) {
    const from = charges.get(c.ref), to = c.replacedBy ? charges.get(c.replacedBy) : undefined;
    const row = s.charges.find((x) => x.ref === from);
    if (row && to && row.status === "amended") row.replacedBy = to;
  }

  d.lawyers.forEach((l, i) => {
    if (!pick[`lawyer.${i}`] || s.lawyers.some((x) => norm(x.name) === norm(l.name))) return;
    s.lawyers.push({ name: l.name, role: l.role, firm: l.firm, person: l.person ? people.get(l.person) ?? null : null });
  });
  for (const src of d.sources) {
    if (!pick[`source.${src.url}`] || s.sources.some((x) => x.url === src.url) || s.sources.length >= 10) continue;
    s.sources.push({ url: src.url, kind: "news", title: src.title, publishedOn: null, primary: false });
  }
  return s;
}

