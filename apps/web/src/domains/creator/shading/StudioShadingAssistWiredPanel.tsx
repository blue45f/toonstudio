/**
 * Studio Shading Assist Wired Panel — `studio-shading-assist.ts` 3D 구면 볼륨·림라이트 엔진 라이브 배선 패널.
 *
 * 기존 무props `<Panel />` 마운트를 대체하여, 선택된 이미지 레이어의 실제 픽셀에
 * `buildStudioShadingAssistDraft`를 실행하고 비파괴 음영 레이어 생성(또는 현재 레이어 합성)으로 커밋한다.
 * 상단에 `StudioShadingLightBallOverlay` 구면 광원 볼 기즈모를 통합하며, 캔버스 위 플로팅
 * 광원 볼 띄우기도 지원한다.
 *
 * REA 9회차: 맨 위 "형태 읽기 [평면][실루엣][AI 입체]"(AI 입체는 기기 안 깊이 추정, useStudioShadingDepth), 패널 폭
 * 미리보기, 결과는 그림자(곱하기·클리핑)와 빛(스크린) 레이어 두 장 또는 원본 백업과 함께 바로 합성하는 커밋 한 번
 * (onCommitShading → studio-shading-layer-commit-plan). 프리셋·출력 결정은 studio-shading-assist-presets로 옮겼다.
 * REA 10회차: "선화 참조"(useStudioShadingLineArt)의 선 벽을 실루엣 엔진과 AI 입체 형태 필드에 넘겨 부위를 나눠 둥글게 읽는다.
 */
import { Compass, Eye, Layers, SlidersHorizontal, Palette } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { STUDIO_DEPTH_ANYTHING_MODEL_ID, STUDIO_DEPTH_WORK_MAX_SIDE } from "../onnx-depth/studio-onnx-depth-anything";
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
  SHADING_ASSIST_MAX_PIXELS,
  SHADING_ASSIST_STRENGTH_RANGE,
  type ShadingAssistModel,
  type ShadingAssistOptions,
} from "../studio-shading-assist";

import {
  getStudioShadingAssistRequestSnapshot,
  subscribeStudioShadingAssistRequest,
  takeStudioShadingAssistRequest,
} from "./studio-shading-assist-open-request";
import {
  computedShadingParamsToOptionPatch,
  resolveShadingLayerOutput,
  SHADING_BLEND_MODE_OPTIONS,
  SHADING_MOOD_PRESETS,
  SHADING_TONE_STEP_OPTIONS,
  studioShadingLayerLocalAzimuth,
  type StudioShadingLayerOrientation,
} from "./studio-shading-assist-presets";
import { STUDIO_SHADING_SHAPE_DEFAULTS, type StudioShadingShape } from "./studio-shading-depth-geometry";
import {
  composeStudioShadingBake,
  type StudioShadingCommitOutcome,
  type StudioShadingCommitRequest,
} from "./studio-shading-layer-commit-plan";
import { fitStudioShadingRaster } from "./studio-shading-raster";
import { StudioShadingDepthControls, type StudioShadingGeometryMode } from "./StudioShadingDepthControls";
import { StudioShadingLineArtControls } from "./StudioShadingLineArtControls";
import {
  clampElevationDeg,
  normalizeAzimuthDeg,
  shadingElevationToCoverage,
  StudioShadingLightBallOverlay,
  type ShadingLightBallState,
} from "./StudioShadingLightBallOverlay";
import { StudioShadingPreview } from "./StudioShadingPreview";
import { useStudioShadingDepth } from "./useStudioShadingDepth";
import { StudioDepthNormalMapTransfer } from "./StudioDepthNormalMapTransfer";
import { useStudioShadingLineArt } from "./useStudioShadingLineArt";

