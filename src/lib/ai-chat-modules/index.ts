// Admin AI chat modules, by URL slug (/admin/ai/chat/<slug>). The tools and prompts live on the server
// (hono-workers services/ai/owner-chat.ts WEB_CHATS - shared with the Telegram owner chat); this is only the page's
// slug, back link and example prompts. New module = its backend entry + one line here.
import type { ChatModuleClient } from "../ai-chat";

export const CHAT_MODULES: ChatModuleClient[] = [
  {
    id: "owner.all", slug: "all", label: "Semua", home: "/admin",
    examples: ["Apa yang baru di laman?", "Projek mana yang belum ada skill?", "Ada mesej hubungan baru?"],
  },
  {
    id: "portfolio.crime_drunk_drivers", slug: "drunk-drivers", label: "Pemandu mabuk", home: "/admin/crime/drunk-drivers",
    examples: ["Senaraikan kes yang belum diterbitkan", "Ada perkembangan terbaru kes Low Kean Peng?", "Buat rekod baru daripada pautan ini: https://..."],
  },
  {
    id: "nubi.races", slug: "nubi-races", label: "Nubi races", home: "/admin/nubi/races",
    examples: ["Ada lumba baru? Kemas kini kalendar", "Tambah lumba daripada pautan ini: https://racexasia.com/event/...", "Senaraikan lumba bulan depan"],
  },
  {
    id: "portfolio.projects", slug: "projects", label: "Projects", home: "/admin/projects",
    examples: ["Senaraikan projek saya", "Skill apa yang projek terbaru guna?", "Buat draf projek baru: ..."],
  },
  {
    id: "portfolio.skills", slug: "skills", label: "Skills", home: "/admin/tech-stacks",
    examples: ["Senaraikan skill saya", "Tambah skill baru: Hono", "Tukar kategori Drizzle ke Database"],
  },
  {
    id: "portfolio.experiences", slug: "experiences", label: "Experiences", home: "/admin/experiences",
    examples: ["Senaraikan pengalaman kerja saya", "Kemas kini penerangan kerja terkini"],
  },
  {
    id: "portfolio.blog", slug: "blog", label: "Blog", home: "/admin/blog",
    examples: ["Senaraikan draf blog", "Tulis draf tentang ..."],
  },
  {
    id: "site", slug: "site", label: "Site", home: "/admin",
    examples: ["Statistik laman hari ini", "Ada mesej hubungan baru?", "Berapa token Tanya AI guna bulan ini?"],
  },
];

export const chatModuleBySlug = (slug: string) => CHAT_MODULES.find((m) => m.slug === slug) ?? null;
