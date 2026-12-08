"use no memo";

import { Camera, ImagePlus, Sparkles, Upload } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";

import { getSharedZeroCopyWorkerPool } from "@/shared/runtime/zero-copy-worker-pool";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  SHOT_REVERSE_PRESETS,
  analyzeReferenceImagePixels,
  solveCameraFromShotObservation,
  solveCameraFromShotPreset,
  type ShotReverseSolvedCamera,
} from "./studio-shot-reverse-camera";

import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export interface StudioShotReverseCameraDropperProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly onApplied?: (solved: ShotReverseSolvedCamera) => void;
}

const ANALYSIS_DIM = 96;

async function extractRgbaFromImageFile(file: File): Promise<{
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}> {
  if (typeof document === "undefined") {
    throw new Error("브라우저 캔버스 환경이 아니어서 이미지를 읽을 수 없어요.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("참고 이미지를 불러오지 못했어요."));
      image.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    const aspect = img.naturalWidth > 0 && img.naturalHeight > 0
      ? img.naturalWidth / img.naturalHeight
      : 1;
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
    return { rgba: data.data, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * 만화 컷 역공학 카메라 스포이드 (`Shot-Reverse Camera Dropper`).
 * 참고 컷 이미지나 5종 연출 프리셋에서 수평선·앙각/부감·피사체 점유율을 역산해
 * ToonStudio 3D 무대 카메라에 즉시 반영한다.
 */
export function StudioShotReverseCameraDropper({
  h,
  busy,
  onApplied,
}: StudioShotReverseCameraDropperProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [solved, setSolved] = useState<ShotReverseSolvedCamera>(() =>
    solveCameraFromShotPreset("eye-level-dialogue"),
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const applySolvedToStage = (nextSolved: ShotReverseSolvedCamera) => {
    h.updateCameraLens?.((prev) => ({
      ...prev,
      position: [...nextSolved.position],
      target: [...nextSolved.target],
      fovDegrees: nextSolved.fovDegrees,
      up: [...nextSolved.up],
    }));
    onApplied?.(nextSolved);
  };

  const handleSelectPreset = (presetId: string) => {
    const next = solveCameraFromShotPreset(presetId);
    setSolved(next);
    setSourceName(null);
    setErrorMsg(null);
    applySolvedToStage(next);
  };

  const analyzeImageBuffer = async (
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    label: string,
  ) => {
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const pool = getSharedZeroCopyWorkerPool();
      const copy = new Uint8ClampedArray(rgba);
      const analysis = await pool.submit({
        payload: { rgba: copy, width, height },
        priority: "high",
        transferables: [copy.buffer],
        fallbackExecute: (input) =>
          analyzeReferenceImagePixels(input.rgba, input.width, input.height),
      });
      const next = solveCameraFromShotObservation(analysis, {
        presetId: null,
        labelKo: `컷 역산 · ${label}`,
      });
      setSolved(next);
      setSourceName(label);
      applySolvedToStage(next);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "참고 컷을 분석하지 못했어요.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileInput = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(?:png|jpeg|webp)$/u.test(file.type)) {
      setErrorMsg(bt("PNG, JPEG, WebP 이미지 파일만 스포이드로 분석할 수 있어요.", "Only PNG, JPEG, or WebP images are supported."));
      return;
    }
    try {
      const extracted = await extractRgbaFromImageFile(file);
      await analyzeImageBuffer(extracted.rgba, extracted.width, extracted.height, file.name);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "이미지를 읽지 못했어요.");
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
    void handleFileInput(file);
  };

  return (
    <details
      data-testid="shot-reverse-dropper-disclosure"
      className="mx-3.5 my-2.5 rounded-xl border border-line bg-card/75 p-2 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-bold text-fg transition-colors duration-150 hover:bg-raised/70 motion-reduce:transition-none">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles size={13} className="text-accent" aria-hidden />
          {bt("만화 컷 역공학 카메라 스포이드", "Shot-Reverse Camera Dropper")}
        </span>
        <span
          data-testid="shot-reverse-summary-badge"
          className="shrink-0 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent"
        >
          {solved.equivalentFocalMm}mm · {solved.pitchDeg >= 0 ? "+" : ""}
          {solved.pitchDeg.toFixed(0)}°
        </span>
      </summary>

      <div className="mt-2 space-y-2.5 border-t border-line/70 pt-2.5">
        {/* 1. 참고 컷 이미지 드롭·업로드 영역 */}
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2.5 text-center transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
            dragOver ? "border-accent bg-accent-soft/50" : "border-line bg-panel/70",
          )}
        >
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleChangeFile}
            className="sr-only"
          />
          <button
            type="button"
            disabled={busy || analyzing}
            data-testid="shot-reverse-upload-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[background-color,border-color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none"
          >
            {analyzing ? <ImagePlus size={14} className="animate-pulse text-accent" aria-hidden /> : <Upload size={14} className="text-accent" aria-hidden />}
            {analyzing
              ? bt("참고 컷 구도 역산 중…", "Analyzing shot geometry…")
              : bt("참고 컷 이미지 올리기 / 드롭", "Upload or drop reference cut")}
          </button>
          <p className="text-xs leading-snug text-fg-3">
            {sourceName
              ? bt(`분석 원본: ${sourceName}`, `Analyzed: ${sourceName}`)
              : bt("수평선·앙각·인물 점유율을 자동 측정해 3D 카메라를 맞춰요.", "Extracts horizon, pitch, and framing occupancy into 3D camera.")}
          </p>
        </div>

        {/* 2. 원클릭 연출 프리셋 5종 */}
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={bt("연출 구도 프리셋", "Directing shot presets")}>
          {SHOT_REVERSE_PRESETS.map((preset) => {
            const active = solved.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy || analyzing}
                aria-pressed={active}
                data-testid={`shot-reverse-preset-${preset.id}`}
                title={preset.hintKo}
                onClick={() => handleSelectPreset(preset.id)}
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
        </div>

        {/* 3. 실시간 역산 지표 & 수평선 미니 다이어그램 */}
        <div
          data-testid="shot-reverse-telemetry"
          className="grid grid-cols-3 gap-1.5 rounded-lg border border-line/80 bg-panel p-2 text-xs tabular-nums"
        >
          <div>
            <p className="text-fg-3">{bt("수평선", "Horizon")}</p>
            <p className="font-bold text-fg">{Math.round(solved.horizonRatio * 100)}%</p>
          </div>
          <div>
            <p className="text-fg-3">{bt("피치 각도", "Pitch")}</p>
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
            <p className="text-fg-3">{bt("환산 초점", "Focal")}</p>
            <p className="font-bold text-fg">{solved.equivalentFocalMm}mm</p>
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
        </div>

        {errorMsg ? (
          <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-xs text-bad">
            {errorMsg}
          </p>
        ) : null}

        {/* 4. 3D 무대 카메라 즉시 적용 */}
        <button
          type="button"
          disabled={busy || analyzing}
          data-testid="shot-reverse-apply-btn"
          onClick={() => applySolvedToStage(solved)}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-2 enabled:active:scale-[0.98] disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none"
        >
          <Camera size={14} aria-hidden />
          {bt("역산 구도를 3D 무대 카메라에 적용", "Apply Solved Shot to 3D Camera")}
        </button>
      </div>
    </details>
  );
}
