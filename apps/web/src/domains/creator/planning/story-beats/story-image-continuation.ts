import "./story-production-i18n";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { isStoryRasterDataUrl } from "./story-image-model";
import { translateNow as t } from "@/shared/lib/i18n";

export const STORY_CONTINUATION_GUIDANCE = "This is the immediately preceding panel. Continue the next action with the same characters, costume, setting and spatial continuity. Draw one new moment, not a duplicate or contact sheet.";

export function storyContinuationSource(document: PlotrDocumentState, targetId: string, sourceId: string): PlotrCutCard & { readonly generatedImage: NonNullable<PlotrCutCard["generatedImage"]> } {
  const targetIndex = document.cuts.findIndex((cut) => cut.id === targetId);
  const source = document.cuts[targetIndex - 1];
  if (targetIndex < 1 || !source || source.id !== sourceId || !source.generatedImage || !isStoryRasterDataUrl(source.generatedImage.dataUrl)) {
    throw new Error(t("storyProduction.theImmediatelyPrecedingPanelNeedsAnActualImageCheck"));
  }
  return { ...source, generatedImage: source.generatedImage };
}

/** 기존 컷·원본을 그대로 두고 선택한 원본 바로 다음에 빈 컷 하나를 넣는다. */
export function insertStoryContinuation(document: PlotrDocumentState, sourceId: string, instruction: string, id = `story-cut-${crypto.randomUUID()}`): { readonly document: PlotrDocumentState; readonly cut: PlotrCutCard } {
  const index = document.cuts.findIndex((cut) => cut.id === sourceId);
  const source = document.cuts[index];
  if (!source?.generatedImage || !isStoryRasterDataUrl(source.generatedImage.dataUrl)) throw new Error(t("storyProduction.selectAPanelWithAnOriginalImageToContinue"));
  if (!instruction.trim() || instruction.length > 3_000) throw new Error(t("storyProduction.describeTheNextActionInOneTo3000"));
  if (document.cuts.length >= 2_000 || !id.trim() || id.length > 256 || document.cuts.some((cut) => cut.id === id)) throw new Error(t("storyProduction.theNewPanelCouldNotBeAddedCheckThe"));
  const cut: PlotrCutCard = { id, orderIndex: index + 1, sceneTitle: `${source.sceneTitle} · ${t("storyProduction.nextPanel")}`, actionSummary: instruction.trim(),
    dialogues: [], cameraShot: source.cameraShot, cameraSide: source.cameraSide, locationName: source.locationName,
    emotionBeat: source.emotionBeat, tensionScore: source.tensionScore, effectLine: "none", sfxText: "", referencedAssetIds: [...source.referencedAssetIds],
    bubblesApplied: false, panelBorderEnabled: document.panelBorderEnabled, panelBorderWidthPx: document.panelBorderWidthPx,
    renderReady: false, compositionBrief: instruction.trim(), framingPreset: source.framingPreset, lightingMood: source.lightingMood, continuationCutId: source.id };
  const cuts = [...document.cuts.slice(0, index + 1), cut, ...document.cuts.slice(index + 1)].map((entry, orderIndex) => ({ ...entry, orderIndex }));
  return { cut, document: { ...document, cuts } };
}
