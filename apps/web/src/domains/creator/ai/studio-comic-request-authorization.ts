import { studioComicSettingsEqual } from "./studio-comic-creation-settings";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { compileStudioDerivedBibleContext } from "./studio-comic-derived-session";
import { studioComicEditorContextIsCurrent } from "./studio-comic-editor-scope";
import { readDirectorDeviceDraft } from "./studio-director-device-draft";
import type { StudioComicEditorContext } from "./studio-comic-session-context";

/** 검수 화면을 연 뒤 철회되거나 고쳐진 기준을 이전 요청에 사용하지 않는다. */
export async function studioComicRequestAuthorizationError(context?: StudioComicEditorContext): Promise<string | null> {
  if (!context) return null;
  const auth = captureStudioComicAuthScope();
  try {
    const { session } = await readDirectorDeviceDraft(context.deviceSession.id, context.deviceSession.actorId);
    if (!studioComicAuthScopeIsCurrent(auth) || !studioComicEditorContextIsCurrent(context)) return "편집 계정이나 작품이 바뀌었어요. 현재 원고에서 제작을 다시 열어 주세요.";
    if (!session || session.workId !== context.deviceSession.workId || session.remixSourceWorkId !== context.deviceSession.remixSourceWorkId) return "현재 작품의 원고를 확인하지 못했어요. 초안을 다시 열어 주세요.";
    if (compileStudioDerivedBibleContext(session.visualBible) !== (context.bibleContext ?? "")) return "작품 기준이나 사용 권한이 바뀌었어요. 초안으로 돌아가 현재 기준으로 제작을 다시 열어 주세요.";
    if (!studioComicSettingsEqual(session.creationSettings, context.creationSettings)) return "화풍이나 대사 언어가 바뀌었어요. 초안에서 제작을 다시 열어 주세요.";
    if (JSON.stringify(session.worldSelection) !== JSON.stringify(context.worldSelection)) return "이 작품의 장소나 규칙 선택이 바뀌었어요. 초안에서 제작을 다시 열어 주세요.";
    return null;
  } catch { return "저장된 작품 기준을 확인하지 못했어요. 저장소를 확인하고 다시 시도해 주세요."; }
}