import type { StudioShadingLayerContext } from "./studio-shading-lineart-reference";
import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import "./studio-shading-depth-i18n";
import "./studio-shading-lineart-i18n";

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
  /** 선화 참조 후보를 고를 문서 레이어(인스펙터 모델의 elements·groups). 없으면 선화 참조 줄이 비어 있다. */
  readonly shadingLayers?: StudioShadingLayerContext;
}

const TRANSITION_CLASS =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none";

const CHIP_BUTTON_CLASS = cn(
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45",
  TRANSITION_CLASS,
  STUDIO_FOCUS_RING,
);

const MODE_OF: Readonly<Record<ShadingAssistModel, StudioShadingGeometryMode>> = { linear: "flat", "spherical-volume": "silhouette", depth: "ai" };
/** 미리보기 표본 긴 변. */
const PREVIEW_SAMPLE_SIDE = 320;

/** 화면 기준 설정 → 엔진 설정(레이어 공간 방위, 빛 레이어, 광원 고도). */
function engineOptions(value: ShadingAssistOptions, orientation: StudioShadingLayerOrientation, elevationDeg: number): ShadingAssistOptions {
  return normalizeShadingAssistOptions({ ...value, azimuthDeg: studioShadingLayerLocalAzimuth(value.azimuthDeg, orientation), lightLayer: true, elevationDeg });
}

