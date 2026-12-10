import { useState } from "react";

import { useT } from "@/shared/lib/i18n";
import type { useStoryWorkspace } from "./useStoryWorkspace";

const buttonClass = "min-h-11 min-w-11 rounded border border-line bg-raised px-2 py-1 text-xs text-fg disabled:opacity-50";

export function StudioStoryRecovery({ workspace, download, onReplaced }: {
  readonly workspace: ReturnType<typeof useStoryWorkspace>;
  readonly download: (raw: string) => Promise<void>;
  readonly onReplaced: () => void;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  const [loading, setLoading] = useState(false);
  if (!workspace.key) return null;
  const disabled = !workspace.receipt || workspace.loading || workspace.saving || loading;
  const replace = async (operation: Promise<boolean>) => { if (await operation) onReplaced(); };
  const load = async (more = false) => {
    setLoading(true);
    await workspace.loadRecovery(more);
    setOpened(true);
    setLoading(false);
  };
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={t("studio.story.recoverySection", "스토리 복구")}>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={buttonClass} disabled={disabled} onClick={() => { void replace(workspace.importLegacy()); }}>
          {t("studio.story.importLegacy", "이전 브라우저 초안 가져오기")}
        </button>
        <button type="button" className={buttonClass} disabled={disabled} onClick={() => { void load(); }}>
          {t("studio.story.listRecovery", "보존한 스토리 보기")}
        </button>
      </div>
      {loading && <p role="status" className="text-xs text-fg-3">{t("studio.story.loadingRecovery", "복구 원본을 확인하고 있습니다…")}</p>}
      {opened && !loading && workspace.recoveryEntries.length === 0 && <p className="text-xs text-fg-3">{t("studio.story.noRecovery", "이 문서에 보존한 복구 원본이 없습니다.")}</p>}
      {opened && workspace.recoveryEntries.map((entry, index) => (
        <details key={entry.id} className="min-w-0 rounded border border-line p-2">
          <summary className="min-h-11 cursor-pointer text-xs text-fg">
            {entry.document?.title || t("studio.story.recoveryNumber", { number: index + 1 }, "복구 원본 {number}")}
          </summary>
          {entry.document && <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs text-fg-2">{entry.document.canvasText.slice(0, 500)}</p>}
          {!entry.document && <p className="text-xs text-fg-2">{t("studio.story.rawRecoveryOnly", "해석할 수 없는 원본입니다. 원문을 내려받을 수 있습니다.")}</p>}
          <div className="flex flex-wrap gap-1">
            <button type="button" className={buttonClass} disabled={disabled} onClick={() => { void download(entry.raw); }}>
              {t("studio.story.downloadRecoveryCopy", "복구 원본 다운로드")}
            </button>
            <button type="button" className={buttonClass} disabled={disabled || !entry.document} onClick={() => { void replace(workspace.restoreEntry(entry)); }}>
              {t("studio.story.restoreCopy", "현재 원고를 보존하고 이 원본 복원")}
            </button>
          </div>
        </details>
      ))}
      {opened && workspace.recoveryCursor && <button type="button" className={buttonClass} disabled={disabled} onClick={() => { void load(true); }}>{t("studio.story.moreRecovery", "복구 원본 더 보기")}</button>}
    </section>
  );
}
