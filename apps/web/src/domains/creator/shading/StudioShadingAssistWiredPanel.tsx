/**
 * Studio Shading Assist Wired Panel — `studio-shading-assist.ts` 3D 구면 볼륨·림라이트 엔진 라이브 배선 패널.
 *
 * 기존 무props `<Panel />` 마운트를 대체하여, 선택된 이미지 레이어의 실제 픽셀에
 * `buildStudioShadingAssistDraft`를 실행하고 비파괴 음영 레이어 생성(또는 현재 레이어 합성)으로 커밋한다.
 * 상단에 `StudioShadingLightBallOverlay` 구면 광원 볼 기즈모를 통합하며, 캔버스 위 플로팅
 * 광원 볼 띄우기도 지원한다.
 *
 * REA 9회차: 결과는 그림자(곱하기·클리핑)와 빛(스크린) 레이어 두 장 또는 원본 백업과 함께 바로 합성하는 커밋 한 번
 * (onCommitShading → studio-shading-layer-commit-plan). 프리셋·출력 결정은 studio-shading-assist-presets로 옮겼다.
 */
import { Compass, Eye, Layers, Sparkles, WandSparkles } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  encodeStudioAutoColorHintImageToPngDataUrl,
  loadStudioAutoColorHintImageFromSrc,
} from "../studio-auto-color-hints-image-source";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  buildStudioShadingAssistDraft,
  DEFAULT_SHADING_ASSIST_OPTIONS,
  normalizeShadingAssistOptions,
  SHADING_ASSIST_COVERAGE_RANGE,
  SHADING_ASSIST_SOFTNESS_RANGE,
  SHADING_ASSIST_STRENGTH_RANGE,
  type ShadingAssistModel,
  type ShadingAssistOptions,
} from "../studio-shading-assist";

import {
  computedShadingParamsToOptionPatch,
  resolveShadingLayerOutput,
  SHADING_BLEND_MODE_OPTIONS,
  SHADING_MOOD_PRESETS,
  SHADING_TONE_STEP_OPTIONS,
} from "./studio-shading-assist-presets";
import {
  composeStudioShadingBake,
  type StudioShadingCommitOutcome,
  type StudioShadingCommitRequest,
} from "./studio-shading-layer-commit-plan";
import {
  clampElevationDeg,
  normalizeAzimuthDeg,
  shadingElevationToCoverage,
  StudioShadingLightBallOverlay,
  type ShadingLightBallState,
} from "./StudioShadingLightBallOverlay";

import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyQuickShadingAssistPanel = lazyRetry(
  () => import("./StudioShadingAssistPanel").then((mod) => ({ default: mod.StudioShadingAssistPanel })),
  "StudioShadingAssistPanel",
);

/** `StudioElementLayerMetadata`(`name` 등)를 포함한 정본 이미지 요소 타입. */
export type StudioShadingImageEl = Extract<El, { type: "image" }>;

export interface StudioShadingAssistWiredPanelProps {
  readonly selected: StudioShadingImageEl;
  readonly readableImageSrc?: string | null;
  /** 레이어 두 장 넣기·바로 합성(원본 백업 포함) 모두 이 경로로 커밋 한 번에 반영한다. */
  readonly onCommitShading: (request: StudioShadingCommitRequest) => StudioShadingCommitOutcome;
  readonly destructiveEditDisabledReason?: string | null;
  readonly decodeSource?: (src: string) => Promise<StudioImageDataLike>;
  readonly encodePng?: (image: StudioImageDataLike) => string;
  readonly className?: string;
}

const TRANSITION_CLASS =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none";

const CHIP_BUTTON_CLASS = cn(
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45",
  TRANSITION_CLASS,
  STUDIO_FOCUS_RING,
);

/** 썸네일 표본 긴 변(가장 가까운 픽셀). */
const PREVIEW_SAMPLE_SIDE = 144;

