export type ClientConfigTab = "claude" | "cursor" | "codex" | "cli";

export interface McpToolReferenceGroup {
  readonly domainKo: string;
  readonly count: number;
  readonly tools: readonly { readonly name: string; readonly summaryKo: string }[];
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMcpGuideCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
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
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
