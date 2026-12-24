import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  CopyPlus,
  LayoutGrid,
  MousePointer2,
  Pipette,
  RotateCcw,
} from "lucide-react";
import { Suspense, useId, useLayoutEffect, useState, type RefObject } from "react";

import { DRAW_COLOR_SWATCHES } from "./brush/studio-draw-color-swatches";
import { StudioApproximateColorPanel } from "./color/StudioApproximateColorPanel";
import { StudioColorHistoryPanel } from "./color/StudioColorHistoryPanel";
import { StudioIntermediateColorPanel } from "./color/StudioIntermediateColorPanel";
import { StudioPageGradePanel } from "./studio-page-lazy-ui";
import {
  STUDIO_WORK_DESCRIPTION_MAX_LENGTH,
  STUDIO_WORK_TAG_MAX_COUNT,
  STUDIO_WORK_TAG_MAX_LENGTH,
  STUDIO_WORK_TITLE_MAX_LENGTH,
  parseStudioWorkTagTokens,
} from "./project/work-metadata";
import { StudioActiveBrushSummary } from "./StudioActiveBrushSummary";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";

import type { StudioStabilizerMode } from "./brush/studio-stroke-stabilizer";
import type { StudioInspectorInteractionGate } from "./inspector/inspector-interaction-policy";
import type { PageGrade } from "./project/page-grade";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioInspectorDisabledReasons({
  reasons,
}: {
  reasons: readonly string[];
}) {
  const bt = useBilingual("studio.inspectorLock");
  if (reasons.length === 0) return null;

  return (
    <section
      role="status"
      aria-live="polite"
      className="rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs leading-relaxed text-bad"
    >
      <p className="font-semibold">{bt("우측 메뉴가 잠긴 이유", "Why the right panel is locked")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </section>
  );
}

export function StudioInspectorCurrentBrushSummary({
  brushId,
  brushName,
  color,
  opacity,
  stabilizer,
  stabilizerMode,
  strokeWidth,
  tipAngle,
  tipRoundness,
  isFavorite = false,
  activeUserBrushName = null,
  onOpenBrushCatalog,
  onToggleFavorite,
  onCloneCurrentPreset,
  onRestorePresetDefaults,
}: {
  brushId: string;
  brushName: string;
  color: string;
  opacity: number;
  stabilizer: number;
  stabilizerMode: StudioStabilizerMode;
  strokeWidth: number;
  tipAngle: number;
  tipRoundness: number;
  isFavorite?: boolean;
  activeUserBrushName?: string | null;
  onOpenBrushCatalog?: (trigger: HTMLButtonElement) => void;
  onToggleFavorite?: () => void;
  onCloneCurrentPreset?: () => void;
  onRestorePresetDefaults?: () => void;
}) {
  const bt = useBilingual("studio.brushSummary");
  const effectiveLabel = activeUserBrushName ?? brushName;
  const management = onCloneCurrentPreset || onRestorePresetDefaults ? (
    <div role="group" aria-label={bt("브러시 프리셋 빠른 관리", "Brush preset actions")} className="mt-2 grid grid-cols-2 gap-1.5">
      {onCloneCurrentPreset ? <button type="button" data-studio-preset-clone-action="true" onClick={onCloneCurrentPreset}
        className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <CopyPlus size={15} aria-hidden />{bt("복제해서 쓰기", "Make a copy")}
      </button> : null}
      {onRestorePresetDefaults ? <button type="button" data-studio-preset-restore-action="true" onClick={onRestorePresetDefaults}
        className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <RotateCcw size={15} aria-hidden />{bt("원본 복원", "Restore original")}
      </button> : null}
    </div>
  ) : null;
  return (
    <section aria-label={bt("현재 기본 프리셋 요약", "Current brush preset")} data-studio-inspector-brush-summary="true"
      className="space-y-1.5 [word-break:keep-all]">
      <StudioActiveBrushSummary
        compact
        brushId={brushId}
        brushName={effectiveLabel}
        color={color}
        opacity={opacity}
        stabilizer={stabilizer}
        stabilizerMode={stabilizerMode}
        strokeWidth={strokeWidth}
        tipAngle={tipAngle}
        tipRoundness={tipRoundness}
        label={activeUserBrushName ? bt("내 브러시", "My brush") : bt("브러시", "Brush")}
        detailActions={management}
        detailsLabel={management ? bt("브러시 정보·관리", "Brush details and presets") : undefined}
        trailing={onToggleFavorite ? <button type="button" onClick={onToggleFavorite} aria-pressed={isFavorite}
          aria-label={isFavorite ? bt(`${effectiveLabel} 즐겨찾기 해제`, `Unfavorite ${effectiveLabel}`) : bt(`${effectiveLabel} 즐겨찾기`, `Favorite ${effectiveLabel}`)}
          className={cn("grid size-11 shrink-0 place-items-center rounded-lg border focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
            isFavorite ? "border-accent/55 bg-accent-soft text-accent" : "border-line/75 text-fg-3 hover:bg-raised hover:text-fg")}>
          <Bookmark size={17} fill={isFavorite ? "currentColor" : "none"} aria-hidden />
        </button> : undefined}
      />
      {onOpenBrushCatalog ? <button type="button" onClick={(event) => onOpenBrushCatalog(event.currentTarget)} aria-haspopup="dialog"
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <LayoutGrid size={16} aria-hidden />{bt("브러시 바꾸기", "Change brush")}
      </button> : null}
    </section>
  );
}

export function StudioInspectorBrushCatalogButton({
  onOpen,
}: {
  onOpen: (trigger: HTMLButtonElement) => void;
}) {
  const bt = useBilingual("studio.inspectorPanels");
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      // 그리기 ▸ 브러시 프리셋 목록 메뉴 항목이 앵커·복귀 포커스로 되찾는 런처다.
      data-studio-brush-catalog-launcher="true"
      onClick={(event) => onOpen(event.currentTarget)}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/40 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <LayoutGrid size={14} aria-hidden />
      {bt("브러시 목록", "Brushes")}
    </button>
  );
}

