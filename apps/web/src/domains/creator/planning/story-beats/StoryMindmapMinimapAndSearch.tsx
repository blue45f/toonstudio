/**
 * 마인드맵 한국어 실시간 카드 검색 · 서사 그래프 건강도 · Tarjan SCC 순환/최장 스파인 위상 진단 ·
 * 스펙트럼 그래프 라플라시안(L = D - A) 피들러 고유값(λ₂ 대수적 연결도) 4막 군집 분할 ·
 * Brandes 최단경로 매개 중심성(O(VE)) & Hopcroft-Tarjan 단일 병목 단절점 보강 ·
 * Tutte 조화 무게중심 무겹침 임베딩 · Sugiyama 간선 교차 최소화 정렬 ·
 * Mermaid(.mmd) / OPML 2.0(.opml) / GraphML(.graphml) / JSON Canvas 1.0(.canvas) / Graphviz(.dot) 출고 · 미니맵 레이더.
 */
import { Activity, Compass, Download, GitCommitHorizontal, LayoutGrid, Network, Search, ShieldPlus } from "lucide-react";
import { useMemo } from "react";
import type { SpatialBoardNode, SpatialQuickArrow } from "../studio-spatial-story-board-canvas";
import {
  analyzeMindmapBetweennessAndArticulation,
  exportMindmapToGraphvizDot,
  reinforceMindmapArticulationRedundancy,
} from "./story-mindmap-betweenness-articulation-dot";
import { analyzeMindmapCausalTopology } from "./story-mindmap-causal-topology";
import { analyzeMindmapBranchEntropyAndDeadEnds, exportMindmapBranchBalanceJson, reconnectDroppedMindmapLeafThreads } from "./story-mindmap-narrative-entropy-pacing-balancer";
import {
  analyzeMindmapSmallWorldTopology,
  exportMindmapSmallWorldJson,
  weaveSmallWorldCallbackShortcuts,
} from "./story-mindmap-smallworld-watts-strogatz";
import {
  analyzeMindmapSpectralLaplacian,
  exportMindmapToGraphMlXml,
} from "./story-mindmap-spectral-laplacian";
import {
  countMindmapEdgeCrossings,
  exportMindmapToMermaidFlowchart,
  exportMindmapToOpml2Xml,
} from "./story-mindmap-sugiyama-and-interchange";
import {
  computeTutteHarmonicMindmapLayout,
  countSpatialCardOverlaps,
  exportMindmapToJsonCanvas10,
} from "./story-mindmap-tutte-barycentric-embedder";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  MINDMAP_ARROW_RELATION_PRESETS,
  analyzeMindmapNarrativeHealth,
} from "./studio-infinite-mindmap-engine";

