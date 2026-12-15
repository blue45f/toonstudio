import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { appendStoryToolHistory, readLegacyStoryToolHistory, readStoryToolHistory } from "./story-tool-history";
import { createStoryToolComposeHandoff } from "./story-tool-compose-handoff";
import { createStoryToolRunner } from "./story-tool-runner";

export type StoryToolAuthScope = ReturnType<typeof captureStudioComicAuthScope>;
export function createStoryToolRuntime(scope: StoryToolAuthScope) {
  const current = () => studioComicAuthScopeIsCurrent(scope);
  return createStoryToolRunner({
    isCurrent: current,
    async complete(system, user, signal) {
      const { completeAutomaticFreeText } = await import("../workspace/server-ai-client");
      // 모듈을 불러오는 동안 계정이 바뀌면 새 계정으로 구 요청을 보내지 않는다.
      if (!current() || signal.aborted) throw new DOMException("집필 요청이 취소됐어요.", "AbortError");
      return completeAutomaticFreeText(system, user, signal);
    },
    readHistory: (canRead) => readStoryToolHistory(scope.userId, () => current() && canRead()),
    readLegacyHistory: (canRead) => readLegacyStoryToolHistory(scope.userId, () => current() && canRead()),
    appendHistory: (entry, canWrite) => appendStoryToolHistory(scope.userId, entry, () => current() && canWrite()),
    createComposeHandoff: (entry, canWrite) => createStoryToolComposeHandoff(entry, scope.userId, () => current() && canWrite()),
    createId: createSecureRandomUuid,
    now: () => new Date().toISOString(),
  });
}
