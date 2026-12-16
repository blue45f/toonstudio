import {
  INTEGRATION_GUIDE_TABS,
  MCP_CLIENT_SNIPPETS,
  type IntegrationGuideTabId,
  type McpClientSnippetId,
  type PLUGIN_FORMAT_SPECS,
} from "./integrations-guide-data";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export function parseIntegrationsTabParam(raw: string | null): IntegrationGuideTabId {
  if (raw && INTEGRATION_GUIDE_TABS.some((tab) => tab.id === raw)) {
    return raw as IntegrationGuideTabId;
  }
  return "mcp";
}

export function parseIntegrationsClientParam(raw: string | null): McpClientSnippetId {
  if (raw && MCP_CLIENT_SNIPPETS.some((item) => item.clientId === raw)) {
    return raw as McpClientSnippetId;
  }
  return "claude-desktop";
}

export function buildIntegrationsFormatCsv(
  specs: typeof PLUGIN_FORMAT_SPECS,
  ko: boolean,
): string {
  const headers = ko
    ? ["형식", "지원 방향", "보존 범위·엔진", "권리·품질 검수", "상태"]
    : ["Format", "Direction", "Fidelity & Engine", "Rights & QC Gate", "Status"];
  const rows: string[][] = [headers.map((header) => escapeCsvCell(header))];

  for (const spec of specs) {
    const pick = (c: { readonly ko: string; readonly en: string }) => (ko ? c.ko : c.en);
    const statusLabel =
      spec.maturity === "current"
        ? ko
          ? "현재 지원"
          : "Live now"
        : ko
          ? "베타 확장 예정"
          : "Beta target";
    rows.push([
      escapeCsvCell(pick(spec.format)),
      escapeCsvCell(pick(spec.direction)),
      escapeCsvCell(pick(spec.fidelity)),
      escapeCsvCell(pick(spec.rightsGate)),
      escapeCsvCell(statusLabel),
    ]);
  }

  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}`;
}

export function downloadIntegrationsCsv(filename: string, csvContent: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  downloadCsvFile(filename, csvContent);
}
