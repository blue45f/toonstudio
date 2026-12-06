import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

export type MarketDetailFocusTab = "all" | "fit" | "detail" | "journey";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMarketResourceDetailCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseMarketDetailFocusParam(
  raw: string | null,
): MarketDetailFocusTab {
  if (raw === "fit" || raw === "detail" || raw === "journey") {
    return raw;
  }
  return "all";
}

export function buildMarketResourceDetailCsv(
  record: CreatorMarketplaceResourceRecord,
  relatedCount: number,
  publisherCount: number,
  isKo: boolean,
): string {
  const header = isKo
    ? ["항목", "값"]
    : ["Attribute", "Value"];

  const engines = record.compatibility?.engines?.join(" / ") ?? "";
  const aiStatus =
    record.containsAi === false
      ? isKo
        ? "No-AI"
        : "No-AI"
      : record.containsAi === true
        ? isKo
          ? "AI 포함 공개"
          : "AI-assisted disclosed"
        : isKo
          ? "미기재"
          : "Unspecified";

  const rows = [
    [isKo ? "소재 ID" : "Resource ID", record.id],
    [isKo ? "소재명" : "Name", record.name],
    [isKo ? "종류" : "Kind", record.kind],
    [isKo ? "버전" : "Version", record.resourceVersion ?? ""],
    [isKo ? "배포자" : "Publisher", record.publisher?.name ?? ""],
    [isKo ? "사용권" : "License", record.license ?? ""],
    [isKo ? "AI 사용 여부" : "AI Disclosure", aiStatus],
    [isKo ? "호환 엔진" : "Compatible Engines", engines],
    [isKo ? "태그" : "Tags", (record.tags ?? []).join(" / ")],
    [isKo ? "같은 종류 연관 소재 수" : "Related Count", String(relatedCount)],
    [isKo ? "동일 배포자 추가 소재 수" : "Publisher More Count", String(publisherCount)],
  ];

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeMarketResourceDetailCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMarketResourceDetailCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