export function StudioInspectorDrawColorControls({
  color,
  eyedropperActive,
  onColorChange,
  onEyedropperToggle,
  recentColors,
  ensureRecentColorsLoaded,
  rememberColor,
  clearRecentColors,
}: {
  color: string;
  eyedropperActive: boolean;
  onColorChange: (color: string) => void;
  onEyedropperToggle: () => void;
  recentColors: readonly string[];
  ensureRecentColorsLoaded: () => void;
  rememberColor: (color: string) => void;
  clearRecentColors: () => void;
}) {
  const bt = useBilingual("studio.colorPalettes");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [activeCspPalette, setActiveCspPalette] = useState<
    "intermediate" | "approximate" | "history" | null
  >(null);

  const selectColor = (next: string) => {
    onColorChange(next);
    rememberColor(next);
  };

  return (
    <div className="space-y-1.5 border-t border-line/35 pt-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <p className="text-xs font-medium text-fg-3 mr-0.5">{bt("색상", "Color")}</p>
          {/* 다른 앱 이름은 보이는 글자에 두지 않는다. 켬은 면·선으로, 색 채움 없이. */}
          <button
            type="button"
            aria-pressed={activeCspPalette === "intermediate"}
            onClick={() =>
              setActiveCspPalette((prev) => (prev === "intermediate" ? null : "intermediate"))
            }
            className={cn("inline-flex min-h-11 items-center rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap", activeCspPalette === "intermediate" ? "border-line-strong bg-raised text-fg" : "border-transparent text-fg-3 hover:bg-raised hover:text-fg-2")}
          >
            {bt("중간색", "Intermediate")}
          </button>
          <button
            type="button"
            aria-pressed={activeCspPalette === "approximate"}
            onClick={() =>
              setActiveCspPalette((prev) => (prev === "approximate" ? null : "approximate"))
            }
            className={cn("inline-flex min-h-11 items-center rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap", activeCspPalette === "approximate" ? "border-line-strong bg-raised text-fg" : "border-transparent text-fg-3 hover:bg-raised hover:text-fg-2")}
          >
            {bt("근사색", "Similar")}
          </button>
          <button
            type="button"
            aria-pressed={activeCspPalette === "history"}
            onClick={() => {
              ensureRecentColorsLoaded();
              setActiveCspPalette((prev) => (prev === "history" ? null : "history"));
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap", activeCspPalette === "history" ? "border-line-strong bg-raised text-fg" : "border-transparent text-fg-3 hover:bg-raised hover:text-fg-2")}
          >
            {bt("최근 색", "Recent")}
          </button>
        </div>
        <button
          type="button"
          onClick={onEyedropperToggle}
          aria-pressed={eyedropperActive}
          aria-label={
            eyedropperActive
              ? bt("스포이드 끄기", "Turn off the eyedropper")
              : bt("스포이드로 캔버스 색상 선택", "Pick a color from the canvas")
          }
          title={bt("캔버스를 클릭하면 그 지점의 색을 그대로 가져와요. 펜 도구를 쓰는 중에는 Alt+클릭으로도 가져올 수 있어요.", "Click the canvas to pick that color. While using the pen, Alt+click works too.")}
          className={cn(
            "grid size-11 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:size-5 lg:rounded",
            eyedropperActive
              ? "border-accent bg-accent/15 text-accent"
              : "border-line text-fg-3 hover:bg-raised"
          )}
        >
          <Pipette className="size-3" aria-hidden />
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {DRAW_COLOR_SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => selectColor(swatch)}
            aria-pressed={color.toLowerCase() === swatch.toLowerCase()}
            className="group grid size-11 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:size-5 lg:rounded"
            title={swatch}
            aria-label={say("{color} 색상 선택", "Use {color}", { color: swatch })}
          >
            <span
              aria-hidden
              className={cn(
                "block size-5 rounded border transition-transform group-hover:scale-110",
                color.toLowerCase() === swatch.toLowerCase()
                  ? "ring-2 ring-accent ring-offset-1 ring-offset-panel"
                  : "border-line/60"
              )}
              style={{ background: swatch }}
            />
          </button>
        ))}
        <label
          className="relative grid size-11 cursor-pointer place-items-center rounded-lg focus-within:ring-2 focus-within:ring-accent lg:size-5 lg:rounded"
          title={bt("사용자 정의 색상", "Custom color")}
        >
          <input
            type="color"
            value={color}
            onChange={(event) => selectColor(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            aria-label={bt("사용자 정의 색상 선택", "Pick a custom color")}
          />
          <span
            aria-hidden
            className="grid size-5 select-none place-items-center overflow-hidden rounded border border-line text-xs font-bold text-on-scrim shadow-sm"
            style={{ background: color }}
          >
            <span className="mix-blend-difference">C</span>
          </span>
        </label>
      </div>
      {activeCspPalette === "intermediate" && (
        <div className="pt-1">
          <StudioIntermediateColorPanel
            activeColor={color}
            onSelectColor={selectColor}
          />
        </div>
      )}
      {activeCspPalette === "approximate" && (
        <div className="pt-1">
          <StudioApproximateColorPanel
            activeColor={color}
            onSelectColor={selectColor}
          />
        </div>
      )}
      {activeCspPalette === "history" && (
        <div className="pt-1">
          <StudioColorHistoryPanel
            activeColor={color}
            onSelectColor={selectColor}
            history={recentColors}
            onRegisterCurrent={() => rememberColor(color)}
            onClearHistory={clearRecentColors}
          />
        </div>
      )}
    </div>
  );
}

export function StudioInspectorMutationLockNotice({
  gate,
  hasActiveSession,
  onExit,
}: {
  gate: StudioInspectorInteractionGate;
  hasActiveSession: boolean;
  onExit: () => void;
}) {
  const bt = useBilingual("studio.inspectorLock");
  if (!gate.disabled || !hasActiveSession) return null;

  return (
    <div
      role="status"
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-2 text-xs text-fg-2"
    >
      <span className="min-w-0 flex-1">{gate.reason}</span>
      <button
        type="button"
        data-studio-inspector-emergency-exit="true"
        onClick={onExit}
        className={buttonClass({
          size: "sm",
          variant: "quiet",
          className: "shrink-0",
        })}
      >
        {bt("활성 도구 종료", "Turn off the active tool")}
      </button>
    </div>
  );
}

export function StudioInspectorPageGradeSurface({
  active,
  expanded,
  grade,
  gradeActive,
  gate,
  onApplyPreset,
  onExpandedChange,
  onPatch,
  onReset,
  panelId,
  panelLabelledBy,
}: {
  active: boolean;
  expanded: boolean;
  grade: PageGrade;
  gradeActive: boolean;
  gate: StudioInspectorInteractionGate;
  onApplyPreset: (grade: PageGrade) => void;
  onExpandedChange: (expanded: boolean) => void;
  onPatch: (patch: Partial<PageGrade>) => void;
  onReset: () => void;
  panelId?: string;
  panelLabelledBy?: string;
}) {
  const bt = useBilingual("studio.inspectorPanels");
  const t = useT();
  const contentId = useId();

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-label={panelLabelledBy ? undefined : bt("페이지 색보정", "Page color")}
      aria-labelledby={panelLabelledBy}
      hidden={!active}
      className="rounded-xl border border-line bg-panel/40 p-3"
    >
      {expanded ? (
        <>
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => onExpandedChange(false)}
              aria-expanded={true}
              aria-controls={contentId}
              className="inline-flex items-center gap-0.5 rounded text-xs text-fg-3 transition-colors hover:text-fg"
              title={bt("색보정 패널 접기", "Close the page color panel")}
            >
              {bt("접기", "Close")}{" "}<ChevronUp size={13} aria-hidden />
            </button>
          </div>
          <div id={contentId}>
            <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.colorCorrectionPanel", "색보정 패널을 여는 중...")} />}>
              <fieldset
                disabled={gate.disabled}
                aria-disabled={gate.disabled}
                title={gate.reason}
                className="m-0 min-w-0 border-0 p-0 disabled:[&_button]:cursor-not-allowed disabled:[&_button]:opacity-50 disabled:[&_input]:cursor-not-allowed disabled:[&_input]:opacity-55"
              >
                <legend className="sr-only">{bt("페이지 색보정 설정", "Page color settings")}</legend>
                <StudioPageGradePanel
                  grade={grade}
                  onPatch={onPatch}
                  onApplyPreset={onApplyPreset}
                  onReset={onReset}
                />
              </fieldset>
            </Suspense>
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onExpandedChange(true)}
            aria-expanded={false}
            aria-controls={contentId}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-line/70 bg-card/65 px-3 py-2 text-left transition-colors hover:bg-raised"
          >
            <span className="min-w-0">
              <span className="block text-xs font-semibold uppercase tracking-wider text-fg-3">
                {bt("페이지 색보정", "Page color")}
              </span>
              <span className="mt-0.5 block text-xs text-fg-2">
                {gradeActive ? bt("보정 적용됨", "Adjusted") : bt("무드 프리셋·밝기·대비", "Moods, brightness, contrast")}
              </span>
            </span>
            <ChevronDown size={14} aria-hidden className="shrink-0 text-fg-3" />
          </button>
          <div id={contentId} hidden />
        </>
      )}
    </div>
  );
}

