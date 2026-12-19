import {
  type SpatialBoardNode,
  type SpatialBoardNodeAssetCategory,
  type SpatialQuickArrow,
  type SpatialStoryBoardDocument,
  type Vec2Tuple,
} from "../studio-spatial-story-board-canvas";

export const MINDMAP_MIN_ZOOM = 0.5;
export const MINDMAP_MAX_ZOOM = 2.0;
export const MINDMAP_ZOOM_STEP = 0.15;

export const MINDMAP_ARROW_RELATION_PRESETS: readonly string[] = Object.freeze([
  "연결",
  "원인 → 결과",
  "복선 → 회수",
  "갈등 심화",
  "반전",
  "시간 경과",
]);

export interface MindmapNarrativeHealthReport {
  readonly totalNodes: number;
  readonly totalArrows: number;
  readonly spineDepth: number;
  readonly orphanNodeIds: readonly string[];
  readonly causalArrowCount: number;
  readonly summaryKo: string;
}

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
  readonly incomingRelationKo?: string;
  readonly imageDataUrl?: string;
}

export interface CompiledMindmapAssetDraft {
  readonly nodeId: string;
  readonly category: SpatialBoardNodeAssetCategory;
  readonly name: string;
  readonly visualNote: string;
  readonly imageDataUrl?: string;
}

