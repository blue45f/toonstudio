import { useId, type KeyboardEvent } from "react";

import {
  BILLING_BADGE_LABELS_KO,
  type InfraDiagramTabSpec,
  type InfraSvgEdge,
  type InfraSvgNode,
} from "./studio-infra-architecture-diagrams";

interface AnchorPoint {
  readonly x: number;
  readonly y: number;
}

function resolveEdgePoints(
  from: InfraSvgNode,
  to: InfraSvgNode,
): { readonly start: AnchorPoint; readonly end: AnchorPoint; readonly mid: AnchorPoint } {
  const fromCx = from.x + from.width / 2;
  const fromCy = from.y + from.height / 2;
  const toCx = to.x + to.width / 2;
  const toCy = to.y + to.height / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  let start: AnchorPoint;
  let end: AnchorPoint;

  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx >= 0) {
      start = { x: from.x + from.width, y: fromCy };
      end = { x: to.x, y: toCy };
    } else {
      start = { x: from.x, y: fromCy };
      end = { x: to.x + to.width, y: toCy };
    }
  } else if (dy >= 0) {
    start = { x: fromCx, y: from.y + from.height };
    end = { x: toCx, y: to.y };
  } else {
    start = { x: fromCx, y: from.y };
    end = { x: toCx, y: to.y + to.height };
  }

  return {
    start,
    end,
    mid: {
      x: Math.round((start.x + end.x) / 2),
      y: Math.round((start.y + end.y) / 2),
    },
  };
}

function buildCurvedPath(start: AnchorPoint, end: AnchorPoint): string {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const cx = Math.round(start.x + dx * 0.5);
    return `M ${start.x} ${start.y} C ${cx} ${start.y}, ${cx} ${end.y}, ${end.x} ${end.y}`;
  }
  const cy = Math.round(start.y + dy * 0.5);
  return `M ${start.x} ${start.y} C ${start.x} ${cy}, ${end.x} ${cy}, ${end.x} ${end.y}`;
}

export interface StudioInfraArchitectureDiagramProps {
  readonly diagram: InfraDiagramTabSpec;
  readonly selectedNodeId: string;
  readonly onSelectNode: (nodeId: string) => void;
}

