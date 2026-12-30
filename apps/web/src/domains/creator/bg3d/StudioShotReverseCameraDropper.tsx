"use no memo";

import { Camera, Compass, ImagePlus, ScanLine, Upload } from "lucide-react";
import { useContext, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";

import { getSharedZeroCopyWorkerPool } from "@/shared/runtime/zero-copy-worker-pool";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

import {
  SHOT_REVERSE_PRESETS,
  analyzeReferenceImagePixels,
  solveCameraFromShotObservation,
  solveCameraFromShotPreset,
  type ShotReverseSolvedCamera,
} from "./studio-shot-reverse-camera";

import { StudioArtworkSelectionContext } from "../cuttoon-editor/studio-artwork-selection";
import { captureStudioArtworkValidity } from "../cuttoon-editor/studio-selected-artwork";
import { resolveStageCameraSubjects, stageDialoguePlacementIssue, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export interface StudioShotReverseCameraDropperProps {
  readonly h: StageDialogueHost & Pick<StudioUnifiedStageHostLike,
    "getCustomModels" | "getSelectedCustomModel" | "physicsRuntimeSourceRef" | "primitives" | "selectedIdsRef"
    | "open" | "operation" | "cutWorkId" | "cutDocumentKey" | "frozenCut" | "sceneBaseDocument"
    | "isCapturing" | "captureInFlightRef" | "isBatchRenderingShots" | "isRestoringScene" | "physicsInteractionLocked"
    | "placementActive" | "dollyZoom" | "isTransforming" | "updateCameraLens" | "twoPointPerspectiveActive"
  > & Pick<StudioBg3dSceneAssistantHost,
    "sharedStageSessionScopeKey" | "recoveryScope" | "cutTeamDocument" | "cutCopy" | "cameraFrameLocked"> & {
      readonly modalAssetSessionRef?: { readonly current: { readonly epoch: number } | null };
    };
  readonly busy: boolean;
  readonly compact?: boolean;
  readonly onApplied?: (solved: ShotReverseSolvedCamera) => void;
}

const ANALYSIS_DIM = 96;

function readImageBytes(source: Blob, signal: AbortSignal): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    reader.onload = () => {
      if (reader.result && typeof reader.result !== "string") resolve(new Uint8Array(reader.result));
      else reject(new Error("이미지 파일의 내용을 읽지 못했어요."));
    };
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(signal.reason);
    reader.onloadend = () => signal.removeEventListener("abort", abort);
    reader.readAsArrayBuffer(source);
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function extractRgbaFromImageFile(file: File | string, signal: AbortSignal): Promise<{
  readonly thumbnail: string;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}> {
  if (typeof document === "undefined") {
    throw new Error("브라우저 캔버스 환경이 아니어서 이미지를 읽을 수 없어요.");
  }
  const { admitStudioVrmPhotoPoseFile, inspectStudioVrmPhotoPoseImage, StudioVrmPhotoPoseError } =
    await import("../vrm/studio-vrm-photo-pose");
  signal.throwIfAborted();
  const img = new Image();
  let url: string;
  let header: ReturnType<typeof inspectStudioVrmPhotoPoseImage>;
  if (typeof file === "string") {
    // 내부 선택 렌더러가 만든 PNG는 전체 바이트를 다시 복사하지 않는다.
    const prefix = "data:image/png;base64,";
    if (!file.startsWith(prefix) || file.length - prefix.length > 4 * Math.ceil(16 * 1024 * 1024 / 3)) {
      throw new StudioVrmPhotoPoseError("file-too-large");
    }
    const bytes = Uint8Array.from(atob(file.slice(prefix.length, prefix.length + 32)), ch => ch.charCodeAt(0));
    header = inspectStudioVrmPhotoPoseImage(bytes, "image/png");
    url = file;
  } else {
    const { mimeType } = admitStudioVrmPhotoPoseFile(file);
    const bytes = await readImageBytes(mimeType === "image/png" ? file.slice(0, 24) : file, signal);
    signal.throwIfAborted();
    header = inspectStudioVrmPhotoPoseImage(bytes, mimeType);
    url = URL.createObjectURL(file.type === mimeType ? file : file.slice(0, file.size, mimeType));
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      img.onload = () => {
        signal.removeEventListener("abort", stop);
        resolve();
      };
      img.onerror = () => {
        signal.removeEventListener("abort", stop);
        reject(new StudioVrmPhotoPoseError("decode-failed"));
      };
      img.src = url;
    });
    signal.throwIfAborted();
    // EXIF 회전이나 기기의 축소 디코딩은 허용하되 헤더를 넘는 디코드 결과는 그리지 않는다.
    const { naturalWidth, naturalHeight } = img;
    if (!Number.isSafeInteger(naturalWidth) || !Number.isSafeInteger(naturalHeight)
      || naturalWidth < 1 || naturalHeight < 1 || naturalWidth * naturalHeight > header.pixelCount
      || Math.max(naturalWidth, naturalHeight) > Math.max(header.width, header.height)) {
      throw new StudioVrmPhotoPoseError("decode-failed");
    }
    const canvas = document.createElement("canvas");
    const aspect = naturalWidth / naturalHeight;
    const width = aspect >= 1 ? ANALYSIS_DIM : Math.max(16, Math.round(ANALYSIS_DIM * aspect));
    const height = aspect >= 1 ? Math.max(16, Math.round(ANALYSIS_DIM / aspect)) : ANALYSIS_DIM;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D 캔버스 컨텍스트를 열지 못했어요.");
    }
    ctx.drawImage(img, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    return { rgba: data.data, width, height, thumbnail: canvas.toDataURL("image/png") };
  } finally {
    img.onload = img.onerror = null;
    img.removeAttribute("src");
    if (typeof file !== "string") URL.revokeObjectURL(url);
  }
}

