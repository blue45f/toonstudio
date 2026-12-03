import { useEffect, useRef } from "react";
import { X } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioTouchGestureHint } from "./studio-touch-gesture-policy";

import type { StudioTouchTapPreferences } from "./studio-touch-gesture-policy";

function closeDialog(dialog: HTMLDialogElement | null) {
  if (!dialog?.open) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

/** 자동 안내 대신 사용자가 요청할 때 현재 손가락 설정을 설명한다. */
export function StudioDrawingClarityMobileHelp({ touch, onClose, onTutorial }: {
  readonly touch: StudioTouchTapPreferences;
  readonly onClose: () => void;
  readonly onTutorial: () => void;
}) {
  const bt = useBilingual("studio.drawingClarity"), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") { dialog.showModal(); dialog.setAttribute("aria-modal", "true"); }
    else { dialog.setAttribute("open", ""); dialog.setAttribute("aria-modal", "false"); }
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
    return () => closeDialog(dialog);
  }, []);
  const finish = (action: () => void) => { closeDialog(ref.current); action(); };
  return <dialog ref={ref} className="studio-drawing-clarity-mobile-help" aria-labelledby="studio-clarity-mobile-help-title"
    onCancel={(event) => { event.preventDefault(); finish(onClose); }} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(onClose); }
    }}>
    <header><h2 id="studio-clarity-mobile-help-title">{bt("그리기·손가락 안내", "Drawing and touch guide")}</h2><button type="button" className="studio-drawing-clarity-button" onClick={() => finish(onClose)} aria-label={bt("그리기 안내 닫기", "Close drawing guide")}><X size={18} aria-hidden /></button></header>
    <p>{bt("아래의 펜을 고르고 캔버스에 그려요. 펜을 다시 누르면 굵기와 브러시 설정을 바꿀 수 있어요.", "Choose Pen below and draw on the canvas. Tap Pen again to change the brush and its size.")}</p>
    {/* 설정 화면 요약과 같은 함수로 만든다 — 손가락 설정을 바꾸면 이 안내도 같은 말을 한다. */}
    <p data-studio-touch-gesture-help>{studioTouchGestureHint(touch, bt)}</p>
    <button type="button" className="studio-drawing-clarity-button w-full" onClick={() => finish(onTutorial)}>{bt("사용법 따라 하기", "Open guided tour")}</button>
  </dialog>;
}
