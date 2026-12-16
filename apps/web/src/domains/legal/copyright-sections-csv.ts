import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface CopyrightSectionCsvRow {
  id: string;
  title: string;
  body: string;
}

export function parseCopyrightQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildCopyrightSectionsCsv(
  sections: readonly CopyrightSectionCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Order", "Section ID", "Heading", "Guidance"]
      : ["순번", "섹션 ID", "조항 제목", "안내 본문"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  sections.forEach((section, idx) => {
    rows.push([
      escapeCsvCell(idx + 1),
      escapeCsvCell(section.id),
      escapeCsvCell(section.title),
      escapeCsvCell(section.body),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadCopyrightSectionsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
