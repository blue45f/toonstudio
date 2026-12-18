/**
 * 마인드맵 양방향 동기화 · 방향성 가지 확장(빠른 2분기 / 심층 5각도 분기) · 소재 승격 모듈.
 */
import { z } from "zod";
import type {
  SpatialBoardNode,
  SpatialBoardNodeAssetCategory,
  SpatialBoardNodeKind,
  SpatialQuickArrow,
  SpatialStoryBoardDocument,
} from "../studio-spatial-story-board-canvas";
import { createConsistencyAsset } from "./story-beat-consistency-and-batch";
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";

export type MindmapExpandDirection = "right" | "bottom";
export type MindmapExpandDepth = "fast" | "deep";

export interface MindmapExpansionSeed {
  readonly lensTag: string;
  readonly kind: Exclude<SpatialBoardNodeKind, "sub-board">;
  readonly titleKo: string;
  readonly bodyKo: string;
  readonly arrowLabelKo: string;
  readonly assetCategory?: SpatialBoardNodeAssetCategory;
}

const ORTHOGONAL_LENSES: readonly {
  readonly labelKo: string;
  readonly arrowKo: string;
  readonly kind: Exclude<SpatialBoardNodeKind, "sub-board">;
  readonly build: (title: string, body: string) => { readonly titleKo: string; readonly bodyKo: string };
}[] = Object.freeze([
  {
    labelKo: "01 · 통념 비틀기",
    arrowKo: "기대 반전",
    kind: "scene-card",
    build: (title, body) => ({
      titleKo: `${title} — 의도 뒤집기`,
      bodyKo: `${body} 상황에서 인물이 예상과 정반대 선택을 내리며 주도권을 뒤집는 정지 컷.`,
    }),
  },
  {
    labelKo: "02 · 인물 갈등 훅",
    arrowKo: "감정 충돌",
    kind: "scene-card",
    build: (title) => ({
      titleKo: `${title} — 시선 대치`,
      bodyKo: "두 인물의 거리와 시선 높낮이가 어긋나며 숨겨 둔 이해관계가 대사 한 줄로 드러나는 장면.",
    }),
  },
  {
    labelKo: "03 · 단서·소품 검증",
    arrowKo: "결정적 단서",
    kind: "reference-image",
    build: (title) => ({
      titleKo: `${title} 핵심 소품`,
      bodyKo: "장면의 진실을 증명하는 물리적 단서 소품을 클로즈업으로 고정해 다음 컷 복선으로 연결한다.",
    }),
  },
  {
    labelKo: "04 · 즉시 행동 전환",
    arrowKo: "행동 돌입",
    kind: "scene-card",
    build: (title) => ({
      titleKo: `${title} — 공간 돌파`,
      bodyKo: "설명을 멈추고 인물이 문을 열거나 경계를 넘어 다음 장소로 물리적 이동을 감행하는 전환 컷.",
    }),
  },
  {
    labelKo: "05 · 반전 사각지대",
    arrowKo: "클리프행어",
    kind: "scene-card",
    build: (title) => ({
      titleKo: `${title} — 제3의 시선`,
      bodyKo: "주인공이 미처 보지 못한 사각지대 그림자나 관찰자의 시선으로 회차 끝 궁금증을 남기는 컷.",
    }),
  },
]);

function findNonOverlappingSlot(
  existingNodes: readonly SpatialBoardNode[],
  boardId: string,
  baseX: number,
  baseY: number,
  width: number,
  height: number,
  stepAxis: "x" | "y",
): { readonly x: number; readonly y: number } {
  const siblings = existingNodes.filter((n) => n.boardId === boardId);
  let x = Math.max(20, Math.round(baseX));
  let y = Math.max(20, Math.round(baseY));
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const collides = siblings.some(
      (s) => Math.abs(s.x - x) < (s.width + width) * 0.5 - 8 && Math.abs(s.y - y) < (s.height + height) * 0.5 - 8,
    );
    if (!collides) return { x, y };
    if (stepAxis === "y") y += height + 24;
    else x += width + 28;
  }
  return { x, y };
}

