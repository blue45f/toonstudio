const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const topic of topics) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Help Topic" : "도움말 주제"),
      sanitizeCsvCell(topic.title),
      sanitizeCsvCell(topic.description),
      sanitizeCsvCell(topic.href),
    ]);
  }

  for (const faq of faqs) {
    rows.push([
      sanitizeCsvCell("FAQ"),
      sanitizeCsvCell(faq.question),
      sanitizeCsvCell(faq.answer),
      sanitizeCsvCell(faq.href),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadHelpCenterCsv(filename: string, csvContent: string): void {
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
