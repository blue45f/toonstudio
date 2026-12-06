const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  sections.forEach((section, idx) => {
    rows.push([
      sanitizeCsvCell(idx + 1),
      sanitizeCsvCell(section.id),
      sanitizeCsvCell(section.title),
      sanitizeCsvCell(section.body),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadCopyrightSectionsCsv(filename: string, csvContent: string): void {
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