export interface CompiledMindmapBranchResult {
  readonly rootNodeId: string | null;
  readonly includedNodeIds: readonly string[];
  readonly cutDrafts: readonly CompiledMindmapCutDraft[];
  readonly extractedAssets: readonly CompiledMindmapAssetDraft[];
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

/** 보드의 모든 노드가 화면 중앙에 여유 있게 들어오도록 최적 zoom · panX · panY를 계산한다. */
export function computeMindmapFitViewport(
  nodes: readonly Pick<SpatialBoardNode, "x" | "y" | "width" | "height">[],
  containerWidth: number,
  containerHeight: number,
  paddingPx = 36,
): MindmapViewportTransform {
  if (nodes.length === 0 || containerWidth <= 0 || containerHeight <= 0) {
    return { panX: 0, panY: 0, zoom: 1 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  }
  const contentW = Math.max(120, maxX - minX + paddingPx * 2);
  const contentH = Math.max(100, maxY - minY + paddingPx * 2);
  const zoom = clampMindmapZoom(Math.min(containerWidth / contentW, containerHeight / contentH, 1.25));
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return {
    zoom,
    panX: Math.round(containerWidth / 2 - centerX * zoom),
    panY: Math.round(containerHeight / 2 - centerY * zoom),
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

/**
 * 마인드맵 서사 그래프 건강도(최장 서사 척추 깊이 · 고립 카드 · 인과 관계 라벨 밀도)를 진단한다.
 */
export function analyzeMindmapNarrativeHealth(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
): MindmapNarrativeHealthReport {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const validArrows = arrows.filter((a) => nodeIds.has(a.fromNodeId) && nodeIds.has(a.toNodeId) && a.fromNodeId !== a.toNodeId);
  const degree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) {
    degree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const a of validArrows) {
    degree.set(a.fromNodeId, (degree.get(a.fromNodeId) ?? 0) + 1);
    degree.set(a.toNodeId, (degree.get(a.toNodeId) ?? 0) + 1);
    outgoing.get(a.fromNodeId)!.push(a.toNodeId);
  }

  const orphanNodeIds = nodes.length >= 2 ? nodes.filter((n) => (degree.get(n.id) ?? 0) === 0).map((n) => n.id) : [];

  // 사이클 안전 DFS 메모이제이션으로 최장 서사 단계 깊이 계산
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const dfsDepth = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let best = 1;
    for (const next of outgoing.get(id) ?? []) {
      best = Math.max(best, 1 + dfsDepth(next));
    }
    visiting.delete(id);
    memo.set(id, best);
    return best;
  };
  let spineDepth = 0;
  for (const n of nodes) spineDepth = Math.max(spineDepth, dfsDepth(n.id));

  const causalArrowCount = validArrows.filter((a) => Boolean(a.labelKo?.trim()) && a.labelKo?.trim() !== "연결").length;
  const summaryKo =
    nodes.length === 0
      ? "카드를 추가해 서사 흐름을 시작해 보세요."
      : `서사 깊이 ${spineDepth}단계 · 인과 연결 ${causalArrowCount}건 · 고립 카드 ${orphanNodeIds.length}장`;

  return {
    totalNodes: nodes.length,
    totalArrows: validArrows.length,
    spineDepth,
    orphanNodeIds,
    causalArrowCount,
    summaryKo,
  };
}

/**
 * 사이클 안전 Sugiyama 계층형 DAG 자동 정렬:
 * 진입 차수·최장 경로 랭크(열) 배정 + 부모 무게중심(Barycenter) 교차 최소화 정렬로 카드 겹침 0px를 보장한다.
 */
export function autoLayoutSpatialMindmapBoard(
  boardDoc: SpatialStoryBoardDocument,
  boardId: string,
): SpatialStoryBoardDocument {
  const targetNodes = boardDoc.nodes.filter((n) => n.boardId === boardId);
  if (targetNodes.length <= 1) return boardDoc;
  const nodeById = new Map(targetNodes.map((n) => [n.id, n]));
  const boardArrows = boardDoc.arrows.filter(
    (a) => a.boardId === boardId && nodeById.has(a.fromNodeId) && nodeById.has(a.toNodeId) && a.fromNodeId !== a.toNodeId,
  );

  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const node of targetNodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
    parents.set(node.id, []);
  }
  for (const arrow of boardArrows) {
    outgoing.get(arrow.fromNodeId)!.push(arrow.toNodeId);
    parents.get(arrow.toNodeId)!.push(arrow.fromNodeId);
    inDegree.set(arrow.toNodeId, (inDegree.get(arrow.toNodeId) ?? 0) + 1);
  }

  const rankById = new Map<string, number>();
  const remainingIn = new Map(inDegree);
  const queue: string[] = [...targetNodes]
    .filter((n) => (remainingIn.get(n.id) ?? 0) === 0)
    .sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y))
    .map((n) => n.id);

  for (const rootId of queue) rankById.set(rootId, 0);

  const visited = new Set<string>();
  while (queue.length > 0 || visited.size < targetNodes.length) {
    if (queue.length === 0) {
      const cycleBreak = targetNodes.find((n) => !visited.has(n.id));
      if (!cycleBreak) break;
      if (!rankById.has(cycleBreak.id)) rankById.set(cycleBreak.id, 0);
      queue.push(cycleBreak.id);
    }
    const currId = queue.shift()!;
    if (visited.has(currId)) continue;
    visited.add(currId);
    const currRank = rankById.get(currId) ?? 0;
    for (const nextId of outgoing.get(currId) ?? []) {
      if (!visited.has(nextId)) {
        rankById.set(nextId, Math.max(rankById.get(nextId) ?? 0, currRank + 1));
      }
      const nextDeg = (remainingIn.get(nextId) ?? 1) - 1;
      remainingIn.set(nextId, nextDeg);
      if (nextDeg <= 0 && !visited.has(nextId)) queue.push(nextId);
    }
  }

  const columns = new Map<number, SpatialBoardNode[]>();
  for (const node of targetNodes) {
    const r = rankById.get(node.id) ?? 0;
    const list = columns.get(r) ?? [];
    list.push(node);
    columns.set(r, list);
  }

  const sortedRanks = [...columns.keys()].sort((a, b) => a - b);
  const placedPos = new Map<string, { readonly x: number; readonly y: number }>();
  let cursorX = 36;
  const colGapX = 76;
  const rowGapY = 26;

  for (const rank of sortedRanks) {
    const colNodes = columns.get(rank) ?? [];
    colNodes.sort((a, b) => {
      const pa = (parents.get(a.id) ?? []).map((pid) => placedPos.get(pid)?.y).filter((v): v is number => v !== undefined);
      const pb = (parents.get(b.id) ?? []).map((pid) => placedPos.get(pid)?.y).filter((v): v is number => v !== undefined);
      const baryA = pa.length > 0 ? pa.reduce((s, v) => s + v, 0) / pa.length : a.y;
      const baryB = pb.length > 0 ? pb.reduce((s, v) => s + v, 0) / pb.length : b.y;
      return baryA === baryB ? a.id.localeCompare(b.id) : baryA - baryB;
    });

    let cursorY = 36;
    let maxColW = 224;
    for (const node of colNodes) {
      placedPos.set(node.id, { x: cursorX, y: cursorY });
      cursorY += node.height + rowGapY;
      maxColW = Math.max(maxColW, node.width);
    }
    cursorX += maxColW + colGapX;
  }

  return {
    ...boardDoc,
    nodes: boardDoc.nodes.map((node) => {
      const next = node.boardId === boardId ? placedPos.get(node.id) : undefined;
      return next ? { ...node, x: next.x, y: next.y } : node;
    }),
  };
}

