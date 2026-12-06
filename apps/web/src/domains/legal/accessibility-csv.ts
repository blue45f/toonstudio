const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseAccessibilityQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildAccessibilityPrinciplesCsv(
  items: readonly (readonly [string, string])[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en" ? ["Order", "Principle", "Support Scope"] : ["순번", "접근성 원칙", "지원 범위"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  items.forEach(([title, body], idx) => {
    rows.push([
      sanitizeCsvCell(idx + 1),
      sanitizeCsvCell(title),
      sanitizeCsvCell(body),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadAccessibilityCsv(filename: string, csvContent: string): void {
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
