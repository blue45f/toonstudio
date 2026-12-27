import {
  ChevronDown,
  Compass,
  Eraser,
  FileOutput,
  Grid2x2,
  ImagePlus,
  Layers,
  LayoutGrid,
  MessageSquare,
  MousePointer2,
  PenTool,
  Shapes,
  Sticker,
} from "lucide-react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import {
  readStudioFormatStarterBundle,
  resolveRecommendedExportPreset,
  resolveStudioFormatStarterBundle,
  setStudioWorkflowDeskStage,
  STUDIO_WORKFLOW_DESK_STAGES,
  useStudioWorkflowDeskStage,
  type StudioWorkflowDeskStageId,
} from "./studio-workflow-stage-desk";

interface StageToolAction {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly icon: ReactNode;
  readonly onRun: () => void;
}

const EXPORT_PRESET_LABEL_EN: Readonly<Record<string, string>> = Object.freeze({
  "generic-webtoon": "Vertical Webtoon",
  "sns-card": "SNS Card",
  "print-edition": "Print Edition",
  globalcomix: "GlobalComix",
  "naver-challenge": "Naver Challenge",
  "tapas-comic": "Tapas Episode",
});

const TOOL_BUTTON_CLASS =
  "flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-left text-xs font-semibold text-fg-2 [word-break:keep-all] transition-colors duration-150 hover:border-accent/60 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none";

/**
 * 전체 도구 모드 인스펙터용 4단계 책상 전환기(콘티 · 그리기 · 식자 · 내보내기).
 * 현재 단계의 핵심 도구만 우선 표시하고 나머지 단계 도구는 닫힌 단일 깊이 `<details>`에 접어 둔다.
 */
