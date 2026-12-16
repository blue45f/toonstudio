import type { EnvironmentCapability } from "./environment-capabilities";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type EnvironmentFilter = "all" | "ready" | "unsupported";

export function escapeEnvironmentCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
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
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
