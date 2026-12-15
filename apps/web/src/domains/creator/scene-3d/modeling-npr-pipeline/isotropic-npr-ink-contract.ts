/**
 * Three.js 0.184+ 등방 외곽선 1.000× 계약 · WebGPU/WebGL MToon 통합 · 리사이즈/DPR 동기화 컨트롤러.
 *
 * - P1-1: 핀드 @pixiv/three-vrm@3.5.5 실측(`outlineOffset *= vViewPosition.z / projectionMatrix[1].y`,
 *   NDC 반높이 단위 → factor = 2*px/H)과 VRMC_materials_mtoon-1.0 스펙 런타임(화면 전체 높이 단위 → factor = px/H)
 *   모두를 명시적으로 구분해 1:1 픽셀 등가 계약을 보장한다.
 * - P1-2: 클립 공간 법선(clipN = (v.x/aspect, v.y))을 먼저 픽셀 공간으로 복원해 정규화
 *   `n = normalize(vec2(clipN.x * aspect, clipN.y))`한 뒤 `pos.xy += vec2(n.x / aspect, n.y) * ndcThickness * pos.w`를
 *   적용하고 z/w 오프셋은 정확히 0으로 보존한다(45° 대각선 0.93× 왜곡 및 깊이·원근 교란 원천 제거).
 * - P2-5/6/7/8: sweepStepDeg [1, 45] 클램프, 부분 통일 시 verified=false, 모드 변경 시에만 needsUpdate=true,
 *   리사이즈/DPR 변화 시 uniform만 갱신하는 동기화 컨트롤러 제공.
 */

export {
  MAX_DELIGHT_PIXEL_COUNT,
  WEBTOON_NPR_STYLE_PRESETS,
  buildSrgbToonGradientRampBytes,
  delightRgbAlbedos,
  linearToSrgbByte,
  quantizeToneRank,
  srgbByteToLinear,
  type DelightAlbedoOptions,
  type DelightAlbedoResult,
  type WebtoonNprPresetId,
  type WebtoonNprStylePreset,
} from "./delight-and-webtoon-npr-presets";

export type AspectRatioPresetId = "16:9" | "21:9" | "9:16" | "1:1";
export type MToonRuntimeConvention = "three-vrm-3.5" | "vrmc-spec-1.0";

