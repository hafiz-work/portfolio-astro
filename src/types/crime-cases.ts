// Crime cases (backend docs/plans/crime-cases.md, services/crime-cases.ts): one case, its people, every charge per
// accused with its appeals, lawyers, sources. Every category; the category's own fields live in `facts`.

export type Standing = "charged" | "on_trial" | "convicted" | "closed";
export type CaseStatus = Standing | "under_appeal";
/** dnaa = discharged, NOT acquitted (can come back). amended = replaced by a newer charge (replacedBy). */
export type ChargeStatus = "charged" | "on_trial" | "convicted" | "acquitted" | "dnaa" | "withdrawn" | "amended";
export type AppealOutcome = "pending" | "dismissed" | "allowed" | "partly_allowed";
export type VictimOutcome = "killed" | "seriously_injured" | "injured" | "unhurt";
export type SourceKind = "news" | "court_record" | "judgment" | "other";
export type FactValue = string | number | null;

/** `ref` = any id the form picks; replies give p<id> / c<id>. Victim fields (outcome) only on victims. */
export interface CasePerson {
  ref: string;
  role: "accused" | "victim";
  fullName: string | null;
  /** How the page describes an unnamed accused. */
  description: string | null;
  /** false = the accused is not named yet; never listed. */
  nameDisclosed: boolean;
  icNumber: string | null;
  dateOfBirth: string | null;
  age: number | null;
  outcome: VictimOutcome | null;
  notes: string | null;
}

export interface CaseAppeal {
  appellant: "defence" | "prosecution";
  court: string | null;
  filedOn: string | null;
  decidedOn: string | null;
  /** allowed by the defence = conviction quashed. */
  outcome: AppealOutcome;
  notes: string | null;
}

export interface CaseCharge {
  ref: string;
  /** An accused's ref. */
  person: string;
  law: string;
  section: string | null;
  description: string | null;
  court: string | null;
  caseNumber: string | null;
  chargedOn: string | null;
  plea: "guilty" | "not_guilty" | null;
  status: ChargeStatus;
  /** Needed for convicted / acquitted / dnaa. */
  decidedOn: string | null;
  /** amended only: the ref of the charge that replaced it (same accused). */
  replacedBy: string | null;
  sentence: string | null;
  prisonMonths: number | null;
  fineRm: number | null;
  whippingStrokes: number | null;
  facts: Record<string, FactValue>;
  appeals: CaseAppeal[];
}

export interface CaseLawyer {
  name: string;
  role: "defence" | "prosecution" | null;
  firm: string | null;
  /** The accused (ref) a defence lawyer acts for. */
  person: string | null;
}

export interface CaseSource {
  url: string;
  kind: SourceKind;
  title: string | null;
  publishedOn: string | null;
  primary: boolean;
}

/** POST / PUT body: every child list is replaced. */
export interface CaseBody {
  category: string;
  title: string | null;
  incidentDate: string | null;
  location: string | null;
  details: string | null;
  facts: Record<string, FactValue>;
  published: boolean;
  lastCheckedOn: string | null;
  people: CasePerson[];
  charges: CaseCharge[];
  lawyers: CaseLawyer[];
  sources: CaseSource[];
}

export interface CasePhoto {
  id: number;
  contentType: string;
  createdAt: string;
}

/** GET /owner/crime/cases/:id - a CaseBody plus the read-only fields (worked out by the API). */
export interface CrimeCase extends CaseBody {
  id: number;
  status: CaseStatus;
  people: (CasePerson & { id: number; standing: Standing | null })[];
  charges: (Omit<CaseCharge, "appeals"> & { id: number; quashed: boolean; appeals: (CaseAppeal & { id: number })[] })[];
  photos: CasePhoto[];
  createdAt: string;
  updatedAt: string;
}

export interface CrimeCaseSummary {
  id: number;
  category: string;
  title: string | null;
  incidentDate: string | null;
  location: string | null;
  published: boolean;
  status: CaseStatus;
  accused: { name: string; standing: Standing }[];
  charges: number;
  updatedAt: string;
}

/** Public list: people, not cases. `ic` is a mask, never digits. */
export interface PublicCrimePerson {
  caseId: number;
  name: string;
  ic: string | null;
  convictedOn: string;
  charges: { law: string; section: string | null }[];
  sources: string[];
}

/** source = the page url; support = Clef P(the quote states this value), null = not scored. */
export interface Evidence {
  source: string;
  quote: string;
  support?: number | null;
}
export type DraftValue<T = string> = Evidence & { value: T };

/** POST /owner/crime/cases/extract - the case body's shape (refs a1 / v1 / c1) with a quote on every item. Nothing saved. */
export interface CaseDraft {
  category: string;
  case: Partial<Record<"incidentDate" | "location" | "details", DraftValue>>;
  facts: Record<string, DraftValue<string | number>>;
  people: (CasePerson & Evidence & { icEvidence?: Evidence; dateOfBirthEvidence?: Evidence })[];
  charges: (Omit<CaseCharge, "appeals"> & Evidence & { appeals: (CaseAppeal & Evidence)[] })[];
  lawyers: (CaseLawyer & Evidence)[];
  documentLinks: { url: string; text: string; source: string }[];
  rejected: { field: string; reason: string }[];
  conflicts: { field: string; note: string }[];
  /** found = from the web search. dropped = a search page the model never read (other case / extra). */
  sources: {
    url: string; ok: boolean; title: string | null; error: string | null; found?: boolean;
    relevance?: { drunkCase: number; sameCase: number | null } | null; dropped?: "other_case" | "extra" | null;
  }[];
  search: { query: string; error: string | null } | null;
  model: string;
}

/** POST /owner/crime/cases/source-images - up to 5 photos read from the source pages (base64). */
export interface SourceImages {
  images: { url: string; source: string; contentType: string; data: string }[];
  sources: { url: string; ok: boolean; error: string | null }[];
}
