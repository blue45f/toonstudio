const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export type ServiceCapabilityFilterState = "all" | "available" | "degraded" | "unavailable";

const VALID_STATES: readonly ServiceCapabilityFilterState[] = [
  "all",
  "available",
  "degraded",
  "unavailable",
];

function sanitizeCsvCell(value: string | number | boolean): string {
  const raw = String(value ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const csvRows: string[][] = [headers.map((header) => sanitizeCsvCell(header))];

  for (const row of rows) {
    csvRows.push([
      sanitizeCsvCell(row.key),
      sanitizeCsvCell(row.label),
      sanitizeCsvCell(row.state),
      sanitizeCsvCell(row.description),
      sanitizeCsvCell(checkedAt ?? ""),
    ]);
  }

  return `\uFEFF${csvRows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadServiceStatusCsv(filename: string, csvContent: string): void {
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
