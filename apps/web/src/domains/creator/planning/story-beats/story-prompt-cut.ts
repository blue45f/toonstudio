import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

/** 화면과 생성 요청에서 같은 문서 순서로 중복을 제거한다. */
export function storyPromptReferences(cuts: readonly PlotrCutCard[], ids: readonly string[]) {
  const selected = new Set(ids);
  const references = cuts.filter((cut) => selected.has(cut.id));
  const referencedAssetIds = [...new Set(references.flatMap((cut) => cut.referencedAssetIds))];
  return { references, referencedAssetIds };
}

/** 지시문으로 만든 빈 컷은 공급자 이미지가 저장되기 전까지 완료로 표시하지 않는다. */
export function createStoryPromptCut(document: PlotrDocumentState, instruction: string, referenceCutIds: readonly string[]): PlotrCutCard {
  const { references, referencedAssetIds } = storyPromptReferences(document.cuts, referenceCutIds);
  return {
    id: `story-cut-${crypto.randomUUID()}`, orderIndex: document.cuts.length, sceneTitle: `${document.cuts.length + 1}컷`, actionSummary: instruction,
    dialogues: [], cameraShot: references.length > 1 ? "참조 컷 합성 구도" : "미디엄샷 · 아이레벨", cameraSide: "center",
    locationName: references[0]?.locationName ?? document.assets.find((asset) => asset.category === "location")?.name ?? "주요 무대",
    emotionBeat: references.length ? "참조 연결" : "새 장면", tensionScore: 68, effectLine: "none", sfxText: "",
    referencedAssetIds, referenceCutIds: references.map((cut) => cut.id),
    bubblesApplied: false, panelBorderEnabled: document.panelBorderEnabled, panelBorderWidthPx: document.panelBorderWidthPx, renderReady: false,
    compositionBrief: instruction,
  };
}