/** 사이클 안전 위상 순서(동일 깊이에서는 화면 Y→X 순서 우선)로 연결된 마인드맵 가지를 수집한다. */
export function collectConnectedMindmapBranch(
  nodes: readonly SpatialBoardNode[],
  arrows: readonly SpatialQuickArrow[],
  rootNodeId: string | null,
): readonly SpatialBoardNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (!rootNodeId || !byId.has(rootNodeId)) {
    return [...nodes].sort((a, b) => (a.y === b.y ? a.x - b.x : a.y - b.y));
  }

  const reachable = new Set<string>([rootNodeId]);
  const bfs: string[] = [rootNodeId];
  while (bfs.length > 0) {
    const curr = bfs.shift()!;
    for (const arrow of arrows) {
      if (arrow.fromNodeId === curr && !reachable.has(arrow.toNodeId) && byId.has(arrow.toNodeId)) {
        reachable.add(arrow.toNodeId);
        bfs.push(arrow.toNodeId);
      }
    }
  }

  const inDeg = new Map<string, number>();
  for (const id of reachable) inDeg.set(id, 0);
  for (const arrow of arrows) {
    if (reachable.has(arrow.fromNodeId) && reachable.has(arrow.toNodeId) && arrow.fromNodeId !== arrow.toNodeId) {
      inDeg.set(arrow.toNodeId, (inDeg.get(arrow.toNodeId) ?? 0) + 1);
    }
  }
  inDeg.set(rootNodeId, 0);

  const ordered: SpatialBoardNode[] = [];
  const emitted = new Set<string>();
  const ready: string[] = [rootNodeId];

  while (emitted.size < reachable.size) {
    ready.sort((aId, bId) => {
      if (aId === rootNodeId) return -1;
      if (bId === rootNodeId) return 1;
      const a = byId.get(aId)!;
      const b = byId.get(bId)!;
      return a.y === b.y ? a.x - b.x : a.y - b.y;
    });
    let nextId = ready.shift();
    if (!nextId) {
      nextId = [...reachable].find((id) => !emitted.has(id));
      if (!nextId) break;
    }
    if (emitted.has(nextId)) continue;
    emitted.add(nextId);
    const node = byId.get(nextId);
    if (node) ordered.push(node);

    for (const arrow of arrows) {
      if (arrow.fromNodeId === nextId && reachable.has(arrow.toNodeId) && !emitted.has(arrow.toNodeId)) {
        const deg = (inDeg.get(arrow.toNodeId) ?? 1) - 1;
        inDeg.set(arrow.toNodeId, deg);
        if (deg <= 0) ready.push(arrow.toNodeId);
      }
    }
  }
  return ordered;
}

