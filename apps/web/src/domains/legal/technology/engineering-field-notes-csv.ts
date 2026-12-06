import {
  ENGINEERING_FIELD_CATEGORY_META,
  type EngineeringFieldCategory,
  type EngineeringFieldNote,
} from "./engineering-field-notes-content";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export type FieldNotesCategoryFilter = "all" | EngineeringFieldCategory;

const VALID_CATEGORIES: readonly FieldNotesCategoryFilter[] = [
  "all",
  "workers-pwa",
  "ai-cost",
  "three-d-dcc",
  "open-data",
  "reliability",
];

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseFieldNotesCategoryParam(raw: string | null): FieldNotesCategoryFilter {
  if (raw && (VALID_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as FieldNotesCategoryFilter;
  }
  return "all";
}

export function parseFieldNotesQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.slice(0, 80);
}

export function buildEngineeringFieldNotesCsv(
  notes: readonly EngineeringFieldNote[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["ID", "Category", "Status", "Title", "Summary", "Technologies"]
      : ["식별자", "분야", "상태", "노트 제목", "핵심 요약", "관련 기술"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const note of notes) {
    const catMeta = ENGINEERING_FIELD_CATEGORY_META[note.category];
    const catLabel = locale === "en" ? catMeta.label.en : catMeta.label.ko;
    rows.push([
      sanitizeCsvCell(note.id),
      sanitizeCsvCell(catLabel),
      sanitizeCsvCell(note.status),
      sanitizeCsvCell(locale === "en" ? note.title.en : note.title.ko),
      sanitizeCsvCell(locale === "en" ? note.summary.en : note.summary.ko),
      sanitizeCsvCell(note.technologies.join(" | ")),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadEngineeringFieldNotesCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
