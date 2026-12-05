import {
  marketProductionFitReasonLine,
  type MarketProductionFitRecord,
} from "./market-production-fit";

function escapeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildMarketFitReportCsv(
  rows: readonly MarketProductionFitRecord[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["소재 ID", "패키지 ID", "소재명", "종류", "최소 Studio 버전", "라이선스", "AI 포함", "적합성 상태", "판정 사유"]
    : ["Resource ID", "Package ID", "Name", "Kind", "Min Studio Version", "License", "Contains AI", "Fit Status", "Reason"];
  const body = rows.map(({ record, evaluation }) =>
    [
      record.id,
      record.packageId,
      record.name,
      record.kind,
      record.minimumStudioVersion,
      record.license,
      record.containsAi,
      evaluation.status,
      marketProductionFitReasonLine(evaluation).text,
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...body].join("\r\n")}`;
}
