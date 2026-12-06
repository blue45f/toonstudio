import type { BranchingCuttoonGraph, BranchingValidationReport } from "./model";

export type BranchingTopologyModeId =
  | "diamond-convergence"
  | "multi-ending-tree"
  | "affection-state-gate";

export type BranchingAuditRuleId =
  | "deadend-zero-check"
  | "choice-reach-balance"
  | "memory-flag-budget";

export type BranchingLabMode = "edit" | "play";

const VALID_TOPOLOGIES: ReadonlySet<BranchingTopologyModeId> = new Set([
  "diamond-convergence",
  "multi-ending-tree",
  "affection-state-gate",
]);

const VALID_AUDITS: ReadonlySet<BranchingAuditRuleId> = new Set([
  "deadend-zero-check",
  "choice-reach-balance",
  "memory-flag-budget",
]);

export function parseBranchingLabQuery(search: string): {
  readonly mode: BranchingLabMode;
  readonly topologyMode: BranchingTopologyModeId;
  readonly auditRule: BranchingAuditRuleId;
} {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const modeRaw = params.get("mode");
  const topologyRaw = params.get("topology") as BranchingTopologyModeId | null;
  const auditRaw = params.get("audit") as BranchingAuditRuleId | null;
  return {
    mode: modeRaw === "play" ? "play" : "edit",
    topologyMode: topologyRaw && VALID_TOPOLOGIES.has(topologyRaw) ? topologyRaw : "diamond-convergence",
    auditRule: auditRaw && VALID_AUDITS.has(auditRaw) ? auditRaw : "deadend-zero-check",
  };
}

export function escapeBranchingCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildBranchingCuttoonNodesCsv(
  graph: BranchingCuttoonGraph,
  report: BranchingValidationReport,
  topologyMode: BranchingTopologyModeId,
  auditRule: BranchingAuditRuleId,
): string {
  const rows: string[][] = [
    [
      "graphTitle",
      "topologyMode",
      "auditRule",
      "nodeId",
      "kind",
      "title",
      "cutCount",
      "choiceCount",
      "targetNodeIds",
      "issueCount",
    ],
  ];
  for (const node of graph.nodes) {
    const nodeIssues = report.issues.filter((issue) => issue.nodeId === node.id).length;
    const targets = node.choices
      .map((choice) => choice.targetNodeId)
      .filter(Boolean)
      .join(" | ");
    rows.push([
      graph.title,
      topologyMode,
      auditRule,
      node.id,
      node.kind,
      node.title,
      String(node.cutIds.length),
      String(node.choices.length),
      targets,
      String(nodeIssues),
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeBranchingCsvCell).join(",")).join("\r\n")}`;
}
