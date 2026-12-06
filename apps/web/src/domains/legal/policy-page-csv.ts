import {
  formatPolicyDate,
  groupPolicySections,
  parsePolicyBlocks,
  shortContentHash,
  type PolicyDocument,
} from "./policy-content";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePolicyQuery(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("q");
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildPolicyClausesCsv(
  doc: PolicyDocument,
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Section ID", "Clause Heading", "Version", "Effective Date", "Document ID"]
      : ["섹션 ID", "조항 제목", "버전", "시행일", "문서 ID"];
  const rows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const effective = formatPolicyDate(doc.effectiveAt) ?? "";
  const docHash = shortContentHash(doc.contentHash);

  sections.forEach((section, index) => {
    if (!section.heading) return;
    rows.push([
      sanitizeCsvCell(`policy-section-${index + 1}`),
      sanitizeCsvCell(section.heading),
      sanitizeCsvCell(doc.versionLabel),
      sanitizeCsvCell(effective),
      sanitizeCsvCell(docHash),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadPolicyClausesCsv(filename: string, csvContent: string): void {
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
