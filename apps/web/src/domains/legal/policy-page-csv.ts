import {
  formatPolicyDate,
  groupPolicySections,
  parsePolicyBlocks,
  shortContentHash,
  type PolicyDocument,
} from "./policy-content";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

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
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  const sections = groupPolicySections(parsePolicyBlocks(doc.body));
  const effective = formatPolicyDate(doc.effectiveAt) ?? "";
  const docHash = shortContentHash(doc.contentHash);

  sections.forEach((section, index) => {
    if (!section.heading) return;
    rows.push([
      escapeCsvCell(`policy-section-${index + 1}`),
      escapeCsvCell(section.heading),
      escapeCsvCell(doc.versionLabel),
      escapeCsvCell(effective),
      escapeCsvCell(docHash),
    ]);
  });

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadPolicyClausesCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
