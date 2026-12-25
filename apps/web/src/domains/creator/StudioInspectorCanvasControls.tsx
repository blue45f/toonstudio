/**
 * 페이지 ▸ 캔버스.
 *
 * 기본 6개만 상시 노출하고 나머지 17개는 CSP 팔레트식 접기 뒤로 들어간다.
 * 접힌 섹션은 열린 상태를 기억하고, 값이 설정돼 있으면 헤더 배지로 알린다.
 */

import { Droplets } from "lucide-react";
import { Suspense, useId } from "react";

import { CANVAS_W } from "./studio-assets";
import { BG_PRESETS, type BgPreset } from "./assets/studio-page-templates";
import { GRADIENT_PRESETS, gradientToBgGrad } from "./workspace/gradients";
import { normalizeSurfaceColor, surfaceGradientsMatch } from "./inspector/inspector-surface-selection";
import { MAGIC_RESIZE_DEFAULT_STRATEGY, type MagicResizePreset, type MagicResizeStrategy } from "./workspace/magic-resize";
import { StudioChosenSizeNote } from "./export/StudioChosenSizeNote";
import { STUDIO_GUTTER_SEMANTIC_PRESETS, STUDIO_TEMPLATE_GUTTER_MAX, STUDIO_TEMPLATE_GUTTER_MIN, STUDIO_TEMPLATE_GUTTER_STEP, type StudioTemplateGutterUnavailableReason } from "./project/template-gutter-layout";
import { StudioInspectorSection } from "./StudioInspectorSection";
import { StudioMagicResizePanel } from "./StudioMagicResizePanel";
import { StudioPaperSurfacePicker } from "./workspace/StudioPaperSurfacePicker";
import { StudioPercentGuideControls } from "./StudioPercentGuideControls";
import { StudioCanvasGridRow } from "./inspector/StudioCanvasGridRow";
import { StudioPrintFrameRow } from "./inspector/StudioPrintFrameRow";

import type { PaperGrainKind } from "./brush/studio-paper-texture";
import type { StudioShiftDrawingSectionProps } from "./page/StudioShiftDrawingSection";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import "./studio-panel-primary-status-i18n";
import { cn } from "@/shared/lib/utils";

import "./localization/studio-panel-labels-i18n";

const StudioPageSpaceSections = lazyRetry(
  () => import("./page/StudioPageSpaceSections").then((m) => ({ default: m.StudioPageSpaceSections })),
  "StudioPageSpaceSections",
);

export interface StudioInspectorUserGuide {
  readonly id: string;
  readonly type: "v" | "h";
  readonly pos: number;
}

export interface StudioInspectorCanvasControlsProps extends Pick<StudioShiftDrawingSectionProps, "elements" | "groups" | "selectedIds" | "pageId" | "comments" | "onApplyMove"> {
  readonly background: string;
  readonly backgroundGradient: readonly string[] | null;
  readonly canvasHeight: number;
  readonly canvasWidth?: number;
  readonly controlsDisabled: boolean;
  readonly controlsDisabledReason: string | null | undefined;
  readonly gridSize: number;
  /** 이 페이지에 재단 안내선이 있는지. 없으면 보기 스위치도 두지 않는다. */
  readonly hasPrintFrames?: boolean;
  readonly showAlignmentGuides: boolean;
  readonly hidden: boolean;
  readonly magicResizeStrategy: MagicResizeStrategy;
  readonly masterEditMode: boolean;
  readonly panelGutter: number;
  readonly panelId?: string;
  readonly panelLabelledBy?: string;
  /** Active document paper grain (brush granulation surface). */
  readonly paperGrainKind: PaperGrainKind;
  /** Stage paper-grain fill visibility (default true when unset on page). */
  readonly paperGrainVisible: boolean;
  readonly showGrid: boolean;
  readonly showWebtoonGuides: boolean;
  readonly snapEnabled: boolean;
  readonly templateGutterUnavailableReason: StudioTemplateGutterUnavailableReason | null;
  readonly userGuides: readonly StudioInspectorUserGuide[];
  readonly webtoonGuides: typeof import("./workspace/webtoon-guides") | null;
  readonly webtoonTheme: "classic" | "soft" | "vivid";
  readonly onAddUserGuide: (type: "v" | "h", pos?: number) => void;
  readonly onApplyBackgroundPreset: (preset: BgPreset) => void;
  readonly onApplyMagicResizePreset: (preset: MagicResizePreset) => void;
  readonly onBackgroundChange: (color: string) => void;
  readonly onCanvasHeightDelta: (delta: number) => void;
  readonly onClearUserGuides: () => void;
  readonly onDeleteUserGuide: (id: string) => void;
  readonly onShowAlignmentGuidesChange: (visible: boolean) => void;
  readonly onGradientChange: (gradient: string[]) => void;
  readonly onGridSizeChange: (size: number) => void;
  readonly onMagicResizeStrategyChange: (strategy: MagicResizeStrategy) => void;
  readonly onMoveUserGuide: (id: string, pos: number) => void;
  readonly onOpenBackgroundEditor: () => void;
  readonly onPanelGutterChange: (gutter: number) => void;
  readonly onPaperGrainKindChange: (kind: PaperGrainKind) => void;
  readonly onPaperGrainVisibleChange: (visible: boolean) => void;
  readonly onApplyPaperTintBackground: () => void;
  readonly onShowGridChange: (visible: boolean) => void;
  readonly onShowWebtoonGuidesChange: (visible: boolean) => void;
  readonly onSnapEnabledChange: (enabled: boolean) => void;
  readonly onWarmWebtoonGuides: () => void;
  readonly onWebtoonThemeChange: (theme: "classic" | "soft" | "vivid") => void;
}

