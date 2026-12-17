import { EXACT_SELECTION_MAX_AXIS, EXACT_SELECTION_MAX_PIXELS } from "./selection/studio-selection-exact-mask";
import { StudioSelectionBorderDrawControls } from "./selection/StudioSelectionBorderDrawControls";
import { StudioSelectionInnerFlashControls } from "./selection/StudioSelectionInnerFlashControls";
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
  studioSelectionSourceErrorMessage,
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
  SELECTION_OPERATION_MODES,
  isSelectionUsable,
  type PixelSelection,
  type SelectionOperationMode,
} from "./studio-selection-tools";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-panel-status-i18n";
import "./status-i18n/studio-panel-status-i18n-r4cat5";

import type { StudioSelectionBorderDrawHandler } from "./selection/useStudioSelectionBorderDraw";

export type StudioSelectionWorkbenchCommitIntent =
  | "select-opaque"
  | "select-subject"
  | "smooth"
  | "border"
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

type SourceJob = "opaque" | "subject" | "border" | "border-draw" | "inner-flash" | "smooth" | null;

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

function operationLabel(operation: SelectionOperationMode): string {
  return SELECTION_OPERATION_MODES.find((candidate) => candidate.id === operation)?.label ?? "새 선택";
}

function selectionDescription(selection: PixelSelection): string {
  if (selection.invert && selection.subpaths.length === 0) return "전체 이미지";
  const count = selection.subpaths.length;
  const feather = Math.round(selection.featherPx);
  return `${count}개 영역 · 페더 ${feather}px${selection.invert ? " · 반전" : ""}`;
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
  const [name, setName] = useState("선택 1");
  const [subjectThreshold, setSubjectThreshold] = useState(
    STUDIO_SELECTION_SUBJECT_THRESHOLD_DEFAULT,
  );
  const [sourceJob, setSourceJob] = useState<SourceJob>(null);
  const [status, setStatus] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const smoothGenerationRef = useRef(0);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSourceJob(null);
    setLibrary(readStudioSavedSelectionLibrary(resolvedStorage, scopeKey));
  }, [resolvedStorage, scopeKey]);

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
  const selectedOperationLabel = operationLabel(operation);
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
        ? `${STUDIO_SELECTION_BORDER_PLACEMENTS.find((item) => item.id === borderPlacement)?.label} 테두리 ${effectiveBorderWidth}px를 선택했어요. 선택 실행 취소로 되돌릴 수 있어요.`
        : t("studio.panelStatus.selectionWorkbench.borderEmpty", "이미지 안에 남는 테두리 영역이 없어요. 선택 실행 취소로 복원할 수 있어요."));
    } catch (error) {
      if (!controller.signal.aborted) setStatus(studioSelectionSourceErrorMessage(error));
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
        setStatus(next ? `레이어 불투명도를 ‘${selectedOperationLabel}’ 방식으로 적용했어요.` : "선택 영역이 비었어요.");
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
            : "피사체 선택 결과가 비었어요.",
        );
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== "AbortError") {
        setStatus(studioSelectionSourceErrorMessage(error));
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
      setStatus(`선택 경계를 ‘${preset.label}’ 강도로 다듬었어요.`);
    } catch {
      if (smoothGenerationRef.current === generation) {
        setStatus(t("studio.panelStatus.selectionWorkbench.refinementLoadFailed", "선택 경계 정제기를 불러오지 못했어요. 다시 시도해 주세요."));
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
        setStatus(t("studio.panelStatus.selectionWorkbench.saveToWorkFailed", "작품에 선택을 저장하지 못했어요. 기존 저장 선택을 유지했어요."));
        return false;
      }
    }
    if (!writeStudioSavedSelectionLibrary(resolvedStorage, scopeKey, next)) {
      setStatus(t("studio.panelStatus.selectionWorkbench.saveStorageUnavailable", "브라우저 저장소를 사용할 수 없어 선택을 저장하지 못했어요."));
      return false;
    }
    setLibrary(next);
    setStatus(successMessage);
    return true;
  };

  const saveCurrentSelection = () => {
    if (!selection || !selectionReady || busy) return;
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
      if (persistLibrary(next, `“${saved.name}” 선택을 이 기기에 저장했어요.`)) {
        setName(`선택 ${next.items.length + 1}`);
      }
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : t("studio.panelStatus.selectionWorkbench.saveFailed", "선택을 저장하지 못했어요."),
      );
    }
  };

  return (
    <section
      className="space-y-3 rounded-xl border border-line bg-card/40 p-3"
      data-studio-selection-workbench="true"
      aria-busy={sourceJob !== null}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Wand2 className="size-3.5" aria-hidden="true" />
            선택 작업대
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            레이어 픽셀과 로컬 AI로 영역을 만들고, 경계를 다듬은 뒤 이름을 붙여 다시 불러와요.
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">
          {selectedOperationLabel}
        </span>
      </div>

      <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">선택 소스</span>
          <span className="text-xs text-fg-3">불투명도는 원본 픽셀 · 원본 비파괴</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={cn(
              "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition hover:border-accent/50 hover:text-fg",
              "disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11",
            )}
            disabled={sourceDisabled}
            onClick={() => void runSourceSelection("opaque")}
            aria-label="레이어 불투명도로 픽셀 선택"
          >
            {sourceJob === "opaque"
              ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              : <Layers className="size-3.5" aria-hidden="true" />}
            불투명도
          </button>
          <button
            type="button"
            className={cn(
              "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-2 text-xs font-semibold text-fg transition hover:bg-accent/15",
              "disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11",
            )}
            disabled={sourceDisabled}
            onClick={() => void runSourceSelection("subject")}
            aria-label="로컬 AI로 주요 피사체 선택"
          >
            {sourceJob === "subject"
              ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              : <Compass className="size-3.5" aria-hidden="true" />}
            AI 피사체
          </button>
        </div>
        <label htmlFor={thresholdInputId} className="grid grid-cols-[1fr_auto] items-center gap-x-2 text-xs text-fg-3">
          <span>피사체 경계 기준</span>
          <output htmlFor={thresholdInputId} className="tabular-nums text-fg-2">
            {Math.round(subjectThreshold * 100)}%
          </output>
          <input
            id={thresholdInputId}
            className="col-span-2 mt-1 w-full accent-accent disabled:opacity-45"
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
            검증된 이미지 픽셀을 준비한 뒤에 선택 소스를 쓸 수 있어요.
          </p>
        ) : null}
      </div>

      <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5" data-studio-selection-border="true">
        <span className="text-xs font-semibold text-fg-2">테두리 선택</span>
        <p className="text-xs leading-relaxed text-fg-3">
          선택의 안쪽을 비우고 윤곽만 남겨요. 구멍과 떨어진 영역의 경계에도 적용돼요.
        </p>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="선택 테두리 위치">
          {STUDIO_SELECTION_BORDER_PLACEMENTS.map((placement) => (
            <button
              key={placement.id}
              type="button"
              className="min-h-8 rounded-md border border-line bg-card px-1.5 text-xs font-medium text-fg-2 aria-pressed:border-accent/60 aria-pressed:bg-accent/10 disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
              aria-label={`선택 테두리 ${placement.label}`}
              aria-pressed={borderPlacement === placement.id}
              disabled={busy || sourceJob !== null}
              onClick={() => setBorderPlacement(placement.id)}
            >
              {placement.label}
            </button>
          ))}
        </div>
        <label htmlFor={borderWidthInputId} className="flex items-center justify-between gap-2 text-xs text-fg-3">
          <span>테두리 두께 (px)</span>
          <input
            id={borderWidthInputId}
            type="number"
            className="w-20 rounded-md border border-line bg-bg px-2 py-1 text-fg tabular-nums disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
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
          className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
          disabled={borderDisabled}
          onClick={() => void runBorderSelection()}
          aria-label="선택 영역을 테두리로 바꾸기"
        >
          {sourceJob === "border"
            ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
            : <SquareDashed className="size-3.5" aria-hidden="true" />}
          테두리 선택 적용
        </button>
        <p className="text-xs leading-relaxed text-fg-3">
          {!borderGeometryValid
            ? "이미지의 너비와 높이를 정한 뒤 테두리를 선택할 수 있어요."
            : borderRaster.minimumWidthPx > STUDIO_SELECTION_BORDER_MAX_WIDTH_PX
              ? t("studio.panelStatus.selectionWorkbench.borderTooLarge", "이미지가 너무 커서 테두리를 계산할 수 없어요. 표시 크기를 줄여 주세요.")
              : "원본 픽셀 경계로 계산 · 최소 1px · 현재 페더 유지"}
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

      <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">경계 스무딩</span>
          <span className="text-xs text-fg-3">면적·중심 보존</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {PIXEL_SELECTION_SMOOTH_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="min-h-8 rounded-md border border-line bg-card px-1.5 text-xs font-medium text-fg-2 transition hover:border-accent/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
              disabled={smoothDisabled}
              onClick={() => { void applySmoothPreset(preset.id); }}
              aria-label={`선택 경계 ${preset.label} 스무딩`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {!canSmoothPixelSelection(selection) ? (
          <p className="text-xs leading-relaxed text-fg-3">
            자유형 선택 경계나 점이 충분한 선택 경계에서 쓸 수 있어요.
          </p>
        ) : null}
      </div>

      <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg-2">저장된 선택</span>
          <span className="text-xs text-fg-3">이 이미지 · {onSaveSelections ? "이 작품" : "이 기기"} · {library.items.length}개</span>
        </div>
        {onSaveSelections && savedSelections === undefined && deviceLibrary.items.length > 0 ? (
          <button type="button" className="min-h-9 rounded-md border border-line px-2 text-xs pointer-coarse:min-h-11"
            disabled={busy || sourceJob !== null}
            onClick={() => persistLibrary(deviceLibrary, "이 기기에 저장한 선택을 작품으로 가져왔어요.")}
          >
            이 기기 선택 {deviceLibrary.items.length}개 작품에 가져오기
          </button>
        ) : null}
        <div className="flex gap-1.5">
          <label htmlFor={nameInputId} className="sr-only">저장할 선택 이름</label>
          <input
            id={nameInputId}
            className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent"
            value={name}
            maxLength={48}
            disabled={busy}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                saveCurrentSelection();
              }
            }}
            placeholder="선택 이름"
          />
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent/35 bg-accent/10 px-2 text-xs font-semibold text-fg transition hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
            disabled={busy || !selectionReady || name.trim().length === 0}
            onClick={saveCurrentSelection}
            aria-label="현재 픽셀 선택 저장"
          >
            <Save className="size-3.5" aria-hidden="true" />
            저장
          </button>
        </div>
        {library.items.length > 0 ? (
          <ul className="max-h-40 space-y-1 overflow-y-auto pr-0.5" aria-label="저장된 픽셀 선택 목록">
            {library.items.map((item) => (
              <li key={item.id} className="flex items-center gap-1.5 rounded-md border border-line/70 bg-card/60 p-1.5">
                <button
                  type="button"
                  className="min-w-0 flex-1 rounded px-1 py-0.5 text-left transition hover:bg-accent/10 disabled:opacity-45"
                  disabled={busy || sourceJob !== null}
                  onClick={() => {
                    onCommitSelection(item.selection, "restore-saved");
                    setStatus(`“${item.name}” 선택을 불러왔어요.`);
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
                    {selectionDescription(item.selection)}
                  </span>
                </button>
                <button
                  type="button"
                  className="grid size-8 shrink-0 place-items-center rounded text-fg-3 transition hover:bg-danger/10 hover:text-danger disabled:opacity-45 pointer-coarse:size-11"
                  disabled={busy || sourceJob !== null}
                  onClick={() => {
                    const next = removeStudioSavedSelection(library, item.id);
                    persistLibrary(next, `“${item.name}” 저장 선택을 삭제했어요.`);
                  }}
                  aria-label={`${item.name} 저장 선택 삭제`}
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
          status.includes("못") || status.includes("없") ? "text-warning" : "text-fg-3",
        )}
        role="status"
        aria-live="polite"
      >
        {status}
      </p>
    </section>
  );
}