type CameraHost = StudioShotReverseCameraDropperProps["h"];

/** 배역 선택은 장면 이력을 바꾸지 않는다. 원고를 고를 때의 배역과 월드 좌표를 따로 기억한다. */
function framingSubject(h: CameraHost) {
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  const picked = h.getSelectedCustomModel ? h.getSelectedCustomModel() : h.selectedCustomModel;
  const model = picked && models ? models.find(item => item.id === picked.id) : picked;
  const linkedId = h.effectiveSelectedSharedCharacterElementId ?? h.effectiveSelectedSharedCharacter?.elementId;
  const host = ids === h.selectedIds && model === h.selectedCustomModel
    ? h : { ...h, selectedIds: ids, selectedCustomModel: model };
  const { selected } = resolveStageCameraSubjects(host, undefined, undefined, models);
  // 연결이 끊긴 인물을 명단 첫 번째 인물로 대체하거나 부모 기준 좌표를 월드 좌표로 쓰지 않는다.
  const unavailable = Boolean(
    (picked && (!model || ((ids?.size || h.selectedIdsRef) && !ids?.has(picked.id))))
    || (ids?.size && !selected && !h.selectedPrimitive && !h.primitives?.some(item => ids.has(item.id)))
    || (!picked && !ids?.size && !h.selectedPrimitive && linkedId && selected?.linked?.elementId !== linkedId)
    || (selected && (selected.status !== "ready" || stageDialoguePlacementIssue(selected)
      || selected.model?.visible === false || !selected.position.every(Number.isFinite)
      || !Number.isFinite(selected.height) || selected.height <= 0)),
  );
  const basis = selected ? {
    subjectBase: [...selected.position] as const, subjectHeightMeters: selected.height,
  } : {};
  const key = JSON.stringify([
    [...(ids ?? [])].sort(), picked?.id, h.selectedPrimitive?.id, linkedId,
    selected?.key, selected?.linked?.runtimeKey, selected?.linked?.placementHash, selected?.linked?.sourceHash,
    selected?.model?.linkedSourceId, selected?.status, selected?.yaw, unavailable, basis,
  ]);
  return { key, basis, label: selected?.label, unavailable };
}

