/**
 * GLB 품질 예산 게이트(Stage 3) · 멀티컷 선화/셀톤/Depth(EXR)/Normal(EXR)/ID-Mask 일괄 추출 매니페스트(Stage 4).
 *
 * - P1-11: 비유한·음수 메트릭 및 미검증 nonManifoldEdges(undefined)를 fail-closed 처방 필수로 차단.
 * - P2-9: sceneId 경로 이탈 차단, 패스 중복 제거, NaN cutCount/미지원 화면비 차단, EXR/PNG 구분,
 *   해상도 × 4× MSAA VRAM 추정, 카메라 FOV/near/far/filmGauge 내참수 포함.
 * - P2-10: 데시메이션 유지 비율 내림(floor) 처리로 예산 초과 잔존 방지.
 */

import {
  VIEWPORT_ASPECT_PRESETS,
  computeIsotropicOutlineContract,
  type AspectRatioPresetId,
} from "./isotropic-npr-ink-contract";
import { assertManifestFreeOfSecrets } from "./pipeline-poses-and-secret-guard";

export type GlbForgeProfileId = "mobile-hero" | "desktop-hero" | "product-configurator";

export interface GlbForgeQualityProfile {
  readonly id: GlbForgeProfileId;
  readonly labelKo: string;
  readonly maxTriangles: number;
  readonly maxDrawCalls: number;
  readonly maxFileSizeMb: number;
  readonly maxTextureResPx: number;
  readonly maxMaterialSlots: number;
}

export const GLBFORGE_QUALITY_PROFILES: Readonly<Record<GlbForgeProfileId, GlbForgeQualityProfile>> =
  Object.freeze({
    "mobile-hero": {
      id: "mobile-hero",
      labelKo: "모바일 히어로 (<=150k 삼각형 · <=4 드로우콜 · <=6MB)",
      maxTriangles: 150_000,
      maxDrawCalls: 4,
      maxFileSizeMb: 6,
      maxTextureResPx: 1024,
      maxMaterialSlots: 4,
    },
    "desktop-hero": {
      id: "desktop-hero",
      labelKo: "데스크톱 히어로 (<=500k 삼각형 · <=8 드로우콜 · <=20MB)",
      maxTriangles: 500_000,
      maxDrawCalls: 8,
      maxFileSizeMb: 20,
      maxTextureResPx: 2048,
      maxMaterialSlots: 6,
    },
    "product-configurator": {
      id: "product-configurator",
      labelKo: "배경·소품 구성기 (<=250k 삼각형 · <=12 드로우콜 · <=12MB)",
      maxTriangles: 250_000,
      maxDrawCalls: 12,
      maxFileSizeMb: 12,
      maxTextureResPx: 2048,
      maxMaterialSlots: 8,
    },
  });

export interface GlbAssetMetricsInput {
  readonly triangleCount: number;
  readonly drawCalls: number;
  readonly fileSizeMb: number;
  readonly maxTextureResPx: number;
  readonly materialSlots: number;
  readonly nonManifoldEdges?: number;
}

export interface GlbForgePrescription {
  readonly kind:
    | "decimate"
    | "downscale-texture"
    | "batch-materials"
    | "compress-glb"
    | "repair-manifold"
    | "invalid-metrics";
  readonly titleKo: string;
  readonly detailKo: string;
  readonly numericTarget: number;
}

export interface GlbForgeEvaluationResult {
  readonly profile: GlbForgeQualityProfile;
  readonly passed: boolean;
  readonly status: "pass" | "remediation-required";
  readonly triangleUtilizationPct: number;
  readonly drawCallUtilizationPct: number;
  readonly fileSizeUtilizationPct: number;
  readonly prescriptions: readonly GlbForgePrescription[];
  readonly summaryKo: string;
}

export type BatchRenderPassId =
  | "line-art"
  | "cel-tone"
  | "depth-linear"
  | "normal-view"
  | "object-id-mask";

export interface MultiCutBatchExtractionInput {
  readonly sceneId: string;
  readonly cutCount: number;
  readonly aspectPresetId: AspectRatioPresetId;
  readonly targetInkPx: number;
  readonly enabledPasses: readonly BatchRenderPassId[];
  readonly nearM?: number;
  readonly farM?: number;
  readonly filmGaugeMm?: number;
}

