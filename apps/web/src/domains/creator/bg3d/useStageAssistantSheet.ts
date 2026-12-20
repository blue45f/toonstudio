import { useLayoutEffect, useRef, useState } from "react";

import type { StudioBg3dAssistantSheetState, StudioBg3dAssistantStep } from "./studio-bg3d-scene-assistant";

/** 가로로 돌린 휴대폰에서는 제목까지 포함한 바깥 패널이 스크롤을 맡는다. */
export function stageToolScrollPanel(content: HTMLElement) {
  const outer = content.closest<HTMLElement>(".scene-assistant__panel");
  return outer && getComputedStyle(content).overflowY === "visible"
    && ["auto", "scroll"].includes(getComputedStyle(outer).overflowY) ? outer : content;
}

/** 같은 단계에서는 스크롤과 선택 위치를 기억하고, 크롭 확인 뒤에는 직전 설정으로 돌아간다. */
export function useStageAssistantSheet(modalOpen: boolean, step: StudioBg3dAssistantStep) {
  const [sheetState, setSheetState] = useState<StudioBg3dAssistantSheetState>("half");
  const sheetHandleRef = useRef<HTMLButtonElement>(null), panelScrollRef = useRef<HTMLDivElement>(null);
  const aspectSelectRef = useRef<HTMLSelectElement>(null);
  const cropPreviewReturnRef = useRef<{ sheet: "half" | "full"; scrollTop: number } | null>(null);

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
    const previous = cropPreviewReturnRef.current;
    if (!previous) return;
    if (!modalOpen || step !== "finish") {
      cropPreviewReturnRef.current = null;
    } else if (sheetState === "peek") {
      sheetHandleRef.current?.focus({ preventScroll: true });
    } else {
      cropPreviewReturnRef.current = null;
      const select = aspectSelectRef.current;
      if (select && !select.disabled) select.focus({ preventScroll: true });
      if (panelScrollRef.current) stageToolScrollPanel(panelScrollRef.current).scrollTop = previous.scrollTop;
    }
  }, [modalOpen, sheetState, step]);

  const viewCrop = () => {
    if (sheetState === "peek") return;
    const panel = panelScrollRef.current;
    cropPreviewReturnRef.current = { sheet: sheetState, scrollTop: panel ? stageToolScrollPanel(panel).scrollTop : 0 };
    setSheetState("peek");
  };
  const openInsertSettings = () => setSheetState(cropPreviewReturnRef.current?.sheet ?? "half");
  return { sheetState, setSheetState, panelScrollRef, sheetHandleRef, aspectSelectRef, viewCrop, openInsertSettings };
}
