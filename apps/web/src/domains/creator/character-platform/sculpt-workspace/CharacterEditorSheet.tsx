import { X } from "lucide-react";
import { useEffectEvent, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { activateStudioModalSheet } from "../../workspace/useStudioModalSheet";
import { isCharacterShaperTypingTarget, pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import "./character-editor-sheet.css";

interface Props {
  readonly id?: string;
  readonly kind: "more" | "save" | "reset" | "output" | "cast";
  readonly label: string;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
  readonly feedback?: ReactNode;
}

/** 작업실 포털 안에서 브라우저 최상위 레이어를 사용해 뷰포트와 하단 도구의 입력을 격리한다. */
export function CharacterEditorSheet({ id, kind, label, triggerRef, onDismiss, children, feedback }: Props) {
  const bt = useBilingual("CharacterEditorSheet");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dismiss = useEffectEvent(onDismiss);
  const output = kind === "output";

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const owner = dialog.ownerDocument;
    const root = dialog.closest<HTMLElement>("[data-character-shaper]") ?? dialog.parentElement;
    const trigger = triggerRef.current;
    if (!root) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.open = true;
    const first = dialog.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus({ preventScroll: true });
    const releaseModal = activateStudioModalSheet({
      root, dialog, document: owner, initialFocus: first, returnFocus: trigger, onDismiss: () => dismiss(),
    });
    // 브라우저가 ::backdrop의 입력을 dialog 자체로 전달한다. 클릭이 끝날 때까지 가림막을 유지한다.
    let backdropPress = false;
    const startPress = (event: PointerEvent) => { backdropPress = event.target === dialog; };
    const cancelPress = () => { backdropPress = false; };
    const endPress = (event: MouseEvent) => {
      const outside = backdropPress && event.target === dialog;
      backdropPress = false;
      if (outside) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    };
    dialog.addEventListener("pointerdown", startPress);
    dialog.addEventListener("pointercancel", cancelPress);
    dialog.addEventListener("click", endPress);
    const releaseKeys = pushCharacterShaperKeyLayer((event) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        if (!event.isComposing && !event.defaultPrevented) {
          event.preventDefault();
          dismiss();
        }
      } else if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
        // 입력란의 기본 실행 취소는 유지하고, 배역이나 포즈의 이력에는 전달하지 않는다.
        if (!isCharacterShaperTypingTarget(event.target)) event.preventDefault();
        event.stopImmediatePropagation();
      }
      return true;
    }, window);
    // 가상 키보드가 열린 뒤에도 입력 중인 칸이 스크롤 영역 안에 남아야 한다.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      const active = owner.activeElement;
      if (active instanceof HTMLInputElement && dialog.contains(active)) {
        active.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }
    });
    observer?.observe(dialog);
    return () => {
      observer?.disconnect();
      releaseKeys();
      dialog.removeEventListener("pointerdown", startPress);
      dialog.removeEventListener("pointercancel", cancelPress);
      dialog.removeEventListener("click", endPress);
      if (dialog.open) {
        if (typeof dialog.close === "function") dialog.close();
        else dialog.open = false;
      }
      releaseModal();
      // 전환·회전 중 기존 트리거가 사라지거나 잠긴 경우 현재 레이아웃의 버튼으로 복귀한다.
      const target = trigger?.isConnected && !trigger.disabled ? trigger : root.querySelector<HTMLButtonElement>(
        output ? "[data-character-output-settings], [data-character-dock-action='export']"
          : "[data-character-primary-save]:not(:disabled), [data-character-summary-more]",
      );
      if (target?.isConnected && owner.activeElement !== target && !target.closest("[inert]")) {
        target.focus({ preventScroll: true });
      }
    };
  }, [triggerRef, output]);

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label={label}
      data-studio-vrm-child-tool="true"
      data-character-editor-sheet={kind}
      data-character-shaper-popover={output || kind === "cast" ? undefined : kind}
      id={output ? undefined : id}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onDismiss(); }}
      className="rounded-2xl border border-line bg-card text-fg shadow-xl"
    >
      {kind !== "reset" && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-panel pl-4 pr-1">
          <span className="text-sm font-bold">{kind === "more" ? bt("캐릭터와 변형", "Character and looks") : label}</span>
          <button type="button" aria-label={bt("패널 닫기", "Close panel")} onClick={onDismiss}
            className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised hover:text-fg", STUDIO_FOCUS_RING)}>
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
      <div
        id={output ? id : undefined}
        role={output ? "group" : undefined}
        aria-label={output ? "내보내기" : undefined}
        data-character-export-sheet={output ? "true" : undefined}
        data-character-editor-scroll=""
      >
        {children}
      </div>
      {feedback}
    </dialog>
  );
}
