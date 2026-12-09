import type { CaseBody, CaseDraft, CasePhoto, CrimeCase, CrimeCaseSummary, PublicCrimePerson, SourceImages } from "../types/crime-cases";
import { ApiClient, ApiError } from "./api-client";
import { authService } from "./auth";
import { API_BASE_URL } from "./config";

const OWNER = "owner/crime/cases";

/** Mirror of the API's addMonths (utils/months.ts): day clamped to the month's end. */
export const addMonths = (from: string, months: number): string => {
  const [y, m, d] = from.split("-").map(Number);
  const end = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, end))).toISOString().slice(0, 10);
};

/** Mirror of the API's isSafeSourceUrl (utils/safe-url.ts): https, a named host, no login in the link. */
export const isSafeSourceUrl = (v: string) => {
  if (!/^https:\/\/\S+$/i.test(v)) return false;
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" && !u.username && !u.password &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) && !/^[\d.]+$/.test(u.hostname)
    );
  } catch {
    return false;
  }
};

/** One fact field of a category, for the form (labels + input type). Mirrors hono-workers services/crime-categories.ts. */
export type FactField =
  | { key: string; label: string; type: "enum"; options: { value: string; label: string }[] }
  | { key: string; label: string; type: "number"; step?: number; min?: number; max?: number; unit?: string }
  | { key: string; label: string; type: "date" };

export interface CategoryUi {
  label: string;
  /** Public page of the category (null = none yet). */
  publicPath: string | null;
  caseFacts: FactField[];
  chargeFacts: FactField[];
  /** Pre-filled law for a new charge. */
  defaultLaw: string;
}

// Same keys as the API (bun scripts/check-crime-mirrors.ts compares them).
export const CATEGORIES: Record<string, CategoryUi> = {
  drunk_driving: {
    label: "Drunk driving",
    publicPath: "/drunk-driving-cases",
    defaultLaw: "Akta Pengangkutan Jalan 1987",
    caseFacts: [
      {
        key: "alcoholTest", label: "Alcohol test", type: "enum",
        options: [
          { value: "breath", label: "Breath (µg / 100 ml)" },
          { value: "blood", label: "Blood (mg / 100 ml)" },
          { value: "urine", label: "Urine (mg / 100 ml)" },
        ],
      },
      { key: "alcoholReading", label: "Alcohol reading", type: "number", step: 0.1, min: 0, max: 999, unit: "unit follows the test" },
    ],
    chargeFacts: [
      { key: "licenceDisqualifiedMonths", label: "Licence disqualified (months)", type: "number", step: 1, min: 0, max: 600 },
      { key: "licenceDisqualifiedFrom", label: "Disqualified from", type: "date" },
    ],
  },
};

export const categoryUi = (code: string): CategoryUi =>
  CATEGORIES[code] ?? { label: code, publicPath: null, caseFacts: [], chargeFacts: [], defaultLaw: "" };

/** A reply -> a PUT body: the read-only fields (id, status, standing, quashed, photos, times) dropped. */
export const toBody = (c: CrimeCase): CaseBody => ({
  category: c.category, title: c.title, incidentDate: c.incidentDate, location: c.location, details: c.details,
  facts: c.facts, published: c.published, lastCheckedOn: c.lastCheckedOn,
  people: c.people.map(({ id: _id, standing: _s, ...p }) => p),
  charges: c.charges.map(({ id: _id, quashed: _q, appeals, ...ch }) => ({ ...ch, appeals: appeals.map(({ id: _a, ...a }) => a) })),
  lawyers: c.lawyers,
  sources: c.sources,
});

export class CrimeCasesService extends ApiClient {
  constructor() {
    super(API_BASE_URL);
  }

  /** Null while the category's switch is off (the API answers 404). */
  getPublic(category: string): Promise<PublicCrimePerson[] | null> {
    return this.get<PublicCrimePerson[]>(`crime/cases?category=${encodeURIComponent(category)}`);
  }

  async list(category?: string): Promise<CrimeCaseSummary[]> {
    return (await this.get<CrimeCaseSummary[]>(category ? `${OWNER}?category=${encodeURIComponent(category)}` : OWNER)) ?? [];
  }

  getById(id: number): Promise<CrimeCase | null> {
    return this.get<CrimeCase>(`${OWNER}/${id}`);
  }

  create(body: CaseBody): Promise<CrimeCase | null> {
    return this.post<CrimeCase>(OWNER, body);
  }

  update(id: number, body: CaseBody): Promise<CrimeCase | null> {
    return this.put<CrimeCase>(`${OWNER}/${id}`, body);
  }

  async remove(id: number): Promise<void> {
    await this.delete(`${OWNER}/${id}`);
  }

  /** AI draft (nothing saved). `search` = also the best same-case web results. Throws ApiError with `code`. */
  async extract(category: string, urls: string[], search?: string): Promise<CaseDraft> {
    const draft = await this.post<CaseDraft>(`${OWNER}/extract`, search ? { category, urls, search } : { category, urls });
    if (!draft) throw new Error("Empty AI draft");
    return draft;
  }

  /** Up to 5 photos from the source pages, as files ready for the normal photo upload. */
  async sourceImages(urls: string[]): Promise<{ files: File[]; failed: SourceImages["sources"] }> {
    const r = await this.post<SourceImages>(`${OWNER}/source-images`, { urls });
    const files = (r?.images ?? []).map((img, i) => {
      const bytes = Uint8Array.from(atob(img.data), (ch) => ch.charCodeAt(0));
      const name = decodeURIComponent(new URL(img.url).pathname.split("/").pop() || `source-${i + 1}`);
      return new File([bytes], name, { type: img.contentType });
    });
    return { files, failed: (r?.sources ?? []).filter((x) => !x.ok) };
  }

  async photos(id: number): Promise<CasePhoto[]> {
    return (await this.getById(id))?.photos ?? [];
  }

  async removePhoto(id: number, photoId: number): Promise<void> {
    await this.delete(`${OWNER}/${id}/photos/${photoId}`);
  }

  /** Owner-only image URL - the auth cookie goes with the <img> request (same site). */
  photoUrl(id: number, photoId: number): string {
    return `${this.baseUrl}/${OWNER}/${id}/photos/${photoId}`;
  }

  async uploadPhotos(id: number, files: File[]): Promise<CasePhoto[]> {
    const form = new FormData();
    files.forEach((f) => form.append("file", f));
    const send = () => fetch(`${this.baseUrl}/${OWNER}/${id}/photos`, { method: "POST", credentials: "include", body: form });
    let response = await send();
    if (response.status === 401 && (await authService.tryRefresh())) response = await send();
    const json = await response.json().catch(() => ({}));
    if (!response.ok || !json?.success) throw new ApiError(json?.error || `Upload failed: ${response.status}`, response.status, json);
    return json.data as CasePhoto[];
  }
}

export const crimeCasesService = new CrimeCasesService();
