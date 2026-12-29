import { StudioStoryRecovery } from "./StudioStoryRecovery";
import { STORY_BUTTON_CLASS } from "./story-workspace-ui";
import type { useStoryWorkspace } from "./useStoryWorkspace";

import { useT } from "@/shared/lib/i18n";

/** 서버 작품을 여는 중에도 로컬 원고의 보존·복구 선택은 사용할 수 있다. */
export function StudioStoryStorageStatus({ workspace, download, onReplaced }: {
  readonly workspace: ReturnType<typeof useStoryWorkspace>;
  readonly download: (raw: string) => Promise<void>;
  readonly onReplaced: () => void;
}) {
  const t = useT();
  return <>
    <p className="text-sm leading-relaxed text-fg-2" role="status">
      {!workspace.key ? t("studio.story.sessionOnly", "임시 작업입니다. 다시 열려면 스토리 백업을 다운로드하세요.")
        : workspace.loading ? t("studio.story.loadingStorage", "저장한 스토리를 확인하고 있습니다…")
        : workspace.saving ? t("studio.story.savingStorage", "스토리를 저장하고 있습니다…")
        : workspace.blocked ? t("studio.story.saveBlocked", "자동 저장이 중지되었습니다. 기존 저장 내용을 보존하고 있습니다.")
        : workspace.dirty ? t("studio.story.savePending", "이 브라우저에 자동 저장 대기 중…")
        : workspace.receipt?.raw === null ? t("studio.story.noLocalDraft", "이 브라우저에 저장된 원고가 없습니다.")
        : t("studio.story.saved", "이 브라우저에 저장됨")}
    </p>
    {workspace.blocked && <div className="rounded border border-line p-2" role="alert">
      <p>{workspace.error}</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {workspace.recoveryRaw !== null && <button type="button" className={STORY_BUTTON_CLASS}
          onClick={() => { void download(workspace.recoveryRaw ?? ""); }}>
          {t("studio.story.downloadRecovery", "기존 저장 원본 다운로드")}
        </button>}
        <button type="button" className={STORY_BUTTON_CLASS} disabled={!workspace.receipt || workspace.loading || workspace.saving}
          onClick={() => { void workspace.recoverStorage(); }}>
          {t("studio.story.recoverStorage", "기존 원본을 별도 보존하고 현재 문서 저장")}
        </button>
        <button type="button" className={STORY_BUTTON_CLASS} disabled={workspace.loading || workspace.saving}
          onClick={() => { void workspace.retryStorage(); }}>
          {t("studio.story.retryStorage", "저장소 다시 확인")}
        </button>
      </div>
    </div>}
    {!workspace.blocked && workspace.error && <p role="alert" className="text-danger">{workspace.error}</p>}
    {workspace.key && (workspace.blocked
      ? <StudioStoryRecovery workspace={workspace} download={download} onReplaced={onReplaced} />
      : <details className="story-desk__recovery">
        <summary>{t("studio.story.recoverySection", "스토리 복구")}</summary>
        <StudioStoryRecovery workspace={workspace} download={download} onReplaced={onReplaced} />
      </details>)}
  </>;
}
