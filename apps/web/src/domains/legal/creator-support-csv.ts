import {
  CREATOR_SUPPORT_CATEGORIES,
  type CreatorSupportCategory,
} from "@toonstudio/contracts/creator-support";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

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
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const project of projects) {
    rows.push([
      escapeCsvCell(project.id),
      escapeCsvCell(project.category),
      escapeCsvCell(project.title),
      escapeCsvCell(project.creatorName),
      escapeCsvCell(project.supportNeeds.join(" | ")),
      escapeCsvCell(project.estimatedBudgetWon),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadCreatorSupportCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
