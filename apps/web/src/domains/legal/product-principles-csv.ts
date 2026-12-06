import type { ProductPrincipleGroup } from "./product-principles";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePrinciplesQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildProductPrinciplesCsv(
  groups: readonly ProductPrincipleGroup[],
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Group", "Principle ID", "Principle", "Rationale", "Product Practice"]
      : ["원칙 묶음", "식별자", "원칙명", "설명", "제품 적용 기준"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const group of groups) {
    const gCopy = locale === "en" ? group.en : group.ko;
    for (const principle of group.principles) {
      const pCopy = locale === "en" ? principle.en : principle.ko;
      rows.push([
        sanitizeCsvCell(gCopy.title),
        sanitizeCsvCell(principle.id),
        sanitizeCsvCell(pCopy.title),
        sanitizeCsvCell(pCopy.body),
        sanitizeCsvCell(pCopy.practice),
      ]);
    }
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadProductPrinciplesCsv(filename: string, csvContent: string): void {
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
