import type {
  CharacterRelationEdge,
  ExtractedCharacter,
} from "./reverse-analysis-types";

export interface ReverseRelationGraphSvgProps {
  readonly characters: readonly ExtractedCharacter[];
  readonly relations: readonly CharacterRelationEdge[];
}

interface GraphNode {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly count: number;
  readonly basis: ExtractedCharacter["basis"];
}

export function ReverseRelationGraphSvg({
  characters,
  relations,
}: ReverseRelationGraphSvgProps) {
  const visibleCharacters = characters.slice(0, 10);
  if (visibleCharacters.length === 0) {
    return (
      <p className="py-6 text-sm text-[var(--color-fg-2)] [word-break:keep-all]">
        표시할 인물 관계가 아직 없어요. 회차 대사나 원고를 넣고 역분석을 실행해 주세요.
      </p>
    );
  }

  const width = 560;
  const height = 300;
  const cx = width / 2;
  const cy = height / 2;
  const ringRadius = visibleCharacters.length <= 2 ? 96 : 112;
  const maxMentions = Math.max(1, ...visibleCharacters.map((c) => c.mentionCount));

  const nodes: GraphNode[] = visibleCharacters.map((character, index) => {
    const angle = (Math.PI * 2 * index) / visibleCharacters.length - Math.PI / 2;
    const x = visibleCharacters.length === 1 ? cx : Math.round(cx + Math.cos(angle) * ringRadius);
    const y = visibleCharacters.length === 1 ? cy : Math.round(cy + Math.sin(angle) * ringRadius);
    const radius = Math.round(18 + (character.mentionCount / maxMentions) * 12);
    return {
      id: character.id,
      name: character.name,
      x,
      y,
      radius,
      count: character.mentionCount,
      basis: character.basis,
    };
  });

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const visibleEdges = relations.filter(
    (edge) => nodeById.has(edge.fromCharacterId) && nodeById.has(edge.toCharacterId),
  );
  const maxCoOccur = Math.max(1, ...visibleEdges.map((edge) => edge.coOccurrenceCount));

  return (
    <div className="w-full overflow-x-auto border-b border-[var(--color-line)] pb-4">
      <svg
        aria-label="인물 동시 출현 관계망 그래프"
        className="mx-auto block h-auto w-full max-w-[560px]"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        <title>인물 동시 출현 관계망 (실측)</title>
        <desc>
          {visibleCharacters.length}명의 인물과 {visibleEdges.length}개의 동시 출현 연결을 원형 배치로 보여줘요.
        </desc>
        <rect
          fill="var(--color-canvas)"
          height={height - 2}
          rx={10}
          stroke="var(--color-line)"
          strokeWidth={1}
          width={width - 2}
          x={1}
          y={1}
        />
        {visibleEdges.map((edge) => {
          const from = nodeById.get(edge.fromCharacterId);
          const to = nodeById.get(edge.toCharacterId);
          if (!from || !to) return null;
          const strokeWidth = 1.5 + (edge.coOccurrenceCount / maxCoOccur) * 3.5;
          const midX = Math.round((from.x + to.x) / 2);
          const midY = Math.round((from.y + to.y) / 2);
          return (
            <g key={`${edge.fromCharacterId}:${edge.toCharacterId}`}>
              <line
                stroke="var(--color-cool)"
                strokeOpacity={0.78}
                strokeWidth={strokeWidth}
                x1={from.x}
                x2={to.x}
                y1={from.y}
                y2={to.y}
              />
              <rect
                fill="var(--color-panel)"
                height={18}
                rx={4}
                stroke="var(--color-line-strong)"
                strokeWidth={0.8}
                width={28}
                x={midX - 14}
                y={midY - 9}
              />
              <text
                dominantBaseline="central"
                fill="var(--color-fg)"
                fontSize={10}
                fontWeight={700}
                textAnchor="middle"
                x={midX}
                y={midY}
              >
                {edge.coOccurrenceCount}회
              </text>
            </g>
          );
        })}
        {nodes.map((node) => (
          <g key={node.id}>
            <circle
              cx={node.x}
              cy={node.y}
              fill="var(--color-panel)"
              r={node.radius}
              stroke={node.basis === "measured" ? "var(--color-accent)" : "var(--color-line-strong)"}
              strokeDasharray={node.basis === "measured" ? undefined : "4 3"}
              strokeWidth={2.2}
            />
            <text
              dominantBaseline="central"
              fill="var(--color-fg)"
              fontSize={12}
              fontWeight={700}
              textAnchor="middle"
              x={node.x}
              y={node.y - 3}
            >
              {node.name.length > 5 ? `${node.name.slice(0, 4)}…` : node.name}
            </text>
            <text
              dominantBaseline="central"
              fill="var(--color-fg-2)"
              fontSize={10}
              textAnchor="middle"
              x={node.x}
              y={node.y + 11}
            >
              {node.count}회
            </text>
          </g>
        ))}
      </svg>
      <p className="mt-2 text-center text-xs text-[var(--color-fg-2)] [word-break:keep-all]">
        실선 원 = 실측 인물(등록·화자 표기) · 점선 원 = 추정 인물(문장 패턴) · 선 두께 = 동시 출현 횟수
      </p>
    </div>
  );
}