export interface MultiCutFrustumManifestItem {
  readonly cutIndex: number;
  readonly cameraId: string;
  readonly focalLengthMm: number;
  readonly verticalFovDeg: number;
  readonly nearM: number;
  readonly farM: number;
  readonly filmGaugeMm: number;
  readonly sensorHeightMm: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly aspectPresetId: AspectRatioPresetId;
  readonly isotropicOutlineFactor: number;
  readonly outputFiles: readonly string[];
}

export interface MultiCutBatchExtractionManifest {
  readonly sceneId: string;
  readonly cutCount: number;
  readonly enabledPasses: readonly BatchRenderPassId[];
  readonly totalOutputFiles: number;
  readonly isotropicSpreadRatio: number;
  readonly msaaSamples: 4;
  readonly estimatedVramMb: number;
  readonly cuts: readonly MultiCutFrustumManifestItem[];
  readonly summaryKo: string;
}

export const ALL_BATCH_RENDER_PASSES: readonly BatchRenderPassId[] = Object.freeze([
  "line-art",
  "cel-tone",
  "depth-linear",
  "normal-view",
  "object-id-mask",
]);

const PASS_FILE_SPECS: Readonly<
  Record<BatchRenderPassId, { readonly ext: "png" | "exr"; readonly bytesPerPixel: number }>
> = Object.freeze({
  "line-art": { ext: "png", bytesPerPixel: 4 },
  "cel-tone": { ext: "png", bytesPerPixel: 4 },
  "depth-linear": { ext: "exr", bytesPerPixel: 4 },
  "normal-view": { ext: "exr", bytesPerPixel: 8 },
  "object-id-mask": { ext: "png", bytesPerPixel: 4 },
});

function roundTo(value: number, digits: number): number {
  const s = 10 ** digits;
  return Math.round(value * s) / s;
}

