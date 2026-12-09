// bun scripts/check-crime-case-draft.ts - the case AI draft -> the case form (src/lib/crime-case-draft.ts): ticked items
// merge into what the form already has (same accused name, same law + section = updated, not added twice), refs are
// remapped (a draft "c1" never meets a saved "c1"), IC starts unticked, and the result passes the API's own validator.
import { expect } from "bun:test";
import { applyDraft, draftPicks } from "../src/lib/crime-case-draft";
import { validateCase } from "../../hono-workers/src/validators/crime-cases";
import type { CaseBody, CaseDraft } from "../src/types/crime-cases";

const ev = (quote: string, support: number | null = 0.9) => ({ source: "https://news.example/1", quote, support });
const saved: CaseBody = {
  category: "drunk_driving", title: null, incidentDate: null, location: null, details: null, facts: {}, published: false, lastCheckedOn: null,
  people: [{ ref: "p1", role: "accused", fullName: "Low Kean Peng", description: null, nameDisclosed: true, icNumber: null, dateOfBirth: null, age: null, outcome: null, notes: null }],
  charges: [{
    ref: "c1", person: "p1", law: "Akta Pengangkutan Jalan 1987", section: "45A(1)", description: null, court: null, caseNumber: "MA-1", chargedOn: null,
    plea: null, status: "charged", decidedOn: null, replacedBy: null, sentence: null, prisonMonths: null, fineRm: null, whippingStrokes: null, facts: {}, appeals: [],
  }],
  lawyers: [], sources: [{ url: "https://news.example/1", kind: "news", title: null, publishedOn: null, primary: true }],
};
const person = { description: null, nameDisclosed: true, icNumber: null, dateOfBirth: null, age: null, outcome: null, notes: null };
const charge = {
  description: null, court: null, caseNumber: null, chargedOn: null, plea: null, decidedOn: null, replacedBy: null, sentence: null,
  prisonMonths: null, fineRm: null, whippingStrokes: null, facts: {}, appeals: []
};
const draft: CaseDraft = {
  category: "drunk_driving",
  case: { incidentDate: { value: "2026-01-02", ...ev("2 Januari 2026") }, location: { value: "Klang", ...ev("di Klang", 0.4) } },
  facts: { alcoholTest: { value: "blood", ...ev("Ujian darah") } },
  people: [
    { ...person, ref: "a1", role: "accused", fullName: "low  kean peng", age: 35, icNumber: "900101145678", icEvidence: ev("Low Kean Peng (K/P 900101-14-5678)"), ...ev("Low Kean Peng, 35") },
    { ...person, ref: "v1", role: "victim", fullName: "Zulfiqar", outcome: "killed", ...ev("Zulfiqar maut") },
  ],
  charges: [
    { ...charge, ref: "c1", person: "a1", law: "Akta Pengangkutan Jalan 1987", section: "45A(1)", status: "amended", replacedBy: "c2", ...ev("Seksyen 45A") },
    {
      ...charge, ref: "c2", person: "a1", law: "Kanun Keseksaan", section: "302", status: "convicted", decidedOn: "2026-06-01", ...ev("Seksyen 302"),
      facts: { licenceDisqualifiedMonths: 60 },
      appeals: [{ appellant: "defence", court: "Mahkamah Rayuan", filedOn: "2026-06-10", decidedOn: null, outcome: "pending", notes: null, ...ev("rayuan") }]
    },
  ],
  lawyers: [{ name: "Encik Ahmad", role: "defence", firm: null, person: "a1", ...ev("diwakili peguam Encik Ahmad") }],
  documentLinks: [], rejected: [], conflicts: [],
  sources: [
    { url: "https://news.example/1", ok: true, title: "A", error: null },
    { url: "https://news.example/2", ok: true, title: "B", error: null, found: true, dropped: null },
    { url: "https://news.example/3", ok: true, title: "C", error: null, found: true, dropped: "other_case" },
  ],
  search: null, model: "m",
};

const picks = draftPicks(draft);
expect([picks["case.location"], picks["person.a1.ic"], picks["source.https://news.example/2"], "source.https://news.example/3" in picks]).toEqual([false, false, true, false]);
const out = applyDraft(saved, draft, picks);

// The same accused (name differs only in case/spaces) and the same s.45A charge are updated, not added again.
expect(out.people.filter((p) => p.role === "accused").map((p) => [p.ref, p.age, p.icNumber])).toEqual([["p1", 35, null]]);
expect(out.charges.map((c) => [c.ref === "c1", c.section, c.status, c.caseNumber])).toEqual([[true, "45A(1)", "amended", "MA-1"], [false, "302", "convicted", null]]);
// The draft's "c2" became a new form ref; the amended charge points at it, not at the saved "c1"/"c2".
expect(out.charges[0].replacedBy).toBe(out.charges[1].ref);
expect(out.charges[1].ref).not.toBe("c2");
expect([out.charges[1].person, out.charges[1].appeals.length, out.charges[1].facts]).toEqual(["p1", 1, { licenceDisqualifiedMonths: 60 }]);
expect([out.incidentDate, out.location, out.facts]).toEqual(["2026-01-02", null, { alcoholTest: "blood" }]);
expect(out.lawyers).toEqual([{ name: "Encik Ahmad", role: "defence", firm: null, person: "p1" }]);
expect(out.sources.map((s) => s.url)).toEqual(["https://news.example/1", "https://news.example/2"]);
expect(saved.charges[0].status).toBe("charged"); // the input is not mutated

// Ticking the IC fills it; the result is a body the API accepts.
const withIc = applyDraft(saved, draft, { ...picks, "person.a1.ic": true });
expect(withIc.people[0].icNumber).toBe("900101145678");
const parsed = validateCase(withIc);
expect([parsed.people.length, parsed.charges.length, parsed.people[0].dateOfBirth]).toEqual([2, 2, "1990-01-01"]);

// A new case: the blank first accused is filled, not left empty beside the draft's.
const fresh = applyDraft({ ...saved, people: [{ ...saved.people[0], ref: "nX", fullName: null }], charges: [] }, draft, picks);
expect(fresh.people.filter((p) => p.role === "accused").map((p) => [p.ref, p.fullName])).toEqual([["nX", "low  kean peng"]]);
validateCase(fresh);
console.log("check-crime-case-draft: AI draft merges into the case form and passes the API validator");
