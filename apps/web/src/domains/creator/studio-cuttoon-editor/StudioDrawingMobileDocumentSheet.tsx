import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioBottomSheetGesture } from "../workspace/useStudioBottomSheetGesture";
import type { StudioMainMenuGroup } from "../workspace/main-menu-model";
import { StudioDrawingDocumentPanelBody } from "./StudioDrawingDocumentPopover";
import { StudioDrawingDocumentIdentity } from "./StudioDrawingDocumentIdentity";
import type { StudioDrawingDocumentPopoverSession, StudioDrawingDocumentStageAction } from "./StudioDrawingDocumentPopover";
import { useStudioDrawingSaveDot } from "./use-studio-drawing-save-dot";
import { StudioDrawingClarityTaskDialog } from "./StudioDrawingClarityTaskDialog";

export type StudioDrawingMobileDocumentSheetSession = StudioDrawingDocumentPopoverSession & {
  readonly studioMainMenuGroups: readonly StudioMainMenuGroup[];
};

/**
 * 반높이 '원고 정보' 시트의 손잡이. 다른 폰 시트와 같은 끌기(아래로 밀어 닫기·눌러 닫기·키보드)를 쓴다.
 * 닫기는 TaskDialog의 마무리(finish)를 타서 초점이 제목 단추로 돌아간다.
 */
function DocumentSheetHandle({ onDismiss }: { readonly onDismiss: () => void }) {
  const bt = useBilingual("studio.drawingClarity");
  const sheetRef = useRef<HTMLElement | null>(null);
  const { handleProps } = useStudioBottomSheetGesture({
    activeKey: "document",
    ariaLabel: bt("원고 정보 닫기 — 아래로 밀거나 눌러 닫기", "Close draft info — swipe down or tap"),
    onDismiss,
    sheetRef,
  });
  return (
    <button {...handleProps} ref={(node) => { sheetRef.current = node?.closest("dialog") ?? null; }}
      title={bt("원고 정보 닫기", "Close draft info")}
      className="group flex min-h-11 w-full shrink-0 cursor-grab select-none items-start justify-center rounded-xl pt-2 active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent">
      <span aria-hidden className="h-1 w-10 rounded-full bg-line-strong transition-colors duration-150 group-hover:bg-fg-3 group-focus-visible:bg-accent motion-reduce:transition-none" />
    </button>
  );
}

/**
 * 폰 상단의 제목과 짧은 저장 상태. 누르면 데스크톱 제목 팝오버와 같은 내용을 반높이 '원고 정보' 시트로 연다.
 * 수동 저장(지금 저장·파일로 저장·저장 기록)과 페이지·이름 바꾸기가 여기에 모인다.
 */
export function StudioDrawingMobileDocumentSheet({ session: s, pageLabel, onOpenPages, onTroubleshoot }: {
  readonly session: StudioDrawingMobileDocumentSheetSession;
  readonly pageLabel: string;
  readonly onOpenPages: () => void;
  readonly onTroubleshoot: (trigger: HTMLElement) => void;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const { dot, dotLabel, summary } = useStudioDrawingSaveDot(s);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetId = useId();
  const saveDotProblem = dot === "problem";
  useLayoutEffect(() => {
    const titleEl = triggerRef.current?.closest<HTMLElement>(".studio-drawing-clarity-title");
    if (!titleEl || !saveDotProblem) return;
    titleEl.setAttribute("data-studio-save-dot-problem", "true");
    return () => { titleEl.removeAttribute("data-studio-save-dot-problem"); };
  }, [saveDotProblem]);
  const title = s.title.trim() || bt("제목 없는 원고", "Untitled draft");
  // 파일로 저장은 메뉴의 실제 백업 명령(.json, 프로젝트 가져오기로 다시 연다)을 그대로 쓴다.
  const backup = s.studioMainMenuGroups.flatMap((group) => group.items).find((menuItem) => menuItem.commandId === "file.export-backup");
  const extraItems: StudioDrawingDocumentStageAction[] = backup
    ? [{ id: "save-file", label: bt("파일로 저장 (.json)", "Save as file (.json)"), disabled: backup.disabled, run: () => backup.onSelect() }]
    : [];
  const stages: StudioDrawingDocumentStageAction[] = [{ id: "story", label: pageLabel, run: onOpenPages }];
  // 반높이 시트 위로 보이는 캔버스(바깥)를 누르면 닫는다. 시트 안에서 시작한 끌기는 닫지 않는다.
  // close 이벤트가 TaskDialog의 마무리(초점을 제목 단추로 돌림)를 그대로 탄다.
  useEffect(() => {
    if (!open) return;
    const dialog = document.getElementById(sheetId);
    if (!(dialog instanceof HTMLDialogElement)) return;
    const outside = (event: MouseEvent) => {
      if (event.target !== dialog) return false;
      const box = dialog.getBoundingClientRect();
      return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    };
    let startedOutside = false;
    const down = (event: PointerEvent) => { startedOutside = outside(event); };
    const click = (event: MouseEvent) => {
      const close = startedOutside && outside(event) && dialog.hasAttribute("open");
      startedOutside = false;
      if (!close) return;
      if (typeof dialog.close === "function") dialog.close();
      else { dialog.removeAttribute("open"); dialog.dispatchEvent(new Event("close")); }
    };
    dialog.addEventListener("pointerdown", down);
    dialog.addEventListener("click", click);
    return () => { dialog.removeEventListener("pointerdown", down); dialog.removeEventListener("click", click); };
  }, [open, sheetId]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-drawing-document-trigger studio-drawing-mobile-document-trigger"
        data-studio-document-popover-trigger="true"
        data-studio-mobile-document-trigger="true"
        data-studio-save-dot-state={dot}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? sheetId : undefined}
        aria-labelledby={`${sheetId}-action ${sheetId}-identity`}
        aria-describedby={summary !== dotLabel ? `${sheetId}-status-detail` : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span id={`${sheetId}-action`} className="sr-only">{bt("원고 정보 열기:", "Open draft info:")}</span>
        <StudioDrawingDocumentIdentity id={`${sheetId}-identity`} title={title} dot={dot} summary={summary} />
      </button>
      {summary !== dotLabel ? <span id={`${sheetId}-status-detail`} className="sr-only">{dotLabel}</span> : null}
      {open && typeof document !== "undefined" ? createPortal(
        <StudioDrawingClarityTaskDialog id={sheetId} title={bt("원고 정보", "Draft info")} kind="document"
          returnFocus={() => triggerRef.current} onClose={() => setOpen(false)}>
          {(finish) => (
            <div className="studio-drawing-mobile-document-body" data-studio-document-sheet="true">
              <DocumentSheetHandle onDismiss={() => finish()} />
              <StudioDrawingDocumentPanelBody session={s} stages={stages} stagesLabel={bt("페이지", "Page")} onTroubleshoot={onTroubleshoot}
                triggerRef={triggerRef} onDone={() => finish()} extraItems={extraItems} showDensity={false} />
            </div>
          )}
        </StudioDrawingClarityTaskDialog>,
        document.body,
      ) : null}
    </>
  );
}
