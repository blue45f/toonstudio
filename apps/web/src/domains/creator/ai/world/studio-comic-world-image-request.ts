import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import type { StudioAiResolvedImageReference } from "../studio-ai-client";
import { captureStudioComicAuthScope } from "../studio-comic-auth-scope";
import type { StudioComicEditorContext } from "../studio-comic-session-context";
import { prepareStudioComicWorldScene } from "./studio-comic-world-generation";
import { hydrateStudioComicScenePlaceSnapshot, stripStudioComicWorldPrompt } from "./studio-comic-world-scene";

/** 저장된 원문은 유지하고 이번 요청에 쓸 현재 규칙·허용된 장소 참조만 조립한다. */
export async function prepareStudioComicWorldImageRequest(input: {
  readonly panel: ScenarioPreviewItem;
  readonly comicContext?: StudioComicEditorContext;
  readonly signal: AbortSignal;
  readonly references: readonly StudioAiResolvedImageReference[];
  readonly previewCharacterReference?: StudioAiResolvedImageReference;
  readonly referenceLimit: number;
}): Promise<{
  readonly panel: ScenarioPreviewItem;
  readonly references: readonly StudioAiResolvedImageReference[];
  readonly worldReferenceIds: readonly string[];
}> {
  const { panel, comicContext, signal } = input;
  const snapshot = hydrateStudioComicScenePlaceSnapshot(panel.worldPlaceSnapshot);
  if (panel.worldPlaceSnapshot !== undefined && !snapshot) {
    throw new Error("컷의 장소 기록을 확인할 수 없어요. 현재 자료실에서 다시 선택해 주세요.");
  }
  const accountSnapshot = snapshot && "ownerId" in snapshot ? snapshot : undefined;
  if (!comicContext && !accountSnapshot) return { panel, references: input.references, worldReferenceIds: [] };
  const world = await prepareStudioComicWorldScene({ worldPlaceSnapshot: accountSnapshot },
    comicContext ? comicContext.deviceSession.actorId : captureStudioComicAuthScope().userId, signal, comicContext?.worldSelection);
  let references = world.reference ? [...input.references, world.reference] : input.references;
  if (world.reference && input.previewCharacterReference && !references.some(reference => reference.role === "character")) {
    references = [input.previewCharacterReference, ...references];
  }
  if (references.length > input.referenceLimit) {
    throw new Error(input.referenceLimit === 0
      ? "선택한 장소 참조를 받을 이미지 연결이 없어요. 참조를 지원하는 이미지 연결을 선택해 주세요."
      : `장소와 인물 참조를 합쳐 ${input.referenceLimit}개까지 보낼 수 있어요. 이번 컷의 참조를 조정해 주세요. 참조를 생략하지 않았어요.`);
  }
  return { panel: { ...panel, imagePrompt: [stripStudioComicWorldPrompt(panel.imagePrompt), world.promptContext].filter(Boolean).join("\n\n") },
    references, worldReferenceIds: world.reference ? [world.reference.referenceId] : [] };
}
