import { Eraser, Trash2 } from "lucide-react";

import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { studioClearPageRequest, studioDeletePageRequest } from "../workspace/destructive-command-catalog";

type StudioPageRowDestructiveActionsProps = Readonly<{
  pageNumber: number;
  elementCount: number;
  canDelete: boolean;
  onClear: () => void;
  onDelete: () => void;
}>;

export function StudioPageRowDestructiveActions({
  pageNumber, elementCount, canDelete, onClear, onDelete,
}: StudioPageRowDestructiveActionsProps) {
  return (
    <>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        if (elementCount === 0) return;
        void (async () => {
          if (
            !(await confirmStudioDestructiveAction(
              studioClearPageRequest({
                pageNumber,
                elementCount,
              }),
            ))
          ) return;
          onClear();
        })();
      }}
      disabled={elementCount === 0}
      className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 hover:bg-raised disabled:opacity-30 lg:rounded"
      title={
        elementCount === 0
          ? "이미 빈 페이지예요"
          : "이 페이지 내용 비우기"
      }
      aria-label="이 페이지 내용 비우기"
    >
      <Eraser size={14} aria-hidden />
    </button>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        if (!canDelete) return;
        void (async () => {
          if (
            !(await confirmStudioDestructiveAction(
              studioDeletePageRequest({
                pageNumber,
                elementCount,
              }),
            ))
          ) return;
          onDelete();
        })();
      }}
      disabled={!canDelete}
      className="grid size-11 shrink-0 place-items-center rounded-xl text-bad hover:bg-bad-soft/20 disabled:opacity-30 lg:rounded"
      title="페이지 삭제"
      aria-label="페이지 삭제"
    >
      <Trash2 size={14} aria-hidden />
    </button>
    </>
  );
}
