import { useCallback, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { DialogueBatchItem } from "./studio-dialogue-batch";

const ACTION = "min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

/** 입력 중에는 초안만 고친다. 원고가 수정을 거절했다면 다시 반영하거나 직접 버릴 때까지 남긴다. */
export function useDialogueDrafts(
  items: readonly DialogueBatchItem[],
  onPatchText: (pageId: string, elId: string, text: string) => boolean | void,
  onClose: () => void,
) {
  const bt = useBilingual("StudioDialogueBatchPanel");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [rejectedIds, setRejectedIds] = useState<string[]>([]);
  const [storyPending, setStoryPending] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const rejectedId = rejectedIds[0];
  const rejected = items.find((item) => item.id === rejectedId);
  const pending = rejectedIds.length > 0 || storyPending;

  const clearDraft = (id: string) => {
    setDrafts((previous) => {
      const { [id]: _removed, ...rest } = previous;
      return rest;
    });
    setRejectedIds((ids) => ids.filter((other) => other !== id));
    setConfirmClose(false);
  };

  const commitDraft = (item: DialogueBatchItem, reason: "confirm" | "blur" = "confirm"): boolean => {
    const draft = drafts[item.id];
    if (draft == null) return true;
    // 취소·재시도 버튼의 클릭보다 blur가 먼저 온다. 거절된 수정은 사용자가 직접 반영한다.
    if (reason === "blur" && rejectedIds.includes(item.id) && draft !== item.text) return false;
    if (draft !== item.text && (item.locked || onPatchText(item.pageId, item.id, draft) === false)) {
      setRejectedIds((ids) => ids.includes(item.id) ? ids : [...ids, item.id]);
      return false;
    }
    clearDraft(item.id);
    return true;
  };

  const requestClose = useCallback(() => {
    if (rejectedId) return;
    if (storyPending) setConfirmClose(true);
    else onClose();
  }, [onClose, rejectedId, storyPending]);

  const notice = rejectedId ? (
    <div role="alert" className="shrink-0 space-y-1 border-b border-line bg-panel px-3 py-2 text-xs text-fg">
      <p className="font-semibold">{bt("대사를 반영하지 못했어요. 초안은 남아 있어요.", "Couldn't update the dialogue. Your draft is here.")}</p>
      <p className="truncate">{drafts[rejectedId] || bt("빈 대사", "Empty line")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ACTION} onClick={() => clearDraft(rejectedId)}>
          {bt("이 수정 취소", "Discard this edit")}
        </button>
        {rejected && !rejected.locked && (
          <button type="button" className={ACTION} onClick={() => commitDraft(rejected)}>
            {bt("다시 반영", "Retry")}
          </button>
        )}
      </div>
    </div>
  ) : confirmClose && storyPending ? (
    <div role="alert" className="shrink-0 space-y-1 border-b border-line bg-panel px-3 py-2 text-xs text-fg">
      <p>{bt("아직 저장하지 않은 회차 대사가 있어요.", "You have unsaved dialogue in the story editor.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ACTION} onClick={() => setConfirmClose(false)}>{bt("계속 편집", "Keep editing")}</button>
        <button type="button" className={ACTION} onClick={onClose}>{bt("버리고 닫기", "Discard and close")}</button>
      </div>
    </div>
  ) : null;

  return { drafts, setDrafts, setStoryPending, pending, commitDraft, clearDraft, requestClose, notice };
}
