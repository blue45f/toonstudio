import {
  resourceSourceAuthLabel,
  resourceSourceCostLabel,
  resourceSourceImportLabel,
  resourceSourceIntegrationLabel,
  resourceSourceRightsLabel,
  type ResourceSource,
  type ResourceSourceCommercialStatus,
} from "./sources";
import { escapeCsvCell } from "@/shared/lib/csv";

export const COMMERCIAL_STATUS_OPTIONS: readonly ResourceSourceCommercialStatus[] = [
  "상업 핵심 후보",
  "조건부 상업 이용",
  "계약 후 이용",
  "비상업·내부 검토",
  "운영 제외",
];

export function escapeSourcesCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
}

export function parseCommercialStatusParam(raw: string | null): ResourceSourceCommercialStatus | "all" {
  if (raw && (COMMERCIAL_STATUS_OPTIONS as readonly string[]).includes(raw)) {
    return raw as ResourceSourceCommercialStatus;
  }
  return "all";
}

export function buildResourceSourcesCsv(rows: readonly ResourceSource[]): string {
  const header = [
    "제공처명",
    "분야",
    "상태",
    "비용구분",
    "상업판정",
    "연동상태",
    "인증방식",
    "권리판정",
    "제품반입",
    "약관검토일",
    "기능경로",
    "공식URL",
  ];
  const dataRows = rows.map((source) => [
    source.name,
    source.category,
    source.status,
    resourceSourceCostLabel(source),
    source.commercial,
    resourceSourceIntegrationLabel(source),
    resourceSourceAuthLabel(source),
    resourceSourceRightsLabel(source),
    resourceSourceImportLabel(source),
    source.termsReviewedAt || "",
    source.productRoute || "",
    source.url,
  ]);
  const lines = [header, ...dataRows].map((cols) => cols.map(escapeSourcesCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
