import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { parseStoryNativeStageCapture } from "./story-native-stage-capture";
import { STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";
import type { StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { PlotrDocumentState } from "./story-beat-types";

/** 한 번의 콘티 변경으로 이미지와 3D 영수증을 함께 붙이고 이전 원본도 보관한다. */
export function applyStoryNativeStageCapture(document: PlotrDocumentState, snapshot: StoryNativeStageSnapshot): PlotrDocumentState {
  const valid = parseStoryNativeStageCapture(snapshot.record, snapshot.record.scope, snapshot.reference);
  const { scope, composite, createdAtIso } = valid.record;
  if (document.projectId !== scope.projectId || !document.cuts.some(({ id }) => id === scope.cutId)) throw new Error(t("storyNativeStage.error.changedPanel"));
  const next = { ...document, updatedAtIso: new Date().toISOString(), cuts: document.cuts.map((cut) => {
    if (cut.id !== scope.cutId) return cut;
    const originals = [...(cut.sourceImages ?? [])];
    if (cut.generatedImage && cut.generatedImage.dataUrl !== composite.dataUrl && !originals.some(({ dataUrl }) => dataUrl === cut.generatedImage?.dataUrl)) {
      if (originals.length >= 200) throw new Error(t("storyNativeStage.error.sourceArchiveLimit"));
      originals.push(cut.generatedImage);
    }
    const renderedImage = { ...composite, model: "studio-native-stage", provider: "native", prompt: cut.compositionBrief,
      inputFingerprint: valid.reference.recordHash, createdAtIso, origin: "rendered" as const };
    return { ...cut, generatedImage: renderedImage, nativeStage: valid.reference, sourceImages: originals, renderReady: true };
  }) };
  if (JSON.stringify(next).length > STORY_DOCUMENT_MAX_CHARS) throw new Error(t("storyNativeStage.error.documentSize"));
  return next;
}