export function buildDeterministicExpansionSeeds(
  anchor: Pick<SpatialBoardNode, "titleKo" | "bodyKo">,
  depth: MindmapExpandDepth,
): readonly MindmapExpansionSeed[] {
  const cleanTitle = anchor.titleKo.trim() || "핵심 장면";
  const cleanBody = anchor.bodyKo.trim() || cleanTitle;
  const selected = depth === "fast" ? [ORTHOGONAL_LENSES[1]!, ORTHOGONAL_LENSES[3]!] : ORTHOGONAL_LENSES;
  return Object.freeze(
    selected.map((lens) => {
      const built = lens.build(cleanTitle, cleanBody);
      return Object.freeze({
        lensTag: lens.labelKo,
        kind: lens.kind,
        titleKo: built.titleKo,
        bodyKo: built.bodyKo,
        arrowLabelKo: lens.arrowKo,
        ...(lens.kind === "reference-image" ? { assetCategory: "prop" as const } : {}),
      });
    }),
  );
}

const aiExpansionSchema = z.object({
  branches: z.array(z.object({
    lensTag: z.string().trim().min(1).max(60),
    titleKo: z.string().trim().min(2).max(80),
    bodyKo: z.string().trim().min(4).max(320),
    arrowLabelKo: z.string().trim().min(1).max(40),
  })).min(2).max(5),
});

export async function requestMindmapBranchExpansionSeeds(
  anchor: Pick<SpatialBoardNode, "titleKo" | "bodyKo">,
  depth: MindmapExpandDepth,
  worldContext: string,
  signal: AbortSignal,
): Promise<readonly MindmapExpansionSeed[]> {
  const targetCount = depth === "fast" ? 2 : 5;
  try {
    const { completeAutomaticFreeText } = await import("../../workspace/server-ai-client");
    const res = await completeAutomaticFreeText(
      `웹툰 스토리 마인드맵의 선택 노드를 ${targetCount}개의 서로 겹치지 않는 직교 후속 가지로 확장한다. 코드펜스 없이 JSON {"branches":[{"lensTag":"01 · 렌즈명","titleKo":"...","bodyKo":"...","arrowLabelKo":"..."}]}만 반환한다.`,
      JSON.stringify({ nodeTitle: anchor.titleKo, nodeBody: anchor.bodyKo, worldContext: worldContext.slice(0, 800), count: targetCount }),
      signal,
    );
    signal.throwIfAborted();
    if (res.ok) {
      const raw = res.data.content.trim().replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "");
      const parsed = aiExpansionSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        return Object.freeze(parsed.data.branches.slice(0, targetCount).map((b) => Object.freeze({
          lensTag: b.lensTag, kind: "scene-card" as const, titleKo: b.titleKo, bodyKo: b.bodyKo, arrowLabelKo: b.arrowLabelKo,
        })));
      }
    }
  } catch (err) {
    if (signal.aborted) throw err;
  }
  return buildDeterministicExpansionSeeds(anchor, depth);
}

