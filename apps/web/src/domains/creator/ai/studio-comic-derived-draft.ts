import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { writeDirectorDeviceDraft } from "./studio-director-device-draft";
import type { StudioDirectorDraftSync } from "./studio-director-draft-sync";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

/** 원본 저장·입력 세대·계정 검사 뒤 새 초안의 저장을 완료한다. 화면 이동은 호출자가 맡는다. */
export async function persistStudioComicDerivedDraft(input: {
  readonly draft: StudioDirectorDraftSync;
  readonly actorId: string | null;
  readonly isMounted: () => boolean;
  readonly derive: (source: StudioAiComicDirectorSessionDocument, id: string) => StudioAiComicDirectorSessionDocument;
}): Promise<StudioAiComicDirectorSessionDocument> {
  const source = input.draft.current;
  const scope = captureStudioComicAuthScope();
  const isCurrent = () => input.isMounted() && scope.userId === input.actorId && studioComicAuthScopeIsCurrent(scope) && input.draft.current === source;
  if (!isCurrent()) throw new Error("편집 계정이나 원고가 바뀌었어요. 현재 화면에서 다시 시도해 주세요.");
  const next = input.derive(source, createSecureRandomUuid());
  if (!await input.draft.persist() || !isCurrent()) throw new Error("원고가 바뀌었거나 저장되지 않았어요. 현재 내용을 확인하고 다시 시도해 주세요.");
  await writeDirectorDeviceDraft(next.id, null, JSON.stringify({ ...next, localCheckpoint: { dirty: true, remoteRevision: null } }), input.actorId, isCurrent);
  if (!isCurrent()) throw new Error("새 초안을 저장하는 동안 화면이 바뀌었어요. 이전 원고는 그대로 보존했어요.");
  return next;
}