function sampleWithin(image: StudioImageDataLike, maxSide: number): StudioImageDataLike {
  if (image.width <= maxSide && image.height <= maxSide) return image;
  const scale = maxSide / Math.max(image.width, image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(image.height - 1, Math.floor((y / height) * image.height));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(image.width - 1, Math.floor((x / width) * image.width));
      data.set(image.data.subarray((sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

export function StudioShadingAssistWiredPanel({
  selected,
  readableImageSrc,
  onCommitShading,
  destructiveEditDisabledReason,
  decodeSource = loadStudioAutoColorHintImageFromSrc,
  encodePng = encodeStudioAutoColorHintImageToPngDataUrl,
  className,
}: StudioShadingAssistWiredPanelProps): ReactElement {
  const t = useT();
  const effectiveSrc = readableImageSrc ?? selected.src;

  const [options, setOptions] = useState<ShadingAssistOptions>(() =>
    normalizeShadingAssistOptions({
      ...DEFAULT_SHADING_ASSIST_OPTIONS,
      blendMode: "multiply",
      shadingModel: "spherical-volume",
      rimLightStrength: 35,
      rimLightWidthPx: 3,
      rimLightColor: SHADING_MOOD_PRESETS[0].rimLightColor,
    }),
  );
  const [elevationDeg, setElevationDeg] = useState<number>(45);
  const [linkElevationCoverage, setLinkElevationCoverage] = useState<boolean>(true);
  const [moodId, setMoodId] = useState<string>(SHADING_MOOD_PRESETS[0].id);
  const [quickCompassOpen, setQuickCompassOpen] = useState<boolean>(false);
  const [canvasBallOpen, setCanvasBallOpen] = useState<boolean>(false);
  const [canvasBallAnchor, setCanvasBallAnchor] = useState<{ readonly x: number; readonly y: number }>({
    x: 0.5,
    y: 0.42,
  });
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lightLayerOn, setLightLayerOn] = useState<boolean>(true);
  const [previewSample, setPreviewSample] = useState<StudioImageDataLike | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const commitRef = useRef(onCommitShading);
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    commitRef.current = onCommitShading;
  });
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 저해상도 썸네일 표본을 한 번 디코드해 광원 볼을 움직이는 동안 명암을 바로 보여 준다.
  useEffect(() => {
    if (!effectiveSrc || typeof document === "undefined") {
      setPreviewSample(null);
      return;
    }
    let cancelled = false;
    void decodeSource(effectiveSrc)
      .then((image) => {
        if (!cancelled) setPreviewSample(sampleWithin(image, PREVIEW_SAMPLE_SIDE));
      })
      .catch(() => {
        if (!cancelled) setPreviewSample(null);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveSrc, decodeSource]);

  const draftOptions = useMemo(() => ({ ...options, lightLayer: true }), [options]);
  const livePreviewDraft = useMemo(() => {
    if (!previewSample) return null;
    return buildStudioShadingAssistDraft(previewSample, draftOptions);
  }, [previewSample, draftOptions]);

  // 썸네일은 레이어와 같은 식(그림자 → 빛 스크린)으로 합성해 그린다.
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewSample || livePreviewDraft?.status !== "created") return;
    const pixels = composeStudioShadingBake(previewSample, livePreviewDraft.mask, lightLayerOn ? (livePreviewDraft.light ?? null) : null, livePreviewDraft.options.blendMode ?? "normal");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    const imageData = context.createImageData(pixels.width, pixels.height);
    imageData.data.set(pixels.data);
    context.putImageData(imageData, 0, 0);
  }, [previewSample, livePreviewDraft, lightLayerOn]);

  const lightBallValue: ShadingLightBallState = {
    azimuthDeg: options.azimuthDeg,
    elevationDeg,
    shadingModel: options.shadingModel ?? "spherical-volume",
    rimLightStrength: options.rimLightStrength ?? 0,
    anchorX: canvasBallAnchor.x,
    anchorY: canvasBallAnchor.y,
  };

  const handleLightBallChange = (patch: Partial<ShadingLightBallState>): void => {
    if (patch.anchorX !== undefined || patch.anchorY !== undefined) {
      setCanvasBallAnchor((prev) => ({
        x: patch.anchorX ?? prev.x,
        y: patch.anchorY ?? prev.y,
      }));
    }
    const nextOptionPatch: Partial<ShadingAssistOptions> = {};
    if (patch.azimuthDeg !== undefined) {
      (nextOptionPatch as { azimuthDeg?: number }).azimuthDeg = normalizeAzimuthDeg(patch.azimuthDeg);
    }
    if (patch.elevationDeg !== undefined) {
      const clampedEl = clampElevationDeg(patch.elevationDeg);
      setElevationDeg(clampedEl);
      if (linkElevationCoverage) {
        (nextOptionPatch as { coverage?: number }).coverage = shadingElevationToCoverage(clampedEl);
      }
    }
    if (patch.shadingModel !== undefined) {
      (nextOptionPatch as { shadingModel?: ShadingAssistModel }).shadingModel = patch.shadingModel;
    }
    if (patch.rimLightStrength !== undefined) {
      (nextOptionPatch as { rimLightStrength?: number }).rimLightStrength = patch.rimLightStrength;
    }
    if (Object.keys(nextOptionPatch).length > 0) {
      setOptions((prev) => normalizeShadingAssistOptions({ ...prev, ...nextOptionPatch }));
    }
  };

  const patchOptions = (patch: Partial<ShadingAssistOptions>): void => {
    setOptions((prev) => normalizeShadingAssistOptions({ ...prev, ...patch }));
  };

  const commitMessage = (outcome: StudioShadingCommitOutcome, hasLight: boolean): string => {
    if (outcome.ok) {
      if (outcome.kind === "bake") return t("studio.shadingDepth.status.baked", "합성했어요. 원본은 숨긴 레이어로 남겼어요.");
      return hasLight
        ? t("studio.shadingDepth.status.created", "그림자·빛 레이어를 만들었어요. 되돌리기 한 번으로 지워져요.")
        : t("studio.shadingDepth.status.createdShadowOnly", "그림자 레이어를 만들었어요. 되돌리기 한 번으로 지워져요.");
    }
    switch (outcome.reason) {
      case "changed": return t("studio.shadingDepth.status.changed", "형태를 읽은 뒤 그림이 바뀌었어요. 다시 읽어 주세요.");
      case "refused": return t("studio.shadingDepth.status.refused", "지금은 문서를 고칠 수 없어요(저장 중이거나 잠겨 있어요). 잠시 뒤 다시 눌러 주세요.");
      case "masterEdit": return t("studio.shadingDepth.error.masterEdit", "마스터 편집 중에는 명암을 넣을 수 없어요. 마스터 편집을 끝낸 뒤 다시 눌러 주세요.");
      case "clipped": return t("studio.shadingDepth.error.clipped", "아래로 클리핑된 그림은 원본을 함께 남길 수 없어요. 클리핑을 풀거나 '명암 레이어 만들기'를 눌러 주세요.");
      case "locked": return t("studio.shadingDepth.error.locked", "잠긴 레이어에는 바로 합성할 수 없어요. 잠금을 풀거나 '명암 레이어 만들기'를 눌러 주세요.");
      default: return t("studio.shadingDepth.error.missing", "그림 레이어를 찾지 못했어요. 그림 레이어를 다시 선택해 주세요.");
    }
  };

  const runShadingCommit = async (
    kind: "layers" | "bake",
    overrideOptions: ShadingAssistOptions = draftOptions,
  ): Promise<void> => {
    if (!effectiveSrc) {
      setStatusMessage(t("studio.shadingDepth.error.unreadable", "그림 픽셀을 읽지 못했어요. 그림 파일을 다시 올려 주세요."));
      return;
    }
    // 그림을 바꾼 뒤 늦게 끝난 결과가 덮어쓰지 않게 시작할 때의 src를 함께 보낸다.
    const expectedSrc = selected.src;
    setBusy(true);
    setStatusMessage(null);
    try {
      const source = await decodeSource(effectiveSrc);
      const draft = buildStudioShadingAssistDraft(source, { ...overrideOptions, lightLayer: true });
      if (draft.status === "refused") {
        setStatusMessage(draft.reason === "no-opaque-pixels" ? t("studio.shadingDepth.error.noOpaque", "칠한 곳이 없어 명암을 넣을 수 없어요. 그림이 있는 레이어를 선택해 주세요.") : draft.detail);
        return;
      }
      let request: StudioShadingCommitRequest;
      let hasLight = false;
      if (kind === "layers") {
        const name = selected.name?.trim() ?? "";
        const resolved = resolveShadingLayerOutput(draft, source, {
          shadow: t("studio.shadingDepth.layer.shadow", { name }, "{name} 자동 명암 · 그림자").trim(),
          light: t("studio.shadingDepth.layer.light", { name }, "{name} 자동 명암 · 빛").trim(),
        }, lightLayerOn);
        hasLight = resolved.light !== null;
        request = {
          kind: "layers",
          targetId: selected.id,
          expectedSrc,
          shadow: { dataUrl: encodePng(resolved.shadow.imageData), blendMode: resolved.shadow.blendMode, name: resolved.shadow.name },
          light: resolved.light ? { dataUrl: encodePng(resolved.light.imageData), name: resolved.light.name } : null,
        };
      } else {
        const baked = composeStudioShadingBake(source, draft.mask, lightLayerOn ? (draft.light ?? null) : null, draft.options.blendMode ?? "normal");
        request = {
          kind: "bake",
          targetId: selected.id,
          expectedSrc,
          bakedSrc: encodePng(baked),
          backupName: t("studio.shadingDepth.layer.backup", "자동 명암 전 원본"),
        };
      }
      // 패널이 닫혔으면(다른 페이지·레이어로 옮김) 넣지 않는다.
      if (!mountedRef.current) return;
      setStatusMessage(commitMessage(commitRef.current(request), hasLight));
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "음영 초안을 계산하는 중 문제가 생겼어요.",
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const portalHost =
    canvasBallOpen && typeof document !== "undefined"
      ? (document.querySelector("[data-studio-canvas-stage]") ?? document.body)
      : null;

  const activeBlendMode = options.blendMode ?? "multiply";
  const rimWidthPx = options.rimLightWidthPx ?? 3;
  const rimStrength = Math.round(options.rimLightStrength ?? 0);
  const commitBlocked = busy || !effectiveSrc;

  return (
    <section
      aria-label="자동 명암 보조"
      data-testid="studio-shading-assist-wired-panel"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-line bg-panel/90 p-3 text-xs text-fg [word-break:keep-all]",
        className,
      )}
    >
      {/* 상단: 간편 9방향 광원 프리셋 + 캔버스 광원 볼 토글 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.72rem] leading-relaxed text-fg-3">
          3D 구면 볼륨과 림라이트로 그림자·빛 레이어를 만들어요.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            aria-pressed={quickCompassOpen}
            data-studio-shading-quick-compass-toggle="true"
            onClick={() => setQuickCompassOpen((prev) => !prev)}
            className={cn(
              CHIP_BUTTON_CLASS,
              "shrink-0 px-2.5",
              quickCompassOpen
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Compass size={14} aria-hidden />
            <span>간편 9방향</span>
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={canvasBallOpen}
            onClick={() => setCanvasBallOpen((prev) => !prev)}
            className={cn(
              CHIP_BUTTON_CLASS,
              "shrink-0 px-2.5",
              canvasBallOpen
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Eye size={14} aria-hidden />
            <span>{canvasBallOpen ? "광원 볼 숨기기" : "캔버스 광원 볼"}</span>
          </button>
        </div>
      </div>

      {quickCompassOpen ? (
        <Suspense
          fallback={
            <div aria-busy="true" className="h-24 rounded-xl bg-raised/60 motion-safe:animate-pulse" />
          }
        >
          <LazyQuickShadingAssistPanel
            onApplyShading={(params) => {
              patchOptions(computedShadingParamsToOptionPatch(params, options));
              setStatusMessage("간편 9방향 광원 설정을 반영했어요.");
            }}
            onGenerateShadingLayer={(params) => {
              const nextOptions = normalizeShadingAssistOptions({
                ...draftOptions,
                ...computedShadingParamsToOptionPatch(params, options),
              });
              setOptions(nextOptions);
              void runShadingCommit("layers", nextOptions);
            }}
          />
        </Suspense>
      ) : null}

      {/* 내장 구면 광원 볼 기즈모 */}
      <StudioShadingLightBallOverlay
        value={lightBallValue}
        onChange={handleLightBallChange}
        variant="embedded"
        disabled={busy}
      />

      {/* 실시간 미리보기 썸네일 (디코드 성공 시) */}
      {livePreviewDraft?.status === "created" ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-line/75 bg-card/70 p-2">
          <canvas
            ref={previewCanvasRef}
            aria-label="자동 음영 실시간 미리보기"
            className="size-16 shrink-0 rounded-lg bg-panel object-contain outline-1 -outline-offset-1 outline-line"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-[0.7rem] text-fg-2">
            <span className="font-semibold text-fg">실시간 음영 미리보기</span>
            <span className="tabular-nums text-fg-3">
              음영 비율 {Math.round(livePreviewDraft.coverageRatio * 100)}%
            </span>
            {lightLayerOn && (livePreviewDraft.rimLightPixelCount ?? 0) > 0 ? (
              <span className="tabular-nums text-accent">
                빛 {(livePreviewDraft.rimLightPixelCount ?? 0).toLocaleString()}px
              </span>
            ) : (
              <span className="text-fg-3">빛 레이어 없음</span>
            )}
          </div>
        </div>
      ) : null}

      {/* 광원 분위기 4종 (OKLCH 스와치) */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.72rem] font-semibold text-fg-2">그림자 분위기</span>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="그림자 분위기 프리셋">
          {SHADING_MOOD_PRESETS.map((preset) => {
            const active = moodId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                aria-pressed={active}
                onClick={() => {
                  setMoodId(preset.id);
                  patchOptions({
                    shadowColor: preset.shadowColor,
                    rimLightColor: preset.rimLightColor,
                  });
                }}
                className={cn(
                  CHIP_BUTTON_CLASS,
                  "justify-start px-2.5",
                  active
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rounded-full border border-line [forced-color-adjust:none]"
                  style={{ backgroundColor: preset.swatchOklch }}
                />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 합성 방식 & 음영 단차 */}
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="음영 합성 방식">
        {SHADING_BLEND_MODE_OPTIONS.map((blend) => (
          <button
            key={blend.id}
            type="button"
            disabled={busy}
            aria-pressed={activeBlendMode === blend.id}
            onClick={() => patchOptions({ blendMode: blend.id })}
            className={cn(
              CHIP_BUTTON_CLASS,
              activeBlendMode === blend.id
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {blend.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="음영 단차">
        {SHADING_TONE_STEP_OPTIONS.map((step) => (
          <button
            key={step.label}
            type="button"
            disabled={busy}
            aria-pressed={options.toneSteps === step.value}
            onClick={() => patchOptions({ toneSteps: step.value })}
            className={cn(
              CHIP_BUTTON_CLASS,
              options.toneSteps === step.value
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {step.label}
          </button>
        ))}
      </div>

      {/* 핵심 슬라이더 3종 */}
      <div className="flex flex-col gap-2 rounded-xl border border-line/70 bg-card/60 p-2.5">
        <label className="flex flex-col gap-0.5 text-[0.72rem] text-fg-2">
          <span className="flex justify-between tabular-nums">
            <span>음영 강도</span>
            <span className="font-semibold text-fg">{Math.round(options.strength)}%</span>
          </span>
          <input
            type="range"
            aria-label="음영 강도"
            min={SHADING_ASSIST_STRENGTH_RANGE.min}
            max={SHADING_ASSIST_STRENGTH_RANGE.max}
            step={SHADING_ASSIST_STRENGTH_RANGE.step}
            disabled={busy}
            value={Math.round(options.strength)}
            onChange={(event) => patchOptions({ strength: Number(event.target.value) })}
            className="min-h-11 w-full cursor-pointer accent-accent"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[0.72rem] text-fg-2">
          <span className="flex justify-between tabular-nums">
            <span>음영 경계</span>
            <span className="font-semibold text-fg">{Math.round(options.coverage)}%</span>
          </span>
          <input
            type="range"
            aria-label="음영 경계"
            min={SHADING_ASSIST_COVERAGE_RANGE.min}
            max={SHADING_ASSIST_COVERAGE_RANGE.max}
            step={SHADING_ASSIST_COVERAGE_RANGE.step}
            disabled={busy}
            value={Math.round(options.coverage)}
            onChange={(event) => patchOptions({ coverage: Number(event.target.value) })}
            className="min-h-11 w-full cursor-pointer accent-accent"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[0.72rem] text-fg-2">
          <span className="flex justify-between tabular-nums">
            <span>경계 부드러움</span>
            <span className="font-semibold text-fg">{Math.round(options.softness)}%</span>
          </span>
          <input
            type="range"
            aria-label="경계 부드러움"
            min={SHADING_ASSIST_SOFTNESS_RANGE.min}
            max={SHADING_ASSIST_SOFTNESS_RANGE.max}
            step={SHADING_ASSIST_SOFTNESS_RANGE.step}
            disabled={busy}
            value={Math.round(options.softness)}
            onChange={(event) => patchOptions({ softness: Number(event.target.value) })}
            className="min-h-11 w-full cursor-pointer accent-accent"
          />
        </label>
      </div>

      {/* 점진적 공개: 빛 레이어·림라이트 두께 및 고도 연동 세부 설정 */}
      <details className="rounded-xl border border-line/70 bg-card/55 p-2">
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-fg hover:bg-raised/60",
            TRANSITION_CLASS,
            STUDIO_FOCUS_RING,
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles size={14} className="text-accent" aria-hidden />
            <span>빛 레이어 · 림라이트 · 고도 세부 설정</span>
          </span>
          <span className="tabular-nums text-[0.7rem] text-fg-3">
            {lightLayerOn ? (rimStrength > 0 ? `${rimWidthPx}px` : "빛") : "끔"}
          </span>
        </summary>
        <div className="mt-2 flex flex-col gap-2 px-1">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.72rem] text-fg-2">
            <input
              type="checkbox"
              checked={lightLayerOn}
              disabled={busy}
              onChange={(event) => setLightLayerOn(event.target.checked)}
              className="size-4 accent-accent"
            />
            <span>{t("studio.shadingDepth.light.toggle", "빛 레이어도 만들기")}</span>
          </label>
          <label className="flex flex-col gap-0.5 text-[0.72rem] text-fg-2">
            <span className="flex justify-between tabular-nums">
              <span>림라이트 두께</span>
              <span className="font-semibold text-fg">{rimWidthPx}px</span>
            </span>
            <input
              type="range"
              aria-label="림라이트 두께"
              min={1}
              max={24}
              step={1}
              disabled={busy}
              value={rimWidthPx}
              onChange={(event) => patchOptions({ rimLightWidthPx: Number(event.target.value) })}
              className="min-h-11 w-full cursor-pointer accent-accent"
            />
          </label>
          <p className="text-[0.68rem] leading-relaxed text-fg-3">
            {t("studio.shadingDepth.light.colorNote", "빛 색은 분위기 프리셋을 따라요.")}{" "}
            {t("studio.shadingDepth.light.maskNote", "빛 레이어는 만든 순간의 그림 모양으로 잘려 있어요. 그림을 크게 고치면 다시 만들어 주세요.")}
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[0.72rem] text-fg-2">
            <input
              type="checkbox"
              checked={linkElevationCoverage}
              disabled={busy}
              onChange={(event) => setLinkElevationCoverage(event.target.checked)}
              className="size-4 accent-accent"
            />
            <span>광원 고도각에 맞춰 음영 경계 자동 조절</span>
          </label>
        </div>
      </details>

      {/* 실행 버튼 */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          disabled={commitBlocked}
          onClick={() => void runShadingCommit("layers")}
          className={cn(
            CHIP_BUTTON_CLASS,
            "w-full border-accent bg-accent text-on-accent hover:bg-accent-2",
          )}
        >
          <Layers size={14} aria-hidden />
          <span>{busy ? "음영 계산 중..." : t("studio.shadingDepth.commit.layers", "명암 레이어 만들기")}</span>
        </button>

        {!destructiveEditDisabledReason ? (
          <button
            type="button"
            disabled={commitBlocked}
            onClick={() => void runShadingCommit("bake")}
            className={cn(
              CHIP_BUTTON_CLASS,
              "w-full border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <WandSparkles size={14} aria-hidden />
            <span>{t("studio.shadingDepth.commit.bake", "현재 레이어에 바로 합성(원본은 숨긴 레이어로 남겨요)")}</span>
          </button>
        ) : null}
      </div>

      {statusMessage ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-2 text-[0.72rem] leading-relaxed text-fg"
        >
          {statusMessage}
        </p>
      ) : null}

      {/* 캔버스 플로팅 광원 볼 오버레이 포털 */}
      {portalHost
        ? createPortal(
            <StudioShadingLightBallOverlay
              value={lightBallValue}
              onChange={handleLightBallChange}
              variant="canvas-overlay"
              onClose={() => setCanvasBallOpen(false)}
              disabled={busy}
            />,
            portalHost,
          )
        : null}
    </section>
  );
}
