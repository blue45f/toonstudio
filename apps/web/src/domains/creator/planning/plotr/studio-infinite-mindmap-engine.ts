import {
  type SpatialBoardNode,
  type SpatialQuickArrow,
  type Vec2Tuple,
} from "../studio-spatial-story-board-canvas";

export const MINDMAP_MIN_ZOOM = 0.5;
export const MINDMAP_MAX_ZOOM = 2.0;
export const MINDMAP_ZOOM_STEP = 0.15;

export interface MindmapViewportTransform {
  readonly panX: number;
  readonly panY: number;
  readonly zoom: number;
}

export interface CompiledMindmapCutDraft {
  readonly cutNumber: number;
  readonly nodeId: string;
  readonly titleKo: string;
  readonly narrationOrDialogue: string;
}

export interface CompiledMindmapBranchResult {
  readonly rootNodeId: string | null;
  readonly includedNodeIds: readonly string[];
  readonly cutDrafts: readonly CompiledMindmapCutDraft[];
  readonly compiledScript: string;
  readonly cutCount: number;
  readonly summaryKo: string;
}

export function clampMindmapZoom(nextZoom: number): number {
  if (!Number.isFinite(nextZoom)) return 1;
  return Math.max(MINDMAP_MIN_ZOOM, Math.min(MINDMAP_MAX_ZOOM, Math.round(nextZoom * 100) / 100));
}

export function zoomAroundPoint(
  viewport: MindmapViewportTransform,
  nextZoomRaw: number,
  anchorX: number,
  anchorY: number,
): MindmapViewportTransform {
  const nextZoom = clampMindmapZoom(nextZoomRaw);
  const ratio = nextZoom / Math.max(0.01, viewport.zoom);
  return {
    zoom: nextZoom,
    panX: Math.round(anchorX - (anchorX - viewport.panX) * ratio),
    panY: Math.round(anchorY - (anchorY - viewport.panY) * ratio),
  };
}

/** 시작점과 끝점을 부드러운 3차 베지어 곡선(SVG C 커맨드)으로 잇는다. */
export function buildCubicBezierEdgePath(
  start: Vec2Tuple,
  end: Vec2Tuple,
  curveOffsetPx = 0,
): { readonly pathD: string; readonly midX: number; readonly midY: number } {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const handleDist = Math.max(48, Math.hypot(dx, dy) * 0.38);
  const perpLen = Math.hypot(dx, dy) || 1;
  const nx = (-dy / perpLen) * curveOffsetPx;
  const ny = (dx / perpLen) * curveOffsetPx;

  const cx1 = Math.round(start[0] + (dx >= 0 ? handleDist : -handleDist * 0.6) + nx);
  const cy1 = Math.round(start[1] + ny);
  const cx2 = Math.round(end[0] - (dx >= 0 ? handleDist : -handleDist * 0.6) + nx);
  const cy2 = Math.round(end[1] + ny);

  const midX = Math.round(0.125 * start[0] + 0.375 * cx1 + 0.375 * cx2 + 0.125 * end[0]);
  const midY = Math.round(0.125 * start[1] + 0.375 * cy1 + 0.375 * cy2 + 0.125 * end[1]);
  return {
    pathD: `M ${Math.round(start[0])} ${Math.round(start[1])} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${Math.round(end[0])} ${Math.round(end[1])}`,
    midX,
    midY,
  };
}

export function collectConnectedMindmapBranch(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
  rootNodeId: string | null,
): readonly SpatialBoardNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (!rootNodeId || !byId.has(rootNodeId)) {
    return [...nodes].sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  }

  const visited = new Set<string>([rootNodeId]);
  const queue: string[] = [rootNodeId];
  const ordered: SpatialBoardNode[] = [];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const current = byId.get(currentId);
    if (current) ordered.push(current);
    for (const arrow of arrows) {
      if (arrow.fromNodeId === currentId && !visited.has(arrow.toNodeId) && byId.has(arrow.toNodeId)) {
        visited.add(arrow.toNodeId);
        queue.push(arrow.toNodeId);
      }
    }
  }
  return ordered;
}

export function compileSpatialMindmapBranchToConti(options: {
  readonly nodes: readonly SpatialBoardNode[];
  readonly arrows: readonly SpatialQuickArrow[];
  readonly selectedNodeId: string | null;
}): CompiledMindmapBranchResult {
  const ordered = collectConnectedMindmapBranch(
    options.nodes,
    options.arrows,
    options.selectedNodeId,
  );
  const cutDrafts: CompiledMindmapCutDraft[] = ordered.map((node, index) => ({
    cutNumber: index + 1,
    nodeId: node.id,
    titleKo: node.titleKo.trim() || `장면 ${index + 1}`,
    narrationOrDialogue: node.bodyKo.trim() || node.titleKo.trim() || `컷 ${index + 1} 장면`,
  }));

  const compiledScript = cutDrafts
    .map((draft) => `[${draft.titleKo}] ${draft.narrationOrDialogue}`)
    .join("\n");

  const summaryKo =
    cutDrafts.length > 0
      ? `선택 분기 노드 ${cutDrafts.length}개를 Plotr 대본 · 콘티 초안으로 컴파일했어요.`
      : "컴파일할 노드가 없어요. 먼저 장면 카드를 추가해 주세요.";

  return {
    rootNodeId: options.selectedNodeId,
    includedNodeIds: cutDrafts.map((d) => d.nodeId),
    cutDrafts,
    compiledScript,
    cutCount: cutDrafts.length,
    summaryKo,
  };
}
