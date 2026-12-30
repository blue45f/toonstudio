/**
 * Character Shaper — summary bar: title + model picker, style summary, palette swatches, changed
 * count, undo/redo, hold-to-compare, reset-to-baseline (confirm), save variant (named), 고급 편집
 * toggle and close. Below the tablet breakpoint the secondary actions fold into a "더 보기" panel.
 */
import { CharacterEditorSheet } from "./CharacterEditorSheet";
import { CharacterShaperSavedVariants } from "./CharacterSculptSavedVariants";
import { ChevronDown, Ellipsis, Eye, Redo2, RotateCcw, Save, SlidersHorizontal, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { StudioToolArtwork } from "../../tool-artwork/StudioToolArtwork";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { resolveVrmLibraryEntryDisplayName } from "../../vrm/studio-vrm-display-name";

import { describeCharacterRecipe, diffCharacterRecipes } from "./character-sculpt-recipe";
import { CHARACTER_SHAPER_TABLET_QUERY, CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY, CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY } from "./character-sculpt-ui-model";

import type { CharacterRecipeColors, CharacterSlotKind } from "./character-sculpt-contract";
import type { CharacterShaperSummaryBarProps } from "./character-sculpt-ui-contract";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import { useI18n, useT } from "@/shared/lib/i18n";
import { defineBilingualMap } from "@/shared/lib/i18n-bilingual-copy";

import { r3c04StatusText } from "../../studio-creator-workflow-status-i18n";
import { cn } from "@/shared/lib/utils";
import { useMediaQuery } from "@/shared/hooks/use-media-query";

type SummaryPopover = "reset" | "save" | "more";

const ICON_BUTTON = cn(
  "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const TEXT_BUTTON = cn(
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.75rem] font-semibold text-fg-2",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-accent/60 bg-accent px-3 text-[0.75rem] font-semibold text-on-accent",
  "transition-colors duration-150 hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const SWATCHES: readonly { readonly key: keyof CharacterRecipeColors; readonly label: string }[] = [
  { key: "skin", label: "피부" },
  { key: "hairBase", label: "머리" },
  { key: "iris", label: "눈동자" },
  { key: "top", label: "상의" },
  { key: "bottom", label: "하의" },
];

const SAVED_NOTICE_MS = 3200;

const HISTORY_TEXT = defineBilingualMap("CharacterShaperSummaryBar", {
  undo: { ko: "실행 취소", en: "Undo" },
  redo: { ko: "다시 실행", en: "Redo" },
});

const COMPARE_TEXT = defineBilingualMap("CharacterShaperSummaryBar", {
  label: { ko: "기준 상태와 비교 (누르고 있기)", en: "Hold to compare with opening state" },
  hint: { ko: "누르고 있는 동안 열었을 때 상태를 보여줘요", en: "Hold to see how the character looked when you opened it." },
  candidate: { ko: "미리보기를 적용하거나 취소한 뒤 비교해 주세요.", en: "Apply or cancel the preview before comparing." },
  hold: { ko: "꾹 눌러", en: "Hold" },
  compact: { ko: "비교", en: "A/B" },
  compare: { ko: "비교", en: "Compare" },
  handCompact: { ko: "손 비교", en: "A/B" },
  release: { ko: "손을 떼면 편집하던 모습으로 돌아와요.", en: "Release to return to your edits." },
  handCompare: { ko: "손 비교", en: "Compare fingers" },
  handLabel: { ko: "손가락만 비교 (누르고 있기)", en: "Hold to compare fingers only" },
  handHint: { ko: "누르고 있으면 지금 자세에서 처음 손 모양만 보여줘요.", en: "Hold to see the original fingers in the current pose." },
  handEmpty: { ko: "선택한 손에 비교할 손가락 변화가 없어요.", en: "No finger changes to compare on the selected hand." },
});

function PaletteSwatches({ colors, compact }: { readonly colors: CharacterRecipeColors; readonly compact: boolean }) {
  return (
    <div role="group" aria-label="팔레트" className="flex shrink-0 items-center gap-1">
      {SWATCHES.map((swatch) => {
        const color = colors[swatch.key];
        return (
          <span
            key={swatch.key}
            role="img"
            aria-label={color ? `${swatch.label} ${color}` : `${swatch.label} 색 없음`}
            title={color ? `${swatch.label} ${color}` : `${swatch.label} · 색 없음`}
            className={cn(
              "block rounded-full border",
              compact ? "size-3.5" : "size-4",
              color ? "border-line-strong/70" : "border-dashed border-line-strong bg-raised",
            )}
            style={color ? { backgroundColor: color } : undefined}
          />
        );
      })}
    </div>
  );
}

