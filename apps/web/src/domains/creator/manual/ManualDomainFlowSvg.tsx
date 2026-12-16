import type { ManualFiveStageId } from "./manual-workbench-model";

interface FlowNodeSpec {
  readonly id: ManualFiveStageId;
  readonly step: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly domain: "character" | "3d" | "draw" | "market" | "collab";
  readonly x: number;
}

const FLOW_NODES: readonly FlowNodeSpec[] = [
  { id: "serial-plan", step: "01", labelKo: "기획·콘티", labelEn: "Plan", domain: "character", x: 68 },
  { id: "serial-stage", step: "02", labelKo: "3D·소재·리서치", labelEn: "3D & Assets", domain: "3d", x: 205 },
  { id: "serial-draw", step: "03", labelKo: "작화·채색·식자", labelEn: "Draw & Text", domain: "draw", x: 342 },
  { id: "serial-review", step: "04", labelKo: "검수·연재 협업", labelEn: "Review", domain: "collab", x: 479 },
  { id: "serial-publish", step: "05", labelKo: "출고·독자 발견", labelEn: "Publish", domain: "market", x: 616 },
];

function NodeIconPath({ id, x }: { readonly id: ManualFiveStageId; readonly x: number }) {
  switch (id) {
    case "serial-plan":
      return <rect x={x - 7} y={35} width={14} height={10} rx={2} fill="none" stroke="currentColor" strokeWidth={1.6} />;
    case "serial-stage":
      return <path d={`M ${x} 33 L ${x + 7} 37 V 44 L ${x} 48 L ${x - 7} 44 V 37 Z`} fill="none" stroke="currentColor" strokeWidth={1.6} />;
    case "serial-draw":
      return <path d={`M ${x - 5} 46 L ${x + 5} 34 M ${x + 2} 34 L ${x + 6} 38`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" />;
    case "serial-review":
      return <path d={`M ${x - 6} 40 H ${x - 2} L ${x} 34 L ${x + 3} 46 L ${x + 6} 40`} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />;
    case "serial-publish":
      return <path d={`M ${x - 6} 40 L ${x - 1} 45 L ${x + 7} 35`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />;
  }
}

/**
 * 전 공정 5단계 제작 공정 커스텀 SVG 다이어그램.
 * 활성 단계와 체크 완료된 단계를 시각적으로 연결해 한눈에 흐름을 파악할 수 있다.
 */
export function ManualFiveStageFlowSvg({
  activeStageId,
  completedIds,
  isKo,
  onSelectStage,
}: {
  readonly activeStageId: ManualFiveStageId;
  readonly completedIds: ReadonlySet<ManualFiveStageId>;
  readonly isKo: boolean;
  readonly onSelectStage?: (id: ManualFiveStageId) => void;
}) {
  return (
    <svg
      viewBox="0 0 684 96"
      role="img"
      aria-label={isKo ? "5단계 웹툰 제작 공정 도식" : "5-stage webtoon production diagram"}
      className="manual-serial-svg"
    >
      <line x1={68} y1={40} x2={616} y2={40} className="manual-serial-track-line" />
      {FLOW_NODES.slice(0, -1).map((node, index) => {
        const next = FLOW_NODES[index + 1]!;
        const isDoneEdge = completedIds.has(node.id);
        return (
          <line
            key={`edge-${node.id}`}
            x1={node.x + 22}
            y1={40}
            x2={next.x - 22}
            y2={40}
            className={isDoneEdge ? "manual-serial-edge-done" : "manual-serial-edge"}
          />
        );
      })}
      {FLOW_NODES.map((node) => {
        const active = node.id === activeStageId;
        const done = completedIds.has(node.id);
        return (
          <g
            key={node.id}
            data-manual-domain={node.domain}
            data-active={active ? "true" : "false"}
            data-done={done ? "true" : "false"}
            className="manual-serial-node"
            onClick={() => onSelectStage?.(node.id)}
            style={onSelectStage ? { cursor: "pointer" } : undefined}
          >
            <circle cx={node.x} cy={40} r={20} className="manual-serial-node-ring" />
            <NodeIconPath id={node.id} x={node.x} />
            <text x={node.x} y={13} textAnchor="middle" className="manual-serial-node-step">
              {node.step}
            </text>
            <text x={node.x} y={78} textAnchor="middle" className="manual-serial-node-label">
              {isKo ? node.labelKo : node.labelEn}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