export function applyMindmapBranchExpansion(
  boardDoc: SpatialStoryBoardDocument,
  options: {
    readonly anchorNodeId: string;
    readonly direction: MindmapExpandDirection;
    readonly seeds: readonly MindmapExpansionSeed[];
    readonly idPrefix?: string;
  },
): { readonly nextBoard: SpatialStoryBoardDocument; readonly addedNodeIds: readonly string[] } {
  const anchor = boardDoc.nodes.find((n) => n.id === options.anchorNodeId);
  if (!anchor || options.seeds.length === 0) return { nextBoard: boardDoc, addedNodeIds: Object.freeze([]) };
  const prefix = options.idPrefix ?? `branch-${Date.now().toString(36)}`;
  const existingIds = new Set(boardDoc.nodes.map((n) => n.id));
  const existingArrowIds = new Set(boardDoc.arrows.map((a) => a.id));

  let nextNodes = [...boardDoc.nodes];
  const nextArrows: SpatialQuickArrow[] = [...boardDoc.arrows];
  const addedNodeIds: string[] = [];
  const count = options.seeds.length;
  const cardWidth = 228;
  const cardHeight = 118;

  options.seeds.forEach((seed, idx) => {
    let seq = idx + 1;
    let nodeId = `${prefix}-n${seq}`;
    while (existingIds.has(nodeId)) { seq += 1; nodeId = `${prefix}-n${seq}`; }
    existingIds.add(nodeId);

    let arrowId = `${prefix}-e${seq}`;
    while (existingArrowIds.has(arrowId)) { seq += 1; arrowId = `${prefix}-e${seq}`; }
    existingArrowIds.add(arrowId);

    const spreadOffset = (idx - (count - 1) * 0.5) * (options.direction === "right" ? 142 : 252);
    const rawX = options.direction === "right" ? anchor.x + anchor.width + 72 : anchor.x + spreadOffset;
    const rawY = options.direction === "bottom" ? anchor.y + anchor.height + 64 : anchor.y + spreadOffset;
    const pos = findNonOverlappingSlot(nextNodes, anchor.boardId, rawX, rawY, cardWidth, cardHeight, options.direction === "right" ? "y" : "x");

    nextNodes = [...nextNodes, {
      id: nodeId, boardId: anchor.boardId, kind: seed.kind, titleKo: seed.titleKo, bodyKo: seed.bodyKo,
      x: pos.x, y: pos.y, width: cardWidth, height: cardHeight, tags: [seed.lensTag], lensTag: seed.lensTag,
      ...(seed.assetCategory ? { assetCategory: seed.assetCategory } : {}),
    }];
    addedNodeIds.push(nodeId);
    nextArrows.push({
      id: arrowId, boardId: anchor.boardId, fromNodeId: anchor.id, toNodeId: nodeId,
      labelKo: seed.arrowLabelKo, curveOffsetPx: Math.round((idx - (count - 1) * 0.5) * 10),
    });
  });

  return { nextBoard: { ...boardDoc, nodes: nextNodes, arrows: nextArrows }, addedNodeIds: Object.freeze(addedNodeIds) };
}

export function updateSpatialMindmapNode(
  boardDoc: SpatialStoryBoardDocument,
  nodeId: string,
  patch: Partial<Pick<SpatialBoardNode, "titleKo" | "bodyKo" | "kind" | "imageDataUrl" | "assetCategory">>,
): SpatialStoryBoardDocument {
  return {
    ...boardDoc,
    nodes: boardDoc.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const nextHeight = patch.imageDataUrl !== undefined ? (patch.imageDataUrl ? Math.max(node.height, 176) : 112) : node.height;
      return {
        ...node,
        ...(patch.titleKo !== undefined ? { titleKo: patch.titleKo } : {}),
        ...(patch.bodyKo !== undefined ? { bodyKo: patch.bodyKo } : {}),
        ...(patch.kind !== undefined && node.kind !== "sub-board" ? { kind: patch.kind } : {}),
        ...(patch.imageDataUrl !== undefined ? (patch.imageDataUrl ? { imageDataUrl: patch.imageDataUrl, height: nextHeight } : { imageDataUrl: undefined, height: nextHeight }) : {}),
        ...(patch.assetCategory !== undefined ? { assetCategory: patch.assetCategory } : {}),
      };
    }),
  };
}

export function deleteSpatialMindmapNode(boardDoc: SpatialStoryBoardDocument, nodeId: string): SpatialStoryBoardDocument {
  if (!boardDoc.nodes.some((n) => n.id === nodeId)) return boardDoc;
  return {
    ...boardDoc,
    nodes: boardDoc.nodes.filter((n) => n.id !== nodeId),
    arrows: boardDoc.arrows.filter((a) => a.fromNodeId !== nodeId && a.toNodeId !== nodeId),
  };
}

