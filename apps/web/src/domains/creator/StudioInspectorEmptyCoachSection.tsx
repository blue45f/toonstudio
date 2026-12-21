import { Compass, ImagePlus, PenTool } from "lucide-react";
import { useEffect, useRef } from "react";

import { useStudioCanvasStartDockExpanded } from "./canvas/studio-canvas-start-dock-state";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";

export function StudioInspectorEmptyCoachSection({
  model,
}: {
  model: StudioInspectorAsideModel;
}) {
  const {
    activateCanvasTool,
    announceDrawingShortcut,
    changeInspectorLayout,
    inspectorContentMode,
    inspectorLayout,
    openFeatureTutorial,
    setUnselectedImageToolsVisible,
    setEyedropperActive,
    unselectedImageToolsVisible,
  } = model;
  const imageEditButtonRef = useRef<HTMLButtonElement>(null);
  const previousImageToolsVisibleRef = useRef(unselectedImageToolsVisible);
  const startDockExpanded = useStudioCanvasStartDockExpanded();

  useEffect(() => {
    const wasVisible = previousImageToolsVisibleRef.current;
    previousImageToolsVisibleRef.current = unselectedImageToolsVisible;
    if (
      wasVisible &&
      !unselectedImageToolsVisible &&
      inspectorContentMode === "empty"
    ) {
      imageEditButtonRef.current?.focus({ preventScroll: true });
    }
  }, [inspectorContentMode, unselectedImageToolsVisible]);

  return (
    <>
      {inspectorContentMode === "empty" && !unselectedImageToolsVisible && !startDockExpanded && (
        <div
          data-testid="studio-inspector-empty-coach"
          className="rounded-xl border border-line bg-panel/40 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold tracking-tight text-fg">바로 시작</p>
            <div aria-hidden="true" className="flex items-center gap-1 font-mono text-[10px] text-fg-3">
              <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-semibold text-fg-2">B</kbd>
              <span>펜</span>
              <kbd className="ml-1 rounded border border-line bg-card px-1.5 py-0.5 font-semibold text-fg-2">V</kbd>
              <span>선택</span>
            </div>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-label="펜으로 그리기"
              data-inspector-priority="essential"
              data-inspector-control-id="coach.pen"
              className="flex min-h-11 items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-2 text-left text-xs font-semibold text-fg transition-colors hover:border-accent/70"
              onClick={() => {
                activateCanvasTool("draw", "pen");
                setEyedropperActive(false);
                announceDrawingShortcut("펜 · 캔버스에 바로 그려 보세요");
              }}
            >
              <PenTool size={14} className="shrink-0 text-accent" aria-hidden="true" />
              <span>펜 그리기</span>
            </button>
            <button
              ref={imageEditButtonRef}
              type="button"
              aria-label="이미지 편집 · 전문 도구 열기"
              data-inspector-priority="essential"
              data-inspector-control-id="coach.image-edit"
              className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-left text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised hover:text-fg"
              onClick={() => {
                setUnselectedImageToolsVisible(true);
                changeInspectorLayout({
                  ...inspectorLayout,
                  primary: "properties",
                  image: "quick",
                });
              }}
            >
              <ImagePlus size={14} className="shrink-0 text-fg-3" aria-hidden="true" />
              <span>이미지 편집</span>
            </button>
          </div>
          <button
            type="button"
            aria-label="스튜디오 사용법 따라 하기"
            data-inspector-priority="essential"
            data-inspector-control-id="coach.tutorial"
            className="mt-1.5 flex min-h-11 w-full items-center gap-2 rounded-lg border border-line bg-canvas/45 px-2.5 py-2 text-left text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised hover:text-fg"
            onClick={() => openFeatureTutorial(null)}
          >
            <Compass size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>사용법 가이드 투어</span>
          </button>
        </div>
      )}
    </>
  );
}