export function StudioInfraArchitectureDiagram({
  diagram,
  selectedNodeId,
  onSelectNode,
}: StudioInfraArchitectureDiagramProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const descId = `${uid}-desc`;
  const arrowDefaultId = `${uid}-arrow-default`;
  const arrowPrimaryId = `${uid}-arrow-primary`;
  const arrowGuardId = `${uid}-arrow-guard`;

  const nodeMap = new Map<string, InfraSvgNode>(
    diagram.nodes.map((node) => [node.id, node]),
  );

  const handleNodeKeyDown = (event: KeyboardEvent<SVGGElement>, nodeId: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectNode(nodeId);
    }
  };

  const markerForEdge = (edge: InfraSvgEdge): string => {
    if (edge.accent === "primary") return `url(#${arrowPrimaryId})`;
    if (edge.accent === "guard") return `url(#${arrowGuardId})`;
    return `url(#${arrowDefaultId})`;
  };

  return (
    <div className="w-full overflow-x-auto overscroll-contain">
      <svg
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
        viewBox={`0 0 ${diagram.viewBoxWidth} ${diagram.viewBoxHeight}`}
        className="infra-svg min-w-[680px]"
      >
        <title id={titleId}>{diagram.titleKo}</title>
        <desc id={descId}>{diagram.ariaSummaryKo}</desc>

        <defs>
          <marker
            id={arrowDefaultId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--infra-ink-3)" />
          </marker>
          <marker
            id={arrowPrimaryId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--infra-forest)" />
          </marker>
          <marker
            id={arrowGuardId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--infra-crimson)" />
          </marker>
        </defs>

        {/* 계층 스윔레인 영역 */}
        {diagram.zones.map((zone) => (
          <g key={zone.id}>
            <rect
              x={zone.x}
              y={zone.y}
              width={zone.width}
              height={zone.height}
              rx={16}
              className="infra-svg__zone"
            />
            <text
              x={zone.x + 14}
              y={zone.y + 22}
              className="infra-svg__zone-label"
            >
              {zone.labelKo}
            </text>
          </g>
        ))}

        {/* 방향성 연결선 */}
        {diagram.edges.map((edge) => {
          const from = nodeMap.get(edge.fromId);
          const to = nodeMap.get(edge.toId);
          if (!from || !to) return null;
          const { start, end, mid } = resolveEdgePoints(from, to);
          const pillWidth = Math.max(66, Math.min(138, edge.labelKo.length * 7.2 + 16));
          return (
            <g key={edge.id}>
              <path
                d={buildCurvedPath(start, end)}
                className="infra-svg__edge"
                data-accent={edge.accent ?? "muted"}
                strokeDasharray={edge.dashed ? "5 4" : undefined}
                markerEnd={markerForEdge(edge)}
              />
              <rect
                x={mid.x - pillWidth / 2}
                y={mid.y - 10}
                width={pillWidth}
                height={19}
                rx={9.5}
                className="infra-svg__edge-label-bg"
              />
              <text
                x={mid.x}
                y={mid.y + 3}
                textAnchor="middle"
                className="infra-svg__edge-label"
              >
                {edge.labelKo}
              </text>
            </g>
          );
        })}

        {/* 클릭·키보드 선택 가능한 아키텍처 노드 */}
        {diagram.nodes.map((node) => {
          const selected = node.id === selectedNodeId;
          const badgeLabel = BILLING_BADGE_LABELS_KO[node.badgeKind];
          const innerWidth = node.width - 24;
          const hasBar = typeof node.offloadPercent === "number";
          const barY = node.y + node.height - 16;

          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={`${node.labelKo} — ${node.metricPill} (${badgeLabel})`}
              data-node-id={node.id}
              data-selected={selected ? "true" : "false"}
              data-badge={node.badgeKind}
              className="infra-atelier__svg-node"
              onClick={() => onSelectNode(node.id)}
              onKeyDown={(event) => handleNodeKeyDown(event, node.id)}
            >
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={12}
                className="infra-svg__node-rect"
              />

              {/* 과금 안전 배지 */}
              <rect
                x={node.x + 12}
                y={node.y + 10}
                width={Math.min(innerWidth, Math.max(92, badgeLabel.length * 6.8 + 16))}
                height={18}
                rx={9}
                className="infra-svg__pill-bg"
                data-badge={node.badgeKind}
              />
              <text
                x={node.x + 20}
                y={node.y + 22.5}
                className="infra-svg__pill-text"
              >
                {badgeLabel}
              </text>

              {/* 노드 제목 & 부제 */}
              <text
                x={node.x + 12}
                y={node.y + 46}
                className="infra-svg__node-title"
              >
                {node.labelKo}
              </text>
              <text
                x={node.x + 12}
                y={node.y + 64}
                className="infra-svg__node-sub"
              >
                {node.subLabelKo}
              </text>

              {/* 핵심 지표 텍스트 */}
              <text
                x={node.x + 12}
                y={hasBar ? barY - 6 : node.y + node.height - 14}
                className="infra-svg__pill-text"
              >
                {node.metricPill}
              </text>

              {/* 오프로드 비율 막대 */}
              {hasBar ? (
                <>
                  <rect
                    x={node.x + 12}
                    y={barY}
                    width={innerWidth}
                    height={6}
                    rx={3}
                    className="infra-svg__bar-track"
                  />
                  <rect
                    x={node.x + 12}
                    y={barY}
                    width={Math.max(6, Math.round((innerWidth * (node.offloadPercent ?? 0)) / 100))}
                    height={6}
                    rx={3}
                    className="infra-svg__bar-fill"
                  />
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