export interface StoryMindmapMinimapAndSearchProps {
  readonly boardTitleKo?: string;
  readonly nodes: readonly SpatialBoardNode[];
  readonly arrows: readonly SpatialQuickArrow[];
  readonly selectedNodeId: string | null;
  readonly searchQuery: string;
  readonly matchedNodeIds: ReadonlySet<string>;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly onSearchQueryChange: (nextQuery: string) => void;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onUpdateArrowLabel: (arrowId: string, labelKo: string) => void;
  readonly onUntangleCrossings?: () => void;
  readonly onApplyHarmonicLayout?: (nextNodes: readonly SpatialBoardNode[]) => void;
  readonly onReinforceArticulationBridges?: (nextArrows: readonly SpatialQuickArrow[]) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMindmapMinimapAndSearch({
  boardTitleKo = "스토리 마인드맵",
  nodes,
  arrows,
  selectedNodeId,
  searchQuery,
  matchedNodeIds,
  stageWidth,
  stageHeight,
  onSearchQueryChange,
  onSelectNode,
  onUpdateArrowLabel,
  onUntangleCrossings,
  onApplyHarmonicLayout,
  onReinforceArticulationBridges,
}: StoryMindmapMinimapAndSearchProps) {
  const health = useMemo(() => analyzeMindmapNarrativeHealth(nodes, arrows), [nodes, arrows]);
  const topology = useMemo(() => analyzeMindmapCausalTopology(nodes, arrows), [nodes, arrows]);
  const spectral = useMemo(() => analyzeMindmapSpectralLaplacian(nodes, arrows), [nodes, arrows]);
  const betweenness = useMemo(() => analyzeMindmapBetweennessAndArticulation(nodes, arrows), [nodes, arrows]);
  const smallWorld = useMemo(() => analyzeMindmapSmallWorldTopology(nodes, arrows), [nodes, arrows]);
  const branchBalance = useMemo(() => analyzeMindmapBranchEntropyAndDeadEnds(nodes, arrows), [nodes, arrows]);
  const crossingCount = useMemo(() => countMindmapEdgeCrossings(nodes, arrows), [nodes, arrows]);
  const overlapCount = useMemo(() => countSpatialCardOverlaps(nodes, 0), [nodes]);
  const spineSet = useMemo(() => new Set(topology.criticalPathNodeIds), [topology.criticalPathNodeIds]);
  const nodeTitleById = useMemo(() => new Map(nodes.map((n) => [n.id, n.titleKo])), [nodes]);

  const activeNodeOutgoingArrows = useMemo(
    () => (selectedNodeId ? arrows.filter((a) => a.fromNodeId === selectedNodeId) : []),
    [arrows, selectedNodeId],
  );

  const handleSearchEnter = () => {
    const firstMatchId = nodes.find((n) => matchedNodeIds.has(n.id))?.id;
    if (firstMatchId) onSelectNode(firstMatchId);
  };

  const safeSlug = (boardTitleKo.trim() || "story-mindmap").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");

  const handleExportMermaid = () => {
    const mmd = exportMindmapToMermaidFlowchart(boardTitleKo, nodes, arrows);
    triggerStoryTextDownload(`${safeSlug}.mmd`, mmd, "text/plain;charset=utf-8");
  };

  const handleExportOpml = () => {
    const opml = exportMindmapToOpml2Xml(boardTitleKo, nodes, arrows);
    triggerStoryTextDownload(`${safeSlug}.opml`, opml, "text/x-opml;charset=utf-8");
  };

  const handleExportGraphMl = () => {
    const gml = exportMindmapToGraphMlXml(boardTitleKo, nodes, arrows);
    triggerStoryTextDownload(`${safeSlug}.graphml`, gml, "application/graphml+xml;charset=utf-8");
  };

  const handleExportJsonCanvas = () => {
    const canvasJson = exportMindmapToJsonCanvas10(nodes, arrows);
    triggerStoryTextDownload(`${safeSlug}.canvas`, canvasJson, "application/json;charset=utf-8");
  };

  const handleExportGraphvizDot = () => {
    const dot = exportMindmapToGraphvizDot(boardTitleKo, nodes, arrows, betweenness);
    triggerStoryTextDownload(`${safeSlug}.dot`, dot, "text/vnd.graphviz;charset=utf-8");
  };

  const handleHarmonicLayout = () => {
    if (!onApplyHarmonicLayout || nodes.length <= 1) return;
    const embedded = computeTutteHarmonicMindmapLayout(nodes, arrows, { stageWidth, stageHeight });
    onApplyHarmonicLayout(embedded.nodes);
  };

  const handleReinforceBridges = () => {
    if (!onReinforceArticulationBridges || betweenness.articulationNodeIds.length === 0) return;
    const reinforced = reinforceMindmapArticulationRedundancy(nodes, arrows);
    if (reinforced.addedBridgeArrows.length > 0) {
      onReinforceArticulationBridges(reinforced.nextArrows);
    }
  };

  const spineRootId = topology.criticalPathNodeIds[0] ?? topology.hubNodeId;

  return (
    <div
      data-testid="mindmap-radar-and-search-bar"
      className="grid gap-2.5 rounded-xl border border-line bg-card p-3 text-xs md:grid-cols-[minmax(0,1fr)_12.5rem]"
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-11 min-w-[13rem] flex-1 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5">
            <Search className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <input
              type="search"
              data-testid="mindmap-search-input"
              aria-label="마인드맵 카드 검색"
              value={searchQuery}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSearchEnter();
                }
              }}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="카드 제목·본문·렌즈 태그 검색 후 Enter로 이동"
              className="min-h-11 w-full bg-transparent text-xs text-fg focus:outline-none"
            />
          </label>

          {searchQuery.trim() ? (
            <span data-testid="mindmap-search-count" className="rounded-md border border-accent/40 bg-accent-soft px-2 py-1 font-semibold text-accent tabular-nums">
              {matchedNodeIds.size}건 일치
            </span>
          ) : null}

          <span data-testid="mindmap-narrative-health-badge" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-fg-2 tabular-nums">
            <Activity className="size-3.5 text-accent" aria-hidden="true" />
            <span>{health.summaryKo}</span>
          </span>

          <span
            data-testid="mindmap-topology-spine-badge"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-semibold tabular-nums ${
              topology.cycleCount > 0 ? "border-warn/45 bg-warn/10 text-warn" : "border-line bg-panel text-fg-2"
            }`}
          >
            <span>{topology.summaryKo} · 교차 {crossingCount}건</span>
          </span>

          <span
            data-testid="mindmap-harmonic-overlap-badge"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-semibold tabular-nums ${
              overlapCount > 0 ? "border-warn/45 bg-warn/10 text-warn" : "border-good/45 bg-good/10 text-good"
            }`}
          >
            <span>카드 겹침 {overlapCount}건</span>
          </span>

          <span
            data-testid="mindmap-spectral-lambda2-badge"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2.5 font-semibold text-accent tabular-nums"
          >
            <span>λ₂={spectral.algebraicConnectivityLambda2} · 브리지 {spectral.actBridgeArrowIds.length}개</span>
          </span>

          <span
            data-testid="mindmap-betweenness-articulation-badge"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-semibold tabular-nums ${
              betweenness.articulationNodeIds.length > 0
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            <span>단절 병목 {betweenness.articulationNodeIds.length}곳 · 복원력 {betweenness.plotResilienceScore}점</span>
          </span>
          <span
            data-testid="mindmap-smallworld-sigma-badge"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 font-semibold text-fg-2 tabular-nums"
          >
            <span>{smallWorld.summaryKo}</span>
          </span>
          <span data-testid="mindmap-branch-balance-badge" className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-semibold tabular-nums ${branchBalance.needsLeafReconnection ? "border-warn/45 bg-warn/10 text-warn" : "border-good/45 bg-good/10 text-good"}`}>
            <span>{branchBalance.summaryKo}</span>
          </span>

          {spineRootId ? (
            <button type="button" data-testid="mindmap-focus-spine-root-btn" onClick={() => onSelectNode(spineRootId)} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Compass className="size-3.5 text-accent" aria-hidden="true" />
              <span>스파인 기점 이동</span>
            </button>
          ) : null}

          {onReinforceArticulationBridges && betweenness.articulationNodeIds.length > 0 ? (
            <button
              type="button"
              data-testid="mindmap-reinforce-articulation-btn"
              onClick={handleReinforceBridges}
              className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
            >
              <ShieldPlus className="size-3.5" aria-hidden="true" />
              <span>단절 병목 우회선 보강</span>
            </button>
          ) : null}

          {onUntangleCrossings ? (
            <button
              type="button"
              data-testid="mindmap-sugiyama-untangle-btn"
              disabled={nodes.length <= 1}
              onClick={onUntangleCrossings}
              className={`${BTN} border-accent/45 bg-accent-soft text-accent`}
            >
              <Network className="size-3.5" aria-hidden="true" />
              <span>교차 최소화 정렬</span>
            </button>
          ) : null}

          {onApplyHarmonicLayout ? (
            <button
              type="button"
              data-testid="mindmap-tutte-harmonic-btn"
              disabled={nodes.length <= 1}
              onClick={handleHarmonicLayout}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <LayoutGrid className="size-3.5 text-accent" aria-hidden="true" />
              <span>조화 무겹침 정렬</span>
            </button>
          ) : null}

          <button type="button" data-testid="mindmap-export-jsoncanvas-btn" disabled={nodes.length === 0} onClick={handleExportJsonCanvas} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>옵시디언(.canvas)</span>
          </button>

          <button type="button" data-testid="mindmap-export-graphviz-dot-btn" disabled={nodes.length === 0} onClick={handleExportGraphvizDot} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>Graphviz(.dot)</span>
          </button>

          <button type="button" data-testid="mindmap-export-mermaid-btn" disabled={nodes.length === 0} onClick={handleExportMermaid} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>Mermaid(.mmd)</span>
          </button>

          <button type="button" data-testid="mindmap-export-opml-btn" disabled={nodes.length === 0} onClick={handleExportOpml} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>아웃라인(.opml)</span>
          </button>

          {onReinforceArticulationBridges && smallWorld.needsCallbackShortcut ? (
            <button
              type="button"
              data-testid="mindmap-weave-smallworld-shortcut-btn"
              onClick={() => {
                const woven = weaveSmallWorldCallbackShortcuts(nodes, arrows);
                if (woven.addedCount > 0) {
                  onReinforceArticulationBridges(woven.nextArrows);
                }
              }}
              className={`${BTN} border-accent/45 bg-accent-soft text-accent`}
            >
              <ShieldPlus className="size-3.5" aria-hidden="true" />
              <span>삼각 복선 콜백 지름길</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="mindmap-export-smallworld-json-btn"
            disabled={nodes.length === 0}
            onClick={() =>
              triggerStoryTextDownload(
                `${safeSlug}.smallworld.json`,
                exportMindmapSmallWorldJson(boardTitleKo, nodes, arrows),
                "application/json;charset=utf-8",
              )
            }
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>스몰월드(.json)</span>
          </button>
          {onReinforceArticulationBridges && branchBalance.needsLeafReconnection ? (
            <button type="button" data-testid="mindmap-reconnect-dropped-leaves-btn" onClick={() => { const res = reconnectDroppedMindmapLeafThreads(nodes, arrows); if (res.reconnectedCount > 0) onReinforceArticulationBridges(res.nextArrows); }} className={`${BTN} border-warn/50 bg-warn/10 text-warn`}>
              <ShieldPlus className="size-3.5" aria-hidden="true" />
              <span>방치 분기 결말 합류 ({branchBalance.droppedLeafNodeIds.length}곳)</span>
            </button>
          ) : null}
          <button type="button" data-testid="mindmap-export-branch-balance-json-btn" disabled={nodes.length === 0} onClick={() => triggerStoryTextDownload(`${safeSlug}.branch-balance.json`, exportMindmapBranchBalanceJson(boardTitleKo, nodes, arrows), "application/json;charset=utf-8")} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>분기 수렴표(.json)</span>
          </button>
          <button type="button" data-testid="mindmap-export-graphml-btn" disabled={nodes.length === 0} onClick={handleExportGraphMl} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>GraphML(.graphml)</span>
          </button>
        </div>

        {activeNodeOutgoingArrows.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <span className="inline-flex items-center gap-1 font-semibold text-fg-2">
              <GitCommitHorizontal className="size-3.5 text-accent" aria-hidden="true" />
              <span>선택 카드 연결선 인과 관계</span>
            </span>
            {activeNodeOutgoingArrows.slice(0, 4).map((arrow) => {
              const targetTitle = nodeTitleById.get(arrow.toNodeId) ?? "다음 카드";
              const currentLabel = arrow.labelKo?.trim() || "연결";
              return (
                <label key={arrow.id} className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2 py-0.5">
                  <span className="max-w-[7rem] truncate text-fg-2">→ {targetTitle}</span>
                  <select
                    aria-label={`${targetTitle} 연결 인과 라벨`}
                    data-testid={`mindmap-edge-relation-${arrow.id}`}
                    value={MINDMAP_ARROW_RELATION_PRESETS.includes(currentLabel) ? currentLabel : "연결"}
                    onChange={(e) => onUpdateArrowLabel(arrow.id, e.target.value)}
                    className="min-h-9 rounded bg-card px-1.5 text-xs font-semibold text-fg"
                  >
                    {MINDMAP_ARROW_RELATION_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>{preset}</option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-fg-3 tabular-nums">
          <span>미니맵 레이더</span>
          <span>{nodes.length}장</span>
        </div>
        <svg
          role="img"
          aria-label="마인드맵 전체 카드 미니맵 레이더"
          data-testid="mindmap-minimap-svg"
          viewBox={`0 0 ${Math.max(300, stageWidth)} ${Math.max(180, stageHeight)}`}
          className="block h-20 w-full rounded-lg border border-line bg-panel"
        >
          {arrows.map((arrow) => {
            const from = nodes.find((n) => n.id === arrow.fromNodeId);
            const to = nodes.find((n) => n.id === arrow.toNodeId);
            if (!from || !to) return null;
            const onSpine = spineSet.has(from.id) && spineSet.has(to.id);
            return (
              <line
                key={arrow.id}
                x1={from.x + from.width * 0.5}
                y1={from.y + from.height * 0.5}
                x2={to.x + to.width * 0.5}
                y2={to.y + to.height * 0.5}
                stroke={onSpine ? "var(--color-accent)" : "var(--color-fg-3)"}
                strokeWidth={onSpine ? 12 : 8}
                opacity={onSpine ? 0.85 : 0.45}
              />
            );
          })}
          {nodes.map((node) => {
            const isSel = node.id === selectedNodeId;
            const isMatch = matchedNodeIds.has(node.id);
            const onSpine = spineSet.has(node.id);
            return (
              <rect
                key={node.id}
                data-testid={`minimap-node-${node.id}`}
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={16}
                onClick={() => onSelectNode(node.id)}
                fill={isSel || isMatch ? "var(--color-accent)" : "var(--color-fg-2)"}
                fillOpacity={isSel ? 0.95 : isMatch ? 0.8 : onSpine ? 0.55 : 0.32}
                stroke={onSpine ? "var(--color-accent)" : "none"}
                strokeWidth={onSpine ? 10 : 0}
                className="cursor-pointer"
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}