export interface AspectRatioPreset {
  readonly id: AspectRatioPresetId;
  readonly labelKo: string;
  readonly usageKo: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export const VIEWPORT_ASPECT_PRESETS: readonly AspectRatioPreset[] = Object.freeze([
  { id: "16:9", labelKo: "16:9 가로 표준", usageKo: "유튜브 · 와이드 컷 프리뷰", viewportWidth: 1920, viewportHeight: 1080 },
  { id: "21:9", labelKo: "21:9 시네마스코프", usageKo: "극장판 · 파노라마 배경", viewportWidth: 2560, viewportHeight: 1080 },
  { id: "9:16", labelKo: "9:16 세로 웹툰", usageKo: "모바일 세로 스크롤 컷", viewportWidth: 1080, viewportHeight: 1920 },
  { id: "1:1", labelKo: "1:1 정사각 컷", usageKo: "썸네일 · SNS 컷", viewportWidth: 1000, viewportHeight: 1000 },
]);

export interface OutlineAngleMeasurement {
  readonly angleDeg: number;
  /** 기존 toonOutlinePass(클립 공간 정규화·보정 없음)의 실제 법선 방향 수직 두께(px) */
  readonly legacyPx: number;
  /** 단순 clipNorm.x/aspect 보정 시 발생하는 45° 방향 왜곡 수직 두께(px, 21:9에서 약 0.926×) */
  readonly naiveClipDivPx: number;
  /** 픽셀 공간 복원 정규화 후 수직 두께(px, 전 각도 1.000×) */
  readonly isotropicPx: number;
  /** 픽셀 공간 등방 오프셋의 접선 편향(px, 정확히 0) */
  readonly tangentialSkewPx: number;
}

export interface IsotropicOutlineContractInput {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly targetInkPx: number;
  readonly devicePixelRatio?: number;
  readonly sweepStepDeg?: number;
  readonly inkLightingMode?: "flat" | "lit";
  readonly mtoonRuntime?: MToonRuntimeConvention;
}

export interface IsotropicTslPipelineContract {
  readonly threeVersionFloor: "0.184.0";
  readonly pipelineClassName: "RenderPipeline";
  readonly deprecatedPipelineReplaced: "PostProcessing";
  readonly outlineNodeSignature: "outline(scene, camera, params)";
  readonly clipSpaceCorrectionFormula: "n = normalize(vec2(clipN.x * aspect, clipN.y)); pos.xy += vec2(n.x / aspect, n.y) * ndcThickness * pos.w; // deltaZ = 0, deltaW = 0";
  readonly preservesClipZAndW: true;
  readonly toonNormalSource: "normalView";
  readonly mtoonRuntime: MToonRuntimeConvention;
  readonly mtoonParityUnit: string;
  readonly msaaParitySamples: 0 | 4;
  readonly rampTextureContract: {
    readonly format: "RGBAFormat";
    readonly type: "UnsignedByteType";
    readonly colorSpace: "SRGBColorSpace";
    readonly magFilter: "NearestFilter";
    readonly minFilter: "NearestFilter";
    readonly generateMipmaps: false;
  };
}

export interface IsotropicOutlineContractResult {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio: number;
  readonly physicalViewportWidth: number;
  readonly physicalViewportHeight: number;
  readonly aspectRatio: number;
  readonly targetInkPx: number;
  readonly unifiedThicknessFactor: number;
  readonly mtoonOutlineWidthFactor: number;
  readonly vrmcSpecOutlineWidthFactor: number;
  readonly mtoonRuntime: MToonRuntimeConvention;
  readonly inkLightingMode: "flat" | "lit";
  readonly legacyHorizontalEdgePx: number;
  readonly legacyVerticalEdgePx: number;
  readonly legacyMinPx: number;
  readonly legacyMaxPx: number;
  readonly legacySpreadRatio: number;
  readonly naive45DegMinRatio: number;
  readonly isotropicMinPx: number;
  readonly isotropicMaxPx: number;
  readonly isotropicSpreadRatio: number;
  readonly maxTangentialSkewPx: number;
  readonly maxDeviationFromTargetPx: number;
  readonly isIsotropicVerified: boolean;
  readonly appliedSweepStepDeg: number;
  readonly sweep: readonly OutlineAngleMeasurement[];
  readonly tslPipelineContract: IsotropicTslPipelineContract;
}

export type MToonOutlineWidthModeValue = "none" | "worldCoordinates" | "screenCoordinates";

export interface VrmMtoonLikeMaterial {
  name?: string;
  isMToonMaterial?: boolean;
  isMToonNodeMaterial?: boolean;
  isOutline?: boolean;
  outlineWidthMode?: MToonOutlineWidthModeValue;
  outlineWidthFactor?: number;
  outlineLightingMixFactor?: number;
  needsUpdate?: boolean;
}

export interface VrmSceneNodeLike {
  name?: string;
  material?: VrmMtoonLikeMaterial | readonly (VrmMtoonLikeMaterial | null | undefined)[] | null;
  children?: readonly VrmSceneNodeLike[];
  traverse?: (callback: (node: VrmSceneNodeLike) => void) => void;
}

export interface UnifyVrmMtoonOutlineOptions {
  readonly targetInkPx: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio?: number;
  readonly inkLightingMode?: "flat" | "lit";
  readonly mtoonRuntime?: MToonRuntimeConvention;
  readonly forceRecompile?: boolean;
}

export interface UnifyVrmMtoonOutlineResult {
  readonly verified: boolean;
  readonly status: "unified" | "partial-fallback-required" | "fail-closed-zero-converted";
  readonly convertedCount: number;
  readonly webglMtoonCount: number;
  readonly webgpuMtoonNodeCount: number;
  readonly skippedNonOutlineCount: number;
  readonly missingOutlineModeNoneCount: number;
  readonly requiresFallbackHullPass: boolean;
  readonly mtoonRuntime: MToonRuntimeConvention;
  readonly appliedOutlineWidthFactor: number;
  readonly appliedLightingMixFactor: 0 | 1;
  readonly needsUpdateAppliedCount: number;
  readonly diagnosticsKo: readonly string[];
}

export interface ViewportOutlineSyncController {
  readonly getLatestResult: () => UnifyVrmMtoonOutlineResult;
  readonly updateViewport: (
    cssWidth: number,
    cssHeight: number,
    devicePixelRatio?: number,
    targetInkPx?: number,
  ) => UnifyVrmMtoonOutlineResult;
  readonly dispose: () => void;
}

const EPSILON = 1e-6;

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function assertPositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} 값은 0보다 큰 유한 숫자여야 합니다(입력: ${String(value)}).`);
  }
}

/**
 * MToon screenCoordinates 계수 계산.
 * - "three-vrm-3.5" (본 저장소 핀드 @pixiv/three-vrm@3.5.5 실측): outlineOffset *= viewZ / proj[1][1]
 *   (NDC 반높이 단위이므로 2 * inkPx / physicalHeight 가 정확히 inkPx 디바이스 픽셀)
 * - "vrmc-spec-1.0" (클립 공간 2.0× 적용 스펙 런타임): inkPx / physicalHeight 가 정확히 inkPx 픽셀
 */
export function computeMtoonOutlineWidthFactor(
  targetInkPx: number,
  physicalViewportHeight: number,
  mtoonRuntime: MToonRuntimeConvention = "three-vrm-3.5",
): number {
  assertPositiveFinite("targetInkPx", targetInkPx);
  assertPositiveFinite("physicalViewportHeight", physicalViewportHeight);
  return mtoonRuntime === "vrmc-spec-1.0"
    ? targetInkPx / physicalViewportHeight
    : (targetInkPx * 2) / physicalViewportHeight;
}

export function computeIsotropicOutlineContract(
  input: IsotropicOutlineContractInput,
): IsotropicOutlineContractResult {
  assertPositiveFinite("viewportWidth", input.viewportWidth);
  assertPositiveFinite("viewportHeight", input.viewportHeight);
  assertPositiveFinite("targetInkPx", input.targetInkPx);

  const dpr = input.devicePixelRatio ?? 1;
  assertPositiveFinite("devicePixelRatio", dpr);
  const rawStep = input.sweepStepDeg ?? 15;
  assertPositiveFinite("sweepStepDeg", rawStep);
  const appliedSweepStepDeg = Math.min(45, Math.max(1, rawStep));

  const physicalW = input.viewportWidth * dpr;
  const physicalH = input.viewportHeight * dpr;
  const aspect = physicalW / physicalH;
  const inkLightingMode = input.inkLightingMode ?? "flat";
  const mtoonRuntime = input.mtoonRuntime ?? "three-vrm-3.5";

  // raw NDC thickness = 2 * targetInkPx / physicalH (clip.xy 오프셋 단위)
  const ndcThickness = (input.targetInkPx * 2) / physicalH;
  const mtoonFactor = computeMtoonOutlineWidthFactor(input.targetInkPx, physicalH, mtoonRuntime);
  const vrmcSpecFactor = input.targetInkPx / physicalH;
  const halfW = physicalW * 0.5;
  const halfH = physicalH * 0.5;

  const sweep: OutlineAngleMeasurement[] = [];
  let legacyMin = Number.POSITIVE_INFINITY;
  let legacyMax = 0;
  let naiveMinRatio = Number.POSITIVE_INFINITY;
  let isoMin = Number.POSITIVE_INFINITY;
  let isoMax = 0;
  let maxDeviation = 0;
  let maxSkew = 0;

  for (let angleDeg = 0; angleDeg < 360; angleDeg += appliedSweepStepDeg) {
    const rad = (angleDeg * Math.PI) / 180;
    // 실제 스크린/뷰 공간 단위 법선 v = (vx, vy)
    const vx = Math.cos(rad);
    const vy = Math.sin(rad);

    // 실제 원근 투영 후 클립 공간 법선: proj[0][0] = proj[1][1] / aspect 이므로 X가 1/aspect로 압축됨
    const clipNx = vx / aspect;
    const clipNy = vy;
    const clipLen = Math.max(EPSILON, Math.hypot(clipNx, clipNy));
    const clipNormX = clipNx / clipLen;
    const clipNormY = clipNy / clipLen;

    // 1) 기존 toonOutlinePass: clipNorm 그대로 밀어냄 → 실제 법선 v 방향 투영 수직 두께
    const legacyDxPx = clipNormX * ndcThickness * halfW;
    const legacyDyPx = clipNormY * ndcThickness * halfH;
    const legacyPerpPx = Math.abs(legacyDxPx * vx + legacyDyPx * vy);

    // 2) 단순 clipNorm.x / aspect 보정: 이미 왜곡된 방향 때문에 45°에서 약 0.926× 수축
    const naiveDxPx = (clipNormX / aspect) * ndcThickness * halfW;
    const naiveDyPx = clipNormY * ndcThickness * halfH;
    const naivePerpPx = Math.abs(naiveDxPx * vx + naiveDyPx * vy);

    // 3) 정확한 픽셀 공간 복원 정규화: n = normalize(vec2(clipN.x * aspect, clipN.y))
    //    pos.xy += vec2(n.x / aspect, n.y) * ndcThickness * pos.w (deltaZ = 0, deltaW = 0)
    const pxNx = clipNx * aspect;
    const pxNy = clipNy;
    const pxLen = Math.max(EPSILON, Math.hypot(pxNx, pxNy));
    const unitPxX = pxNx / pxLen;
    const unitPxY = pxNy / pxLen;

    const isoNdcDx = (unitPxX / aspect) * ndcThickness;
    const isoNdcDy = unitPxY * ndcThickness;
    const isoDxPx = isoNdcDx * halfW;
    const isoDyPx = isoNdcDy * halfH;

    const isoPerpPx = isoDxPx * vx + isoDyPx * vy;
    const tangentialSkewPx = Math.abs(-isoDxPx * vy + isoDyPx * vx);

    legacyMin = Math.min(legacyMin, legacyPerpPx);
    legacyMax = Math.max(legacyMax, legacyPerpPx);
    naiveMinRatio = Math.min(naiveMinRatio, naivePerpPx / input.targetInkPx);
    isoMin = Math.min(isoMin, isoPerpPx);
    isoMax = Math.max(isoMax, isoPerpPx);
    maxDeviation = Math.max(maxDeviation, Math.abs(isoPerpPx - input.targetInkPx));
    maxSkew = Math.max(maxSkew, tangentialSkewPx);

    sweep.push({
      angleDeg: roundTo(angleDeg, 2),
      legacyPx: roundTo(legacyPerpPx, 4),
      naiveClipDivPx: roundTo(naivePerpPx, 4),
      isotropicPx: roundTo(isoPerpPx, 4),
      tangentialSkewPx: roundTo(tangentialSkewPx, 6),
    });
  }

  const legacySpreadRatio = roundTo(legacyMax / Math.max(legacyMin, EPSILON), 3);
  const isotropicSpreadRatio = roundTo(isoMax / Math.max(isoMin, EPSILON), 3);
  const isIsotropicVerified =
    Math.abs(isotropicSpreadRatio - 1) <= 1e-3 &&
    maxDeviation <= 1e-4 &&
    maxSkew <= 1e-4;

  const mtoonParityUnit =
    mtoonRuntime === "vrmc-spec-1.0"
      ? "VRMC 1.0 spec(2× clip): outlineWidthFactor = targetInkPx / physicalH, TSL ndcThickness = (targetInkPx * 2) / physicalH"
      : "pinned @pixiv/three-vrm@3.5.5(NDC 반높이): outlineWidthFactor === TSL ndcThickness === (targetInkPx * 2) / physicalH";

  return {
    viewportWidth: input.viewportWidth,
    viewportHeight: input.viewportHeight,
    devicePixelRatio: roundTo(dpr, 3),
    physicalViewportWidth: roundTo(physicalW, 2),
    physicalViewportHeight: roundTo(physicalH, 2),
    aspectRatio: roundTo(aspect, 4),
    targetInkPx: roundTo(input.targetInkPx, 3),
    unifiedThicknessFactor: roundTo(ndcThickness, 8),
    mtoonOutlineWidthFactor: roundTo(mtoonFactor, 8),
    vrmcSpecOutlineWidthFactor: roundTo(vrmcSpecFactor, 8),
    mtoonRuntime,
    inkLightingMode,
    legacyHorizontalEdgePx: roundTo(ndcThickness * halfH, 3),
    legacyVerticalEdgePx: roundTo(ndcThickness * halfW, 3),
    legacyMinPx: roundTo(legacyMin, 3),
    legacyMaxPx: roundTo(legacyMax, 3),
    legacySpreadRatio,
    naive45DegMinRatio: roundTo(naiveMinRatio, 4),
    isotropicMinPx: roundTo(isoMin, 3),
    isotropicMaxPx: roundTo(isoMax, 3),
    isotropicSpreadRatio,
    maxTangentialSkewPx: roundTo(maxSkew, 6),
    maxDeviationFromTargetPx: roundTo(maxDeviation, 6),
    isIsotropicVerified,
    appliedSweepStepDeg,
    sweep,
    tslPipelineContract: {
      threeVersionFloor: "0.184.0",
      pipelineClassName: "RenderPipeline",
      deprecatedPipelineReplaced: "PostProcessing",
      outlineNodeSignature: "outline(scene, camera, params)",
      clipSpaceCorrectionFormula:
        "n = normalize(vec2(clipN.x * aspect, clipN.y)); pos.xy += vec2(n.x / aspect, n.y) * ndcThickness * pos.w; // deltaZ = 0, deltaW = 0",
      preservesClipZAndW: true,
      toonNormalSource: "normalView",
      mtoonRuntime,
      mtoonParityUnit,
      msaaParitySamples: 4,
      rampTextureContract: {
        format: "RGBAFormat",
        type: "UnsignedByteType",
        colorSpace: "SRGBColorSpace",
        magFilter: "NearestFilter",
        minFilter: "NearestFilter",
        generateMipmaps: false,
      },
    },
  };
}

function collectSceneNodes(root: VrmSceneNodeLike): readonly VrmSceneNodeLike[] {
  const visited = new Set<VrmSceneNodeLike>();
  const collected: VrmSceneNodeLike[] = [];

  const pushNode = (node: VrmSceneNodeLike | null | undefined): void => {
    if (!node || visited.has(node)) return;
    visited.add(node);
    collected.push(node);
  };

  if (typeof root.traverse === "function") {
    root.traverse((node) => pushNode(node));
    return collected;
  }

  const stack: VrmSceneNodeLike[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    collected.push(current);
    if (Array.isArray(current.children)) {
      for (let i = current.children.length - 1; i >= 0; i -= 1) {
        const child = current.children[i];
        if (child) stack.push(child);
      }
    }
  }
  return collected;
}

/**
 * VRM WebGL MToonMaterial과 WebGPU MToonNodeMaterial의 외곽선을 screenCoordinates로 일괄 통일한다.
 * - P2-6: mode='none' 누락 머티리얼이 남아 있으면 verified=false("partial-fallback-required")를 반환.
 * - P2-7: needsUpdate=true는 outlineWidthMode가 실제로 변경될 때만 설정해 슬라이더 드래그 중 셰이더 재컴파일을 방지.
 */
export function unifyVrmMtoonOutlineMaterials(
  sceneRoot: VrmSceneNodeLike,
  options: UnifyVrmMtoonOutlineOptions,
): UnifyVrmMtoonOutlineResult {
  assertPositiveFinite("targetInkPx", options.targetInkPx);
  assertPositiveFinite("viewportHeight", options.viewportHeight);
  const dpr = options.devicePixelRatio ?? 1;
  assertPositiveFinite("devicePixelRatio", dpr);

  const physicalHeight = options.viewportHeight * dpr;
  const mtoonRuntime = options.mtoonRuntime ?? "three-vrm-3.5";
  const appliedOutlineWidthFactor = computeMtoonOutlineWidthFactor(
    options.targetInkPx,
    physicalHeight,
    mtoonRuntime,
  );
  const appliedLightingMixFactor: 0 | 1 = (options.inkLightingMode ?? "flat") === "flat" ? 0 : 1;
  const forceRecompile = options.forceRecompile === true;

  const seenMaterials = new Set<VrmMtoonLikeMaterial>();
  let convertedCount = 0;
  let webglMtoonCount = 0;
  let webgpuMtoonNodeCount = 0;
  let skippedNonOutlineCount = 0;
  let missingOutlineModeNoneCount = 0;
  let needsUpdateAppliedCount = 0;

  for (const node of collectSceneNodes(sceneRoot)) {
    const rawMaterial = node.material;
    const materials = Array.isArray(rawMaterial)
      ? rawMaterial
      : rawMaterial
        ? [rawMaterial]
        : [];

    for (const mat of materials) {
      if (!mat || seenMaterials.has(mat)) continue;
      seenMaterials.add(mat);

      const isWebglMtoon = mat.isMToonMaterial === true;
      const isWebgpuMtoon = mat.isMToonNodeMaterial === true;
      if (!isWebglMtoon && !isWebgpuMtoon) continue;

      if (mat.isOutline === true) {
        const modeChanged = mat.outlineWidthMode !== "screenCoordinates";
        mat.outlineWidthMode = "screenCoordinates";
        mat.outlineWidthFactor = appliedOutlineWidthFactor;
        mat.outlineLightingMixFactor = appliedLightingMixFactor;
        if (modeChanged || forceRecompile) {
          mat.needsUpdate = true;
          needsUpdateAppliedCount += 1;
        }
        convertedCount += 1;
        if (isWebglMtoon) webglMtoonCount += 1;
        if (isWebgpuMtoon) webgpuMtoonNodeCount += 1;
      } else {
        skippedNonOutlineCount += 1;
        if (
          mat.outlineWidthMode === "none" ||
          mat.outlineWidthMode === undefined ||
          (typeof mat.outlineWidthFactor === "number" && mat.outlineWidthFactor <= 0)
        ) {
          missingOutlineModeNoneCount += 1;
        }
      }
    }
  }

  const diagnosticsKo: string[] = [];
  const requiresFallbackHullPass = convertedCount === 0 || missingOutlineModeNoneCount > 0;
  const status: UnifyVrmMtoonOutlineResult["status"] =
    convertedCount === 0
      ? "fail-closed-zero-converted"
      : missingOutlineModeNoneCount > 0
        ? "partial-fallback-required"
        : "unified";
  const verified = status === "unified";

  if (status === "fail-closed-zero-converted") {
    diagnosticsKo.push(
      "변환된 외곽선 머티리얼이 0건입니다(fail-closed). 원본 VRM이 outlineWidthMode='none'으로 출고되었을 수 있어 등방 후면 헐 패스 대체가 필요합니다.",
    );
  } else if (status === "partial-fallback-required") {
    diagnosticsKo.push(
      `${convertedCount}건은 screenCoordinates로 통일했으나 외곽선 비활성(mode='none') 표면 ${missingOutlineModeNoneCount}건이 남아 보조 등방 헐 패스가 필요합니다.`,
    );
  } else {
    diagnosticsKo.push(
      `총 ${convertedCount}건(WebGL ${webglMtoonCount} · WebGPU 노드 ${webgpuMtoonNodeCount})을 screenCoordinates(${mtoonRuntime})로 통일했습니다(재컴파일 ${needsUpdateAppliedCount}건).`,
    );
  }

  return {
    verified,
    status,
    convertedCount,
    webglMtoonCount,
    webgpuMtoonNodeCount,
    skippedNonOutlineCount,
    missingOutlineModeNoneCount,
    requiresFallbackHullPass,
    mtoonRuntime,
    appliedOutlineWidthFactor: roundTo(appliedOutlineWidthFactor, 8),
    appliedLightingMixFactor,
    needsUpdateAppliedCount,
    diagnosticsKo,
  };
}

/**
 * 뷰포트 리사이즈 및 DPR 변경 시 MToon outlineWidthFactor uniform을 재컴파일 없이 동기화한다(P2-8).
 */
export function createViewportOutlineSyncController(
  sceneRoot: VrmSceneNodeLike,
  initialOptions: UnifyVrmMtoonOutlineOptions,
): ViewportOutlineSyncController {
  let currentTargetInkPx = initialOptions.targetInkPx;
  let currentHeight = initialOptions.viewportHeight;
  let currentDpr = initialOptions.devicePixelRatio ?? 1;
  let disposed = false;

  let latestResult = unifyVrmMtoonOutlineMaterials(sceneRoot, initialOptions);

  const updateViewport = (
    _cssWidth: number,
    cssHeight: number,
    devicePixelRatio = currentDpr,
    targetInkPx = currentTargetInkPx,
  ): UnifyVrmMtoonOutlineResult => {
    if (disposed) return latestResult;
    currentHeight = cssHeight;
    currentDpr = devicePixelRatio;
    currentTargetInkPx = targetInkPx;
    latestResult = unifyVrmMtoonOutlineMaterials(sceneRoot, {
      ...initialOptions,
      targetInkPx: currentTargetInkPx,
      viewportHeight: currentHeight,
      devicePixelRatio: currentDpr,
      forceRecompile: false,
    });
    return latestResult;
  };

  return {
    getLatestResult: () => latestResult,
    updateViewport,
    dispose: () => {
      disposed = true;
    },
  };
}
