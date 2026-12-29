import { useEffect, useRef } from "react";
import { X } from "lucide-react";

import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioTouchGestureSteps } from "./studio-palm-rejection";

import type { StudioTouchTapPreferences } from "./studio-touch-gesture-policy";

function TouchDiagram({ fingers, pinch }: { readonly fingers: number; readonly pinch?: boolean }) {
  return (
    <svg width="56" height="36" viewBox="0 0 56 36" data-gesture={pinch ? "pinch" : "tap"} aria-hidden="true">
      {Array.from({ length: fingers }, (_, i) => (
        <g key={i} transform={`translate(${28 + (i - (fingers - 1) / 2) * 13} 18)`}>
          <g className="touch-point">
            <circle r="5" fill="var(--color-accent-soft)" stroke="currentColor" strokeWidth="1.25" />
            <circle r="2.4" fill="var(--color-accent)" />
          </g>
        </g>
      ))}
      <path d={pinch ? "M13 18H3m4-4-4 4 4 4m36-4h10m-4-4 4 4-4 4" : "M25 7l-2-4m8 4 2-4M28 6V1"}
        fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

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
  const gestures = studioTouchGestureSteps(touch, bt);
  const finish = (action: () => void) => { closeDialog(ref.current); action(); };
  return <dialog ref={ref} className="studio-drawing-clarity-mobile-help" aria-labelledby="studio-clarity-mobile-help-title"
    onCancel={(event) => { event.preventDefault(); finish(onClose); }} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(onClose); }
    }}>
    <header><h2 id="studio-clarity-mobile-help-title">{bt("그리기·손가락 안내", "Drawing and touch guide")}</h2><button type="button" className="studio-drawing-clarity-button" onClick={() => finish(onClose)} aria-label={bt("그리기 안내 닫기", "Close drawing guide")}><X size={18} aria-hidden /></button></header>
    <p><StudioToolArtwork tool="pen" /><span>{bt("아래의 펜을 고르고 캔버스에 그려요. 펜을 다시 누르면 굵기와 브러시 설정을 바꿀 수 있어요.", "Choose Pen below and draw on the canvas. Tap Pen again to change the brush and its size.")}</span></p>
    <ul data-studio-touch-gesture-help>
      {gestures.map(({ fingers, pinch, label }, index) => (
        <li key={pinch ? "pinch" : fingers}>
          <TouchDiagram fingers={fingers} pinch={pinch} />
          <span>{label}{index < gestures.length - 1 ? " " : ""}</span>
        </li>
      ))}
    </ul>
    <p><StudioToolArtwork tool="color" /><span>{bt("최근 쓴 색이 있으면 선택 도구로 화면을 길게 눌러 다시 골라요.", "With Select active, press and hold to pick a recent color if you have one.")}</span></p>
    <button type="button" className="studio-drawing-clarity-button w-full" onClick={() => finish(onTutorial)}>{bt("사용법 따라 하기", "Open guided tour")}</button>
  </dialog>;
}
