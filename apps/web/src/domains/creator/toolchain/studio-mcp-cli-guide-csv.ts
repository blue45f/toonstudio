import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type ClientConfigTab = "claude" | "cursor" | "codex" | "cli";

export interface McpToolReferenceGroup {
  readonly domainKo: string;
  readonly count: number;
  readonly tools: readonly { readonly name: string; readonly summaryKo: string }[];
}

export function escapeMcpGuideCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
}

export function parseMcpClientTabParam(raw: string | null): ClientConfigTab {
  if (raw === "cursor" || raw === "codex" || raw === "cli") {
    return raw;
  }
  return "claude";
}

export function filterMcpToolGroups(
  groups: readonly McpToolReferenceGroup[],
  query: string,
): McpToolReferenceGroup[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...groups];
  return groups
    .map((group) => {
      const matched = group.tools.filter(
        (tool) =>
          tool.name.toLowerCase().includes(normalized) ||
          tool.summaryKo.toLowerCase().includes(normalized) ||
          group.domainKo.toLowerCase().includes(normalized),
      );
      return {
        ...group,
        count: matched.length,
        tools: matched,
      };
    })
    .filter((group) => group.tools.length > 0);
}

export function buildStudioMcpToolsCsv(
  groups: readonly McpToolReferenceGroup[],
  activeClient: ClientConfigTab,
): string {
  const header = ["영역분류", "MCP툴이름", "기능요약", "선택클라이언트", "프로토콜"];
  const rows = groups.flatMap((group) =>
    group.tools.map((tool) => [
      group.domainKo,
      tool.name,
      tool.summaryKo,
      activeClient,
      "JSON-RPC 2.0",
    ]),
  );
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeMcpGuideCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadStudioMcpToolsCsv(filename: string, csvContent: string): void {
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
