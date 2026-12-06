import type { ArchitectureGuideSection } from "./engineering-architecture-guide-types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const section of sections) {
    const pick = (t: { readonly ko: string; readonly en: string }) =>
      locale === "en" ? t.en : t.ko;
    rows.push([
      sanitizeCsvCell(section.number),
      sanitizeCsvCell(section.id),
      sanitizeCsvCell(pick(section.title)),
      sanitizeCsvCell(section.status),
      sanitizeCsvCell(pick(section.question)),
      sanitizeCsvCell(pick(section.oneLine)),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadEngineeringArchitectureCsv(filename: string, csvContent: string): void {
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
