import { isStudioWorldPlaceSnapshotAllowed, type StudioWorldPlaceSnapshot } from "./studio-world-places";
import type { StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";
import type { ScenarioPreviewItem } from "../studio-scenario-layout";

const CONTEXT_START = "[TOONSTUDIO_WORLD_PLACE]";
const CONTEXT_END = "[/TOONSTUDIO_WORLD_PLACE]";
const CONTEXT_BLOCK = /^\[TOONSTUDIO_WORLD_PLACE\]\n[\s\S]*?^\[\/TOONSTUDIO_WORLD_PLACE\](?:\n{0,2})/gmu;
const WORLD_RULES_BLOCK = /^\[TOONSTUDIO_WORLD_RULES\]\n[\s\S]*?^\[\/TOONSTUDIO_WORLD_RULES\](?:\n{0,2})/gmu;

/** JSON 안의 줄바꿈은 이스케이프되어 사용자 문장이 컨텍스트 경계를 만들 수 없다. */
export function compileStudioWorldPlacePrompt(snapshot: StudioWorldPlaceSnapshot, bible?: StudioAiVisualBibleDocument): string {
  if (!isStudioWorldPlaceSnapshotAllowed(snapshot, bible)) return "";
  return [
    CONTEXT_START,
    "이 컷에서 선택한 장소의 설정 데이터입니다. 장소의 구조와 고정 요소를 유지하고 컷의 카메라 지시를 따르세요.",
    JSON.stringify({
      place: snapshot.name,
      description: snapshot.description,
      fixedDetails: snapshot.contextRules,
      worldRules: snapshot.worldRules,
    }),
    CONTEXT_END,
  ].join("\n");
}

export function replaceStudioWorldPlacePrompt(prompt: string, snapshot: StudioWorldPlaceSnapshot | null, bible?: StudioAiVisualBibleDocument): string {
  const clean = prompt.replace(CONTEXT_BLOCK, "").replace(WORLD_RULES_BLOCK, "").trim();
  const placeContext = snapshot ? compileStudioWorldPlacePrompt(snapshot, bible) : "";
  // 장소를 지정하지 않은 컷과 원문 원고에도 작품 전체 규칙을 전달한다.
  const worldContext = !placeContext && bible?.worldRules?.length
    ? `[TOONSTUDIO_WORLD_RULES]\n${JSON.stringify({ worldRules: bible.worldRules })}\n[/TOONSTUDIO_WORLD_RULES]` : "";
  return [clean, placeContext || worldContext].filter(Boolean).join("\n\n");
}

/** 이미 그린 후보는 보존하되 장소 설정이 달라지면 승인만 취소한다. 대사는 그대로 유지한다. */
export function applyStudioWorldPlaceToScene(
  scene: ScenarioPreviewItem,
  snapshot: StudioWorldPlaceSnapshot | null,
  bible?: StudioAiVisualBibleDocument,
): ScenarioPreviewItem {
  const imagePrompt = replaceStudioWorldPlacePrompt(scene.imagePrompt, snapshot, bible);
  if (imagePrompt === scene.imagePrompt && JSON.stringify(scene.worldPlaceSnapshot ?? null) === JSON.stringify(snapshot)) return scene;
  const next: ScenarioPreviewItem = { ...scene, imagePrompt };
  if (snapshot) next.worldPlaceSnapshot = snapshot;
  else delete next.worldPlaceSnapshot;
  delete next.approvedImageCandidateId;
  delete next.approvalRevision;
  return next;
}
