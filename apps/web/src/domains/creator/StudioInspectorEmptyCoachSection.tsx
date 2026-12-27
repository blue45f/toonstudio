import { Compass, ImagePlus, PenTool } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useStudioCanvasStartDockExpanded } from "./canvas/studio-canvas-start-dock-state";
import { useStudioCanvasFocusMode } from "./studio-shell/studio-canvas-focus-mode";
import {
  consumeStudioFormatStarterPenWidth,
  readStudioFormatStarterBundle,
  type StudioFormatStarterBundle,
} from "./studio-shell/studio-workflow-stage-desk";
import { StudioWorkflowStageSwitcher } from "./studio-shell/StudioWorkflowStageSwitcher";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioInspectorEmptyCoachSection({
  model,
}: {
  model: StudioInspectorAsideModel;
}) {
  const bt = useBilingual("studio.startCoach");
  const {
    activateCanvasTool,
    announceDrawingShortcut,
    changeInspectorLayout,
    inspectorContentMode,
    inspectorLayout,
    openFeatureTutorial,
    setUnselectedImageToolsVisible,
    setEyedropperActive,
    setStrokeWidth,
    unselectedImageToolsVisible,
  } = model;
  const imageEditButtonRef = useRef<HTMLButtonElement>(null);
  const previousImageToolsVisibleRef = useRef(unselectedImageToolsVisible);
  const startDockExpanded = useStudioCanvasStartDockExpanded();
  const { isFocusMode } = useStudioCanvasFocusMode();
  const [starterBundle, setStarterBundle] = useState<StudioFormatStarterBundle | null>(
    () => readStudioFormatStarterBundle(),
  );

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
      {!isFocusMode ? <StudioWorkflowStageSwitcher model={model} /> : null}
      {inspectorContentMode === "empty" && !unselectedImageToolsVisible && !startDockExpanded && (
        <div
          data-testid="studio-inspector-empty-coach"
          className="rounded-xl border border-line bg-panel/40 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold tracking-tight text-fg">{bt("바로 시작", "Get started")}</p>
            <div aria-hidden="true" className="flex items-center gap-1 font-mono text-[11px] text-fg-3">
              <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-semibold text-fg-2">B</kbd>
              <span>{bt("펜", "Pen")}</span>
              <kbd className="ml-1 rounded border border-line bg-card px-1.5 py-0.5 font-semibold text-fg-2">V</kbd>
              <span>{bt("선택", "Select")}</span>
            </div>
          </div>
          {starterBundle ? (
            <p
              data-testid="studio-starter-bundle-notice"
              className="mt-2 text-xs text-fg-2 [word-break:keep-all]"
            >
              {bt(starterBundle.summaryKo, starterBundle.summaryEn)}
            </p>
          ) : null}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-label={bt("펜으로 그리기", "Draw with the pen")}
              data-inspector-priority="essential"
              data-inspector-control-id="coach.pen"
              className="flex min-h-11 items-center gap-2 rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-2 text-left text-xs font-semibold text-fg transition-colors hover:border-accent/70"
              onClick={() => {
                const presetPenWidth = consumeStudioFormatStarterPenWidth();
                if (presetPenWidth !== null && typeof setStrokeWidth === "function") {
                  setStrokeWidth(presetPenWidth);
                  setStarterBundle(readStudioFormatStarterBundle());
                }
                activateCanvasTool("draw", "pen");
                setEyedropperActive(false);
                announceDrawingShortcut(bt("펜 · 캔버스에 바로 그려 보세요", "Pen · draw right on the canvas"));
              }}
            >
              <PenTool size={14} className="shrink-0 text-accent" aria-hidden="true" />
              <span>{bt("펜 그리기", "Draw")}</span>
            </button>
            <button
              ref={imageEditButtonRef}
              type="button"
              aria-label={bt("이미지 편집 · 전문 도구 열기", "Edit an image · open the pixel tools")}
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
              <span>{bt("이미지 편집", "Edit an image")}</span>
            </button>
          </div>
          <button
            type="button"
            aria-label={bt("스튜디오 사용법 따라 하기", "Follow the Studio guide")}
            data-inspector-priority="essential"
            data-inspector-control-id="coach.tutorial"
            className="mt-1.5 flex min-h-11 w-full items-center gap-2 rounded-lg border border-line bg-canvas/45 px-2.5 py-2 text-left text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised hover:text-fg"
            onClick={() => openFeatureTutorial(null)}
          >
            <Compass size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("사용법 가이드 투어", "Take the guided tour")}</span>
          </button>
        </div>
      )}
    </>
  );
}