function isNonNegativeFinite(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function sanitizeSceneId(rawSceneId: string): string {
  const trimmed = rawSceneId.trim();
  if (!trimmed) return "scene-bg-01";
  if (trimmed.includes("..") || /[/\\]/u.test(trimmed) || !/^[A-Za-z0-9_-]{1,64}$/u.test(trimmed)) {
    throw new RangeError(
      `sceneId('${trimmed}')에 경로 이탈 문자 또는 허용되지 않는 문자가 포함되어 있습니다(허용: 영문·숫자·'-'·'_', 1~64자).`,
    );
  }
  return trimmed;
}

export function evaluateGlbForgeBudget(
  profileId: GlbForgeProfileId,
  metrics: GlbAssetMetricsInput,
): GlbForgeEvaluationResult {
  const profile = GLBFORGE_QUALITY_PROFILES[profileId];
  const prescriptions: GlbForgePrescription[] = [];

  const validMetrics =
    isNonNegativeFinite(metrics.triangleCount) &&
    isNonNegativeFinite(metrics.drawCalls) &&
    isNonNegativeFinite(metrics.fileSizeMb) &&
    isNonNegativeFinite(metrics.maxTextureResPx) &&
    isNonNegativeFinite(metrics.materialSlots) &&
    (metrics.nonManifoldEdges === undefined ||
      (Number.isSafeInteger(metrics.nonManifoldEdges) && metrics.nonManifoldEdges >= 0));

  if (!validMetrics) {
    prescriptions.push({
      kind: "invalid-metrics",
      titleKo: "유효하지 않은 에셋 메트릭(Fail-Closed)",
      detailKo: "삼각형·드로우콜·용량·텍스처·비다양체 수치는 0 이상의 유한한 숫자여야 합니다.",
      numericTarget: 0,
    });
    return {
      profile,
      passed: false,
      status: "remediation-required",
      triangleUtilizationPct: 0,
      drawCallUtilizationPct: 0,
      fileSizeUtilizationPct: 0,
      prescriptions,
      summaryKo: `${profile.id} 예산 판정에 필요한 에셋 메트릭이 유효하지 않아 출고를 차단했습니다.`,
    };
  }

  if (metrics.triangleCount > profile.maxTriangles) {
    const rawRatio = profile.maxTriangles / metrics.triangleCount;
    const flooredRatio = Math.min(0.999, Math.max(0.001, Math.floor(rawRatio * 1000) / 1000));
    const flooredPct = Math.min(99, Math.max(1, Math.floor(flooredRatio * 100)));
    prescriptions.push({
      kind: "decimate",
      titleKo: "삼각형 데시메이션 축소",
      detailKo: `목표 ${profile.maxTriangles.toLocaleString("ko-KR")} 삼각형 이하로 맞추기 위해 유지 비율 ${flooredPct}% 이하 데시메이션 적용`,
      numericTarget: flooredRatio,
    });
  }

  if (metrics.drawCalls > profile.maxDrawCalls || metrics.materialSlots > profile.maxMaterialSlots) {
    const mergeCount = Math.max(
      metrics.drawCalls - profile.maxDrawCalls,
      metrics.materialSlots - profile.maxMaterialSlots,
    );
    prescriptions.push({
      kind: "batch-materials",
      titleKo: "머티리얼 슬롯 배칭·아틀라스 병합",
      detailKo: `드로우콜(${metrics.drawCalls})·머티리얼(${metrics.materialSlots})을 상한 이하로 줄이기 위해 ${mergeCount}개 슬롯 통합`,
      numericTarget: profile.maxDrawCalls,
    });
  }

  if (metrics.maxTextureResPx > profile.maxTextureResPx) {
    prescriptions.push({
      kind: "downscale-texture",
      titleKo: "텍스처 해상도 다운스케일",
      detailKo: `최대 텍스처 ${metrics.maxTextureResPx}px를 ${profile.maxTextureResPx}px로 축소하고 KTX2/WebP 압축 적용`,
      numericTarget: profile.maxTextureResPx,
    });
  }

  if (metrics.fileSizeMb > profile.maxFileSizeMb) {
    prescriptions.push({
      kind: "compress-glb",
      titleKo: "GLB 메쉬옵트/드라코 용량 압축",
      detailKo: `현재 ${metrics.fileSizeMb.toFixed(1)}MB를 ${profile.maxFileSizeMb}MB 이하로 줄이기 위해 정점 양자화 압축 실행`,
      numericTarget: profile.maxFileSizeMb,
    });
  }

  if (metrics.nonManifoldEdges === undefined) {
    prescriptions.push({
      kind: "repair-manifold",
      titleKo: "다양체 무결성 미검증(검증 실행 필수)",
      detailKo: "nonManifoldEdges 실측값이 누락되었습니다. validateManifoldMeshTopology 검증을 먼저 실행하세요.",
      numericTarget: 0,
    });
  } else if (metrics.nonManifoldEdges > 0) {
    prescriptions.push({
      kind: "repair-manifold",
      titleKo: "비다양체 엣지 자동 수복",
      detailKo: `감지된 비다양체 엣지 ${metrics.nonManifoldEdges}건을 수밀 솔리드로 재봉합`,
      numericTarget: 0,
    });
  }

  const passed = prescriptions.length === 0;
  return {
    profile,
    passed,
    status: passed ? "pass" : "remediation-required",
    triangleUtilizationPct: roundTo((metrics.triangleCount / profile.maxTriangles) * 100, 1),
    drawCallUtilizationPct: roundTo((metrics.drawCalls / profile.maxDrawCalls) * 100, 1),
    fileSizeUtilizationPct: roundTo((metrics.fileSizeMb / profile.maxFileSizeMb) * 100, 1),
    prescriptions,
    summaryKo: passed
      ? `${profile.id} 예산 기준을 모두 통과했습니다.`
      : `${profile.id} 예산 초과 또는 미검증 항목 ${prescriptions.length}건에 대한 조치가 필요합니다.`,
  };
}

export function buildMultiCutBatchExtractionManifest(
  input: MultiCutBatchExtractionInput,
): MultiCutBatchExtractionManifest {
  const safeSceneId = sanitizeSceneId(input.sceneId);
  if (!Number.isFinite(input.cutCount) || input.cutCount < 1) {
    throw new RangeError(`cutCount는 1 이상의 유한 숫자여야 합니다(입력: ${String(input.cutCount)}).`);
  }
  const cutCount = Math.min(60, Math.floor(input.cutCount));

  const preset = VIEWPORT_ASPECT_PRESETS.find((p) => p.id === input.aspectPresetId);
  if (!preset) {
    throw new RangeError(`지원하지 않는 화면비 프리셋입니다: ${String(input.aspectPresetId)}`);
  }

  const rawPasses = input.enabledPasses.length > 0 ? input.enabledPasses : ALL_BATCH_RENDER_PASSES;
  const enabledPasses: BatchRenderPassId[] = [];
  const seenPasses = new Set<BatchRenderPassId>();
  for (const passId of rawPasses) {
    if (!seenPasses.has(passId)) {
      seenPasses.add(passId);
      enabledPasses.push(passId);
    }
  }

  const nearM = input.nearM ?? 0.1;
  const farM = input.farM ?? 500;
  const filmGaugeMm = input.filmGaugeMm ?? 36;
  const sensorHeightMm = 24;
  if (!Number.isFinite(nearM) || !Number.isFinite(farM) || nearM <= 0 || farM <= nearM) {
    throw new RangeError("카메라 nearM/farM 범위가 유효하지 않습니다.");
  }

  const outlineContract = computeIsotropicOutlineContract({
    viewportWidth: preset.viewportWidth,
    viewportHeight: preset.viewportHeight,
    targetInkPx: input.targetInkPx,
  });

  const focalSequence = [28, 35, 50, 85, 40, 24] as const;
  const cuts: MultiCutFrustumManifestItem[] = [];
  for (let i = 0; i < cutCount; i += 1) {
    const cutIndex = i + 1;
    const cutTag = String(cutIndex).padStart(2, "0");
    const focalLengthMm = focalSequence[i % focalSequence.length] ?? 35;
    const verticalFovDeg = roundTo((2 * Math.atan(sensorHeightMm / (2 * focalLengthMm)) * 180) / Math.PI, 2);
    cuts.push({
      cutIndex,
      cameraId: `${safeSceneId}-cam-${cutTag}`,
      focalLengthMm,
      verticalFovDeg,
      nearM,
      farM,
      filmGaugeMm,
      sensorHeightMm,
      viewportWidth: preset.viewportWidth,
      viewportHeight: preset.viewportHeight,
      aspectPresetId: preset.id,
      isotropicOutlineFactor: outlineContract.unifiedThicknessFactor,
      outputFiles: enabledPasses.map(
        (passId) => `${safeSceneId}_cut${cutTag}_${passId}.${PASS_FILE_SPECS[passId].ext}`,
      ),
    });
  }

  const totalOutputFiles = cutCount * enabledPasses.length;
  const msaaSamples = 4 as const;
  const pixels = preset.viewportWidth * preset.viewportHeight;
  let perCutRenderTargetBytes = pixels * 4 * msaaSamples;
  for (const passId of enabledPasses) {
    const bpp = PASS_FILE_SPECS[passId].bytesPerPixel;
    perCutRenderTargetBytes += pixels * bpp * (msaaSamples + 1);
  }
  const streamingQueueBytes = Math.min(cutCount, 4) * pixels * 4 * enabledPasses.length;
  const estimatedVramMb = roundTo((perCutRenderTargetBytes + streamingQueueBytes) / (1024 * 1024), 1);

  const manifest: MultiCutBatchExtractionManifest = {
    sceneId: safeSceneId,
    cutCount,
    enabledPasses,
    totalOutputFiles,
    isotropicSpreadRatio: outlineContract.isotropicSpreadRatio,
    msaaSamples,
    estimatedVramMb,
    cuts,
    summaryKo: `1개 3D 씬에서 ${cutCount}컷 × ${enabledPasses.length}패스(총 ${totalOutputFiles}장, EXR 선형 Depth·Normal 포함)를 등방 ${outlineContract.isotropicSpreadRatio.toFixed(3)}× 규격으로 일괄 추출합니다.`,
  };
  assertManifestFreeOfSecrets(manifest);
  return manifest;
}