function shotScope(h: CameraHost) {
  const scene = h.sceneBaseDocument;
  return JSON.stringify([
    h.open, h.operation, h.sharedStageSessionScopeKey, h.cutWorkId, h.cutDocumentKey,
    h.cutTeamDocument, h.recoveryScope, h.cutCopy?.source.bundleId, h.cutCopy?.frameId,
    h.modalAssetSessionRef?.current?.epoch, h.frozenCut,
    scene && "activeShotId" in scene ? scene.activeShotId : undefined,
  ]);
}

function stageLocked(h: CameraHost) {
  return h.open === false || h.frozenCut || h.isCapturing || h.captureInFlightRef?.current
    || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked
    || h.dollyZoom?.isActive() || h.cameraFrameLocked || h.placementActive || h.isTransforming || !h.updateCameraLens;
}

/** 업로드한 원고와 분석 결과는 이 계정·장면·컷의 미리보기에만 둔다. */
export function StudioShotReverseCameraDropper(props: StudioShotReverseCameraDropperProps) {
  const owner = useApp(s => s.userId);
  const generation = useApp(s => s.authGeneration);
  const scope = shotScope(props.h);
  return <ShotCameraSession key={JSON.stringify([owner, generation, scope])} {...props} />;
}

interface ImageRequest {
  readonly controller: AbortController;
  readonly isCurrent: (host: CameraHost) => boolean;
}

interface ImageReview {
  readonly request: ImageRequest;
  readonly camera: ShotReverseSolvedCamera;
  readonly name: string;
  readonly thumbnail: string;
}

