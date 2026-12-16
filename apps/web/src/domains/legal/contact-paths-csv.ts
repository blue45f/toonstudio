import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface ContactSupportCsvRow {
  id: string;
  href: string;
  title: string;
  body: string;
}

export interface ContactTopicCsvRow {
  id: string;
  title: string;
  body: string;
}

export function parseContactQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildContactPathsCsv(
  supportLinks: readonly ContactSupportCsvRow[],
  welcomeTopics: readonly ContactTopicCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Category", "ID", "Title", "Description", "Path"]
      : ["구분", "식별자", "항목명", "안내 설명", "이동 경로"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const item of supportLinks) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Dedicated Channel" : "전용 경로"),
      escapeCsvCell(item.id),
      escapeCsvCell(item.title),
      escapeCsvCell(item.body),
      escapeCsvCell(item.href),
    ]);
  }

  for (const topic of welcomeTopics) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Welcome Topic" : "환영 주제"),
      escapeCsvCell(topic.id),
      escapeCsvCell(topic.title),
      escapeCsvCell(topic.body),
      escapeCsvCell("/business"),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadContactPathsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
