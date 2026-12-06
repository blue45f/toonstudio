const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface SupportUsChannelCsvRow {
  id: string;
  title: string;
  summary: string;
  href: string;
}

export function parseSupportUsQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildSupportUsChannelsCsv(
  channels: readonly SupportUsChannelCsvRow[],
  principles: readonly string[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Category", "ID", "Title / Rule", "Detail", "Path"]
      : ["구분", "식별자", "경로명·원칙", "상세 안내", "이동 경로"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const ch of channels) {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Support Channel" : "후원·참여 경로"),
      sanitizeCsvCell(ch.id),
      sanitizeCsvCell(ch.title),
      sanitizeCsvCell(ch.summary),
      sanitizeCsvCell(ch.href),
    ]);
  }

  principles.forEach((rule, idx) => {
    rows.push([
      sanitizeCsvCell(locale === "en" ? "Boundary Principle" : "운영 경계 원칙"),
      sanitizeCsvCell(`rule-${idx + 1}`),
      sanitizeCsvCell(`#${idx + 1}`),
      sanitizeCsvCell(rule),
      sanitizeCsvCell("/support-us"),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadSupportUsCsv(filename: string, csvContent: string): void {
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
