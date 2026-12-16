import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type ServiceCapabilityFilterState = "all" | "available" | "degraded" | "unavailable";

const VALID_STATES: readonly ServiceCapabilityFilterState[] = [
  "all",
  "available",
  "degraded",
  "unavailable",
];

export interface ServiceStatusCsvRow {
  key: string;
  label: string;
  state: string;
  description: string;
}

export function parseServiceStatusFilterParam(raw: string | null): ServiceCapabilityFilterState {
  if (raw && (VALID_STATES as readonly string[]).includes(raw)) {
    return raw as ServiceCapabilityFilterState;
  }
  return "all";
}

export function parseServiceStatusQueryParam(raw: string | null): string {
  if (!raw) return "";
  return raw.trim().slice(0, 80);
}

export function buildServiceStatusCsv(
  rows: readonly ServiceStatusCsvRow[],
  checkedAt: string | undefined,
  locale: "ko" | "en",
): string {
  const headers =
    locale === "en"
      ? ["Capability Key", "Feature", "Status", "Description", "Checked At"]
      : ["기능 키", "기능명", "상태", "설명", "확인 시각"];
  const csvRows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      escapeCsvCell(row.key),
      escapeCsvCell(row.label),
      escapeCsvCell(row.state),
      escapeCsvCell(row.description),
      escapeCsvCell(checkedAt ?? ""),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadServiceStatusCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
