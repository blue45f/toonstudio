import type { BilingualCopy, IntegrationGuideTabId } from "./integrations-guide-data";

const TOPOLOGY_NODES: readonly {
  readonly id: IntegrationGuideTabId;
  readonly y: number;
  readonly title: BilingualCopy;
  readonly routeLabel: BilingualCopy;
  readonly protocol: BilingualCopy;
}[] = [
  {
    id: "mcp",
    y: 34,
    title: { ko: "MCP 에이전트 브리지", en: "MCP Agent Bridge" },
    routeLabel: { ko: "Claude · Cursor · Blender 5.3", en: "Claude · Cursor · Blender 5.3" },
    protocol: { ko: "격리 STDIO JSON-RPC", en: "Isolated STDIO JSON-RPC" },
  },
  {
    id: "cli",
    y: 94,
    title: { ko: "스킬 · 유저 CLI", en: "Agent Skill & CLI" },
    routeLabel: { ko: "toonstudio-creator · studio:cli", en: "toonstudio-creator · studio:cli" },
    protocol: { ko: "로컬 배치 · 스킬 초기화", en: "Local batch & skill init" },
  },
  {
    id: "local-gpu",
    y: 154,
    title: { ko: "로컬 GPU · 보조 기기", en: "Local GPU & Companion" },
    routeLabel: { ko: "Ollama · /devices · /watch", en: "Ollama · /devices · /watch" },
    protocol: { ko: "외부 전송 0바이트 · 로컬 추론", en: "Zero egress · local inference" },
  },
  {
    id: "plugins",
    y: 214,
    title: { ko: "파일 왕복 · 플러그인", en: "Plugin & Roundtrip Bridge" },
    routeLabel: { ko: "PSD · CLIP · GLB · VRM · SKP", en: "PSD · CLIP · GLB · VRM · SKP" },
    protocol: { ko: "Rights BOM 출하 전 검수", en: "Rights BOM pre-export audit" },
  },
];

interface IntegrationsTopologyDiagramProps {
  readonly activeTab: IntegrationGuideTabId;
  readonly ko: boolean;
  readonly onSelectTab: (tab: IntegrationGuideTabId) => void;
}

export function IntegrationsTopologyDiagram({
  activeTab,
  ko,
  onSelectTab,
}: IntegrationsTopologyDiagramProps) {
  const pick = (copy: BilingualCopy) => (ko ? copy.ko : copy.en);
  const activeNode = TOPOLOGY_NODES.find((node) => node.id === activeTab) ?? TOPOLOGY_NODES[0];

  return (
    <article
      data-testid="integrations-topology-diagram"
      data-active-route={activeTab}
      className="ig-card ig-topology p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="font-display text-xs font-bold tracking-[0.1em] text-accent uppercase">
            LIVE SYSTEM TOPOLOGY
          </p>
          <h3 className="text-base font-bold text-fg sm:text-lg">
            {ko
              ? "ToonStudio 캔버스 ⇄ 외부 런타임·도구 데이터 경로"
              : "ToonStudio Canvas ⇄ External Runtime & Tool Data Paths"}
          </h3>
        </div>
        <span className="ig-badge" data-maturity="current">
          {pick(activeNode.protocol)}
        </span>
      </div>

      <div className="mt-4 grid items-center gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)]">
        <svg
          role="img"
          aria-label={
            ko
              ? "ToonStudio 캔버스와 MCP, CLI, 로컬 GPU, 플러그인 브리지 간 실시간 데이터 흐름도"
              : "Interactive system topology showing live highlighted paths between ToonStudio Canvas and MCP, CLI, Local GPU, and Plugin bridges"
          }
          viewBox="0 0 640 248"
          className="w-full overflow-visible"
          focusable="false"
        >
          <rect
            x="12"
            y="62"
            width="174"
            height="124"
            rx="16"
            fill="var(--color-panel)"
            stroke="var(--color-accent)"
            strokeWidth="2"
          />
          <text x="28" y="96" fill="var(--color-accent)" fontSize="11" fontWeight="700">
            LOCAL AUTHORITY
          </text>
          <text x="28" y="120" fill="var(--color-fg)" fontSize="15" fontWeight="700">
            ToonStudio Canvas
          </text>
          <text x="28" y="142" fill="var(--color-fg-2)" fontSize="11.5">
            SQLite WASM · OPFS
          </text>
          <text x="28" y="162" fill="var(--color-good)" fontSize="11.5" fontWeight="600">
            Rights BOM Guard
          </text>

          <rect
            x="236"
            y="94"
            width="82"
            height="60"
            rx="14"
            fill="var(--color-card)"
            stroke="var(--color-line-strong)"
            strokeWidth="1.5"
          />
          <text x="277" y="120" textAnchor="middle" fill="var(--color-fg)" fontSize="13" fontWeight="700">
            ⇄
          </text>
          <text x="277" y="139" textAnchor="middle" fill="var(--color-fg-2)" fontSize="10.5" fontWeight="600">
            Bridge
          </text>
          <line
            x1="186"
            y1="124"
            x2="236"
            y2="124"
            stroke="var(--color-accent)"
            strokeWidth="2.5"
          />

          {TOPOLOGY_NODES.map((node) => {
            const isActive = activeTab === node.id;
            const pathD = `M 318 124 C 354 124, 356 ${node.y}, 392 ${node.y}`;
            return (
              <g key={node.id} data-topology-node={node.id} data-active={isActive ? "true" : "false"}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={isActive ? "var(--color-accent)" : "var(--color-line-strong)"}
                  strokeWidth={isActive ? "3" : "1.5"}
                  strokeDasharray={isActive ? undefined : "4 4"}
                />
                <circle
                  cx="392"
                  cy={node.y}
                  r={isActive ? "5" : "3.5"}
                  fill={isActive ? "var(--color-accent)" : "var(--color-line-strong)"}
                />
                <rect
                  x="402"
                  y={node.y - 22}
                  width="226"
                  height="44"
                  rx="11"
                  fill={isActive ? "var(--color-accent-soft)" : "var(--color-panel)"}
                  stroke={isActive ? "var(--color-accent)" : "var(--color-line)"}
                  strokeWidth={isActive ? "2" : "1"}
                />
                <text
                  x="416"
                  y={node.y - 3}
                  fill="var(--color-fg)"
                  fontSize="12"
                  fontWeight="700"
                >
                  {pick(node.title)}
                </text>
                <text
                  x="416"
                  y={node.y + 13}
                  fill={isActive ? "var(--color-accent)" : "var(--color-fg-3)"}
                  fontSize="10.5"
                  fontWeight="600"
                >
                  {pick(node.routeLabel)}
                </text>
              </g>
            );
          })}
        </svg>

        <div
          className="grid gap-2"
          role="group"
          aria-label={ko ? "토폴로지 경로 강조 선택" : "Highlight topology route"}
        >
          {TOPOLOGY_NODES.map((node) => {
            const isActive = activeTab === node.id;
            return (
              <button
                key={node.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectTab(node.id)}
                className="ig-topology-node-btn"
              >
                <span className="text-xs font-bold text-fg">{pick(node.title)}</span>
                <span className="text-xs text-fg-3">{pick(node.protocol)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );
}