export function CharacterShaperSummaryBar({
  h,
  binding,
  libraryToggle,
  handDetail = false,
  advanced,
  onToggleAdvanced,
  onClose,
  titleId,
  descriptionId,
  onStageActionRoot,
}: CharacterShaperSummaryBarProps) {
  const locale = useI18n((state) => state.lang);
  const t = useT();
  const wide = useMediaQuery(CHARACTER_SHAPER_TABLET_QUERY);
  const touchLandscape = useMediaQuery(CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY);
  const touchPortrait = useMediaQuery(CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY);
  const compact = !wide || touchLandscape || touchPortrait;
  const selectId = useId();
  const saveInputId = useId();
  const compareHintId = useId();
  const resetTitleId = useId();
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [popover, setPopover] = useState<SummaryPopover | null>(null);
  const [saveName, setSaveName] = useState("");
  const [pendingSave, setPendingSave] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<{ name: string; phase: "saving" | "saved" | "failed" } | null>(null);
  const saveGeneration = useRef(0);

  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const activeModelId: string | null = typeof h.activeModelId === "string" ? h.activeModelId : null;
  const activeEntry = entries.find((entry) => entry.id === activeModelId) ?? null;
  const modelName = activeEntry ? resolveVrmLibraryEntryDisplayName(activeEntry, locale) : null;
  const studioTitle = t("studio.settings.tool.characterShaper", "3D 캐릭터 작업실");
  const libraryTitle = t("studio.character.library.title", "캐릭터 라이브러리");
  const loading = h.status === "loading";
  const capturing = Boolean(h.isCapturing);
  const summary = describeCharacterRecipe(binding.recipe, binding.catalog);
  const changedSlots = diffCharacterRecipes(binding.baselineRecipe, binding.recipe, binding.hairSettingsChanged);
  const changedCount = changedSlots.length;
  const slotLabel = (slot: CharacterSlotKind) => binding.catalog.slots.find((meta) => meta.id === slot)?.label ?? slot;
  const changedTitle = changedCount > 0 ? `변경된 슬롯: ${changedSlots.map(slotLabel).join(", ")}` : r3c04StatusText("studio.r3c04Status.shaper.summaryBar.noChangedSlots", "아직 바꾼 슬롯이 없어요");
  const styleText = summary.style.trim().length > 0 ? summary.style : "직접 조합";
  const undoLabel = binding.history.canUndo ? binding.history.recentLabels[0] : null;
  const redoLabel = binding.history.canRedo ? binding.history.redoLabel : null;
  const previewActive = binding.previewEntryId != null;
  // 비교 중 기준 상태가 호스트에 반영되어 변경 수가 0이 돼도 손을 떼는 입력을 받아야 한다.
  const hasChanges = handDetail ? binding.canCompareFingers === true : changedCount > 0;
  const canCompare = binding.compareActive || (hasChanges && binding.busyReason === null && !previewActive);
  const compareTitle = canCompare ? t(handDetail ? COMPARE_TEXT.handHint : COMPARE_TEXT.hint) : binding.busyReason ?? (previewActive
    ? t(COMPARE_TEXT.candidate)
    : handDetail ? t(COMPARE_TEXT.handEmpty)
    : r3c04StatusText("studio.r3c04Status.shaper.summaryBar.compareEmpty", "바꾼 슬롯이 없어 비교할 내용이 없어요"));
  const fullStateName: string = typeof h.fullStateName === "string" ? h.fullStateName : "";

  // Save flow: the host's handleSaveFullLocal reads `fullStateName` from its own render, so we
  // set the name first and only save once the host echoes it back.
  useEffect(() => {
    if (pendingSave === null || fullStateName !== pendingSave) return;
    const generation = ++saveGeneration.current;
    const name = pendingSave;
    setPendingSave(null);
    setSavedNotice({ name, phase: "saving" });
    const settle = (ok: boolean) => {
      if (generation === saveGeneration.current) setSavedNotice({ name, phase: ok ? "saved" : "failed" });
    };
    const save = async (): Promise<void> => {
      try {
        settle(await h.handleSaveFullLocal() === true);
      } catch {
        settle(false);
      }
    };
    void save();
  }, [pendingSave, fullStateName, h]);

  useEffect(() => {
    if (savedNotice === null || savedNotice.phase === "saving") return;
    const timer = window.setTimeout(() => setSavedNotice(null), SAVED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  const closePopover = () => setPopover(null);

  const openPopover = (next: SummaryPopover, trigger: HTMLButtonElement) => {
    if (popover === next) {
      closePopover();
      return;
    }
    triggerRef.current = trigger;
    if (next === "save") {
      setSaveName(fullStateName || `${modelName ?? "캐릭터"} 변형`);
    }
    setPopover(next);
  };

  // 비교를 시작한 원고에만 종료를 전달한다. 창 전환과 선택 변경은 포인터 캡처로 감지할 수 없다.
  const hold = useRef<{ input: string | number; release: () => void } | null>(null);
  const stopCompare = useCallback(() => {
    const current = hold.current;
    hold.current = null;
    current?.release();
  }, []);
  useLayoutEffect(() => {
    if (!handDetail) return;
    const hide = () => { if (document.hidden) stopCompare(); };
    const releasePointer = (event: PointerEvent) => { if (event.pointerId === hold.current?.input) stopCompare(); };
    window.addEventListener("blur", stopCompare);
    window.addEventListener("pointerup", releasePointer);
    window.addEventListener("pointercancel", releasePointer);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", stopCompare);
      window.removeEventListener("pointerup", releasePointer);
      window.removeEventListener("pointercancel", releasePointer);
      document.removeEventListener("visibilitychange", hide);
      stopCompare();
    };
  }, [handDetail, binding.handSide, binding.precisionEditor?.owner, stopCompare]);
  const startCompare = (input: string | number) => {
    if (!canCompare || binding.compareActive || hold.current) return;
    hold.current = { input, release: () => binding.setCompareActive(false) };
    if (handDetail) binding.setCompareActive(true, "hand");
    else binding.setCompareActive(true);
  };
  const handleComparePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || hold.current) return;
    event.preventDefault();
    if (handDetail) event.currentTarget.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional; a plain press/release still works.
    }
    startCompare(event.pointerId);
  };
  const handleComparePointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (hold.current?.input === event.pointerId) stopCompare();
  };
  const handleCompareKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) startCompare(event.key);
    }
  };
  const handleCompareKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (hold.current?.input === event.key) stopCompare();
    }
  };

  const submitSave = () => {
    if (previewActive) return;
    const name = saveName.normalize("NFKC").trim().replace(/\s+/gu, " ");
    if (!name) return;
    h.setFullStateName(name);
    setPendingSave(name);
    closePopover();
  };

  const confirmReset = () => {
    binding.resetToBaseline();
    closePopover();
  };

  const savedConfirmed = savedNotice?.phase === "saved";

  const modelPicker = entries.length > 0 ? (
    <div className={compact ? "relative min-w-0 flex-1" : "relative shrink-0"}>
      <label htmlFor={selectId} className="sr-only">
        모델
      </label>
      <select
        id={selectId}
        data-select-native
        aria-label="모델"
        value={activeModelId ?? ""}
        disabled={loading || Boolean(binding.modelSwitchLockReason)}
        title={binding.modelSwitchLockReason ?? undefined}
        onChange={(event) => {
          binding.cancelPreview?.();
          const entry = entries.find((candidate) => candidate.id === event.currentTarget.value);
          if (entry) h.loadModelFromLibraryEntry(entry);
        }}
        className={cn(
          "min-h-11 h-11 max-w-[12rem] appearance-none truncate rounded-lg border border-line bg-card pl-2.5 pr-7 text-[0.75rem] font-semibold text-fg",
          compact && "w-full min-w-0 max-w-full",
          "hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50",
          STUDIO_FOCUS_RING,
        )}
      >
        {activeModelId === null || !entries.some((entry) => entry.id === activeModelId) ? (
          <option value="">모델 없음</option>
        ) : null}
        {entries.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {resolveVrmLibraryEntryDisplayName(entry, locale)}
          </option>
        ))}
      </select>
      <ChevronDown size={13} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-fg-3" />
    </div>
  ) : null;

  const resetPanel: ReactNode = (
    <div role="group" aria-labelledby={resetTitleId} className="flex flex-col gap-2">
      <p id={resetTitleId} className="text-sm font-bold text-fg">
        처음 상태로 되돌릴까요?
      </p>
      <p className="text-xs leading-relaxed text-fg-3">
        이 세션에서 바꾼 슬롯 {changedCount}개를 열었을 때 상태로 되돌려요.
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" className={TEXT_BUTTON} onClick={closePopover}>
          취소
        </button>
        <button type="button" className={PRIMARY_BUTTON} onClick={confirmReset}>
          <RotateCcw size={14} aria-hidden />
          되돌리기
        </button>
      </div>
    </div>
  );

  const savePanel: ReactNode = (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submitSave();
      }}
    >
      <CharacterShaperSavedVariants h={h} disabled={loading || previewActive || binding.compareActive || binding.busyReason !== null} onRestore={closePopover} />
      <label htmlFor={saveInputId} className="text-sm font-bold text-fg">
        변형 이름
      </label>
      <input
        id={saveInputId}
        aria-label="변형 이름"
        type="text"
        value={saveName}
        maxLength={24}
        autoComplete="off"
        onChange={(event) => setSaveName(event.currentTarget.value)}
        className={cn(
          "h-11 w-full rounded-lg border border-line bg-panel px-3 text-[0.8rem] text-fg placeholder:text-fg-3",
          STUDIO_FOCUS_RING,
        )}
        placeholder="예: 교복 · 보브 버전"
      />
      <p className="text-xs leading-relaxed text-fg-3">전체 상태(조형, 의상, 포즈, 표정)를 이 기기의 라이브러리에 저장해요.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className={TEXT_BUTTON} onClick={closePopover}>
          취소
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={saveName.trim().length === 0 || Boolean(h.vrmCreativeReadOnly)}>
          <Save size={14} aria-hidden />
          저장
        </button>
      </div>
    </form>
  );

  const undoRedo = (
    <div role="group" aria-label="편집 기록" className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={t(HISTORY_TEXT.undo)}
        aria-keyshortcuts="Meta+Z Control+Z"
        title={`${t(HISTORY_TEXT.undo)}${undoLabel ? " · " + undoLabel : ""} (⌘Z)`}
        disabled={!binding.history.canUndo}
        onClick={() => binding.undo()}
        className={ICON_BUTTON}
      >
        <Undo2 size={16} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={t(HISTORY_TEXT.redo)}
        aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
        title={`${t(HISTORY_TEXT.redo)}${redoLabel ? " · " + redoLabel : ""} (⇧⌘Z)`}
        disabled={!binding.history.canRedo}
        onClick={() => binding.redo()}
        className={ICON_BUTTON}
      >
        <Redo2 size={16} aria-hidden />
      </button>
    </div>
  );

  const compareButton = (
    <button
      type="button"
      aria-pressed={binding.compareActive}
      aria-label={t(handDetail ? COMPARE_TEXT.handLabel : COMPARE_TEXT.label)}
      title={compareTitle}
      aria-describedby={compareHintId}
      disabled={!canCompare}
      data-character-shaper-compare="true"
      onPointerDown={handleComparePointerDown}
      onPointerUp={handleComparePointerEnd}
      onPointerCancel={handleComparePointerEnd}
      onLostPointerCapture={handleComparePointerEnd}
      onKeyDown={handleCompareKeyDown}
      onKeyUp={handleCompareKeyUp}
      onBlur={stopCompare}
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        compact ? ICON_BUTTON : TEXT_BUTTON,
        "touch-none select-none",
        binding.compareActive && "border-accent/60 bg-accent-soft text-accent",
      )}
    >
      <span id={compareHintId} hidden>{canCompare ? t(COMPARE_TEXT.release) : compareTitle}</span>
      {compact ? (
        <span className="grid min-w-0 max-w-full text-xs font-semibold leading-tight">
          <span className="truncate">{t(COMPARE_TEXT.hold)}</span>
          <span className="truncate">{t(handDetail ? COMPARE_TEXT.handCompact : COMPARE_TEXT.compact)}</span>
        </span>
      ) : (
        <><Eye size={16} aria-hidden />{t(handDetail ? COMPARE_TEXT.handCompare : COMPARE_TEXT.compare)}</>
      )}
    </button>
  );

  const changedPill = (
    <span
      title={changedTitle}
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
        changedCount > 0 ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-raised/80 text-fg-3",
      )}
    >
      변경 {changedCount}
    </span>
  );

  return (
    <header
      data-character-shaper-summary="true"
      className="relative z-30 flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-line bg-panel/95 px-2.5 py-2 max-[380px]:flex-wrap md:flex-wrap lg:flex-nowrap sm:gap-3 sm:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden max-[380px]:basis-full sm:gap-3">
        {!compact && <StudioToolArtwork tool="character" className="[--studio-tool-art-size:34px]" />}
        <div className={compact ? "min-w-0" : "shrink-0"}>
          <h2
            id={titleId}
            aria-label={studioTitle}
            className={cn(
              "text-[0.95rem] font-bold tracking-tight text-fg [word-break:keep-all] sm:text-base",
              compact ? "truncate" : "whitespace-nowrap",
            )}
          >
            {compact && libraryToggle ? (
              <button type="button" data-character-library-shortcut=""
                className="flex min-h-11 min-w-11 max-w-full flex-col justify-center rounded-lg text-start hover:bg-accent-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                aria-label={[modelName, libraryTitle].filter(Boolean).join(" · ")}
                title={libraryTitle} aria-expanded={libraryToggle.expanded}
                aria-controls={libraryToggle.expanded ? libraryToggle.panelId : undefined}
                onClick={libraryToggle.onToggle}>
                <span className="max-w-full overflow-hidden text-ellipsis">{studioTitle}</span>
                <span data-character-shaper-model-name="true" className="flex max-w-full items-center gap-1 text-[0.75rem] font-semibold leading-tight text-accent max-[350px]:gap-0.5">
                  <StudioToolArtwork tool="character" className="[--studio-tool-art-size:16px]" />
                  <span className="min-w-0 truncate">{modelName ?? libraryTitle}</span>
                  <ChevronDown size={12} aria-hidden className={cn("shrink-0", libraryToggle.expanded && "rotate-180")} />
                </span>
              </button>
            ) : studioTitle}
          </h2>
          {compact && !libraryToggle ? (
            <p data-character-shaper-model-name="true" className="flex min-w-0 items-center gap-1 text-[0.75rem] leading-tight text-fg-3" title={modelName ?? "모델 없음"}>
              <StudioToolArtwork tool="character" className="[--studio-tool-art-size:16px]" /><span className="truncate">{modelName ?? "모델 없음"}</span>
            </p>
          ) : null}
          <p id={descriptionId} className="sr-only">
            {`${modelName ?? "모델 없음"} · ${styleText} · 바꾼 슬롯 ${changedCount}개. 프리셋 카드를 눌러 바로 적용하고, 사진·웹캠으로 포즈를 잡고, 표면에 직접 그려요.`}
          </p>
        </div>
        {compact ? null : (
          <>
            {popover !== "more" && (modelPicker ?? <span className="text-[0.75rem] text-fg-3">모델 없음</span>)}
            <span aria-hidden className="hidden h-6 w-px shrink-0 bg-line xl:inline-block" />
            <span className="hidden min-w-0 truncate text-[0.75rem] font-medium text-fg-2 xl:inline" title={summary.lines.join("\n")}>
              {styleText}
            </span>
            <span className="hidden xl:inline-flex">
              <PaletteSwatches colors={binding.recipe.colors} compact={false} />
            </span>
            {changedPill}
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 max-[380px]:w-full max-[380px]:justify-between sm:gap-1.5">
        {undoRedo}
        {compareButton}
        {compact ? (
          <div className="relative">
            <button
              type="button"
              aria-label="더 보기"
              data-character-summary-more=""
              aria-haspopup="dialog"
              aria-expanded={popover === "more"}
              aria-controls={popover === "more" ? popoverId : undefined}
              title="되돌리기 · 저장 · 고급 편집"
              onClick={(event) => openPopover("more", event.currentTarget)}
              className={cn(ICON_BUTTON, popover === "more" && "border-accent/60 bg-accent-soft text-accent")}
            >
              <Ellipsis size={16} aria-hidden />
            </button>
          </div>
        ) : (
          <>
            <div className="relative">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={popover === "reset"}
                aria-controls={popover === "reset" ? popoverId : undefined}
                title="열었을 때 상태로 되돌리기"
                disabled={changedCount === 0}
                onClick={(event) => openPopover("reset", event.currentTarget)}
                className={TEXT_BUTTON}
              >
                <RotateCcw size={14} aria-hidden />
                되돌리기
              </button>
            </div>
            <div className="relative">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={popover === "save"}
                aria-controls={popover === "save" ? popoverId : undefined}
                title="현재 캐릭터를 이름 붙여 이 기기의 라이브러리에 저장 (PNG·PSD 파일은 아래 도크에서 저장)"
                data-character-primary-save="true"
                disabled={loading || h.status === "empty" || Boolean(h.vrmCreativeReadOnly || binding.busyReason)}
                onClick={(event) => openPopover("save", event.currentTarget)}
                className={TEXT_BUTTON}
              >
                <Save size={14} aria-hidden />
                변형 저장
              </button>
            </div>
            <button
              type="button"
              aria-pressed={advanced}
              title="원래 3D 캐릭터 빌더(모든 슬라이더·탭)로 전환"
              onClick={onToggleAdvanced}
              className={cn(TEXT_BUTTON, advanced && "border-accent/60 bg-accent-soft text-accent")}
            >
              <SlidersHorizontal size={14} aria-hidden />
              고급 편집
            </button>
            {onStageActionRoot && <div ref={onStageActionRoot} className="shrink-0 empty:hidden" />}
            {/* 캐릭터 세부 편집 버튼 자리. 떠 있는 버튼이 편집 패널을 가리지 않게 한다. */}
            <div data-character-quality-launcher="true" className="shrink-0" />
          </>
        )}
        <button
          ref={h.closeButtonRef}
          type="button"
          aria-label="닫기"
          aria-keyshortcuts="Escape"
          data-app-tooltip-exclude={!capturing}
          title={capturing ? "캡처가 끝난 뒤 닫을 수 있어요." : "닫기 (Esc)"}
          disabled={capturing}
          onClick={onClose}
          className={ICON_BUTTON}
        >
          <X size={17} aria-hidden />
        </button>
      </div>

      {savedNotice !== null ? (
        <p
          role="status"
          className={cn(
            "absolute right-3 top-full z-30 mt-1 rounded-lg border px-2.5 py-1 text-xs font-semibold shadow-md",
            savedConfirmed ? "border-good/40 bg-panel text-good" : "border-line bg-panel text-fg-3",
          )}
        >
          {savedNotice.phase === "failed" ? `저장하지 못했어요 · ${savedNotice.name}` : savedConfirmed ? `저장됨 · ${savedNotice.name}` : `저장 중 · ${savedNotice.name}`}
        </p>
      ) : null}

      {popover !== null ? (
        <CharacterEditorSheet
          id={popoverId}
          triggerRef={triggerRef}
          kind={popover}
          label={popover === "reset" ? "처음 상태로 되돌리기" : popover === "save" ? "변형 저장" : "더 보기"}
          onDismiss={closePopover}
        >
          {popover === "reset" ? resetPanel : null}
          {popover === "save" ? savePanel : null}
          {popover === "more" ? (
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex min-w-0 items-center justify-between gap-2">
                {modelPicker}
                {changedPill}
              </div>
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[0.75rem] font-medium text-fg-2">{styleText}</span>
                <PaletteSwatches colors={binding.recipe.colors} compact />
              </div>
              <div className="border-t border-line pt-2">{savePanel}</div>
              <button
                type="button"
                aria-pressed={advanced}
                onClick={() => {
                  closePopover();
                  onToggleAdvanced();
                }}
                className={cn(TEXT_BUTTON, "justify-center", advanced && "border-accent/60 bg-accent-soft text-accent")}
              >
                <SlidersHorizontal size={14} aria-hidden />
                고급 편집
              </button>
              <div className="border-t border-line pt-3">
                {changedCount > 0 ? resetPanel : (
                  <p className="text-xs text-fg-3">{r3c04StatusText("studio.r3c04Status.shaper.summaryBar.noChangedSlotsNotice", "아직 바꾼 슬롯이 없어요.")}</p>
                )}
              </div>
            </div>
          ) : null}
        </CharacterEditorSheet>
      ) : null}
    </header>
  );
}
