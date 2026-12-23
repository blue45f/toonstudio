import { useMemo, type ReactElement } from "react";

import type { BranchingCuttoonGraph, BranchingValidationReport } from "./model";

interface PositionedNode {
  readonly id: string;
  readonly title: string;
  readonly kind: "start" | "scene" | "ending";
  readonly x: number;
  readonly y: number;
  readonly hasError: boolean;
  readonly hasWarning: boolean;
}

const MAX_VISUAL_NODES = 24;
const COL_GAP = 148;
const ROW_GAP = 54;
const PAD_X = 64;
const PAD_Y = 34;

export function BranchingGraphVisualMap({
  graph,
  report,
  selectedNodeId,
  onSelectNode,
}: {
  readonly graph: BranchingCuttoonGraph;
  readonly report: BranchingValidationReport;
  readonly selectedNodeId: string;
  readonly onSelectNode: (nodeId: string, focus: boolean) => void;
}): ReactElement | null {
  const layout = useMemo(() => {
    const visible = graph.nodes.slice(0, MAX_VISUAL_NODES);
    if (visible.length === 0) return null;

    const byId = new Map(visible.map((node) => [node.id, node] as const));
    const depths = new Map<string, number>();
    const queue: string[] = [];
    if (byId.has(graph.startNodeId)) {
      depths.set(graph.startNodeId, 0);
      queue.push(graph.startNodeId);
    }
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const curDepth = depths.get(currentId) ?? 0;
      const node = byId.get(currentId);
      if (!node) continue;
      for (const choice of node.choices) {
        if (!choice.targetNodeId || !byId.has(choice.targetNodeId)) continue;
        if (!depths.has(choice.targetNodeId)) {
          depths.set(choice.targetNodeId, Math.min(6, curDepth + 1));
          queue.push(choice.targetNodeId);
        }
      }
    }
    for (const node of visible) {
      if (!depths.has(node.id)) {
        depths.set(node.id, node.kind === "ending" ? 3 : 1);
      }
    }

    const columns = new Map<number, typeof visible>();
    for (const node of visible) {
      const col = depths.get(node.id) ?? 0;
      const list = columns.get(col) ?? [];
      columns.set(col, [...list, node]);
    }

    const errorNodes = new Set(
      report.issues.filter((i) => i.severity === "error" && i.nodeId).map((i) => i.nodeId!),
    );
    const warnNodes = new Set(
      report.issues.filter((i) => i.severity === "warning" && i.nodeId).map((i) => i.nodeId!),
    );

    const maxCol = Math.max(0, ...columns.keys());
    const maxRows = Math.max(1, ...[...columns.values()].map((c) => c.length));
    const height = Math.max(108, PAD_Y * 2 + (maxRows - 1) * ROW_GAP);
    const width = Math.max(360, PAD_X * 2 + maxCol * COL_GAP + 60);

    const positioned: PositionedNode[] = [];
    for (const [col, list] of columns.entries()) {
      const colHeight = (list.length - 1) * ROW_GAP;
      const top = (height - colHeight) / 2;
      list.forEach((node, rowIndex) => {
        positioned.push({
          id: node.id,
          title: node.title.slice(0, 11),
          kind: node.kind,
          x: PAD_X + col * COL_GAP,
          y: top + rowIndex * ROW_GAP,
          hasError: errorNodes.has(node.id),
          hasWarning: warnNodes.has(node.id),
        });
      });
    }
    const posMap = new Map(positioned.map((n) => [n.id, n] as const));
    const edges: Array<{ readonly key: string; readonly d: string; readonly loop: boolean }> = [];
    for (const node of visible) {
      const from = posMap.get(node.id);
      if (!from) continue;
      for (const choice of node.choices) {
        const to = posMap.get(choice.targetNodeId);
        if (!to) continue;
        const loop = to.x <= from.x;
        const midX = (from.x + to.x) / 2;
        const d = loop
          ? `M ${from.x} ${from.y - 14} C ${from.x - 24} ${Math.min(from.y, to.y) - 34}, ${to.x + 24} ${Math.min(from.y, to.y) - 34}, ${to.x} ${to.y - 14}`
          : `M ${from.x + 42} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x - 42} ${to.y}`;
        edges.push({ key: `${node.id}:${choice.id}`, d, loop });
      }
    }

    return { width, height, positioned, edges };
  }, [graph.nodes, graph.startNodeId, report.issues]);

  if (!layout) return null;

  return (
    <div
      data-testid="branching-graph-visual-map"
      aria-hidden="true"
      className="overflow-x-auto rounded-2xl border border-line bg-card/75 px-3 py-2.5"
    >
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block h-44 min-w-[22rem] w-full sm:h-36 text-fg"
      >
        {layout.edges.map((edge) => (
          <path
            key={edge.key}
            d={edge.d}
            fill="none"
            stroke={edge.loop ? "var(--color-warn)" : "var(--color-accent)"}
            strokeOpacity={edge.loop ? "0.65" : "0.45"}
            strokeWidth="1.5"
            strokeDasharray={edge.loop ? "4 3" : undefined}
          />
        ))}
        {layout.positioned.map((node) => {
          const active = node.id === selectedNodeId;
          const stroke = node.hasError
            ? "var(--color-bad)"
            : node.hasWarning
              ? "var(--color-warn)"
              : active
                ? "var(--color-accent)"
                : "var(--color-line-strong)";
          return (
            <g
              key={node.id}
              data-testid={`branching-map-node-${node.id}`}
              onClick={() => onSelectNode(node.id, false)}
              className="cursor-pointer"
            >
              <rect
                x={node.x - 42}
                y={node.y - 16}
                width="84"
                height="32"
                rx={node.kind === "ending" ? "16" : "8"}
                fill={active ? "var(--color-accent-soft)" : "var(--color-panel)"}
                stroke={stroke}
                strokeWidth={active ? "2" : "1.2"}
              />
              <circle
                cx={node.x - 31}
                cy={node.y}
                r="3.2"
                fill={
                  node.kind === "start"
                    ? "var(--color-accent)"
                    : node.kind === "ending"
                      ? "var(--color-good)"
                      : "currentColor"
                }
              />
              <text
                x={node.x + 4}
                y={node.y + 4}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={active ? "700" : "500"}
                fill="currentColor"
              >
                {node.title || node.id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