export function StudioShadingAssistWiredPanel({
  selected,
  readableImageSrc,
  onCommitShading,
  destructiveEditDisabledReason,
  decodeSource = loadStudioAutoColorHintImageFromSrc,
  encodePng = encodeStudioAutoColorHintImageToPngDataUrl,
  className,
  shadingLayers,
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
  const [shape, setShape] = useState<StudioShadingShape>(STUDIO_SHADING_SHAPE_DEFAULTS);
  const [decoded, setDecoded] = useState<{
    /** 이 픽셀을 디코드한 src(지금 src와 다르면 새 디코드를 기다리는 중). */
    readonly src: string;
    readonly sample: StudioImageDataLike;
    /** AI 입체일 때만 만드는 형태 필드 작업 해상도 래스터. */
    readonly work: StudioImageDataLike | null;
    readonly natural: { readonly width: number; readonly height: number };
  } | null>(null);
  /** 디코드에 실패한 src(선화 참조를 "읽지 못함"으로 알리고 막지 않는다). */
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const lineArtGroupRef = useRef<HTMLDivElement | null>(null);
  const geometryGroupRef = useRef<HTMLDivElement | null>(null);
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

  const mode = MODE_OF[options.shadingModel ?? "spherical-volume"];
  const lineArt = useStudioShadingLineArt({ context: shadingLayers, target: selected, src: effectiveSrc, work: decoded?.work ?? null, workSrc: decoded?.src ?? null, natural: decoded?.natural ?? null, workFailed: failedSrc === effectiveSrc, active: mode !== "flat" });
  const depth = useStudioShadingDepth({
    active: mode === "ai",
    targetId: selected.id,
    src: effectiveSrc,
    work: decoded?.work ?? null,
    workSrc: decoded?.src ?? null,
    natural: decoded?.natural ?? null,
    shape,
    barrier: lineArt.walls?.data ?? null,
    partStrength: lineArt.partStrength / 100,
  });
  const workMaxSide = STUDIO_DEPTH_WORK_MAX_SIDE[depth.deviceClass];
  const aiMode = mode === "ai";
  const shaped = mode !== "flat";

  // 한 번 디코드해 미리보기 표본(긴 변 320)을 만들고, 실루엣·AI 입체면 형태 필드·선 벽 작업 해상도(긴 변 1024, 휴대 768)도 만든다.
  useEffect(() => {
    if (!effectiveSrc || typeof document === "undefined") {
      setDecoded(null);
      return;
    }
    let cancelled = false;
    void decodeSource(effectiveSrc)
      .then((image) => {
        if (cancelled) return;
        setFailedSrc(null);
        const natural = { width: image.width, height: image.height };
        const work = shaped ? fitStudioShadingRaster(image, workMaxSide) : null;
        setDecoded({ src: effectiveSrc, sample: fitStudioShadingRaster(aiMode && work ? work : image, PREVIEW_SAMPLE_SIDE), work, natural });
      })
      .catch(() => {
        if (cancelled) return;
        setDecoded(null);
        setFailedSrc(effectiveSrc);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveSrc, decodeSource, workMaxSide, aiMode, shaped]);

  // 광원 볼은 화면 기준이고 엔진은 레이어 픽셀 기준이라, 반전·회전한 레이어에서는 방위를 레이어 공간으로 옮긴다.
  const orientation = useMemo(
    () => ({ rotation: selected.rotation ?? 0, flipped: selected.flipped === true, flippedY: selected.flippedY === true }),
    [selected.rotation, selected.flipped, selected.flippedY],
  );
  const draftOptions = useMemo(() => engineOptions(options, orientation, elevationDeg), [options, orientation, elevationDeg]);
  // 실루엣 엔진만 선 벽을 직접 받는다(AI 입체는 형태 필드가 이미 받았다).
  const engineWalls = mode === "silhouette" ? lineArt.walls : null;
  const livePreviewDraft = useMemo(() => {
    if (!decoded) return null;
    if (mode === "ai" && !depth.geometry) return null;
    return buildStudioShadingAssistDraft(decoded.sample, draftOptions, mode === "ai" ? depth.geometry : null, engineWalls);
  }, [decoded, mode, depth.geometry, draftOptions, engineWalls]);

  const selectMode = (next: StudioShadingGeometryMode) => {
    if (next === "ai") {
      // AI 입체를 고를 때만 그 형태에 맞는 기본값(셀 2단·경계 50·부드러움 30·빛 레이어 켬)을 덮는다.
      setLightLayerOn(true);
      setOptions((prev) => normalizeShadingAssistOptions({ ...prev, shadingModel: "depth", toneSteps: 2, coverage: 50, softness: 30 }));
      return;
    }
    setOptions((prev) => normalizeShadingAssistOptions({ ...prev, shadingModel: next === "flat" ? "linear" : "spherical-volume" }));
  };

  // 모드 패널·생성 큐·확장 도구·AI 도구 팝오버의 열기 요청을 꺼내 섹션을 보이게 한다(자동 실행은 없음). "depth"면 AI 입체를
  // 고르고 형태 읽기에, 형태 지정이 없으면(확장 도구 카드) 선화 참조 줄에 초점을 두고 안내를 남긴다.
  const pendingRequest = useSyncExternalStore(subscribeStudioShadingAssistRequest, getStudioShadingAssistRequestSnapshot, () => null);
  useEffect(() => {
    if (!pendingRequest || pendingRequest.geometry === "normal-map") return;
    const request = takeStudioShadingAssistRequest();
    if (!request) return;
    if (request.geometry === "depth") {
      setLightLayerOn(true);
      setOptions((prev) => normalizeShadingAssistOptions({ ...prev, shadingModel: "depth", toneSteps: 2, coverage: 50, softness: 30 }));
    } else {
      setStatusMessage(t("studio.expandedUnderpainting.opened", "자동 명암을 열었어요. 선화 레이어를 '참조'로 두면 선으로 부위를 나눠 읽어요."));
    }
    rootRef.current?.scrollIntoView?.({ block: "nearest" });
    (request.geometry === "depth" ? geometryGroupRef.current : lineArtGroupRef.current)?.focus();
  }, [pendingRequest, t]);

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
      // AI 입체에서는 고도가 실제 빛 높이라 경계에 옮기지 않는다.
      if (linkElevationCoverage && mode !== "ai") {
        (nextOptionPatch as { coverage?: number }).coverage = shadingElevationToCoverage(clampedEl);
      }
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
      case "clipped": return t("studio.shadingDepth.error.clipped", "아래로 클리핑된 그림은 원본을 함께 남길 수 없어요. 클리핑을 푼 뒤 다시 눌러 주세요.");
      case "clippedTarget": return t("studio.shadingDepth.error.clippedTarget", "아래로 클리핑된 그림에는 명암 레이어를 얹을 수 없어요. 클리핑을 풀거나 기준이 되는 그림에서 만들어 주세요.");
      case "locked": return t("studio.shadingDepth.error.locked", "잠긴 레이어에는 바로 합성할 수 없어요. 잠금을 풀거나 '명암 레이어 만들기'를 눌러 주세요.");
      default: return t("studio.shadingDepth.error.missing", "그림 레이어를 찾지 못했어요. 그림 레이어를 다시 선택해 주세요.");
    }
  };

  const refusalMessage = (reason: Extract<ReturnType<typeof buildStudioShadingAssistDraft>, { status: "refused" }>["reason"]): string => {
    switch (reason) {
      case "no-opaque-pixels": return t("studio.shadingDepth.error.noOpaque", "칠한 곳이 없어 명암을 넣을 수 없어요. 그림이 있는 레이어를 선택해 주세요.");
      case "geometry-required": return t("studio.shadingDepth.error.geometryRequired", "AI 입체 형태를 아직 읽지 않았어요. 형태 읽기를 먼저 눌러 주세요.");
      case "source-too-large": return t("studio.shadingDepth.error.sourceTooLarge", { max: SHADING_ASSIST_MAX_PIXELS.toLocaleString() }, "그림이 너무 커서 명암을 넣을 수 없어요(최대 {max}픽셀). 그림을 줄이거나 나눈 뒤 써 주세요.");
      default: return t("studio.shadingDepth.error.unreadable", "그림 픽셀을 읽지 못했어요. 그림 파일을 다시 올려 주세요.");
    }
  };

  const runShadingCommit = async (
    kind: "layers" | "bake",
    screenOptions: ShadingAssistOptions = options,
  ): Promise<void> => {
    if (!effectiveSrc) {
      setStatusMessage(t("studio.shadingDepth.error.unreadable", "그림 픽셀을 읽지 못했어요. 그림 파일을 다시 올려 주세요."));
      return;
    }
    // 그림을 바꾼 뒤 늦게 끝난 결과가 덮어쓰지 않게 시작할 때의 src를 함께 보낸다. 선화를 읽는 중이면(단추도 꺼진다) 기다리고,
    // 미리보기 뒤 선 벽이 실제로 바뀌었을 때만 "바뀌었어요"라고 알린다. 대상을 읽지 못한 unavailable은 막지 않는다.
    const changedLineArt = t("studio.shadingLineArt.error.changed", "선화가 바뀌었어요. 잠시 뒤 다시 눌러 주세요.");
    if (lineArt.phase === "loading") return setStatusMessage(t("studio.shadingLineArt.error.stillLoading", "선화를 아직 읽는 중이에요. 다 읽은 뒤 다시 눌러 주세요."));
    const [usedWalls, usedLineArt] = [lineArt.walls, lineArt.selectedName];
    const expectedSrc = selected.src;
    const geometry = mode === "ai" ? depth.geometry : null;
    const provenance: StudioPublishAiProvenance | undefined = mode === "ai" && depth.depthReady
      ? { action: "edited", provider: "toonstudio-on-device", model: STUDIO_DEPTH_ANYTHING_MODEL_ID, createdAt: new Date().toISOString() }
      : undefined;
    setBusy(true);
    setStatusMessage(null);
    try {
      const source = await decodeSource(effectiveSrc);
      if (!lineArt.isCurrent(usedWalls)) return setStatusMessage(changedLineArt);
      const draft = buildStudioShadingAssistDraft(source, engineOptions(screenOptions, orientation, elevationDeg), geometry, mode === "silhouette" ? usedWalls : null);
      if (draft.status === "refused") {
        setStatusMessage(refusalMessage(draft.reason));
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
          ...(provenance ? { provenance } : {}),
        };
      } else {
        const baked = composeStudioShadingBake(source, draft.mask, lightLayerOn ? (draft.light ?? null) : null, draft.options.blendMode ?? "normal");
        request = {
          kind: "bake",
          targetId: selected.id,
          expectedSrc,
          bakedSrc: encodePng(baked),
          backupName: t("studio.shadingDepth.layer.backup", "자동 명암 전 원본"),
          ...(provenance ? { provenance } : {}),
        };
      }
      // 패널이 닫혔으면(다른 페이지·레이어로 옮김) 넣지 않는다.
      if (!mountedRef.current) return;
      const outcome = commitRef.current(request);
      const used = outcome.ok && usedWalls && usedLineArt ? ` ${t("studio.shadingLineArt.used", { name: usedLineArt }, "선화 '{name}'도 참고했어요.")}` : "";
      setStatusMessage(commitMessage(outcome, hasLight) + used);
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
  const lightStrength = Math.round(options.lightStrength ?? 60);
  const commitBlocked = busy || !effectiveSrc || (mode === "ai" && !depth.geometry) || lineArt.phase === "loading";
  const shadowPercent = Math.round((livePreviewDraft?.status === "created" ? livePreviewDraft.coverageRatio : 0) * 100);
  const previewSummary = t("studio.shadingDepth.preview.summary", { azimuth: Math.round(options.azimuthDeg), elevation: elevationDeg, percent: shadowPercent }, "빛 방위 {azimuth}°·고도 {elevation}°, 그림자 비율 {percent}%");

  return (
    <section
      ref={rootRef}
      aria-label="자동 명암 보조"
      data-testid="studio-shading-assist-wired-panel"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-line bg-panel/90 p-3 text-xs text-fg [word-break:keep-all]",
        className,
      )}
    >
      <StudioShadingDepthControls
        mode={mode}
        onModeChange={selectMode}
        depth={depth}
        shape={shape}
        onShapeChange={(patch) => setShape((prev) => ({ ...prev, ...patch }))}
        disabled={busy}
        groupRef={geometryGroupRef}
      />
      {mode === "ai" ? <StudioDepthNormalMapTransfer geometry={depth.geometry} natural={decoded?.src === effectiveSrc ? decoded.natural : null} disabled={busy || ["download", "session", "infer"].includes(depth.phase)} /> : null}
      <StudioShadingLineArtControls state={lineArt} mode={mode} disabled={busy} groupRef={lineArtGroupRef} />

      {/* 상단: 간편 9방향 광원 프리셋 + 캔버스 광원 볼 토글 */}
      <div className="flex flex-wrap items-center justify-end gap-2">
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
            <div aria-busy="true" className="skeleton skeleton-group h-24 rounded-xl" />
          }
        >
          <LazyQuickShadingAssistPanel
            onApplyShading={(params) => {
              patchOptions(computedShadingParamsToOptionPatch(params, options));
              setStatusMessage("간편 9방향 광원 설정을 반영했어요.");
            }}
            onGenerateShadingLayer={(params) => {
              const nextOptions = normalizeShadingAssistOptions({
                ...options,
                ...computedShadingParamsToOptionPatch(params, options),
              });
              setOptions(nextOptions);
              // 아래 [명암 레이어 만들기]와 같은 조건에서만 만든다(계산 중·AI 입체 형태를 읽기 전에는 설정만 반영).
              if (commitBlocked) return;
              void runShadingCommit("layers", nextOptions);
            }}
          />
        </Suspense>
      ) : null}

      {/* 내장 구면 광원 볼 기즈모 — 형태는 맨 위 "형태 읽기"가 정하므로 구면/방향광 단추를 숨긴다. */}
      <StudioShadingLightBallOverlay
        value={lightBallValue}
        onChange={handleLightBallChange}
        variant="embedded"
        disabled={busy}
        modelToggle={false}
      />

      <StudioShadingPreview
        sample={decoded?.sample ?? null}
        draft={livePreviewDraft?.status === "created" ? livePreviewDraft : null}
        blendMode={activeBlendMode}
        includeLight={lightLayerOn}
        geometry={mode === "ai" ? depth.geometry : null}
        summary={previewSummary}
        waiting={mode === "ai" && !depth.geometry}
        orientation={orientation}
        walls={lineArt.showWalls ? lineArt.walls : null}
      />

      {/* 광원 분위기 4종 (OKLCH 스와치) */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-fg-2">그림자 분위기</span>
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
        <label className="flex flex-col gap-0.5 text-xs text-fg-2">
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
        <label className="flex flex-col gap-0.5 text-xs text-fg-2">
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
        <label className="flex flex-col gap-0.5 text-xs text-fg-2">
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
            <SlidersHorizontal size={14} className="text-accent" aria-hidden />
            <span>{t("studio.shadingDepth.light.details", "빛 레이어 · 림라이트 · 고도 세부 설정")}</span>
          </span>
          <span className="tabular-nums text-xs text-fg-3">
            {lightLayerOn ? (rimStrength > 0 ? `${rimWidthPx}px` : t("studio.shadingDepth.light.detailsOn", "빛")) : t("studio.shadingDepth.light.detailsOff", "끔")}
          </span>
        </summary>
        <div className="mt-2 flex flex-col gap-2 px-1">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
            <input
              type="checkbox"
              checked={lightLayerOn}
              disabled={busy}
              onChange={(event) => setLightLayerOn(event.target.checked)}
              className="size-4 accent-accent"
            />
            <span>{t("studio.shadingDepth.light.toggle", "빛 레이어도 만들기")}</span>
          </label>
          {mode === "ai" ? (
            <label className="flex flex-col gap-0.5 text-xs text-fg-2">
              <span className="flex justify-between tabular-nums">
                <span>{t("studio.shadingDepth.light.strength", "빛 세기")}</span>
                <span className="font-semibold text-fg">{lightStrength}%</span>
              </span>
              <input
                type="range"
                aria-label={t("studio.shadingDepth.light.strength", "빛 세기")}
                min={0}
                max={100}
                step={1}
                disabled={busy || !lightLayerOn}
                value={lightStrength}
                onChange={(event) => patchOptions({ lightStrength: Number(event.target.value) })}
                className="min-h-11 w-full cursor-pointer accent-accent"
              />
            </label>
          ) : null}
          <label className="flex flex-col gap-0.5 text-xs text-fg-2">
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
          <p className="text-xs leading-relaxed text-fg-3">
            {t("studio.shadingDepth.light.colorNote", "빛 색은 분위기 프리셋을 따라요.")}{" "}
            {t("studio.shadingDepth.light.maskNote", "빛 레이어는 만든 순간의 그림 모양으로 잘려 있어요. 그림을 크게 고치면 다시 만들어 주세요.")}
          </p>
          {mode !== "ai" ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
              <input
                type="checkbox"
                checked={linkElevationCoverage}
                disabled={busy}
                onChange={(event) => setLinkElevationCoverage(event.target.checked)}
                className="size-4 accent-accent"
              />
              <span>광원 고도각에 맞춰 음영 경계 자동 조절</span>
            </label>
          ) : null}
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
            <Palette size={14} aria-hidden />
            <span>{t("studio.shadingDepth.commit.bake", "현재 레이어에 바로 합성(원본은 숨긴 레이어로 남겨요)")}</span>
          </button>
        ) : null}
      </div>

      {statusMessage ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-2 text-xs leading-relaxed text-fg"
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
              modelToggle={false}
            />,
            portalHost,
          )
        : null}
    </section>
  );
}
