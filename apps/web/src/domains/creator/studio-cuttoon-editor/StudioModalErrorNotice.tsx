"use no memo";
import { Suspense, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { STUDIO_ICON_SIZE } from "../workspace/chrome-ui";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const LazyStudioProjectOpenRecoveryActions = lazyRetry(() => import("./StudioProjectOpenRecoveryActions").then((module) => ({ default: module.StudioProjectOpenRecoveryActions })), "StudioProjectOpenRecoveryActions");
const LazyStudioSaveSizeActions = lazyRetry(() => import("./StudioSaveSizeActions").then((module) => ({ default: module.StudioSaveSizeActions })), "StudioSaveSizeActions");
/** `workspace/save-size-limit`이 알리는 글. 저장할 때 불러오는 파일이라 글로 알아본다. */
const SAVE_SIZE_ERROR = /서버 저장 한도|over the server limit/u;

/** Keep the single dismissible error inside the active modal's accessible focus scope. */
export function StudioModalErrorNotice({ dialogRef, children }: {
  readonly dialogRef: RefObject<HTMLElement | null> | null;
  readonly children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!dialogRef) return;
    let active = true;
    const sync = () => {
      if (!active) return;
      const dialog = dialogRef.current;
      setTarget(dialog?.isConnected && dialog.getAttribute("aria-modal") === "true" ? dialog : null);
    };
    sync();
    // A sibling dialog ref can be assigned later in this same layout commit.
    queueMicrotask(sync);
    // The sheets are lazy-loaded; an error can arrive before their dialog ref is mounted.
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal"] });
    return () => { active = false; observer.disconnect(); };
  }, [dialogRef]);
  if (!dialogRef || target !== dialogRef.current || !target?.isConnected) return children;
  return createPortal(
    <div data-studio-modal-error-notice="true" className="sticky top-0 z-20 order-first max-h-[30dvh] shrink-0 overflow-y-auto overscroll-contain bg-panel">
      {children}
    </div>,
    target,
  );
}

/** The alert owns the same error state and recovery actions wherever it is displayed. */
export function StudioEditorErrorFeedback({ session: s }: {
  readonly session: Pick<StudioCuttoonEditorViewSession, "error" | "setError" | "modalMobileSheet" | "pagesSheetRef" | "propsSheetRef" | "brushManagerSheetRef" | "colorVisionSheetRef" | "projectArchiveStatus" | "projectArchiveBusy" | "projectArchiveImportInputRef" | "projectImportInputRef" | "setExportMenuOpen" | "setMobileSheet" | "studioMenubarContentHandlers">;
}) {
  const { error, projectArchiveStatus, projectArchiveBusy, projectArchiveImportInputRef, projectImportInputRef, setError } = s;
  if (!error) return null;
  const dialogRef = s.modalMobileSheet === "pages" ? s.pagesSheetRef
    : s.modalMobileSheet === "props" ? s.propsSheetRef
      : s.modalMobileSheet === "brushes" ? s.brushManagerSheetRef
        : s.modalMobileSheet === "color-vision" ? s.colorVisionSheetRef : null;
  return <StudioModalErrorNotice dialogRef={dialogRef}>
    <div role="alert" className="my-0.5 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-bad/40 bg-panel/95 px-2.5 py-1.5 text-xs text-bad shadow-md">
      <span className="min-w-0 flex-1 break-words [word-break:keep-all]">{error}</span>
      <button type="button" data-studio-status-error-dismiss aria-label="오류 메시지 닫기" className="-mr-1 grid size-11 shrink-0 place-items-center rounded transition hover:bg-bad/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => setError(null)}>
        <X size={STUDIO_ICON_SIZE.subtab} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {projectArchiveStatus?.tone === "bad" && projectArchiveStatus.failureDuring === "open" && projectArchiveStatus.text === error ? <Suspense fallback={null}><LazyStudioProjectOpenRecoveryActions errorMessage={error} projectArchiveBusy={projectArchiveBusy} projectArchiveStatus={projectArchiveStatus} projectArchiveImportInputRef={projectArchiveImportInputRef} projectImportInputRef={projectImportInputRef} /></Suspense> : null}
      {SAVE_SIZE_ERROR.test(error) ? <Suspense fallback={null}><LazyStudioSaveSizeActions session={s} /></Suspense> : null}
    </div>
  </StudioModalErrorNotice>;
}
