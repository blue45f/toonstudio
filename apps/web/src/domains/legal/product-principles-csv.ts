import type { ProductPrincipleGroup } from "./product-principles";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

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
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const group of groups) {
    const gCopy = locale === "en" ? group.en : group.ko;
    for (const principle of group.principles) {
      const pCopy = locale === "en" ? principle.en : principle.ko;
      rows.push([
        escapeCsvCell(gCopy.title),
        escapeCsvCell(principle.id),
        escapeCsvCell(pCopy.title),
        escapeCsvCell(pCopy.body),
        escapeCsvCell(pCopy.practice),
      ]);
    }
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadProductPrinciplesCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