type Translate = (key: string, fallback?: string) => string;

function localizeText(t: Translate, fallback: string, key: string): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

function templateGutterUnavailableCopy(t: Translate, reason: StudioTemplateGutterUnavailableReason): string {
  const korean = {
    "no-template": "패널 템플릿을 적용하면 전체 패널의 여백을 한 번에 조절할 수 있어요.",
    "no-panels": "빈 캔버스에는 여백을 조절할 패널이 없어요.",
    "unsupported-topology": "이 템플릿의 비정형 패널 배치는 자동 여백 조절을 지원하지 않아요.",
  } as const;
  const english = {
    "no-template": "Apply a panel template to adjust all panel gaps together.",
    "no-panels": "A blank canvas has no panel gaps to adjust.",
    "unsupported-topology": "Automatic gap adjustment is unavailable for this template's irregular panel layout.",
  } as const;
  const probeKey = "studio.settings.tool.select";
  const probe = t(probeKey);
  const hasStudioLocalePack = probe !== probeKey && !probe.startsWith("studio.");
  return hasStudioLocalePack && probe !== "선택" ? english[reason] : korean[reason];
}

/**
 * 밀도 토큰 — 이 패널은 행마다 `mt-2`/`mt-3` 를 손으로 붙이고 라벨 크기도
 * `text-sm`/`text-xs` 가 섞여 있었다. 인스펙터 나머지 크롬은 `text-xs` 한 단계이므로
 * 여기로 통일하고, 터치에서 44px·마우스에서 32px 인 행 높이를 한 곳에서 준다.
 */
const rowClass =
  "flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]";
const checkboxClass =
  "size-4 shrink-0 cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";
const stepperClass =
  "grid min-h-11 min-w-11 place-items-center rounded border border-line text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