export function StudioWorkflowStageSwitcher({
  model,
}: {
  readonly model: StudioInspectorAsideModel;
}) {
  const bt = useBilingual("StudioWorkflowStageSwitcher");
  const { stage: activeStage } = useStudioWorkflowDeskStage();
  const {
    activateCanvasTool,
    announceDrawingShortcut,
    changeInspectorLayout,
    disarmAllPixelTools,
    inspectorLayout,
    openFeatureTutorial,
    setEyedropperActive,
    setMenu,
    setShowWebtoonGuides,
    setStrokeWidth,
    setUnselectedImageToolsVisible,
    showWebtoonGuides,
  } = model;

  const starterBundle = readStudioFormatStarterBundle();
  const activeBundle = starterBundle ?? resolveStudioFormatStarterBundle("vertical-webtoon");
  const recommendedExport = resolveRecommendedExportPreset(activeBundle.formatId);

  const openInspectorSection = (nextPrimary: "document" | "layers" | "publish" | "properties") => {
    disarmAllPixelTools?.();
    if (nextPrimary === "document") {
      changeInspectorLayout?.({ ...inspectorLayout, primary: "document", document: "canvas" });
      return;
    }
    changeInspectorLayout?.({ ...inspectorLayout, primary: nextPrimary });
  };

  const actionsByStage: Readonly<Record<StudioWorkflowDeskStageId, readonly StageToolAction[]>> = {
    conti: [
      {
        id: "conti-cut",
        labelKo: "컷 나누기",
        labelEn: "Panels",
        icon: <LayoutGrid size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => setMenu?.("cut"),
      },
      {
        id: "conti-template",
        labelKo: "콘티 틀",
        labelEn: "Templates",
        icon: <Grid2x2 size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => setMenu?.("template"),
      },
      {
        id: "conti-guides",
        labelKo: showWebtoonGuides ? "가이드 끄기" : "가이드 켜기",
        labelEn: showWebtoonGuides ? "Hide guides" : "Show guides",
        icon: <Compass size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => setShowWebtoonGuides?.(!showWebtoonGuides),
      },
      {
        id: "conti-canvas",
        labelKo: "문서·격자",
        labelEn: "Canvas & grid",
        icon: <Layers size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => openInspectorSection("document"),
      },
    ],
    draw: [
      {
        id: "draw-pen",
        labelKo: "펜",
        labelEn: "Pen",
        icon: <PenTool size={14} className="shrink-0 text-accent" aria-hidden="true" />,
        onRun: () => {
          activateCanvasTool?.("draw", "pen");
          setEyedropperActive?.(false);
          announceDrawingShortcut?.(bt("펜 도구를 선택했어요", "Pen tool selected"));
        },
      },
      {
        id: "draw-eraser",
        labelKo: "지우개",
        labelEn: "Eraser",
        icon: <Eraser size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => {
          activateCanvasTool?.("draw", "eraser");
          setEyedropperActive?.(false);
        },
      },
      {
        id: "draw-shape",
        labelKo: "도형",
        labelEn: "Shape",
        icon: <Shapes size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => activateCanvasTool?.("draw", "shape"),
      },
      {
        id: "draw-image",
        labelKo: "이미지 편집",
        labelEn: "Image tools",
        icon: <ImagePlus size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => {
          setUnselectedImageToolsVisible?.(true);
          changeInspectorLayout?.({ ...inspectorLayout, primary: "properties", image: "quick" });
        },
      },
    ],
    lettering: [
      {
        id: "lettering-bubble",
        labelKo: "말풍선",
        labelEn: "Balloons",
        icon: <MessageSquare size={14} className="shrink-0 text-accent" aria-hidden="true" />,
        onRun: () => setMenu?.("bubble"),
      },
      {
        id: "lettering-sticker",
        labelKo: "스티커·효과",
        labelEn: "Stickers",
        icon: <Sticker size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => setMenu?.("sticker"),
      },
      {
        id: "lettering-select",
        labelKo: "선택·이동",
        labelEn: "Select",
        icon: <MousePointer2 size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => activateCanvasTool?.("select"),
      },
    ],
    export: [
      {
        id: "export-publish",
        labelKo: "출고 정보",
        labelEn: "Publish info",
        icon: <FileOutput size={14} className="shrink-0 text-accent" aria-hidden="true" />,
        onRun: () => openInspectorSection("publish"),
      },
      {
        id: "export-layers",
        labelKo: "레이어 점검",
        labelEn: "Check layers",
        icon: <Layers size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => openInspectorSection("layers"),
      },
      {
        id: "export-tour",
        labelKo: "사용법 투어",
        labelEn: "Guided tour",
        icon: <Compass size={14} className="shrink-0 text-fg-3" aria-hidden="true" />,
        onRun: () => openFeatureTutorial?.(null),
      },
    ],
  };

  const activeStageSpec =
    STUDIO_WORKFLOW_DESK_STAGES.find((item) => item.id === activeStage) ?? STUDIO_WORKFLOW_DESK_STAGES[1]!;
  const otherStages = STUDIO_WORKFLOW_DESK_STAGES.filter((item) => item.id !== activeStage);

  const exportPresetLabelKo = recommendedExport?.labelKo ?? "범용 세로 웹툰";
  const exportPresetLabelEn =
    (recommendedExport ? EXPORT_PRESET_LABEL_EN[recommendedExport.id] : undefined) ?? "Vertical Webtoon";

  return (
    <section
      aria-label={bt("작업 단계 책상", "Workflow stage desk")}
      data-testid="studio-workflow-stage-switcher"
      data-active-stage={activeStage}
      className="space-y-2.5 rounded-xl border border-line bg-panel/40 p-3"
    >
      <div
        role="group"
        aria-label={bt("작업 단계 전환", "Switch workflow stage")}
        className="grid grid-cols-2 gap-1.5"
      >
        {STUDIO_WORKFLOW_DESK_STAGES.map((stage) => {
          const active = stage.id === activeStage;
          return (
            <button
              key={stage.id}
              type="button"
              aria-pressed={active}
              data-testid={`studio-stage-tab-${stage.id}`}
              onClick={() => setStudioWorkflowDeskStage(stage.id)}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-lg border px-2 text-xs font-semibold [word-break:keep-all] transition-[border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none",
                active
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              {bt(stage.labelKo, stage.labelEn)}
            </button>
          );
        })}
      </div>

      <div
        data-testid="studio-stage-desk-active-panel"
        className="space-y-2 border-t border-line pt-2.5"
      >
        <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
          {bt(activeStageSpec.hintKo, activeStageSpec.hintEn)}
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          {actionsByStage[activeStage].map((action) => (
            <button
              key={action.id}
              type="button"
              data-testid={`studio-stage-action-${action.id}`}
              onClick={action.onRun}
              className={TOOL_BUTTON_CLASS}
            >
              {action.icon}
              <span>{bt(action.labelKo, action.labelEn)}</span>
            </button>
          ))}
        </div>

        {activeStage === "draw" && starterBundle ? (
          <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-fg-2 [word-break:keep-all]">
            <span className="tabular-nums">
              {bt(`권장 펜 ${starterBundle.penWidth}px`, `Preset pen ${starterBundle.penWidth}px`)}
            </span>
            {typeof setStrokeWidth === "function" ? (
              <button
                type="button"
                data-testid="studio-stage-apply-pen-preset"
                onClick={() => setStrokeWidth(starterBundle.penWidth)}
                className="min-h-11 rounded-lg px-2 text-xs font-semibold text-accent hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {bt("굵기 적용", "Apply size")}
              </button>
            ) : null}
          </div>
        ) : null}

        {activeStage === "lettering" ? (
          <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            {bt(
              `말풍선 권장 글자 ${activeBundle.balloonFontSize}px`,
              `Recommended balloon text ${activeBundle.balloonFontSize}px`,
            )}
          </p>
        ) : null}

        {activeStage === "export" ? (
          <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            {bt(
              `권장 출고 · ${exportPresetLabelKo}`,
              `Recommended export · ${exportPresetLabelEn}`,
            )}
          </p>
        ) : null}
      </div>

      <details
        data-testid="studio-stage-desk-other-tools"
        className="group border-t border-line pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
          <span>{bt("다른 단계 도구", "Other stage tools")}</span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="mt-2 space-y-2 pb-1">
          {otherStages.map((stage) => (
            <div key={stage.id} className="space-y-1">
              <p className="px-1 text-xs font-semibold text-fg-3 [word-break:keep-all]">
                {bt(stage.labelKo, stage.labelEn)}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {actionsByStage[stage.id].map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    data-testid={`studio-stage-other-action-${action.id}`}
                    onClick={() => {
                      setStudioWorkflowDeskStage(stage.id);
                      action.onRun();
                    }}
                    className={TOOL_BUTTON_CLASS}
                  >
                    {action.icon}
                    <span>{bt(action.labelKo, action.labelEn)}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
