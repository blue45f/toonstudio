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
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import {
  formatStudioWorkflowDeskExportSummary,
  readStudioFormatStarterBundle,
  resolveNextStudioWorkflowDeskStage,
  resolveRecommendedExportPreset,
  resolveStudioFormatStarterBundle,
  resolveStudioWorkflowDeskFoldedSummary,
  setStudioWorkflowDeskStage,
  STUDIO_WORKFLOW_DESK_STAGES,
  useStudioWorkflowDeskStage,
  type StudioWorkflowDeskStageId,
} from "./studio-workflow-stage-desk";

interface StageToolAction {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly primary?: boolean;
  readonly icon: LucideIcon;
  readonly onRun: () => void;
}

const STAGE_TAB_ICONS: Readonly<Record<StudioWorkflowDeskStageId, LucideIcon>> = {
  conti: LayoutGrid,
  draw: PenTool,
  lettering: MessageSquare,
  export: FileOutput,
};

const ACTIVE_CORE_TOOL_BASE_CLASS =
  "flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold [word-break:keep-all] transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-panel motion-reduce:transition-none";

const FOLDED_TOOL_BUTTON_CLASS =
  "flex min-h-11 min-w-0 items-center gap-2 rounded-lg bg-card px-2.5 py-2 text-left text-xs font-semibold text-fg-2 ring-1 ring-inset ring-line/75 [word-break:keep-all] transition-[background-color,color] duration-150 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none";

/**
 * 전체 도구 모드 인스펙터용 4단계 책상 전환기(콘티 · 그리기 · 식자 · 내보내기).
 * 1탭 시각 세그먼트 바로 단계를 바꾸면 현재 단계 핵심 도구 3~4개만 크게 보이고,
 * 나머지 단계 도구는 자동으로 닫힌 단일 깊이 `<details>`에 접힌다.
 */
