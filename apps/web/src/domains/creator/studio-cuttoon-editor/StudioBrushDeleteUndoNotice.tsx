import { Undo2 } from "lucide-react";

import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "../workspace/chrome-ui";

import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

type StudioBrushDeleteUndoNoticeProps = Pick<
  StudioCuttoonEditorViewSession,
  | "brushUndoButtonRef"
  | "brushUndoToastRef"
  | "document"
  | "isMobile"
  | "mobileKeyboardInset"
  | "pendingBrushDelete"
  | "pendingBrushDeletes"
  | "setPausedBrushDeleteId"
  | "undoBrushDelete"
>;

export function StudioBrushDeleteUndoNotice({
  brushUndoButtonRef,
  brushUndoToastRef,
  document,
  isMobile,
  mobileKeyboardInset,
  pendingBrushDelete,
  pendingBrushDeletes,
  setPausedBrushDeleteId,
  undoBrushDelete,
}: StudioBrushDeleteUndoNoticeProps) {
  return pendingBrushDelete ? (
    <div
      ref={brushUndoToastRef}
      className="fixed left-1/2 z-[90] flex w-[min(calc(100vw-1.5rem),28rem)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-warn/40 bg-panel/95 p-2 pl-3 text-xs text-fg shadow-2xl backdrop-blur"
      style={{
        bottom: isMobile
          ? `calc(7.5rem + env(safe-area-inset-bottom) + ${mobileKeyboardInset}px)`
          : "1.5rem",
      }}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      onPointerEnter={() => setPausedBrushDeleteId(pendingBrushDelete.id)}
      onPointerLeave={() => {
        if (!brushUndoToastRef.current?.contains(document.activeElement)) {
          setPausedBrushDeleteId(null);
        }
      }}
      onFocusCapture={() => setPausedBrushDeleteId(pendingBrushDelete.id)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPausedBrushDeleteId(null);
        }
      }}
    >
      <span className="min-w-0 flex-1 leading-relaxed">
        <strong className="font-semibold">“{pendingBrushDelete.deleted.brush.name}” 삭제됨</strong>
        {pendingBrushDeletes.length > 1 ? ` · 복구 가능 ${pendingBrushDeletes.length}건` : ""}
      </span>
      <button
        ref={brushUndoButtonRef}
        type="button"
        onClick={() => void undoBrushDelete(pendingBrushDelete)}
        className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-warn/15 px-3 font-bold text-warn hover:bg-warn/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Undo2
          size={STUDIO_ICON_SIZE.context}
          strokeWidth={STUDIO_ICON_STROKE}
          aria-hidden
          className={studioChromeIconClass({ tone: "warn" })}
        />
        삭제 취소
      </button>
    </div>
  ) : null;
}
