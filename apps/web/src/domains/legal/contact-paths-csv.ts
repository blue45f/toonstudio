const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const item of supportLinks) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Dedicated Channel" : "전용 경로"),
      sanitizeCsvCell(item.id),
      sanitizeCsvCell(item.title),
      sanitizeCsvCell(item.body),
      sanitizeCsvCell(item.href),
    ]);
  }

  for (const topic of welcomeTopics) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Welcome Topic" : "환영 주제"),
      sanitizeCsvCell(topic.id),
      sanitizeCsvCell(topic.title),
      sanitizeCsvCell(topic.body),
      sanitizeCsvCell("/business"),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadContactPathsCsv(filename: string, csvContent: string): void {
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
