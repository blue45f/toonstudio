import type { EnvironmentCapability } from "./environment-capabilities";

export type EnvironmentFilter = "all" | "ready" | "unsupported";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeEnvironmentCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseEnvironmentFilterParam(raw: string | null): EnvironmentFilter {
  if (raw === "ready" || raw === "unsupported") {
    return raw;
  }
  return "all";
}

export function filterEnvironmentCapabilities(
  capabilities: readonly EnvironmentCapability[],
  filter: EnvironmentFilter,
): EnvironmentCapability[] {
  if (filter === "ready") return capabilities.filter((item) => item.supported);
  if (filter === "unsupported") return capabilities.filter((item) => !item.supported);
  return [...capabilities];
}

export function buildEnvironmentDiagnosticsCsv(
  capabilities: readonly EnvironmentCapability[],
  pwaStatus: string,
): string {
  const header = ["기능ID", "기능명", "지원상태", "활용용도", "권장조치", "PWA설치상태"];
  const rows = capabilities.map((cap) => [
    cap.id,
    cap.title,
    cap.supported ? "사용가능" : "점검필요",
    cap.purpose,
    cap.fix,
    pwaStatus,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeEnvironmentCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadEnvironmentCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