function formatCutBlockFromCard(index: number, titleKo: string, rawBody: string, incomingRelationKo?: string): string {
  const relationPrefix = incomingRelationKo ? `(${incomingRelationKo}) ` : "";
  const lines = rawBody.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return `[컷 ${index + 1}] ${relationPrefix}${titleKo}`;
  const dialogueLines: string[] = [];
  const actionParts: string[] = [];
  for (const line of lines) {
    if (/^(?:\(나레이션\)|[가-힣A-Za-z0-9_]{1,16}\s*[:：]\s*["“])/u.test(line)) {
      dialogueLines.push(line);
    } else {
      actionParts.push(line);
    }
  }
  const headAction = actionParts.length > 0 ? `${relationPrefix}${titleKo} — ${actionParts.join(" ")}` : `${relationPrefix}${titleKo}`;
  return [`[컷 ${index + 1}] ${headAction}`, ...dialogueLines].join("\n");
}

export function compileSpatialMindmapBranchToConti(options: {
  readonly nodes: readonly SpatialBoardNode[];
  readonly arrows: readonly SpatialQuickArrow[];
  readonly selectedNodeId: string | null;
}): CompiledMindmapBranchResult {
  const ordered = collectConnectedMindmapBranch(options.nodes, options.arrows, options.selectedNodeId);
  const assetNodes = ordered.filter((node) => node.kind === "character-note" || node.kind === "reference-image");
  const sceneNodes = ordered.filter((node) => node.kind !== "sub-board" && node.kind !== "character-note" && node.kind !== "reference-image");
  const cutSourceNodes = sceneNodes.length > 0 ? sceneNodes : ordered.filter((n) => n.kind !== "sub-board");

  const incomingLabelByNode = new Map<string, string>();
  for (const arrow of options.arrows) {
    const lbl = arrow.labelKo?.trim();
    if (!lbl || lbl === "연결") continue;
    const prev = incomingLabelByNode.get(arrow.toNodeId);
    if (!prev || prev === "첫 컷" || prev === "다음 컷") {
      incomingLabelByNode.set(arrow.toNodeId, lbl);
    }
  }

  const extractedAssets: CompiledMindmapAssetDraft[] = assetNodes.map((node) => ({
    nodeId: node.id,
    category: node.assetCategory ?? (node.kind === "character-note" ? "character" : "prop"),
    name: node.titleKo.trim() || "마인드맵 소재",
    visualNote: node.bodyKo.trim() || node.titleKo.trim(),
    ...(node.imageDataUrl ? { imageDataUrl: node.imageDataUrl } : {}),
  }));

  const cutDrafts: CompiledMindmapCutDraft[] = cutSourceNodes.map((node, index) => {
    const incomingRelationKo = incomingLabelByNode.get(node.id);
    return {
      cutNumber: index + 1,
      nodeId: node.id,
      titleKo: node.titleKo.trim() || `장면 ${index + 1}`,
      narrationOrDialogue: node.bodyKo.trim() || node.titleKo.trim() || `컷 ${index + 1} 장면`,
      ...(incomingRelationKo ? { incomingRelationKo } : {}),
      ...(node.imageDataUrl ? { imageDataUrl: node.imageDataUrl } : {}),
    };
  });

  const compiledScript = cutDrafts
    .map((draft, idx) => formatCutBlockFromCard(idx, draft.titleKo, draft.narrationOrDialogue, draft.incomingRelationKo))
    .join("\n");

  const summaryKo = cutDrafts.length > 0 ? `장면 카드 ${cutDrafts.length}개로 대본과 콘티 초안을 만들었어요.` : "먼저 장면 카드를 추가해 주세요.";

  return {
    rootNodeId: options.selectedNodeId,
    includedNodeIds: ordered.map((d) => d.id),
    cutDrafts,
    extractedAssets,
    compiledScript,
    cutCount: cutDrafts.length,
    summaryKo,
  };
}
