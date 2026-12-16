import type { PlotrDocumentState } from "./story-beat-types";

/** 제목이나 현재 순서로 추정하지 않고 이 원고에 실제로 있는 장면만 사용한다. */
export function storyProductionScenes(document: PlotrDocumentState) {
  const counts = new Map<string, number>();
  for (const node of document.spatialBoard.nodes) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
  return document.spatialBoard.nodes.filter((node) => node.kind === "scene-card"
    && counts.get(node.id) === 1 && Boolean(document.spatialBoard.boards[node.boardId]));
}

export function storySceneCutIds(document: PlotrDocumentState, sceneId: string): string[] {
  if (!storyProductionScenes(document).some((scene) => scene.id === sceneId)) return [];
  return document.cuts.filter((cut) => cut.productionSceneId === sceneId).map((cut) => cut.id);
}

export function assignStoryCutsToScene(
  document: PlotrDocumentState,
  cutIds: readonly string[],
  sceneId: string | null,
): PlotrDocumentState {
  if (sceneId !== null && !storyProductionScenes(document).some((scene) => scene.id === sceneId)) return document;
  const ids = new Set(cutIds);
  if (!document.cuts.some((cut) => ids.has(cut.id) && cut.productionSceneId !== (sceneId ?? undefined))) return document;
  return {
    ...document,
    cuts: document.cuts.map((cut) => !ids.has(cut.id) ? cut : { ...cut, productionSceneId: sceneId ?? undefined }),
  };
}