function ShotCameraSession({ h, busy, onApplied, compact = false }: StudioShotReverseCameraDropperProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [applied, setApplied] = useState<{ camera: ShotReverseSolvedCamera; subjectKey?: string }>(
    () => ({ camera: solveCameraFromShotPreset("eye-level-dialogue") }),
  );
  const [review, setReview] = useState<ImageReview | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pending = useRef<ImageRequest | null>(null);
  const latestHost = useRef(h);
  const selection = useContext(StudioArtworkSelectionContext);
  const selectionRef = useRef(selection);
  const canPick = selection && !selection.locked && selection.ids.length > 0 && selection.ownerId === useApp.getState().userId;
  const pickerSubject = useRef<string | null>(null);
  const subject = framingSubject(h);
  const solved = review?.camera ?? applied.camera;
  const disabled = busy || stageLocked(h) || subject.unavailable;
  const ortho = h.sceneBaseDocument?.camera?.projection === "orthographic";
  useLayoutEffect(() => () => {
    pending.current?.controller.abort();
    pending.current = null;
  }, []);

  const cancel = () => {
    pending.current?.controller.abort();
    pending.current = null;
    setAnalyzing(false);
    setReview(null);
    setErrorMsg(null);
  };

  const stale = () => {
    cancel();
    setErrorMsg(bt("촬영 대상이나 장면이 바뀌었어요. 대상을 확인하고 다시 시도해 주세요.", "The subject or scene changed. Check the subject and try again."));
  };

  useLayoutEffect(() => {
    latestHost.current = h;
    selectionRef.current = selection;
    if (pending.current && !pending.current.isCurrent(h)) stale();
  });

  const apply = (next: ShotReverseSolvedCamera) => {
    if (busy || analyzing || stageLocked(h) || !h.updateCameraLens) return;
    if ((review?.request ?? null) !== pending.current) return;
    if (subject.unavailable || (review ? !review.request.isCurrent(h) : subject.key !== framingSubject(h).key)) return stale();
    const accepted = h.updateCameraLens((prev) => ({
      ...prev,
      projection: "perspective", zoom: 1, twoPointLocked: false, lensShift: [0, 0],
      position: [...next.position], target: [...next.target], fovDegrees: next.fovDegrees, up: [...next.up],
    }));
    if (accepted === false) {
      setErrorMsg(bt("카메라를 바꿀 수 없어요. 진행 중인 작업을 마친 뒤 다시 시도해 주세요.", "Finish the current operation and try again."));
      return;
    }
    cancel();
    setApplied({ camera: next, subjectKey: subject.key });
    onApplied?.(next);
  };

  const handleFileInput = async (file: File | "selection" | undefined, expectedSubject = subject.key) => {
    if (!file || busy || stageLocked(h) || pending.current) return;
    if (expectedSubject !== subject.key || subject.key !== framingSubject(h).key) return stale();
    if (subject.unavailable) return;
    const controller = new AbortController();
    const { signal } = controller;
    const scope = shotScope(h);
    const currentSelection = file === "selection" && selection
      ? captureStudioArtworkValidity(selection, () => selectionRef.current) : undefined;
    const { userId, authGeneration } = useApp.getState();
    const scene = h.physicsRuntimeSourceRef?.current;
    const isCurrent = (host: CameraHost) => !signal.aborted && pending.current?.controller === controller && scope === shotScope(host)
      && userId === useApp.getState().userId && authGeneration === useApp.getState().authGeneration
      && currentSelection?.() !== false && scene === host.physicsRuntimeSourceRef?.current && subject.key === framingSubject(host).key;
    const request = { controller, isCurrent };
    pending.current = request;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      let source: File | string;
      if (file === "selection") {
        if (!selection || !currentSelection || !isCurrent(latestHost.current)) return stale();
        const { renderStudioArtworkProp } = await import("../cuttoon-editor/studio-artwork-prop-source");
        if (signal.aborted) return;
        if (!isCurrent(latestHost.current)) return stale();
        const result = await renderStudioArtworkProp(selection, signal, () => isCurrent(latestHost.current));
        if (signal.aborted) return;
        if (!isCurrent(latestHost.current)) return stale();
        if (!result.ok) {
          cancel();
          setErrorMsg(bt("이 영역은 읽을 수 없어요. 직접 그린 레이어나 컷 이미지를 선택해 주세요.", "Select a layer you drew or open a panel image."));
          return;
        }
        source = result.dataUrl;
      } else source = file;
      const { rgba, width, height, thumbnail } = await extractRgbaFromImageFile(source, signal);
      if (signal.aborted) return;
      if (!isCurrent(latestHost.current)) return stale();
      const analysis = await getSharedZeroCopyWorkerPool().submit({
        payload: { rgba, width, height },
        signal, priority: "high", transferables: [rgba.buffer],
        fallbackExecute: (input) => analyzeReferenceImagePixels(input.rgba, input.width, input.height),
      });
      if (signal.aborted) return;
      if (!isCurrent(latestHost.current)) return stale();
      if (![analysis.horizonRatio, analysis.occupancyRatio, analysis.perspectiveSpread,
        analysis.dutchRollDegrees, analysis.subjectOffsetX, analysis.edgeDensity].every(Number.isFinite)
        || analysis.edgeDensity <= 0) {
        cancel();
        setErrorMsg(bt("구도를 읽을 선이 부족해요. 배경과 인물이 더 선명한 컷을 선택해 주세요.", "Too few edges to estimate the framing. Choose an image with clearer outlines."));
        return;
      }
      const camera = solveCameraFromShotObservation({ ...analysis, ...subject.basis });
      setReview({ request, camera, thumbnail, name: file === "selection" ? bt("원고 선택 영역", "Selected artwork") : file.name.slice(0, 120) });
      setAnalyzing(false);
    } catch (error) {
      if (signal.aborted) return;
      if (!isCurrent(latestHost.current)) return stale();
      cancel();
      const code = error instanceof Error && "code" in error ? error.code : null;
      switch (code) {
        case "file-too-large":
          setErrorMsg(bt("이미지 용량을 16MiB 이하로 줄여 주세요.", "Reduce the image file size to 16 MiB or less."));
          break;
        case "image-dimensions":
          setErrorMsg(bt("한 변 12,000px, 총 4,194만 화소 이하의 이미지를 선택해 주세요.", "Use an image up to 12,000 px per side and 41.94 megapixels in total."));
          break;
        case "mime-mismatch":
        case "unsupported-type":
          setErrorMsg(bt("이미지 형식과 확장자를 확인해 주세요. PNG, JPEG, WebP를 지원해요.", "Check the file type and extension. Choose a PNG, JPEG, or WebP image."));
          break;
        case "empty-file":
        case "decode-failed":
          setErrorMsg(bt("이미지가 비어 있거나 손상됐어요. 다른 파일을 선택해 주세요.", "This image is empty or damaged. Choose another file."));
          break;
        default:
          setErrorMsg(bt("구도를 읽지 못했어요. 다른 컷 이미지를 선택해 주세요.", "Could not read the framing. Try a different image."));
      }
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    void handleFileInput(file);
  };

  const handleChangeFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const expected = pickerSubject.current;
    pickerSubject.current = null;
    void handleFileInput(file, expected ?? subject.key);
  };

  const Panel = compact ? "div" : "details";
  return (
    <Panel
      data-testid={compact ? "shot-reverse-compact" : "shot-reverse-dropper-disclosure"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && (review || analyzing)) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
      className={compact ? "px-3 pb-3" : "mx-3.5 my-2.5 rounded-xl border border-line bg-card/75 p-2 [word-break:keep-all]"}
    >
      {!compact && <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-bold text-fg transition-colors duration-150 hover:bg-raised/70 motion-reduce:transition-none">
        <span className="inline-flex items-center gap-1.5">
          <Compass size={13} className="text-accent" aria-hidden />
          {bt("원고에 카메라 맞추기", "Match camera to artwork")}
        </span>
        <span
          data-testid="shot-reverse-summary-badge"
          className="shrink-0 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent"
        >
          {solved.equivalentFocalMm}mm · {solved.pitchDeg >= 0 ? "+" : ""}
          {solved.pitchDeg.toFixed(0)}°
        </span>
      </summary>}

      <div className="mt-2 space-y-2.5 border-t border-line/70 pt-2.5">
        <p className="text-xs leading-5 text-fg [overflow-wrap:anywhere]">
          {subject.unavailable
            ? bt("촬영 위치를 확인할 수 없어요. 배치가 끝난 인물을 선택해 주세요.", "Select a visible subject with a known position.")
            : <>{bt("촬영 기준", "Frame around")} · <strong>{subject.label || bt("장면 중심", "Scene center")}</strong></>}
        </p>
        {review ? (
          <div data-testid="shot-reverse-preview" role="status" className="space-y-2 text-xs leading-5 text-fg">
            <p className="[overflow-wrap:anywhere]"><strong>{bt("구도 미리보기", "Framing preview")}</strong> · {review.name}</p>
            <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-md border border-line bg-panel">
              <img src={review.thumbnail} alt={bt("추정한 수평선이 표시된 원고", "Artwork with the estimated horizon")} className="max-h-40 w-40 max-w-full object-contain" />
              <div aria-hidden className="absolute inset-x-0 border-t-2 border-accent shadow-[0_1px_1px_#0008]" style={{ top: `${solved.horizonRatio * 100}%` }} />
            </div>
            <p>{bt("선은 추정한 수평선이에요. 적용하기 전까지 현재 카메라는 바뀌지 않아요.", "The line shows the estimated horizon. The camera stays unchanged until you apply.")}</p>
          </div>
        ) : <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled && !analyzing) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2.5 text-center transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
            dragOver ? "border-accent bg-accent-soft/50" : "border-line bg-panel/70",
          )}
        >
          {canPick && <button type="button" disabled={disabled || analyzing}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-2 py-1.5 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:opacity-45"
            onClick={() => void handleFileInput("selection")}>
            <ScanLine size={16} aria-hidden />
            {bt("원고에서 선택한 그림 사용", "Use selected artwork")}
          </button>}
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            tabIndex={-1}
            disabled={disabled || analyzing}
            aria-label={bt("참고 컷 이미지", "Reference image")}
            accept="image/png,image/jpeg,image/webp"
            onClick={() => { pickerSubject.current = subject.key; }}
            onChange={handleChangeFile}
            className="sr-only"
          />
          <button
            type="button"
            disabled={disabled || analyzing}
            data-testid="shot-reverse-upload-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[background-color,border-color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none"
          >
            {analyzing ? <ImagePlus size={14} className="text-accent opacity-75" aria-hidden /> : <Upload size={14} className="text-accent" aria-hidden />}
            {analyzing
              ? bt("원고 구도를 읽는 중…", "Reading the framing…")
              : bt("이미지 선택 또는 끌어놓기", "Choose or drop an image")}
          </button>
          <p role="status" className="text-xs leading-5 text-fg-2">
            {analyzing ? bt("기기에서 구도를 확인하고 있어요.", "Analyzing on this device.")
              : bt("기기에서만 원고를 읽어요. 구도를 확인한 뒤 적용할 수 있어요.", "The image stays on this device. Review the framing before applying it.")}
          </p>
        </div>}

        {ortho && <p className="text-xs leading-5 text-fg">{bt("구도를 적용하면 평행 투영에서 원근 투영으로 바뀌어요.", "Applying a shot switches from orthographic to perspective.")}</p>}
        {h.twoPointPerspectiveActive && <p className="text-xs leading-5 text-fg">{bt("적용하면 2점 투시 고정이 풀려요.", "Applying releases the two-point perspective lock.")}</p>}

        {h.cameraFrameLocked && <p className="text-xs leading-5 text-fg">{bt("구도를 바꾸려면 카메라 잠금을 풀어 주세요.", "Unlock the camera to change the framing.")}</p>}
        {!compact && !review && !analyzing && <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("연출 구도 프리셋", "Directing shot presets")}>
          {SHOT_REVERSE_PRESETS.map((preset) => {
            const active = applied.subjectKey === subject.key && solved.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`shot-reverse-preset-${preset.id}`}
                title={preset.hintKo}
                onClick={() => apply(solveCameraFromShotObservation(
                  { ...preset.observation, ...subject.basis },
                  { presetId: preset.id, labelKo: preset.labelKo },
                ))}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-semibold">{bt(preset.labelKo, preset.labelEn)}</span>
                <span className="text-xs tabular-nums text-fg-3">{preset.badgeKo}</span>
              </button>
            );
          })}
        </div>}

        {!analyzing && (!compact || review) && <div
          data-testid="shot-reverse-telemetry"
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] gap-1.5 rounded-lg border border-line/80 bg-panel p-2 text-xs tabular-nums [overflow-wrap:anywhere]"
        >
          <div>
            <p className="text-fg-3">{bt("수평선", "Horizon")}</p>
            <p className="font-bold text-fg">{Math.round(solved.horizonRatio * 100)}%</p>
          </div>
          <div>
            <p className="text-fg-3">{bt("기울기", "Pitch")}</p>
            <p className="font-bold text-fg">
              {solved.pitchDeg >= 0 ? "+" : ""}
              {solved.pitchDeg.toFixed(1)}°
            </p>
          </div>
          <div>
            <p className="text-fg-3">{bt("인물 점유", "Occupancy")}</p>
            <p className="font-bold text-fg">{Math.round(solved.occupancyRatio * 100)}%</p>
          </div>
          <div>
            <p className="text-fg-3">{bt("화각", "Field of view")}</p>
            <p className="font-bold text-fg">{solved.fovDegrees}°</p>
          </div>
          <div>
            <p className="text-fg-3">{bt("높이 · 거리", "Height · Dist")}</p>
            <p className="font-bold text-fg">
              {solved.cameraHeightMeters.toFixed(1)}m · {solved.distanceMeters.toFixed(1)}m
            </p>
          </div>
          <div>
            <p className="text-fg-3">{bt("단축 강도", "Foreshorten")}</p>
            <p className="font-bold text-fg">×{solved.foreshorteningStrength.toFixed(2)}</p>
          </div>
        </div>}

        {errorMsg ? (
          <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-xs text-bad">
            {errorMsg}
          </p>
        ) : null}

        {(analyzing || review) && <div className="flex flex-wrap gap-2">
          {review && <button
            type="button" disabled={disabled} data-testid="shot-reverse-apply-btn"
            onClick={() => apply(review.camera)}
            className="inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:opacity-45"
          >
            <Camera size={14} aria-hidden />
            {bt("이 컷에 적용", "Apply to this shot")}
          </button>}
          <button type="button" data-testid="shot-reverse-cancel-btn" onClick={cancel}
            className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs font-bold text-fg hover:bg-raised">
            {bt("취소", "Cancel")}
          </button>
        </div>}
      </div>
    </Panel>
  );
}
