import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { writeDirectorDeviceDraft } from "../ai/studio-director-device-draft";
import { getStoryToolDefinition } from "./story-tool-catalog";
import type { StoryToolResult } from "./story-tool-history";

export const STORY_TOOL_COMPOSE_TEXT_LIMIT = 12_000;

/** 같은 결과의 저장 재시도는 같은 ID/본문을 사용한다. 모델 호출·기존 원고 덮어쓰기는 없다. */
export function createStoryToolComposeHandoff(result: StoryToolResult, actorId: string | null, canWrite: () => boolean) {
  if (!result.content.trim()) throw Error("새 코믹으로 열 원문이 없어요.");
  if (result.content.length > STORY_TOOL_COMPOSE_TEXT_LIMIT) {
    throw Error("새 코믹 대본은 12,000자까지 받을 수 있어요. 원문은 잘리지 않았어요. 복사한 뒤 원하는 부분을 직접 나누어 주세요.");
  }
  const definition = getStoryToolDefinition(result.input.presetId);
  const id = createSecureRandomUuid();
  const session = createStudioAiComicDirectorSession({
    id, storyText: result.content, title: definition?.nameKo ?? "집필 도구 초안",
    entrySource: definition?.categoryId === "comic-scripts" && definition.id !== "anime-script" ? "episode-script" : "short-story",
  });
  const raw = JSON.stringify({
    ...session,
    creationSettings: { version: 1, artStyleId: "webtoon-clean", dialogueLanguage: result.input.language },
    localCheckpoint: { dirty: true, remoteRevision: null },
  });
  return async () => {
    if (!canWrite()) throw Error("편집 계정이 바뀌었어요. 현재 계정의 결과에서 다시 시작해 주세요.");
    await writeDirectorDeviceDraft(id, null, raw, actorId, canWrite);
    if (!canWrite()) throw Error("편집 계정이 바뀌었어요. 이전 계정의 대본은 열지 않았어요.");
    return `/studio/compose/${encodeURIComponent(id)}`;
  };
}
