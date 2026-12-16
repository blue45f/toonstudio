import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface HelpTopicCsvRow {
  id: string;
  title: string;
  description: string;
  href: string;
}

export interface HelpFaqCsvRow {
  question: string;
  answer: string;
  href: string;
}

export function parseHelpCenterQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.slice(0, 120);
}

export function buildHelpCenterTopicsCsv(
  topics: readonly HelpTopicCsvRow[],
  faqs: readonly HelpFaqCsvRow[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Section", "Title / Question", "Description / Answer", "Path"]
      : ["구분", "제목·질문", "안내·답변", "이동 경로"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const topic of topics) {
    rows.push([
      escapeCsvCell(locale === "en" ? "Help Topic" : "도움말 주제"),
      escapeCsvCell(topic.title),
      escapeCsvCell(topic.description),
      escapeCsvCell(topic.href),
    ]);
  }

  for (const faq of faqs) {
    rows.push([
      escapeCsvCell("FAQ"),
      escapeCsvCell(faq.question),
      escapeCsvCell(faq.answer),
      escapeCsvCell(faq.href),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadHelpCenterCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
