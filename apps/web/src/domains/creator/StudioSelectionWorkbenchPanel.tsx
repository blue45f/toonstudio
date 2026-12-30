import { EXACT_SELECTION_MAX_AXIS, EXACT_SELECTION_MAX_PIXELS } from "./selection/studio-selection-exact-mask";
import { StudioSelectionBorderDrawControls } from "./selection/StudioSelectionBorderDrawControls";
import { StudioSelectionInnerFlashControls } from "./selection/StudioSelectionInnerFlashControls";
import { StudioShrinkSelectionDetails } from "./selection/StudioShrinkSelectionDetails";
import {
  FolderOpen,
  Layers,
  LoaderCircle,
  Save,
  SquareDashed,
  Compass,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { createStudioColorRangeWorkerSession } from "./color/color-range-worker-client";
import {
  STUDIO_SELECTION_BORDER_MAX_WIDTH_PX,
  STUDIO_SELECTION_BORDER_PLACEMENTS,
  studioSelectionBorderRasterSize,
  type StudioSelectionBorderPlacement,
} from "./selection/selection-border";
import {
  PIXEL_SELECTION_SMOOTH_PRESETS,
  canSmoothPixelSelection,
  type PixelSelectionSmoothPresetId,
} from "./selection/selection-refinement-contract";
import {
  STUDIO_SELECTION_SUBJECT_THRESHOLD_DEFAULT,
  STUDIO_SELECTION_SUBJECT_THRESHOLD_RANGE,
} from "./selection/selection-source";
import {
  readStudioSelectionSourceSize,
  selectOpaqueFromImageSource,
  selectSubjectFromImageSource,
} from "./selection/selection-source-browser";
import {
  EMPTY_STUDIO_SAVED_SELECTION_LIBRARY,
  readStudioSavedSelectionLibrary,
  removeStudioSavedSelection,
  studioSavedSelectionStorageKey,
  upsertStudioSavedSelection,
  writeStudioSavedSelectionLibrary,
  type StudioSavedSelectionLibrary,
  type StudioSelectionStorage,
} from "./workspace/saved-selections";
import {
  isSelectionUsable,
  type PixelSelection,
  type SelectionOperationMode,
} from "./studio-selection-tools";
import { selectionModeCopy } from "./selection/selection-tool-copy";
import { causeText } from "./workspace/cause-text";
import { useT } from "@/shared/lib/i18n";
import { createPaletteImeController } from "@/shared/lib/palette-ime-guard";
import { cn } from "@/shared/lib/utils";

import "./studio-panel-status-i18n";
import "./status-i18n/studio-panel-status-i18n-r4cat5";

import type { StudioSelectionBorderDrawHandler } from "./selection/useStudioSelectionBorderDraw";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioSelectionWorkbenchCommitIntent =
  | "select-opaque"
  | "select-subject"
  | "smooth"
  | "border"
  | "shrink"
  | "restore-saved";

export interface StudioSelectionWorkbenchPanelProps {
  readonly selection: PixelSelection | null;
  readonly operation: SelectionOperationMode;
  readonly imageSource: string | null;
  readonly scopeKey: string;
  readonly aspect?: number;
  readonly displayWidth?: number;
  readonly displayHeight?: number;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly busy?: boolean;
  readonly storage?: StudioSelectionStorage | null;
  readonly savedSelections?: StudioSavedSelectionLibrary;
  readonly onSaveSelections?: (library: StudioSavedSelectionLibrary) => void;
  readonly onCommitSelection: (
    selection: PixelSelection | null,
    intent: StudioSelectionWorkbenchCommitIntent,
  ) => void;
  /** 있으면 테두리 상자에서 선택 테두리를, 안쪽 플래시 상자에서 선택 안쪽 플래시를 현재 색으로 그린다(drawColor 와 함께). */
  readonly onDrawBorder?: StudioSelectionBorderDrawHandler;
  readonly drawColor?: string;
}

type SourceJob = "opaque" | "subject" | "border" | "border-draw" | "inner-flash" | "shrink" | "smooth" | null;

function browserStorage(explicit: StudioSelectionStorage | null | undefined): StudioSelectionStorage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

let savedSelectionFallbackSequence = 0;

function makeSavedSelectionId(): string {
  try {
    const id = globalThis.crypto?.randomUUID?.();
    if (id) return `selection-${id}`;
  } catch {
    // 같은 밀리초에 연속 저장해도 서로 다른 선택으로 남긴다.
  }
  savedSelectionFallbackSequence += 1;
  return `selection-${Date.now().toString(36)}-${savedSelectionFallbackSequence.toString(36)}`;
}

type Bilingual = (ko: string, en: string) => string;

const PLACEMENT_EN: Readonly<Record<StudioSelectionBorderPlacement, string>> = { inside: "Inside", center: "Center", outside: "Outside" };
const SMOOTH_EN: Readonly<Record<PixelSelectionSmoothPresetId, string>> = { light: "Light", balanced: "Medium", strong: "Strong" };

function selectionDescription(bt: Bilingual, selection: PixelSelection): string {
  if (selection.invert && selection.subpaths.length === 0) return bt("전체 이미지", "The whole image");
  const areas = formatI18nTemplate(bt("{count}개 영역 · 페더 {feather}px", "Areas: {count} · feather {feather}px"), {
    count: selection.subpaths.length, feather: Math.round(selection.featherPx),
  });
  return selection.invert ? `${areas}${bt(" · 반전", " · inverted")}` : areas;
}

export function StudioSelectionWorkbenchPanel({
  selection,
  operation,
  imageSource,
  scopeKey,
  aspect,
  displayWidth = 640,
  displayHeight = displayWidth * (aspect ?? 1),
  flipX,
  flipY,
  busy = false,
  storage,
  savedSelections,
  onSaveSelections,
  onCommitSelection,
  onDrawBorder,
  drawColor,
}: StudioSelectionWorkbenchPanelProps) {
  const bt = useBilingual("studio.selectionWorkbench");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const t = useT();
  const nameInputId = useId();
  const thresholdInputId = useId();
  const borderWidthInputId = useId();
  const [borderWidth, setBorderWidth] = useState(8);
  const [borderPlacement, setBorderPlacement] = useState<StudioSelectionBorderPlacement>("inside");
  const resolvedStorage = useMemo(() => browserStorage(storage), [storage]);
  const [deviceLibrary, setLibrary] = useState<StudioSavedSelectionLibrary>(() => (
    readStudioSavedSelectionLibrary(resolvedStorage, scopeKey)
  ));
  const library = onSaveSelections ? savedSelections ?? EMPTY_STUDIO_SAVED_SELECTION_LIBRARY : deviceLibrary;
  const [name, setName] = useState(() => bt("선택 1", "Selection 1"));
  const [nameIme] = useState(createPaletteImeController);
  const [subjectThreshold, setSubjectThreshold] = useState(
    STUDIO_SELECTION_SUBJECT_THRESHOLD_DEFAULT,
  );
  const [sourceJob, setSourceJob] = useState<SourceJob>(null);
  const [status, showStatus] = useState<{ readonly text: string; readonly warn: boolean }>({ text: "", warn: false });
  /** 하지 못한 일은 `warn`으로 알려 경고 색으로 보여 준다. */
  const setStatus = (text: string, warn = false) => showStatus({ text, warn });
  const placementName = (id: StudioSelectionBorderPlacement) => bt(STUDIO_SELECTION_BORDER_PLACEMENTS.find((item) => item.id === id)?.label ?? id, PLACEMENT_EN[id]);
  const failed = (error: unknown) => setStatus(causeText(error, bt("선택 영역을 만들지 못했어요.", "The selection couldn't be made. Try again, or make the image smaller.")), true);
  const abortRef = useRef<AbortController | null>(null);
  const smoothGenerationRef = useRef(0);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSourceJob(null);
    setLibrary(readStudioSavedSelectionLibrary(resolvedStorage, scopeKey));
    return nameIme.reset;
  }, [nameIme, resolvedStorage, scopeKey]);

  useEffect(() => {
    // A delayed result belongs to the exact source, selection and lock state it started with.
    // Changing tools/selection elsewhere in the editor must never be overwritten by this panel.
    abortRef.current?.abort();
    abortRef.current = null;
    smoothGenerationRef.current += 1;
    setSourceJob(null);
    return () => {
      abortRef.current?.abort();
      smoothGenerationRef.current += 1;
    };
  }, [selection, operation, imageSource, scopeKey, aspect, displayWidth, displayHeight, flipX, flipY, busy]);

  useEffect(() => {
    if (storage !== undefined || typeof window === "undefined") return undefined;
    const key = studioSavedSelectionStorageKey(scopeKey);
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      setLibrary(readStudioSavedSelectionLibrary(resolvedStorage, scopeKey));
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [resolvedStorage, scopeKey, storage]);

  const selectionReady = isSelectionUsable(selection);
  const sourceDisabled = busy || sourceJob !== null || !imageSource;
  const smoothDisabled = busy || sourceJob !== null || !canSmoothPixelSelection(selection);
  const selectedOperationLabel = selectionModeCopy(bt, operation).name;
  const borderGeometryValid = [displayWidth, displayHeight].every((value) => Number.isFinite(value) && value > 0 && value <= EXACT_SELECTION_MAX_AXIS)
    && Math.ceil(displayWidth) * Math.ceil(displayHeight) <= EXACT_SELECTION_MAX_PIXELS;
  const borderRaster = borderGeometryValid
    ? studioSelectionBorderRasterSize(displayWidth, displayHeight)
    : { width: 1, height: 1, minimumWidthPx: 1 };
  const effectiveBorderWidth = Math.max(borderRaster.minimumWidthPx, borderWidth);
  const borderDisabled = busy || sourceJob !== null || !selectionReady || !borderGeometryValid
    || borderRaster.minimumWidthPx > STUDIO_SELECTION_BORDER_MAX_WIDTH_PX;

  const runBorderSelection = async () => {
    if (!selection || borderDisabled) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const session = createStudioColorRangeWorkerSession();
    setSourceJob("border");
    setStatus(t("studio.panelStatus.selectionWorkbench.borderComputing", "선택 영역의 테두리를 계산하고 있어요."));
    try {
      const originalSize = imageSource
        ? await readStudioSelectionSourceSize(imageSource, controller.signal)
        : borderRaster;
      if (controller.signal.aborted) return;
      const result = await session.run({
        kind: "selection-border",
        selection,
        width: originalSize.width,
        height: originalSize.height,
        widthPx: effectiveBorderWidth,
        placement: borderPlacement,
        displayWidth: originalSize.width,
        displayHeight: originalSize.height,
      }, { signal: controller.signal });
      if (controller.signal.aborted || abortRef.current !== controller) return;
      onCommitSelection(result.selection, "border");
      setStatus(result.selection
        ? say("{placement} 테두리 {width}px를 선택했어요. 선택 실행 취소로 되돌릴 수 있어요.", "Selected a border: {placement}, {width}px. Undo selection brings back the old one.", { placement: placementName(borderPlacement), width: effectiveBorderWidth })
        : t("studio.panelStatus.selectionWorkbench.borderEmpty", "이미지 안에 남는 테두리 영역이 없어요. 선택 실행 취소로 복원할 수 있어요."), !result.selection);
    } catch (error) {
      if (!controller.signal.aborted) failed(error);
    } finally {
      session.dispose();
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSourceJob(null);
      }
    }
  };

  const runSourceSelection = async (kind: "opaque" | "subject") => {
    if (!imageSource || sourceDisabled) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSourceJob(kind);
    setStatus(
      kind === "subject"
        ? t("studio.panelStatus.selectionWorkbench.subjectAnalyzing", "기기에서 피사체를 분석하고 있어요.")
        : t("studio.panelStatus.selectionWorkbench.opacityReading", "레이어 투명도를 읽고 있어요."),
    );
    try {
      if (kind === "opaque") {
        const next = await selectOpaqueFromImageSource({
          src: imageSource,
          selection,
          operation,
          aspect,
          flipX,
          flipY,
          signal: controller.signal,
        });
        if (controller.signal.aborted || abortRef.current !== controller) return;
        onCommitSelection(next, "select-opaque");
        setStatus(next ? say("레이어 불투명도를 ‘{mode}’ 방식으로 적용했어요.", "Applied the layer's opacity as “{mode}”.", { mode: selectedOperationLabel }) : bt("선택 영역이 비었어요.", "Nothing is selected."), !next);
      } else {
        const result = await selectSubjectFromImageSource({
          src: imageSource,
          selection,
          operation,
          aspect,
          flipX,
          flipY,
          threshold: subjectThreshold,
          signal: controller.signal,
        });
        if (controller.signal.aborted || abortRef.current !== controller) return;
        onCommitSelection(result.selection, "select-subject");
        const transparency = result.sourceTransparencyApplied
          ? t("studio.panelStatus.selectionWorkbench.transparencyApplied", "원본 투명도 결합")
          : t("studio.panelStatus.selectionWorkbench.transparencySkipped", "보안 정책으로 원본 투명도 결합 생략");
        setStatus(
          result.selection
            ? t(
              "studio.panelStatus.selectionWorkbench.subjectDoneNoUpload",
              { delegate: result.receipt.activeDelegate, transparency },
              "AI 피사체 선택 완료 · {delegate} · {transparency} · 이미지 업로드 없음",
            )
            : bt("피사체 선택 결과가 비었어요.", "No subject was found."),
          !result.selection || !result.sourceTransparencyApplied,
        );
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== "AbortError") {
        failed(error);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSourceJob(null);
      }
    }
  };

  const applySmoothPreset = async (presetId: PixelSelectionSmoothPresetId) => {
    if (!selection || smoothDisabled) return;
    const preset = PIXEL_SELECTION_SMOOTH_PRESETS.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    const generation = smoothGenerationRef.current + 1;
    smoothGenerationRef.current = generation;
    setSourceJob("smooth");
    setStatus(t("studio.panelStatus.selectionWorkbench.refinementPreparing", "선택 경계 정제기를 준비하고 있어요."));
    try {
      const { smoothPixelSelection } = await import("./selection/selection-refinement");
      if (smoothGenerationRef.current !== generation) return;
      const next = smoothPixelSelection(selection, preset);
      onCommitSelection(next, "smooth");
      setStatus(say("선택 경계를 ‘{strength}’ 강도로 다듬었어요.", "Smoothed the edge: {strength}.", { strength: bt(preset.label, SMOOTH_EN[preset.id]) }));
    } catch {
      if (smoothGenerationRef.current === generation) {
        setStatus(t("studio.panelStatus.selectionWorkbench.refinementLoadFailed", "선택 경계 정제기를 불러오지 못했어요. 다시 시도해 주세요."), true);
      }
    } finally {
      if (smoothGenerationRef.current === generation) setSourceJob(null);
    }
  };

  const persistLibrary = (next: StudioSavedSelectionLibrary, successMessage: string) => {
    if (onSaveSelections) {
      try {
        onSaveSelections(next);
        setStatus(successMessage);
        return true;
      } catch {
        setStatus(t("studio.panelStatus.selectionWorkbench.saveToWorkFailed", "작품에 선택을 저장하지 못했어요. 기존 저장 선택을 유지했어요."), true);
        return false;
      }
    }
    if (!writeStudioSavedSelectionLibrary(resolvedStorage, scopeKey, next)) {
      setStatus(t("studio.panelStatus.selectionWorkbench.saveStorageUnavailable", "브라우저 저장소를 사용할 수 없어 선택을 저장하지 못했어요."), true);
      return false;
    }
    setLibrary(next);
    setStatus(successMessage);
    return true;
  };

  const canSaveSelection = !busy && selectionReady && name.trim().length > 0;
  const saveCurrentSelection = () => {
    if (!selection || !canSaveSelection) return;
    try {
      const id = makeSavedSelectionId();
      const next = upsertStudioSavedSelection(library, {
        id,
        name,
        selection,
      });
      const saved = next.items.find((item) => item.id === id);
      if (!saved) {
        throw new Error(t("studio.panelStatus.selectionWorkbench.saveListAddFailed", "새 선택을 저장 목록에 추가하지 못했어요."));
      }
      const message = onSaveSelections
        ? say("“{name}” 선택을 이 작품에 추가했어요.", "Added “{name}” to this project.", { name: saved.name })
        : say("“{name}” 선택을 이 기기에 저장했어요.", "Saved “{name}” on this device.", { name: saved.name });
      if (persistLibrary(next, message)) {
        setName(say("선택 {number}", "Selection {number}", { number: next.items.length + 1 }));
      }
    } catch (error) {
      setStatus(causeText(error, t("studio.panelStatus.selectionWorkbench.saveFailed", "선택을 저장하지 못했어요.")), true);
    }
  };

  return (
    <section
      className="space-y-3 rounded-xl border border-line bg-card/40 p-3 [word-break:keep-all]"
      data-studio-selection-workbench="true"
      aria-busy={sourceJob !== null}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Wand2 className="size-3.5" aria-hidden="true" />
            {bt("선택 작업대", "Selection workbench")}
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {bt("영역을 만들고 경계를 다듬어 이름으로 저장해요.", "Create, refine, and save selections by name.")}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">
          {selectedOperationLabel}
        </span>
      </div>

      <div className="space-y-2 border-t border-line/70 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">{bt("선택 만들기", "Select from")}</span>
          <span className="text-xs text-fg-3">{bt("불투명도는 원본 픽셀 · 원본 비파괴", "Reads the original pixels · keeps them")}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg",
              "disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11",
            )}
            disabled={sourceDisabled}
            onClick={() => void runSourceSelection("opaque")}
            aria-label={bt("레이어 불투명도로 픽셀 선택", "Select pixels by the layer's opacity")}
          >
            {sourceJob === "opaque"
              ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              : <Layers className="size-3.5" aria-hidden="true" />}
            {bt("불투명도", "Opacity")}
          </button>
          <button
            type="button"
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-2 text-xs font-semibold text-fg transition-colors hover:bg-accent/15",
              "disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11",
            )}
            disabled={sourceDisabled}
            onClick={() => void runSourceSelection("subject")}
            aria-label={bt("로컬 AI로 주요 피사체 선택", "Select the main subject with on-device AI")}
          >
            {sourceJob === "subject"
              ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              : <Compass className="size-3.5" aria-hidden="true" />}
            {bt("AI 피사체", "AI subject")}
          </button>
        </div>
        <label htmlFor={thresholdInputId} className="grid grid-cols-[1fr_auto] items-center gap-x-2 text-xs text-fg-3">
          <span>{bt("피사체 경계 기준", "Subject edge threshold")}</span>
          <output htmlFor={thresholdInputId} className="tabular-nums text-fg-2">
            {Math.round(subjectThreshold * 100)}%
          </output>
          <input
            id={thresholdInputId}
            className="col-span-2 mt-1 min-h-11 w-full accent-accent disabled:opacity-45"
            type="range"
            min={STUDIO_SELECTION_SUBJECT_THRESHOLD_RANGE.min}
            max={STUDIO_SELECTION_SUBJECT_THRESHOLD_RANGE.max}
            step={STUDIO_SELECTION_SUBJECT_THRESHOLD_RANGE.step}
            value={subjectThreshold}
            disabled={busy || sourceJob !== null || !imageSource}
            onChange={(event) => setSubjectThreshold(Number(event.currentTarget.value))}
          />
        </label>
        {!imageSource ? (
          <p className="text-xs leading-relaxed text-warning">
            {bt("검증된 이미지 픽셀을 준비한 뒤에 선택 만들기를 쓸 수 있어요.", "You can use these once the image has loaded.")}
          </p>
        ) : null}
      </div>

      <StudioShrinkSelectionDetails
        selection={selectionReady ? selection : null}
        imageSource={imageSource}
        flipX={flipX}
        flipY={flipY}
        disabled={busy || sourceJob !== null}
        onShrink={(next) => onCommitSelection(next, "shrink")}
        onRunningChange={(shrinking) => setSourceJob(shrinking ? "shrink" : null)}
        onStatus={setStatus}
      />

      <div className="space-y-2 border-t border-line/70 pt-3" data-studio-selection-border="true">
        <span className="text-xs font-semibold text-fg-2">{bt("테두리 선택", "Select the border")}</span>
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("선택의 안쪽을 비우고 윤곽만 남겨요. 구멍과 떨어진 영역의 경계에도 적용돼요.", "Empties the inside and keeps only the outline, including holes and separate areas.")}
        </p>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={bt("선택 테두리 위치", "Border position")}>
          {STUDIO_SELECTION_BORDER_PLACEMENTS.map((placement) => (
            <button
              key={placement.id}
              type="button"
              className="min-h-11 rounded-md border border-line bg-card px-1.5 text-xs font-medium text-fg-2 aria-pressed:border-accent/60 aria-pressed:bg-accent/10 disabled:opacity-45 pointer-coarse:min-h-11"
              aria-label={say("선택 테두리 {placement}", "Border: {placement}", { placement: placementName(placement.id) })}
              aria-pressed={borderPlacement === placement.id}
              disabled={busy || sourceJob !== null}
              onClick={() => setBorderPlacement(placement.id)}
            >
              {placementName(placement.id)}
            </button>
          ))}
        </div>
        <label htmlFor={borderWidthInputId} className="flex items-center justify-between gap-2 text-xs text-fg-3">
          <span>{bt("테두리 두께 (px)", "Border width (px)")}</span>
          <input
            id={borderWidthInputId}
            type="number"
            className="min-h-11 w-20 rounded-md border border-line bg-bg px-2 py-1 text-fg tabular-nums disabled:opacity-45 pointer-coarse:min-h-11"
            min={borderRaster.minimumWidthPx}
            max={STUDIO_SELECTION_BORDER_MAX_WIDTH_PX}
            step={1}
            value={effectiveBorderWidth}
            disabled={busy || sourceJob !== null}
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber;
              if (Number.isFinite(value)) setBorderWidth(Math.min(STUDIO_SELECTION_BORDER_MAX_WIDTH_PX, Math.max(borderRaster.minimumWidthPx, value)));
            }}
          />
        </label>
        <button
          type="button"
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11"
          disabled={borderDisabled}
          onClick={() => void runBorderSelection()}
          aria-label={bt("선택 영역을 테두리로 바꾸기", "Turn the selection into a border")}
        >
          {sourceJob === "border"
            ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
            : <SquareDashed className="size-3.5" aria-hidden="true" />}
          {bt("테두리 선택 적용", "Select the border")}
        </button>
        <p className="text-xs leading-relaxed text-fg-3">
          {!borderGeometryValid
            ? bt("이미지의 너비와 높이를 정한 뒤 테두리를 선택할 수 있어요.", "Set the image's width and height first.")
            : borderRaster.minimumWidthPx > STUDIO_SELECTION_BORDER_MAX_WIDTH_PX
              ? t("studio.panelStatus.selectionWorkbench.borderTooLarge", "이미지가 너무 커서 테두리를 계산할 수 없어요. 표시 크기를 줄여 주세요.")
              : bt("원본 픽셀 경계로 계산 · 최소 1px · 현재 페더 유지", "Follows the original pixels · at least 1px · keeps the feather")}
        </p>
        {onDrawBorder && drawColor ? (
          <StudioSelectionBorderDrawControls
            selection={selection}
            imageSource={imageSource}
            widthPx={effectiveBorderWidth}
            placement={borderPlacement}
            color={drawColor}
            disabled={borderDisabled}
            onDraw={onDrawBorder}
            onRunningChange={(running) => setSourceJob(running ? "border-draw" : null)}
            onStatus={setStatus}
          />
        ) : null}
      </div>

      {onDrawBorder && drawColor ? (
        <StudioSelectionInnerFlashControls
          selection={selection}
          imageSource={imageSource}
          color={drawColor}
          disabled={busy || sourceJob !== null || !selectionReady || !imageSource}
          onDraw={onDrawBorder}
          onRunningChange={(running) => setSourceJob(running ? "inner-flash" : null)}
          onStatus={setStatus}
        />
      ) : null}

      <div className="space-y-2 border-t border-line/70 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">{bt("경계 부드럽게", "Smooth the edge")}</span>
          <span className="text-xs text-fg-3">{bt("면적·중심 보존", "Keeps size and center")}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {PIXEL_SELECTION_SMOOTH_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="min-h-11 rounded-md border border-line bg-card px-1.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11"
              disabled={smoothDisabled}
              onClick={() => { void applySmoothPreset(preset.id); }}
              aria-label={say("선택 경계 {strength} 스무딩", "Smooth the edge: {strength}", { strength: bt(preset.label, SMOOTH_EN[preset.id]) })}
            >
              {bt(preset.label, SMOOTH_EN[preset.id])}
            </button>
          ))}
        </div>
        {!canSmoothPixelSelection(selection) ? (
          <p className="text-xs leading-relaxed text-fg-3">
            {bt("자유형 선택 경계나 점이 충분한 선택 경계에서 쓸 수 있어요.", "Works on freehand selections and edges with enough points.")}
          </p>
        ) : null}
      </div>

      <div className="space-y-2 border-t border-line/70 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">{bt("저장된 선택", "Saved selections")}</span>
          <span className="text-xs tabular-nums text-fg-3">{say("이 이미지 · {place} · {count}개", "This image · {place} · {count}", { place: onSaveSelections ? bt("이 작품", "in the project") : bt("이 기기", "on this device"), count: library.items.length })}</span>
        </div>
        {onSaveSelections && savedSelections === undefined && deviceLibrary.items.length > 0 ? (
          <button type="button" className="min-h-11 rounded-md border border-line px-2 text-xs pointer-coarse:min-h-11"
            disabled={busy || sourceJob !== null}
            onClick={() => persistLibrary(deviceLibrary, bt("이 기기에 저장한 선택을 작품으로 가져왔어요.", "Moved the selections saved on this device into the project."))}
          >
            {say("이 기기 선택 {count}개 작품에 가져오기", "Move {count} from this device to the project", { count: deviceLibrary.items.length })}
          </button>
        ) : null}
        <div className="flex gap-1.5">
          <label htmlFor={nameInputId} className="sr-only">{bt("저장할 선택 이름", "Name of the selection to save")}</label>
          <input
            id={nameInputId}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent pointer-coarse:min-h-11"
            value={name}
            maxLength={48}
            disabled={busy}
            onChange={(event) => setName(event.currentTarget.value)}
            onCompositionStart={nameIme.onCompositionStart}
            onCompositionEnd={nameIme.onCompositionEnd}
            onBlur={nameIme.reset}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.defaultPrevented || nameIme.shouldIgnoreKeyDown(event.nativeEvent)) return;
              event.preventDefault();
              saveCurrentSelection();
            }}
            placeholder={bt("선택 이름", "Selection name")}
          />
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-2.5 text-xs font-semibold text-fg transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11"
            disabled={!canSaveSelection}
            onClick={saveCurrentSelection}
            aria-label={bt("현재 픽셀 선택 저장", "Save the current selection")}
          >
            <Save className="size-3.5" aria-hidden="true" />
            {bt("저장", "Save")}
          </button>
        </div>
        {library.items.length > 0 ? (
          <ul className="max-h-40 space-y-1 overflow-y-auto overscroll-contain pr-0.5" aria-label={bt("저장된 픽셀 선택 목록", "Saved selections")}>
            {library.items.map((item) => (
              <li key={item.id} className="flex items-center gap-1.5 rounded-lg bg-bg/45 p-1.5">
                <button
                  type="button"
                  className="min-h-11 min-w-0 flex-1 rounded px-1.5 py-1 text-left transition-colors hover:bg-accent/10 disabled:opacity-45 pointer-coarse:min-h-11"
                  disabled={busy || sourceJob !== null}
                  onClick={() => {
                    onCommitSelection(item.selection, "restore-saved");
                    setStatus(say("“{name}” 선택을 불러왔어요.", "Loaded “{name}”.", { name: item.name }));
                  }}
                  aria-label={t(
                    "studio.panelStatus.selectionWorkbench.restoreSelectionAria",
                    { name: item.name },
                    "{name} 선택 불러오기",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
                    <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="mt-0.5 block truncate pl-5 text-xs text-fg-3">
                    {selectionDescription(bt, item.selection)}
                  </span>
                </button>
                <button
                  type="button"
                  className="grid size-11 shrink-0 place-items-center rounded text-fg-3 transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-45 pointer-coarse:size-11"
                  disabled={busy || sourceJob !== null}
                  onClick={() => {
                    const next = removeStudioSavedSelection(library, item.id);
                    persistLibrary(next, say("“{name}” 저장 선택을 삭제했어요.", "Deleted the saved selection “{name}”.", { name: item.name }));
                  }}
                  aria-label={say("{name} 저장 선택 삭제", "Delete the saved selection {name}", { name: item.name })}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs leading-relaxed text-fg-3">
            {onSaveSelections ? t("studio.panelStatusCat5.selectionWorkbench.savedSelectionsEmptyWithArchive", "자주 다시 쓰는 선택을 이름으로 저장하세요. 작품 자동저장과 프로젝트 아카이브에 함께 보존돼요.") : t("studio.panelStatusCat5.selectionWorkbench.savedSelectionsEmptyLocalOnly", "자주 다시 쓰는 선택 경계를 이름으로 저장해 두세요. 프로젝트 데이터에는 포함되지 않아요.")}
          </p>
        )}
      </div>

      <p
        className={cn(
          "min-h-4 text-xs leading-relaxed",
          status.warn ? "text-warning" : "text-fg-3",
        )}
        role="status"
        aria-live="polite"
      >
        {status.text}
      </p>
    </section>
  );
}
