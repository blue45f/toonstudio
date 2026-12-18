import type { PlotrDocumentState } from "./story-beat-types";

/** 요청을 보낸 뒤 달라진 컷에는 결과를 덮어쓰지 않는다. */
export function applyAiCutScenePromptRewrite(
  current: PlotrDocumentState,
  requested: PlotrDocumentState,
  cutId: string,
  rewritten: string,
): PlotrDocumentState {
  const before = requested.cuts.find((cut) => cut.id === cutId);
  const after = current.cuts.find((cut) => cut.id === cutId);
  if (current.projectId !== requested.projectId || !before || !after
    || before.scenePrompt !== after.scenePrompt
    || before.originalScenePrompt !== after.originalScenePrompt
    || before.actionSummary !== after.actionSummary
    || before.locationName !== after.locationName
    || before.sceneEnvironment !== after.sceneEnvironment
    || before.panelType !== after.panelType
    || before.isFlashback !== after.isFlashback) {
    throw new Error("컷이 바뀌어 AI 결과를 적용하지 않았어요. 최신 프롬프트를 유지했어요.");
  }
  if (after.scenePrompt === rewritten) return current;
  return {
    ...current,
    cuts: current.cuts.map((cut) => cut === after
      ? { ...cut, scenePrompt: rewritten, originalScenePrompt: cut.originalScenePrompt ?? rewritten }
      : cut),
  };
}
