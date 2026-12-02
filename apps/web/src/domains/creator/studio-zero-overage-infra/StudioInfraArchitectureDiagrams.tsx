import { useId, type KeyboardEvent } from "react";

import {
  resolveInfraEdgeGeometry,
  resolveInfraNodeLayout,
  type InfraDiagramTabSpec,
  type InfraSvgEdge,
  type InfraSvgNode,
} from "./studio-infra-architecture-diagrams";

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

  const resolvedEdges = diagram.edges.flatMap((edge) => {
    const from = nodeMap.get(edge.fromId);
    const to = nodeMap.get(edge.toId);
    if (!from || !to) return [];
    return [{ edge, geometry: resolveInfraEdgeGeometry(edge, from, to) }];
  });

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
    <div className="min-w-0 w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="infra-atelier__subtle font-bold lg:hidden">
          구성도를 좌우로 밀어 보거나 아래 버튼을 눌러 규칙을 확인하세요.
        </span>
        <span className="infra-atelier__subtle font-semibold tabular-nums lg:ml-auto">
          노드 {diagram.nodes.length}개 · 연결 {diagram.edges.length}개 (클릭·Enter로 상세 규칙 확인)
        </span>
      </div>

      <div className="infra-svg-viewport min-w-0 w-full overflow-x-auto overscroll-x-contain rounded-2xl">
        <svg
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          viewBox={`0 0 ${diagram.viewBoxWidth} ${diagram.viewBoxHeight}`}
          data-own-control-size="true"
          className="infra-svg"
        >
          <title id={titleId}>{diagram.titleKo}</title>
          <desc id={descId}>{diagram.ariaSummaryKo}</desc>

          <defs>
            <marker
              id={arrowDefaultId}
              viewBox="0 0 10 10"
              refX="9"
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
              refX="9"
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
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--infra-crimson)" />
            </marker>
          </defs>

          {/* 1층: 계층 스윔레인 영역 */}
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
                y={zone.y + 24}
                className="infra-svg__zone-label"
              >
                {zone.labelKo}
              </text>
            </g>
          ))}

          {/* 2층: 방향성 연결 경로 */}
          {resolvedEdges.map(({ edge, geometry }) => (
            <path
              key={`${edge.id}-path`}
              d={geometry.pathData}
              className="infra-svg__edge"
              data-edge-id={edge.id}
              data-accent={edge.accent ?? "muted"}
              strokeDasharray={edge.dashed ? "5 4" : undefined}
              markerEnd={markerForEdge(edge)}
            />
          ))}

          {/* 3층: 클릭·키보드 선택 가능한 아키텍처 노드 */}
          {diagram.nodes.map((node) => {
            const selected = node.id === selectedNodeId;
            const layout = resolveInfraNodeLayout(node);

            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                aria-label={`${node.labelKo} — ${node.metricPill} (${layout.badgeLabel})`}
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
                  x={layout.badgeRect.x}
                  y={layout.badgeRect.y}
                  width={layout.badgeRect.width}
                  height={layout.badgeRect.height}
                  rx={10}
                  className="infra-svg__pill-bg"
                  data-badge={node.badgeKind}
                />
                <text
                  x={layout.badgeTextX}
                  y={layout.badgeTextY}
                  textAnchor="middle"
                  className="infra-svg__pill-text"
                >
                  {layout.badgeLabel}
                </text>

                {/* 노드 제목 (최대 2줄 자동 줄바꿈) */}
                <text
                  x={node.x + 12}
                  y={layout.titleStartY}
                  className="infra-svg__node-title"
                >
                  {layout.titleLines.map((line, index) => (
                    <tspan
                      key={`${node.id}-title-${index}`}
                      x={node.x + 12}
                      dy={index === 0 ? 0 : layout.titleLineHeight}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>

                {/* 노드 부제 (최대 2줄 자동 줄바꿈) */}
                <text
                  x={node.x + 12}
                  y={layout.subStartY}
                  className="infra-svg__node-sub"
                >
                  {layout.subLines.map((line, index) => (
                    <tspan
                      key={`${node.id}-sub-${index}`}
                      x={node.x + 12}
                      dy={index === 0 ? 0 : layout.subLineHeight}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>

                {/* 핵심 지표 텍스트 */}
                <text
                  x={node.x + 12}
                  y={layout.metricY}
                  className="infra-svg__metric-text"
                >
                  {node.metricPill}
                </text>

                {/* 오프로드 비율 막대 */}
                {layout.hasBar ? (
                  <>
                    <rect
                      x={node.x + 12}
                      y={layout.barY}
                      width={layout.innerWidth}
                      height={6}
                      rx={3}
                      className="infra-svg__bar-track"
                    />
                    <rect
                      x={node.x + 12}
                      y={layout.barY}
                      width={Math.max(
                        6,
                        Math.round((layout.innerWidth * (node.offloadPercent ?? 0)) / 100),
                      )}
                      height={6}
                      rx={3}
                      className="infra-svg__bar-fill"
                    />
                  </>
                ) : null}
              </g>
            );
          })}

          {/* 4층: 복도 배치 엣지 라벨 필 (노드 카드 테두리와 겹치지 않도록 최상단 렌더) */}
          {resolvedEdges.map(({ edge, geometry }) => (
            <g key={`${edge.id}-label`} data-edge-label-id={edge.id}>
              <rect
                x={geometry.pillRect.x}
                y={geometry.pillRect.y}
                width={geometry.pillRect.width}
                height={geometry.pillRect.height}
                rx={11}
                className="infra-svg__edge-label-bg"
              />
              <text
                x={geometry.labelAnchor.x}
                y={geometry.labelAnchor.y + 3.5}
                textAnchor="middle"
                className="infra-svg__edge-label"
              >
                {edge.labelKo}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