export function StudioInspectorEmptySelection({
  visible,
}: {
  visible: boolean;
}) {
  const bt = useBilingual("studio.inspectorPanels");
  if (!visible) return null;

  return (
    <div
      role="tabpanel"
      aria-label={bt("선택 요소 속성", "Properties of the selected item")}
      className="rounded-xl border border-line bg-panel/40 px-4 py-8 text-center"
    >
      <div className="mx-auto mb-2 grid size-11 place-items-center rounded-xl border border-line bg-card text-fg-3">
        <MousePointer2 size={20} aria-hidden />
      </div>
      <p className="text-pretty text-xs font-semibold text-fg-2">
        {bt("편집할 요소를 선택하세요", "Select something to edit")}
      </p>
      <p className="mx-auto mt-1.5 max-w-[30ch] text-pretty text-xs leading-relaxed text-fg-3">
        {bt("캔버스에서 프레임, 말풍선, 획을 고르면 여기에 기본 설정과 전문 설정이 나타나요. 펜 도구(B)로 바로 그릴 수도 있어요.", "Pick a frame, balloon, or stroke on the canvas to see its settings here. You can also just draw with the pen (B).")}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-fg-3">
        <span className="rounded-full border border-line bg-card px-2 py-1 font-semibold">
          {bt("레이어 탭 · 순서", "Layers tab · order")}
        </span>
        <span className="rounded-full border border-line bg-card px-2 py-1 font-semibold">
          {bt("검색 · 채우기/마스크", "Search · fill and masks")}
        </span>
        <span className="rounded-full border border-line bg-card px-2 py-1 font-semibold">
          {bt("게시 · 내보내기", "Publish · export")}
        </span>
      </div>
    </div>
  );
}

