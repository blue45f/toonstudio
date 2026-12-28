import { useLayoutEffect, useRef, useState } from "react";

import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dAssistantSheetState, StudioBg3dAssistantStep } from "./studio-bg3d-scene-assistant";

/** 가로로 돌린 휴대폰에서는 제목까지 포함한 바깥 패널이 스크롤을 맡는다. */
export function stageToolScrollPanel(content: HTMLElement) {
  const outer = content.closest<HTMLElement>(".scene-assistant__panel");
  return outer && getComputedStyle(content).overflowY === "visible"
    && ["auto", "scroll"].includes(getComputedStyle(outer).overflowY) ? outer : content;
}

type PreviewReturn = { readonly sheet: "half" | "full"; readonly scrollTop: number } & (
  | { readonly step: "finish" }
  | { readonly step: "arrange"; readonly trigger: HTMLButtonElement; readonly ids: readonly string[] }
);

/** 같은 단계에서는 스크롤 위치를 기억하고, 선택 항목이나 컷 범위를 확인한 뒤 직전 도구로 돌아간다. */
export function useStageAssistantSheet(h: StudioBg3dSceneAssistantHost, step: StudioBg3dAssistantStep, narrow: boolean) {
  const modalOpen = h.open;
  const [sheetState, setSheetState] = useState<StudioBg3dAssistantSheetState>("half");
  const sheetHandleRef = useRef<HTMLButtonElement>(null), panelScrollRef = useRef<HTMLDivElement>(null);
  const aspectSelectRef = useRef<HTMLSelectElement>(null);
  const previewReturnRef = useRef<PreviewReturn | null>(null);
  const live = useRef(h);
  useLayoutEffect(() => { live.current = h; });

  // 접힌 패널은 display:none이라 scrollTop 쓰기가 무시된다. 새 단계가 실제로 열릴 때 한 번만 되돌린다.
  const visiblePanelStep = useRef<typeof step | null>(null);
  useLayoutEffect(() => {
    const panel = panelScrollRef.current;
    if (!panel || visiblePanelStep.current === step) return;
    if (sheetState === "peek" && !panel.getClientRects().length) {
      visiblePanelStep.current = null;
      return;
    }
    stageToolScrollPanel(panel).scrollTop = 0;
    visiblePanelStep.current = step;
  }, [step, sheetState]);
  useLayoutEffect(() => {
    const previous = previewReturnRef.current;
    if (!previous) return;
    if (!modalOpen || step !== previous.step) {
      previewReturnRef.current = null;
      return;
    }
    if (sheetState !== "peek") {
      previewReturnRef.current = null;
      const control = previous.step === "finish" ? aspectSelectRef.current : previous.trigger;
      if (control?.isConnected && !control.disabled) control.focus({ preventScroll: true });
      if (panelScrollRef.current) stageToolScrollPanel(panelScrollRef.current).scrollTop = previous.scrollTop;
      return;
    }
    if (previous.step === "arrange" && !narrow) {
      setSheetState(previous.sheet);
      return;
    }
    sheetHandleRef.current?.focus({ preventScroll: true });
    if (previous.step !== "arrange") return;

    // 패널이 접힌 뒤 한 프레임을 그려야 평행 투영 카메라도 새 화면 너비와 높이를 반영한다.
    // 그 사이 선택이나 단계가 바뀌거나 새 카메라 조작이 시작되면 이전 요청을 취소한다.
    let frame = 0;
    const cancel = () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("wheel", cancel, true);
      window.removeEventListener("keydown", cancel, true);
    };
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("wheel", cancel, { capture: true, passive: true });
    window.addEventListener("keydown", cancel, true);
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        cancel();
        const host = live.current;
        const selected = host.selectedIdsRef?.current ?? host.selectedIds;
        if (!host.open || !previous.trigger.isConnected || previous.trigger.disabled || host.focusSelectionDisabledReason
          || !selected || selected.size !== previous.ids.length || !previous.ids.every(id => selected.has(id))) return;
        host.focusSelectedEntity();
      });
    });
    return cancel;
  }, [modalOpen, narrow, sheetState, step]);

  const scrollPosition = () => {
    const panel = panelScrollRef.current;
    return panel ? stageToolScrollPanel(panel).scrollTop : 0;
  };
  const viewCrop = () => {
    if (sheetState === "peek") return;
    previewReturnRef.current = { step: "finish", sheet: sheetState, scrollTop: scrollPosition() };
    setSheetState("peek");
  };
  const viewSelection = (trigger: HTMLButtonElement) => {
    if (!narrow) return h.focusSelectedEntity();
    if (sheetState === "peek") return;
    const ids = [...(h.selectedIds ?? [])];
    if (!ids.length) return;
    previewReturnRef.current = { step: "arrange", sheet: sheetState, scrollTop: scrollPosition(), trigger, ids };
    setSheetState("peek");
  };
  const openPanel = () => setSheetState(previewReturnRef.current?.sheet ?? "half");
  return { sheetState, setSheetState, panelScrollRef, sheetHandleRef, aspectSelectRef, viewCrop, viewSelection, openPanel };
}