export function StudioWorkflowStageSwitcher({
  model,
}: {
  readonly model: StudioInspectorAsideModel;
}) {
  const bt = useBilingual("StudioWorkflowStageSwitcher");
  const baseId = useId();
  const activePanelId = `${baseId}-panel`;
  const { stage: activeStage } = useStudioWorkflowDeskStage();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const otherToolsRef = useRef<HTMLDetailsElement>(null);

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

  useEffect(() => {
    if (otherToolsRef.current) {
      otherToolsRef.current.open = false;
    }
  }, [activeStage]);

  const starterBundle = readStudioFormatStarterBundle();
  const activeBundle = starterBundle ?? resolveStudioFormatStarterBundle("vertical-webtoon");
  const recommendedExport = resolveRecommendedExportPreset(activeBundle.formatId);
  const exportRecommendation = formatStudioWorkflowDeskExportSummary(
    recommendedExport,
    activeBundle.exportPresetId,
  );

  const openInspectorSection = (nextPrimary: "document" | "layers" | "publish" | "properties") => {
    disarmAllPixelTools?.();
    if (nextPrimary === "document") {
      changeInspectorLayout?.({ ...inspectorLayout, primary: "document", document: "canvas" });
      return;
    }
    changeInspectorLayout?.({ ...inspectorLayout, primary: nextPrimary });
  };

  const handleSelectStage = (nextStage: StudioWorkflowDeskStageId) => {
    if (otherToolsRef.current) {
      otherToolsRef.current.open = false;
    }
    setStudioWorkflowDeskStage(nextStage);
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    stageId: StudioWorkflowDeskStageId,
  ) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const nextStage = resolveNextStudioWorkflowDeskStage(stageId, event.key);
    if (!nextStage) return;
    event.preventDefault();
    event.stopPropagation();
    handleSelectStage(nextStage);
    const nextIndex = STUDIO_WORKFLOW_DESK_STAGES.findIndex((item) => item.id === nextStage);
    if (nextIndex >= 0) {
      tabRefs.current[nextIndex]?.focus({ preventScroll: true });
    }
  };

  const actionsByStage: Readonly<Record<StudioWorkflowDeskStageId, readonly StageToolAction[]>> = {
    conti: [
      {
        id: "conti-cut",
        labelKo: "컷 나누기",
        labelEn: "Panels",
        primary: true,
        icon: LayoutGrid,
        onRun: () => setMenu?.("cut"),
      },
      {
        id: "conti-template",
        labelKo: "콘티 틀",
        labelEn: "Templates",
        icon: Grid2x2,
        onRun: () => setMenu?.("template"),
      },
      {
        id: "conti-guides",
        labelKo: showWebtoonGuides ? "가이드 끄기" : "가이드 켜기",
        labelEn: showWebtoonGuides ? "Hide guides" : "Show guides",
        icon: Compass,
        onRun: () => setShowWebtoonGuides?.(!showWebtoonGuides),
      },
      {
        id: "conti-canvas",
        labelKo: "문서·격자",
        labelEn: "Canvas & grid",
        icon: Layers,
        onRun: () => openInspectorSection("document"),
      },
    ],
    draw: [
      {
        id: "draw-pen",
        labelKo: "펜",
        labelEn: "Pen",
        primary: true,
        icon: PenTool,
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
        icon: Eraser,
        onRun: () => {
          activateCanvasTool?.("draw", "eraser");
          setEyedropperActive?.(false);
        },
      },
      {
        id: "draw-shape",
        labelKo: "도형",
        labelEn: "Shape",
        icon: Shapes,
        onRun: () => activateCanvasTool?.("draw", "shape"),
      },
      {
        id: "draw-image",
        labelKo: "이미지 편집",
        labelEn: "Image tools",
        icon: ImagePlus,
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
        primary: true,
        icon: MessageSquare,
        onRun: () => setMenu?.("bubble"),
      },
      {
        id: "lettering-sticker",
        labelKo: "스티커·효과",
        labelEn: "Stickers",
        icon: Sticker,
        onRun: () => setMenu?.("sticker"),
      },
      {
        id: "lettering-select",
        labelKo: "선택·이동",
        labelEn: "Select",
        icon: MousePointer2,
        onRun: () => activateCanvasTool?.("select"),
      },
    ],
    export: [
      {
        id: "export-publish",
        labelKo: "출고 정보",
        labelEn: "Publish info",
        primary: true,
        icon: FileOutput,
        onRun: () => openInspectorSection("publish"),
      },
      {
        id: "export-layers",
        labelKo: "레이어 점검",
        labelEn: "Check layers",
        icon: Layers,
        onRun: () => openInspectorSection("layers"),
      },
      {
        id: "export-tour",
        labelKo: "사용법 투어",
        labelEn: "Guided tour",
        icon: Compass,
        onRun: () => openFeatureTutorial?.(null),
      },
    ],
  };

  const activeStageSpec =
    STUDIO_WORKFLOW_DESK_STAGES.find((item) => item.id === activeStage) ?? STUDIO_WORKFLOW_DESK_STAGES[1]!;
  const activeActions = actionsByStage[activeStage];
  const foldedSummary = resolveStudioWorkflowDeskFoldedSummary(activeStage);
  const foldedToolCount = foldedSummary.otherStages.reduce(
    (sum, stage) => sum + actionsByStage[stage.id].length,
    0,
  );
  const exportSpecSuffix = exportRecommendation.specLabel ? ` (${exportRecommendation.specLabel})` : "";

  return (
    <section
      aria-label={bt("작업 단계 책상", "Workflow stage desk")}
      data-testid="studio-workflow-stage-switcher"
      data-active-stage={activeStage}
      className="space-y-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]"
    >
      <div
        role="tablist"
        aria-label={bt("작업 단계 전환", "Switch workflow stage")}
        aria-orientation="horizontal"
        className="grid grid-cols-4 gap-1 rounded-xl bg-canvas p-1 ring-1 ring-inset ring-line/80"
      >
        {STUDIO_WORKFLOW_DESK_STAGES.map((stage, index) => {
          const active = stage.id === activeStage;
          const stageLabel = bt(stage.labelKo, stage.labelEn);
          const StageIcon = STAGE_TAB_ICONS[stage.id];
          return (
            <button
              key={stage.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`${baseId}-tab-${stage.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={activePanelId}
              tabIndex={active ? 0 : -1}
              title={stageLabel}
              data-testid={`studio-stage-tab-${stage.id}`}
              onClick={() => handleSelectStage(stage.id)}
              onKeyDown={(event) => handleTabKeyDown(event, stage.id)}
              className={cn(
                "relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-center text-[11px] font-semibold leading-tight [word-break:keep-all] transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-panel motion-reduce:transition-none",
                active
                  ? "bg-card text-fg shadow-xs ring-1 ring-line-strong"
                  : "bg-transparent text-fg-2 hover:bg-panel hover:text-fg",
              )}
            >
              <StageIcon
                size={15}
                className={cn("shrink-0", active ? "text-accent" : "text-fg-3")}
                aria-hidden="true"
              />
              <span className="max-w-full truncate">{stageLabel}</span>
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2.5 bottom-0.5 h-0.5 rounded-full bg-accent"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        id={activePanelId}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeStage}`}
        data-testid="studio-stage-desk-active-panel"
        className="space-y-2.5"
      >
        <p className="text-xs font-medium leading-snug text-fg-2 [word-break:keep-all]">
          {bt(activeStageSpec.hintKo, activeStageSpec.hintEn)}
        </p>

        <div className="grid grid-cols-2 gap-2">
          {activeActions.map((action) => {
            const isFeatured = action.primary === true;
            const spanFullRow = isFeatured && activeActions.length % 2 === 1;
            const ActionIcon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                data-testid={`studio-stage-action-${action.id}`}
                onClick={action.onRun}
                className={cn(
                  ACTIVE_CORE_TOOL_BASE_CLASS,
                  spanFullRow && "col-span-2",
                  isFeatured
                    ? "bg-accent-soft text-fg ring-1 ring-inset ring-accent/45 hover:bg-accent-soft/80"
                    : "bg-card text-fg-2 ring-1 ring-inset ring-line/80 hover:bg-raised hover:text-fg",
                )}
              >
                <ActionIcon
                  size={16}
                  className={cn("shrink-0", isFeatured ? "text-accent" : "text-fg-3")}
                  aria-hidden="true"
                />
                <span className="min-w-0 leading-snug">{bt(action.labelKo, action.labelEn)}</span>
              </button>
            );
          })}
        </div>

        {activeStage === "draw" && starterBundle ? (
          <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 text-xs text-fg-2 [word-break:keep-all]">
            <span className="tabular-nums">
              {bt(`권장 펜 ${starterBundle.penWidth}px`, `Preset pen ${starterBundle.penWidth}px`)}
            </span>
            {typeof setStrokeWidth === "function" ? (
              <button
                type="button"
                data-testid="studio-stage-apply-pen-preset"
                onClick={() => setStrokeWidth(starterBundle.penWidth)}
                className="min-h-11 shrink-0 rounded-lg px-2.5 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                {bt("굵기 적용", "Apply size")}
              </button>
            ) : null}
          </div>
        ) : null}

        {activeStage === "lettering" ? (
          <p className="border-t border-line/60 pt-2 text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            {bt(
              `말풍선 권장 글자 ${activeBundle.balloonFontSize}px`,
              `Recommended balloon text ${activeBundle.balloonFontSize}px`,
            )}
          </p>
        ) : null}

        {activeStage === "export" ? (
          <p
            data-testid="studio-stage-recommended-export"
            data-recommended-export-preset={exportRecommendation.presetId}
            className="border-t border-line/60 pt-2 text-xs text-fg-2 tabular-nums [word-break:keep-all]"
          >
            {bt(
              `권장 출고 · ${exportRecommendation.labelKo}${exportSpecSuffix}`,
              `Recommended export · ${exportRecommendation.labelEn}${exportSpecSuffix}`,
            )}
          </p>
        ) : null}
      </div>

      <details
        ref={otherToolsRef}
        data-testid="studio-stage-desk-other-tools"
        className="group border-t border-line/70 pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
                {bt("다른 단계 도구", "Other stage tools")}
              </span>
              <span
                data-testid="studio-stage-desk-folded-count"
                aria-hidden="true"
                className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-raised px-1.5 text-[11px] font-semibold tabular-nums text-fg-2 ring-1 ring-inset ring-line/70"
              >
                {foldedToolCount}
              </span>
              <span className="sr-only">
                {bt(`접힌 도구 ${foldedToolCount}개`, `${foldedToolCount} folded tools`)}
              </span>
            </span>
            <span
              data-testid="studio-stage-desk-folded-hint"
              className="mt-0.5 block truncate text-[11px] text-fg-2 [word-break:keep-all]"
            >
              {bt(foldedSummary.hintKo, foldedSummary.hintEn)}
            </span>
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="mt-2 space-y-2 pb-1">
          {foldedSummary.otherStages.map((stage) => (
            <div key={stage.id} className="space-y-1">
              <p className="px-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                {bt(stage.labelKo, stage.labelEn)}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {actionsByStage[stage.id].map((action) => {
                  const FoldedIcon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      data-testid={`studio-stage-other-action-${action.id}`}
                      onClick={() => {
                        handleSelectStage(stage.id);
                        action.onRun();
                      }}
                      className={FOLDED_TOOL_BUTTON_CLASS}
                    >
                      <FoldedIcon size={14} className="shrink-0 text-fg-3" aria-hidden="true" />
                      <span className="min-w-0 leading-snug">{bt(action.labelKo, action.labelEn)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