/** 스와치는 눈에 보이는 크기(24px)를 유지하고 터치·클릭 대상은 44px 로 확보한다. */
const swatchButtonClass =
  "grid size-11 place-items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const addGuideClass =
  "min-h-11 flex-1 cursor-pointer rounded border border-line bg-card text-xs font-semibold text-fg [word-break:keep-all] transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function StudioInspectorCanvasControls({
  background, backgroundGradient, canvasHeight, canvasWidth = CANVAS_W, controlsDisabled, controlsDisabledReason,
  showAlignmentGuides, gridSize, hasPrintFrames = false, hidden, magicResizeStrategy, masterEditMode,
  panelGutter, panelId, panelLabelledBy, paperGrainKind, paperGrainVisible,
  showGrid, showWebtoonGuides, snapEnabled, templateGutterUnavailableReason, userGuides,
  webtoonGuides, webtoonTheme, onAddUserGuide, onApplyBackgroundPreset, onApplyMagicResizePreset,
  onBackgroundChange, onCanvasHeightDelta, onClearUserGuides, onDeleteUserGuide, onGradientChange,
  onGridSizeChange, onMagicResizeStrategyChange, onMoveUserGuide, onOpenBackgroundEditor,
  onPanelGutterChange, onPaperGrainKindChange, onPaperGrainVisibleChange,
  onApplyPaperTintBackground, onShowAlignmentGuidesChange, onShowGridChange,
  onShowWebtoonGuidesChange, onSnapEnabledChange, onWarmWebtoonGuides, onWebtoonThemeChange,
  elements, groups, selectedIds, pageId, comments, onApplyMove,
}: StudioInspectorCanvasControlsProps) {
  const t = useT();
  const panelGutterReasonId = useId();
  const fixedAmount = 240;
  const panelGutterDisabledReason = controlsDisabled
    ? controlsDisabledReason ?? t("studio.panelStatus.canvasControls.documentLocked", "문서 설정이 잠겨 있어 패널 여백을 변경할 수 없어요.")
    : templateGutterUnavailableReason
      ? templateGutterUnavailableCopy(t, templateGutterUnavailableReason)
      : null;
  const guideAxisLabel = (type: StudioInspectorUserGuide["type"]) =>
    localizeText(t, type === "v" ? "세로" : "가로", `studio.canvas.guideType.${type === "v" ? "vertical" : "horizontal"}`);
  const gutterPresetCopy = {
    tight: {
      label: localizeText(t, "촘촘하게", "studio.canvas.gutterPreset.tight"),
      hint: localizeText(t, "빠른 액션·연속 동작", "studio.canvas.gutterPresetHint.tight"),
    },
    dialogue: {
      label: localizeText(t, "대화 호흡", "studio.canvas.gutterPreset.dialogue"),
      hint: localizeText(t, "일상 대화·설명", "studio.canvas.gutterPresetHint.dialogue"),
    },
    pause: {
      label: localizeText(t, "한 박자 쉼", "studio.canvas.gutterPreset.pause"),
      hint: localizeText(t, "감정 전환·여운", "studio.canvas.gutterPresetHint.pause"),
    },
    "scene-change": {
      label: localizeText(t, "장면 전환", "studio.canvas.gutterPreset.scene-change"),
      hint: localizeText(t, "시간·장소가 바뀔 때", "studio.canvas.gutterPresetHint.scene-change"),
    },
  } as const;
  const hasBackgroundGradient = backgroundGradient?.length === 2;
  const hasCustomBackground = hasBackgroundGradient || normalizeSurfaceColor(background) !== "#ffffff";

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={panelLabelledBy}
      aria-label={panelLabelledBy ? undefined : localizeText(t, "캔버스 설정", "studio.canvas.aria")}
      hidden={hidden}
      className="rounded-xl border border-line bg-panel/40 p-3"
    >
      <p className="mb-1.5 text-xs font-semibold text-fg-3 [word-break:keep-all]">{localizeText(t, "캔버스", "studio.canvas.section")}</p>

      {/* ---- 기본 티어: 매 컷 확인하는 다섯 가지(density 표 참조)와, 있을 때만 보이는 재단선 보기는 접지 않는다 ---- */}
      <div className="space-y-0.5">
        <label className={cn(rowClass, "cursor-pointer")}>
          {localizeText(t, "배경색", "studio.canvas.background")}
          <input
            type="color"
            value={background}
            onChange={(event) => onBackgroundChange(event.currentTarget.value)}
            disabled={controlsDisabled}
            className="size-11 cursor-pointer rounded border border-line bg-transparent disabled:cursor-not-allowed disabled:opacity-50"
          />
        </label>

        <div className={rowClass}>
          <span>{localizeText(t, "높이", "studio.canvas.height")}</span>
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-label={localizeText(t, "높이 240px 줄이기", "studio.canvas.heightDecrease").replace("{amount}", String(fixedAmount))}
              disabled={controlsDisabled}
              onClick={() => onCanvasHeightDelta(-fixedAmount)}
              className={stepperClass}
            >
              −
            </button>
            <span
              className="numeral w-12 text-center text-xs tabular-nums"
              data-studio-document-width={canvasWidth}
              aria-label={localizeText(t, "높이 {height}px", "studio.canvas.heightValue").replace("{height}", String(canvasHeight))}
            >
              {canvasHeight}
            </span>
            <button
              type="button"
              aria-label={localizeText(t, "높이 240px 늘리기", "studio.canvas.heightIncrease").replace("{amount}", String(fixedAmount))}
              disabled={controlsDisabled}
              onClick={() => onCanvasHeightDelta(fixedAmount)}
              className={stepperClass}
            >
              +
            </button>
          </span>
        </div>
        <StudioChosenSizeNote canvasWidth={canvasWidth} canvasHeight={canvasHeight} />

        <StudioCanvasGridRow
          checkboxClass={checkboxClass}
          disabled={controlsDisabled}
          gridSize={gridSize}
          rowClass={rowClass}
          showGrid={showGrid}
          onGridSizeChange={onGridSizeChange}
          onShowGridChange={onShowGridChange}
        />

        <label className={cn(rowClass, "cursor-pointer")}>
          <span>
            {localizeText(t, "정렬 가이드 (스냅)", "studio.canvas.snapGuide")}
            <span aria-hidden className="ml-1.5 text-fg-3">
              ({snapEnabled ? t("studio.settings.state.on") : t("studio.settings.state.off")})
            </span>
          </span>
          <input
            type="checkbox"
            checked={snapEnabled}
            onChange={(event) => onSnapEnabledChange(event.currentTarget.checked)}
            disabled={controlsDisabled}
            aria-label={`${localizeText(t, "정렬 가이드 (스냅)", "studio.canvas.snapGuide")} (${snapEnabled ? t("studio.settings.state.on") : t("studio.settings.state.off")})`}
            className={checkboxClass}
          />
        </label>

        <label className={cn(rowClass, "cursor-pointer")}>
          {localizeText(t, "웹툰 규격 가이드", "studio.canvas.webtoonGuide")}
          <input
            type="checkbox"
            checked={showWebtoonGuides}
            onChange={(event) => onShowWebtoonGuidesChange(event.currentTarget.checked)}
            onPointerEnter={onWarmWebtoonGuides}
            onFocus={onWarmWebtoonGuides}
            disabled={controlsDisabled}
            className={checkboxClass}
          />
        </label>
        {showWebtoonGuides && (
          <div className="rounded-md border border-line bg-card px-2 py-1.5 text-xs leading-snug text-fg-3 [word-break:keep-all]">
            {webtoonGuides
              ? (() => {
                  const length = webtoonGuides.episodeLengthLabel(canvasHeight);
                  return (
                    <>
                      <span className="font-semibold text-fg-2">{length.label}</span> · {length.tier}
                      <br />
                      {localizeText(
                        t,
                        "파란 점선 = 플랫폼 표준폭(네이버 690·카카오 720), 붉은 음영 = 세이프영역.",
                        "studio.canvas.webtoonGuideLegend",
                      )}
                    </>
                  );
                })()
              : localizeText(
                  t,
                  "웹툰 규격 가이드를 여는 중...",
                  "studio.canvas.webtoonGuideLoading",
                )}
          </div>
        )}
        {hasPrintFrames && <StudioPrintFrameRow checkboxClass={checkboxClass} rowClass={rowClass} />}
      </div>

      {/* ---- 접히는 티어 ---- */}
      <StudioInspectorSection
        sectionId="canvas.surface"
        activeCount={(paperGrainVisible ? 1 : 0) + (hasCustomBackground ? 1 : 0)}
        loadingLabel={localizeText(t, "배경·종이 질감을 여는 중...", "studio.canvas.surfaceLoading")}
      >
        <StudioPaperSurfacePicker
          controlsDisabled={controlsDisabled}
          paperGrainKind={paperGrainKind}
          paperGrainVisible={paperGrainVisible}
          onPaperGrainKindChange={onPaperGrainKindChange}
          onPaperGrainVisibleChange={onPaperGrainVisibleChange}
          onApplyPaperTintBackground={onApplyPaperTintBackground}
        />
        <div className="flex flex-wrap gap-1.5">
          {BG_PRESETS.map((preset) => {
            const isSelected = preset.grad
              ? surfaceGradientsMatch(backgroundGradient, preset.grad)
              : !hasBackgroundGradient && normalizeSurfaceColor(background) === normalizeSurfaceColor(preset.fill);
            return (
              <button
                key={preset.id}
                type="button"
                disabled={controlsDisabled}
                onClick={() => onApplyBackgroundPreset(preset)}
                title={localizeText(t, `배경 ${preset.label}`, "studio.canvas.backgroundPresetAria").replace("{label}", preset.label)}
                aria-label={localizeText(t, `배경 ${preset.label}`, "studio.canvas.backgroundPresetAria").replace("{label}", preset.label)}
                aria-pressed={isSelected}
                className={cn(swatchButtonClass, isSelected && "bg-accent-soft ring-2 ring-inset ring-accent")}
              >
                <span
                  aria-hidden
                  className="block size-6 rounded-md border border-line"
                  style={{
                    background: preset.grad
                      ? `linear-gradient(${preset.grad[0]}, ${preset.grad[1]})`
                      : preset.fill,
                  }}
                />
              </button>
            );
          })}
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-fg-3">{localizeText(t, "그라디언트 배경", "studio.canvas.gradient")}</p>
          <div className="flex flex-wrap gap-1.5">
            {GRADIENT_PRESETS.map((preset) => {
              const [start, end] = gradientToBgGrad(preset);
              const isSelected = surfaceGradientsMatch(backgroundGradient, [start, end]);
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => onGradientChange(gradientToBgGrad(preset))}
                  title={preset.tip}
                  aria-label={localizeText(t, `그라디언트 ${preset.label}`, "studio.canvas.gradientPresetAria").replace("{label}", preset.label)}
                  aria-pressed={isSelected}
                  className={cn(swatchButtonClass, isSelected && "bg-accent-soft ring-2 ring-inset ring-accent")}
                >
                  <span
                    aria-hidden
                    className="block size-6 rounded-md border border-line"
                    style={{ background: `linear-gradient(${start}, ${end})` }}
                  />
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          disabled={controlsDisabled}
          onClick={onOpenBackgroundEditor}
          className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-accent/30 bg-accent-soft px-2 text-xs font-bold text-accent [word-break:keep-all] hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Droplets size={13} aria-hidden />
          {localizeText(t, "배경 편집기 · 리사이저 열기", "studio.canvas.openBackgroundEditor")}
        </button>
      </StudioInspectorSection>

      <StudioInspectorSection
        sectionId="canvas.resize"
        activeCount={magicResizeStrategy === MAGIC_RESIZE_DEFAULT_STRATEGY ? 0 : 1}
        loadingLabel={localizeText(t, "크기·여백을 여는 중...", "studio.canvas.resizeLoading")}
      >
        {!masterEditMode && (
          <StudioMagicResizePanel
            currentSize={{ width: canvasWidth, height: canvasHeight }}
            disabled={controlsDisabled}
            strategy={magicResizeStrategy}
            onStrategyChange={onMagicResizeStrategyChange}
            onApplyPreset={onApplyMagicResizePreset}
          />
        )}
        <div>
          <label className={rowClass}>
            {localizeText(t, "패널 여백 (Gutter)", "studio.canvas.panelGutter")}
            <span className="flex items-center gap-1.5">
              <input
                type="range"
                min={STUDIO_TEMPLATE_GUTTER_MIN}
                max={STUDIO_TEMPLATE_GUTTER_MAX}
                step={STUDIO_TEMPLATE_GUTTER_STEP}
                value={panelGutter}
                onChange={(event) => onPanelGutterChange(Number(event.currentTarget.value))}
                aria-describedby={panelGutterDisabledReason ? panelGutterReasonId : undefined}
                className="min-h-11 w-24 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50"
                disabled={panelGutterDisabledReason !== null}
              />
              <span className="w-5 text-right text-xs tabular-nums text-fg-3">{panelGutter}</span>
            </span>
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={localizeText(t, "컷 간격 의미 프리셋", "studio.canvas.panelGutterPresets")}>
            {STUDIO_GUTTER_SEMANTIC_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={panelGutterDisabledReason !== null}
                aria-pressed={panelGutter === preset.gutter}
                title={gutterPresetCopy[preset.id].hint}
                onClick={() => onPanelGutterChange(preset.gutter)}
                className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold tabular-nums text-fg-2 [word-break:keep-all] transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-accent/50 aria-pressed:bg-accent-soft aria-pressed:text-accent"
              >
                {gutterPresetCopy[preset.id].label} {preset.gutter}
              </button>
            ))}
          </div>
          {panelGutterDisabledReason && (
            <p
              id={panelGutterReasonId}
              data-studio-panel-gutter-reason
              className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]"
            >
              {panelGutterDisabledReason}
            </p>
          )}
        </div>
      </StudioInspectorSection>

      <StudioInspectorSection
        sectionId="canvas.guide-lines"
        activeCount={(showAlignmentGuides ? 1 : 0) + (userGuides.length > 0 ? 1 : 0)}
        loadingLabel={localizeText(t, "가이드선을 여는 중...", "studio.canvas.guideLinesLoading")}
      >
        <label className={cn(rowClass, "cursor-pointer")}>
          <span>
            {localizeText(t, "정렬 가이드", "studio.settings.grids.alignGuideLabel")}
            <span aria-hidden className="ml-1.5 text-fg-3">
              ({showAlignmentGuides ? t("studio.settings.state.on") : t("studio.settings.state.off")})
            </span>
          </span>
          <input
            type="checkbox"
            checked={showAlignmentGuides}
            onChange={(event) => onShowAlignmentGuidesChange(event.currentTarget.checked)}
            disabled={controlsDisabled}
            aria-label={`${localizeText(t, "정렬 가이드", "studio.settings.grids.alignGuideLabel")} (${showAlignmentGuides ? t("studio.settings.state.on") : t("studio.settings.state.off")})`}
            className={checkboxClass}
          />
        </label>
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => onAddUserGuide("v")}
            className={addGuideClass}
          >
            {localizeText(t, "+ 세로 가이드", "studio.canvas.addVerticalGuide")}
          </button>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => onAddUserGuide("h")}
            className={addGuideClass}
          >
            {localizeText(t, "+ 가로 가이드", "studio.canvas.addHorizontalGuide")}
          </button>
        </div>

        <StudioPercentGuideControls
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          disabled={controlsDisabled}
          onAddGuide={onAddUserGuide}
        />

        {userGuides.length > 0 && (
          <div className="max-h-40 space-y-1.5 overflow-y-auto overscroll-contain rounded-lg border border-line bg-card/30 p-2">
            {userGuides.map((guide, index) => (
              <div
                key={guide.id}
                className="flex items-center justify-between gap-1.5 text-xs"
              >
                <span className="font-medium tabular-nums text-fg-2 [word-break:keep-all]">
                  {`${guideAxisLabel(guide.type)} ${t("studio.canvas.guideLabel")} #${index + 1} (${Math.round(guide.pos)}px)`}
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="range"
                    min={0}
                    max={guide.type === "v" ? canvasWidth : canvasHeight}
                    value={guide.pos}
                    aria-label={`${guideAxisLabel(guide.type)} ${t("studio.canvas.guideLabel")} #${index + 1} ${t("studio.canvas.guidesPosition")}`}
                    onChange={(event) =>
                      onMoveUserGuide(guide.id, Number(event.currentTarget.value))
                    }
                    disabled={controlsDisabled}
                    className="min-h-11 w-16 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() => onDeleteUserGuide(guide.id)}
                    className="ml-1 grid min-h-11 min-w-11 cursor-pointer place-items-center px-1 text-xs text-bad hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {localizeText(t, "삭제", "studio.canvas.guidesDelete")}
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={onClearUserGuides}
              className="min-h-11 w-full cursor-pointer border-t border-line/30 text-center text-xs text-bad-light [word-break:keep-all] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              {localizeText(t, "모든 가이드 삭제", "studio.canvas.guidesDeleteAll")}
            </button>
          </div>
        )}
      </StudioInspectorSection>

      <StudioInspectorSection
        sectionId="canvas.style"
        activeCount={webtoonTheme === "classic" ? 0 : 1}
        loadingLabel={localizeText(t, "연출 스타일을 여는 중...", "studio.canvas.styleLoading")}
      >
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-card p-0.5">
          {(["classic", "soft", "vivid"] as const).map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => onWebtoonThemeChange(style)}
              disabled={controlsDisabled}
              aria-pressed={webtoonTheme === style}
              className={cn(
                "min-h-11 rounded text-xs font-semibold [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                webtoonTheme === style
                  ? "bg-accent text-on-accent"
                  : "text-fg-2 hover:bg-raised"
              )}
            >
              {style === "classic"
                ? localizeText(t, "출판만화", "studio.canvas.webtoonTheme.classic")
                : style === "soft"
                  ? localizeText(t, "소프트", "studio.canvas.webtoonTheme.soft")
                  : localizeText(t, "비비드", "studio.canvas.webtoonTheme.vivid")}
            </button>
          ))}
        </div>
      </StudioInspectorSection>

      <Suspense fallback={null}>
        <StudioPageSpaceSections
          canvasWidth={canvasWidth} canvasHeight={canvasHeight} hidden={hidden} disabled={controlsDisabled}
          elements={elements} groups={groups} selectedIds={selectedIds} pageId={pageId} comments={comments} onApplyMove={onApplyMove}
        />
      </Suspense>
    </div>
  );
}