export function buildSpatialMindmapFromStoryDocument(
  doc: PlotrDocumentState,
  targetBoardId?: string,
): SpatialStoryBoardDocument {
  const boardId = targetBoardId && doc.spatialBoard.boards[targetBoardId] ? targetBoardId : doc.spatialBoard.rootBoardId;
  const otherNodes = doc.spatialBoard.nodes.filter((n) => n.boardId !== boardId);
  const otherArrows = doc.spatialBoard.arrows.filter((a) => a.boardId !== boardId);
  const rootId = `mm-root-${boardId}`;
  const nodes: SpatialBoardNode[] = [{
    id: rootId, boardId, kind: "sticky",
    titleKo: doc.title.trim() || "작품 중심 줄기",
    bodyKo: doc.helper.logline.trim() || doc.helper.worldSettingNote.trim() || "전체 회차 이야기 중심축",
    x: 40, y: 180, width: 228, height: 116, tags: ["중심 줄기"],
  }];
  const arrows: SpatialQuickArrow[] = [];

  doc.assets.slice(0, 8).forEach((asset, idx) => {
    const assetNodeId = `mm-asset-${asset.id}`;
    const img = asset.referenceImageDataUrl ?? asset.generatedImage?.dataUrl;
    nodes.push({
      id: assetNodeId, boardId,
      kind: asset.category === "character" ? "character-note" : "reference-image",
      titleKo: asset.name,
      bodyKo: asset.visualNote.trim() || asset.costumeOrMaterial.trim() || "일관성 고정 소재",
      x: 340 + (idx % 2) * 252, y: 28 + Math.floor(idx / 2) * 140, width: 224, height: img ? 172 : 112,
      tags: [asset.category === "character" ? "인물" : asset.category === "location" ? "배경" : "소품"],
      assetCategory: asset.category, ...(img ? { imageDataUrl: img } : {}),
    });
    arrows.push({ id: `mm-edge-asset-${asset.id}`, boardId, fromNodeId: rootId, toNodeId: assetNodeId, labelKo: "소재", curveOffsetPx: -12 });
  });

  let prevCutNodeId = rootId;
  doc.cuts.slice(0, 16).forEach((cut, idx) => {
    const cutNodeId = `mm-cut-${cut.id}`;
    const img = cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl;
    nodes.push({
      id: cutNodeId, boardId, kind: "scene-card",
      titleKo: `${cut.sceneTitle} · ${cut.emotionBeat}`,
      bodyKo: cut.scenePrompt?.trim() || cut.actionSummary,
      x: 340 + idx * 264, y: 360 + (idx % 2) * 56, width: 236, height: img ? 180 : 120,
      tags: [cut.locationName, cut.cameraShot], ...(img ? { imageDataUrl: img } : {}),
    });
    arrows.push({ id: `mm-edge-cut-${cut.id}`, boardId, fromNodeId: prevCutNodeId, toNodeId: cutNodeId, labelKo: idx === 0 ? "첫 컷" : "다음 컷", curveOffsetPx: 0 });
    prevCutNodeId = cutNodeId;
  });

  return { ...doc.spatialBoard, nodes: [...otherNodes, ...nodes], arrows: [...otherArrows, ...arrows] };
}

export function promoteMindmapNodeToConsistencyAsset(
  assets: readonly PlotrConsistencyAsset[],
  node: SpatialBoardNode,
  overrideCategory?: SpatialBoardNodeAssetCategory,
): { readonly nextAssets: readonly PlotrConsistencyAsset[]; readonly added: boolean } {
  const category: SpatialBoardNodeAssetCategory =
    overrideCategory ?? node.assetCategory ?? (node.kind === "character-note" ? "character" : node.kind === "reference-image" ? "prop" : "location");
  const cleanName = node.titleKo.trim();
  if (!cleanName) return { nextAssets: assets, added: false };
  const existing = assets.find((a) => a.name.trim() === cleanName && a.category === category);
  if (existing) {
    return {
      added: false,
      nextAssets: Object.freeze(assets.map((a) => a.id === existing.id ? Object.freeze({
        ...a,
        visualNote: node.bodyKo.trim() || a.visualNote,
        ...(node.imageDataUrl && !a.referenceImageDataUrl ? { referenceImageDataUrl: node.imageDataUrl } : {}),
      }) : a)),
    };
  }
  return {
    added: true,
    nextAssets: createConsistencyAsset(assets, {
      category, name: cleanName, visualNote: node.bodyKo.trim(),
      costumeOrMaterial: node.bodyKo.trim() || "마인드맵에서 등록한 소재",
      ...(node.imageDataUrl ? { referenceImageDataUrl: node.imageDataUrl } : {}),
    }),
  };
}
