import {
  CREATOR_SUPPORT_CATEGORIES,
  type CreatorSupportCategory,
} from "@toonstudio/core/creator-support";

export interface CreatorSupportProjectCsvRow {
  readonly id: string;
  readonly category: CreatorSupportCategory;
  readonly title: string;
  readonly creatorName: string;
  readonly supportNeeds: readonly string[];
  readonly estimatedBudgetWon: number;
  readonly story?: string;
  readonly portfolioUrl?: string;
  readonly monetarySupportEnabled?: boolean;
  readonly createdAt?: string;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCreatorSupportCategoryParam(
  raw: string | null,
): CreatorSupportCategory | "" {
  if (!raw) return "";
  return (CREATOR_SUPPORT_CATEGORIES as readonly string[]).includes(raw)
    ? (raw as CreatorSupportCategory)
    : "";
}

export function parseCreatorSupportQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildCreatorSupportProjectsCsv(
  projects: readonly CreatorSupportProjectCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["ID", "Category", "Project Title", "Creator", "Needs", "Estimated Budget (KRW)"]
      : ["식별자", "분야", "프로젝트 제목", "창작자", "지원 필요 항목", "예상 필요 예산(원)"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const project of projects) {
    rows.push([
      sanitizeCsvCell(project.id),
      sanitizeCsvCell(project.category),
      sanitizeCsvCell(project.title),
      sanitizeCsvCell(project.creatorName),
      sanitizeCsvCell(project.supportNeeds.join(" | ")),
      sanitizeCsvCell(project.estimatedBudgetWon),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadCreatorSupportCsv(filename: string, csvContent: string): void {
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
