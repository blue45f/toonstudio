import type { PlotrCutCard, PlotrDocumentState } from "./plotr-types";

/** 지시문으로 만든 빈 컷은 공급자 이미지가 저장되기 전까지 완료로 표시하지 않는다. */
export function createStoryPromptCut(document: PlotrDocumentState, instruction: string, referenceCutIds: readonly string[]): PlotrCutCard {
  const references = document.cuts.filter((cut) => referenceCutIds.includes(cut.id));
  return {
    id: `story-cut-${crypto.randomUUID()}`, orderIndex: document.cuts.length, sceneTitle: `${document.cuts.length + 1}컷`, actionSummary: instruction,
    dialogues: [], cameraShot: references.length > 1 ? "참조 컷 합성 구도" : "미디엄샷 · 아이레벨", cameraSide: "center",
    locationName: references[0]?.locationName ?? document.assets.find((asset) => asset.category === "location")?.name ?? "주요 무대",
    emotionBeat: references.length ? "참조 연결" : "새 장면", tensionScore: 68, effectLine: "none", sfxText: "",
    referencedAssetIds: [...new Set(references.flatMap((cut) => cut.referencedAssetIds))], referenceCutIds: references.map((cut) => cut.id),
    bubblesApplied: false, panelBorderEnabled: document.panelBorderEnabled, panelBorderWidthPx: document.panelBorderWidthPx, renderReady: false,
    compositionBrief: instruction,
  };
}
