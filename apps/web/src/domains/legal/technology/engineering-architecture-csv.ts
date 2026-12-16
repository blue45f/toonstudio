import type { ArchitectureGuideSection } from "./engineering-architecture-guide-types";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function parseArchitectureQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildEngineeringArchitectureCsv(
  sections: readonly ArchitectureGuideSection[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Number", "Section ID", "Title", "Status", "Key Question", "One-Line Summary"]
      : ["번호", "구간 ID", "구간 제목", "상태", "핵심 질문", "한 줄 요약"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const section of sections) {
    const pick = (t: { readonly ko: string; readonly en: string }) =>
      locale === "en" ? t.en : t.ko;
    rows.push([
      escapeCsvCell(section.number),
      escapeCsvCell(section.id),
      escapeCsvCell(pick(section.title)),
      escapeCsvCell(section.status),
      escapeCsvCell(pick(section.question)),
      escapeCsvCell(pick(section.oneLine)),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadEngineeringArchitectureCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