export function StudioInspectorPublishPanel({
  active,
  autoFocusTitle,
  description,
  pendingSaveIntent,
  readOnly,
  saving,
  tags,
  title,
  titleInputRef,
  onContinuePendingSave,
  onDescriptionChange,
  onTagsChange,
  onTitleChange,
  panelId,
  panelLabelledBy,
}: {
  active: boolean;
  autoFocusTitle: boolean;
  description: string;
  pendingSaveIntent: "draft" | "published" | null;
  readOnly: boolean;
  saving: boolean;
  tags: string;
  title: string;
  titleInputRef: RefObject<HTMLInputElement | null>;
  onContinuePendingSave: () => void;
  onDescriptionChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onTitleChange: (value: string) => void;
  panelId?: string;
  panelLabelledBy?: string;
}) {
  const bt = useBilingual("studio.inspectorPanels");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const fieldId = useId();
  const titleId = `${fieldId}-title`;
  const titleHelpId = `${titleId}-help`;
  const descriptionId = `${fieldId}-description`;
  const descriptionHelpId = `${descriptionId}-help`;
  const tagsId = `${fieldId}-tags`;
  const tagsHelpId = `${tagsId}-help`;
  const parsedTags = parseStudioWorkTagTokens(tags);
  const titleOverLength = title.length > STUDIO_WORK_TITLE_MAX_LENGTH;
  const descriptionOverLength =
    description.length > STUDIO_WORK_DESCRIPTION_MAX_LENGTH;
  const titleInvalid =
    titleOverLength || (pendingSaveIntent !== null && !title.trim());
  const tagsOverCount = parsedTags.length > STUDIO_WORK_TAG_MAX_COUNT;
  const tagsOverLength = parsedTags.some(
    (tag) => tag.length > STUDIO_WORK_TAG_MAX_LENGTH,
  );
  const tagsInvalid = tagsOverCount || tagsOverLength;
  const continueLabel =
    pendingSaveIntent === "published" ? bt("게시 계속", "Continue publishing") : bt("초안 저장 계속", "Continue saving the draft");
  const imeGuard = usePaletteImeGuard(active);
  const guardImeInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (imeGuard.shouldIgnoreKeyDown(event) && (event.key === "Enter" || event.key === "Escape")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  useLayoutEffect(() => {
    if (!active || !autoFocusTitle) return;
    titleInputRef.current?.focus({ preventScroll: true });
  }, [active, autoFocusTitle, titleInputRef]);

  return (
    <form
      id={panelId}
      role="tabpanel"
      aria-label={panelLabelledBy ? undefined : bt("작품 정보", "About this work")}
      aria-labelledby={panelLabelledBy}
      hidden={!active}
      className="rounded-xl border border-line bg-panel/40 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (
          imeGuard.isComposingNow()
          || pendingSaveIntent === null
          || readOnly
          || saving
          || titleInvalid
          || descriptionOverLength
          || tagsInvalid
        ) return;
        onContinuePendingSave();
      }}
    >
      <p className="text-xs font-semibold text-fg">{bt("작품 정보", "About this work")}</p>
      <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
        {bt("초안 저장과 게시에 함께 쓰는 기본 정보예요.", "Used when you save a draft and when you publish.")}
      </p>
      <label
        htmlFor={titleId}
        className="mt-3 block text-xs font-semibold text-fg-2"
      >
        {bt("작품 제목 (필수)", "Title (required)")}
      </label>
      <input
        id={titleId}
        ref={titleInputRef}
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
        onKeyDown={guardImeInputKeyDown}
        aria-describedby={titleHelpId}
        aria-invalid={titleInvalid || undefined}
        aria-required="true"
        placeholder={bt("작품 제목", "Title")}
        required
        maxLength={STUDIO_WORK_TITLE_MAX_LENGTH}
        spellCheck
        readOnly={readOnly}
        className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent read-only:cursor-default read-only:text-fg-2"
      />
      <p
        id={titleHelpId}
        className={cn("mt-1 text-xs", titleOverLength ? "text-bad" : "text-fg-3")}
      >
        {titleOverLength
          ? say("{count}/{max}자 · {max}자 이하로 줄여 주세요.", "{count}/{max} characters · shorten it to {max} or fewer.", { count: title.length, max: STUDIO_WORK_TITLE_MAX_LENGTH })
          : say("초안 저장과 게시에 함께 쓰여요. {count}/{max}자", "Used for drafts and publishing. {count}/{max} characters", { count: title.length, max: STUDIO_WORK_TITLE_MAX_LENGTH })}
      </p>

      <fieldset className="mt-3 border-t border-line/70 pt-3">
        <legend className="pr-2 text-xs font-semibold text-fg-2">
          {bt("게시용 정보 (선택)", "For publishing (optional)")}
        </legend>
        <label
          htmlFor={descriptionId}
          className="mt-1 block text-xs font-medium text-fg-2"
        >
          {bt("게시용 설명", "Description")}
        </label>
        <textarea
          id={descriptionId}
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          aria-describedby={descriptionHelpId}
          aria-invalid={descriptionOverLength || undefined}
          placeholder={bt("작품을 소개해 주세요.", "Tell readers about your work.")}
          maxLength={STUDIO_WORK_DESCRIPTION_MAX_LENGTH}
          spellCheck
          rows={3}
          readOnly={readOnly}
          className="mt-1 w-full resize-y rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent read-only:cursor-default read-only:text-fg-2"
        />
        <p
          id={descriptionHelpId}
          className={cn(
            "mt-1 text-right text-xs",
            descriptionOverLength ? "text-bad" : "text-fg-3",
          )}
        >
          {say("{count}/{max}자", "{count}/{max} characters", { count: description.length.toLocaleString("ko-KR"), max: STUDIO_WORK_DESCRIPTION_MAX_LENGTH.toLocaleString("ko-KR") })}
          {descriptionOverLength ? bt(" · 입력 제한 이하로 줄여 주세요.", " · shorten it to fit the limit.") : null}
        </p>

        <label
          htmlFor={tagsId}
          className="mt-2 block text-xs font-medium text-fg-2"
        >
          {bt("게시용 태그", "Tags")}
        </label>
        <input
          id={tagsId}
          value={tags}
          onChange={(event) => onTagsChange(event.target.value)}
          onKeyDown={guardImeInputKeyDown}
          aria-describedby={tagsHelpId}
          aria-invalid={tagsInvalid || undefined}
          placeholder={bt("로맨스, 일상", "romance, slice of life")}
          readOnly={readOnly}
          className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent read-only:cursor-default read-only:text-fg-2"
        />
        <p
          id={tagsHelpId}
          className={cn("mt-1 text-xs", tagsInvalid ? "text-bad" : "text-fg-3")}
        >
          {tagsOverCount
            ? say("{count}개 입력됨 · 최대 {max}개까지 입력할 수 있어요.", "{count} tags · you can have up to {max}.", { count: parsedTags.length, max: STUDIO_WORK_TAG_MAX_COUNT })
            : tagsOverLength
              ? say("태그 하나는 {max}자 이하로 써 주세요.", "Keep each tag to {max} characters or fewer.", { max: STUDIO_WORK_TAG_MAX_LENGTH })
              : say("최대 {count}개 · 태그당 {max}자 · 쉼표 또는 공백으로 구분", "Up to {count} · {max} characters each · separate with commas or spaces", { count: STUDIO_WORK_TAG_MAX_COUNT, max: STUDIO_WORK_TAG_MAX_LENGTH })}
        </p>
      </fieldset>

      {pendingSaveIntent ? (
        <div className="mt-3 rounded-lg border border-accent/35 bg-accent-soft/45 p-2.5">
          <p className="text-xs font-semibold leading-relaxed text-fg">
            {pendingSaveIntent === "published"
              ? bt("제목만 정하면 게시를 이어갈 수 있어요.", "Add a title to continue publishing.")
              : bt("제목만 정하면 저장돼요. 게시는 나중에 따로 할 수 있어요.", "Add a title to save. You can publish later.")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">
            {bt("필수 정보와 입력 제한을 확인하면 요청한 저장 흐름을 여기서 바로 이어갈 수 있어요.", "Once the required fields are filled in and within the limits, you can continue from here.")}
          </p>
          <button
            type="submit"
            disabled={
              readOnly
              || saving
              || !title.trim()
              || titleOverLength
              || descriptionOverLength
              || tagsInvalid
            }
            className={buttonClass({
              size: "md",
              variant: "solid",
              className: "mt-2 w-full pointer-coarse:min-h-11",
            })}
          >
            {saving ? r3c07StatusText("studio.panelStatus.r3c07.inspectorUtility.saving", "저장 중…") : continueLabel}
          </button>
        </div>
      ) : null}
    </form>
  );
}
