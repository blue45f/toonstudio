import {
  ENGINEERING_FIELD_CATEGORY_META,
  type EngineeringFieldCategory,
  type EngineeringFieldNote,
} from "./engineering-field-notes-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type FieldNotesCategoryFilter = "all" | EngineeringFieldCategory;

const VALID_CATEGORIES: readonly FieldNotesCategoryFilter[] = [
  "all",
  "workers-pwa",
  "ai-cost",
  "three-d-dcc",
  "open-data",
  "reliability",
];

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
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const note of notes) {
    const catMeta = ENGINEERING_FIELD_CATEGORY_META[note.category];
    const catLabel = locale === "en" ? catMeta.label.en : catMeta.label.ko;
    rows.push([
      escapeCsvCell(note.id),
      escapeCsvCell(catLabel),
      escapeCsvCell(note.status),
      escapeCsvCell(locale === "en" ? note.title.en : note.title.ko),
      escapeCsvCell(locale === "en" ? note.summary.en : note.summary.ko),
      escapeCsvCell(note.technologies.join(" | ")),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadEngineeringFieldNotesCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
