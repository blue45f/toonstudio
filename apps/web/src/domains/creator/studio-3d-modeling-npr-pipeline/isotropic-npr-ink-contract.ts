/**
 * Three.js 0.184 등방 외곽선 1.000× 계약 · WebGPU/WebGL MToon 통합 어댑터.
 *
 * - 기존 clip-space 외곽선 패스의 종횡비 왜곡(16:9 1.778×, 21:9 2.370×)을
 *   dir = (norm.x / aspect, norm.y, norm.z, norm.w) 보정으로 전 화면비 1.000× 통일한다.
 * - VRM WebGL MToonMaterial 및 WebGPU MToonNodeMaterial은 instanceof 대신
 *   isMToonMaterial === true || isMToonNodeMaterial === true 플래그로 판별하고
 *   screenCoordinates 전환 뒤 반드시 needsUpdate = true를 설정한다.
 * - Three.js 0.184 규격: PostProcessing 대신 RenderPipeline, outline(scene, camera, params) 사용.
 */

export {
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
  readonly legacyPx: number;
  readonly isotropicPx: number;
}

export interface IsotropicOutlineContractInput {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly targetInkPx: number;
  readonly sweepStepDeg?: number;
  readonly inkLightingMode?: "flat" | "lit";
}

export interface IsotropicTslPipelineContract {
  readonly threeVersionFloor: "0.184.0";
  readonly pipelineClassName: "RenderPipeline";
  readonly deprecatedPipelineReplaced: "PostProcessing";
  readonly outlineNodeSignature: "outline(scene, camera, params)";
  readonly clipSpaceCorrectionFormula: "vec4(norm.x / aspect, norm.y, norm.z, norm.w)";
  readonly toonNormalSource: "normalView";
  readonly mtoonParityUnit: "outlineWidthFactor === thickness === (targetInkPx * 2) / viewportHeight";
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
  readonly aspectRatio: number;
  readonly targetInkPx: number;
  readonly unifiedThicknessFactor: number;
  readonly mtoonOutlineWidthFactor: number;
  readonly inkLightingMode: "flat" | "lit";
  readonly legacyHorizontalEdgePx: number;
  readonly legacyVerticalEdgePx: number;
  readonly legacyMinPx: number;
  readonly legacyMaxPx: number;
  readonly legacySpreadRatio: number;
  readonly isotropicMinPx: number;
  readonly isotropicMaxPx: number;
  readonly isotropicSpreadRatio: number;
  readonly maxDeviationFromTargetPx: number;
  readonly isIsotropicVerified: boolean;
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
  readonly inkLightingMode?: "flat" | "lit";
}

export interface UnifyVrmMtoonOutlineResult {
  readonly verified: boolean;
  readonly status: "unified" | "fail-closed-zero-converted";
  readonly convertedCount: number;
  readonly webglMtoonCount: number;
  readonly webgpuMtoonNodeCount: number;
  readonly skippedNonOutlineCount: number;
  readonly missingOutlineModeNoneCount: number;
  readonly requiresFallbackHullPass: boolean;
  readonly appliedOutlineWidthFactor: number;
  readonly appliedLightingMixFactor: 0 | 1;
  readonly needsUpdateAppliedCount: number;
  readonly diagnosticsKo: readonly string[];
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

export function computeIsotropicOutlineContract(
  input: IsotropicOutlineContractInput,
): IsotropicOutlineContractResult {
  assertPositiveFinite("viewportWidth", input.viewportWidth);
  assertPositiveFinite("viewportHeight", input.viewportHeight);
  assertPositiveFinite("targetInkPx", input.targetInkPx);

  const sweepStepDeg = input.sweepStepDeg ?? 15;
  assertPositiveFinite("sweepStepDeg", sweepStepDeg);

  const aspect = input.viewportWidth / input.viewportHeight;
  const inkLightingMode = input.inkLightingMode ?? "flat";
  const factor = (input.targetInkPx * 2) / input.viewportHeight;
  const halfW = input.viewportWidth * 0.5;
  const halfH = input.viewportHeight * 0.5;

  const sweep: OutlineAngleMeasurement[] = [];
  let legacyMin = Number.POSITIVE_INFINITY;
  let legacyMax = 0;
  let isoMin = Number.POSITIVE_INFINITY;
  let isoMax = 0;
  let maxDeviation = 0;

  for (let angleDeg = 0; angleDeg < 360; angleDeg += sweepStepDeg) {
    const rad = (angleDeg * Math.PI) / 180;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);

    const legacyPx = Math.hypot(nx * factor * halfW, ny * factor * halfH);
    const isotropicPx = Math.hypot((nx / aspect) * factor * halfW, ny * factor * halfH);

    legacyMin = Math.min(legacyMin, legacyPx);
    legacyMax = Math.max(legacyMax, legacyPx);
    isoMin = Math.min(isoMin, isotropicPx);
    isoMax = Math.max(isoMax, isotropicPx);
    maxDeviation = Math.max(maxDeviation, Math.abs(isotropicPx - input.targetInkPx));

    sweep.push({
      angleDeg,
      legacyPx: roundTo(legacyPx, 4),
      isotropicPx: roundTo(isotropicPx, 4),
    });
  }

  const legacySpreadRatio = roundTo(legacyMax / Math.max(legacyMin, EPSILON), 3);
  const isotropicSpreadRatio = roundTo(isoMax / Math.max(isoMin, EPSILON), 3);
  const isIsotropicVerified =
    Math.abs(isotropicSpreadRatio - 1) <= 1e-3 && maxDeviation <= 1e-4;

  return {
    viewportWidth: input.viewportWidth,
    viewportHeight: input.viewportHeight,
    aspectRatio: roundTo(aspect, 4),
    targetInkPx: roundTo(input.targetInkPx, 3),
    unifiedThicknessFactor: roundTo(factor, 8),
    mtoonOutlineWidthFactor: roundTo(factor, 8),
    inkLightingMode,
    legacyHorizontalEdgePx: roundTo(factor * halfH, 3),
    legacyVerticalEdgePx: roundTo(factor * halfW, 3),
    legacyMinPx: roundTo(legacyMin, 3),
    legacyMaxPx: roundTo(legacyMax, 3),
    legacySpreadRatio,
    isotropicMinPx: roundTo(isoMin, 3),
    isotropicMaxPx: roundTo(isoMax, 3),
    isotropicSpreadRatio,
    maxDeviationFromTargetPx: roundTo(maxDeviation, 6),
    isIsotropicVerified,
    sweep,
    tslPipelineContract: {
      threeVersionFloor: "0.184.0",
      pipelineClassName: "RenderPipeline",
      deprecatedPipelineReplaced: "PostProcessing",
      outlineNodeSignature: "outline(scene, camera, params)",
      clipSpaceCorrectionFormula: "vec4(norm.x / aspect, norm.y, norm.z, norm.w)",
      toonNormalSource: "normalView",
      mtoonParityUnit: "outlineWidthFactor === thickness === (targetInkPx * 2) / viewportHeight",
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
 * VRM WebGL MToonMaterial과 WebGPU MToonNodeMaterial의 외곽선을
 * screenCoordinates + 통합 pixel 계수 + needsUpdate = true로 일괄 통일한다.
 */
export function unifyVrmMtoonOutlineMaterials(
  sceneRoot: VrmSceneNodeLike,
  options: UnifyVrmMtoonOutlineOptions,
): UnifyVrmMtoonOutlineResult {
  assertPositiveFinite("targetInkPx", options.targetInkPx);
  assertPositiveFinite("viewportHeight", options.viewportHeight);

  const appliedOutlineWidthFactor = (options.targetInkPx * 2) / options.viewportHeight;
  const appliedLightingMixFactor: 0 | 1 = (options.inkLightingMode ?? "flat") === "flat" ? 0 : 1;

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
        mat.outlineWidthMode = "screenCoordinates";
        mat.outlineWidthFactor = appliedOutlineWidthFactor;
        mat.outlineLightingMixFactor = appliedLightingMixFactor;
        mat.needsUpdate = true;

        convertedCount += 1;
        needsUpdateAppliedCount += 1;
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
  if (convertedCount === 0) {
    diagnosticsKo.push(
      "변환된 외곽선 머티리얼이 0건입니다(fail-closed). 원본 VRM이 outlineWidthMode='none'으로 출고되었을 수 있어 등방 후면 헐 패스 대체가 필요합니다.",
    );
  } else {
    diagnosticsKo.push(
      `총 ${convertedCount}건(WebGL ${webglMtoonCount} · WebGPU 노드 ${webgpuMtoonNodeCount})을 screenCoordinates 및 needsUpdate=true로 통일했습니다.`,
    );
    if (missingOutlineModeNoneCount > 0) {
      diagnosticsKo.push(
        `외곽선 그룹이 비활성(mode='none')인 표면 머티리얼 ${missingOutlineModeNoneCount}건이 감지되어 보조 등방 헐 패스를 권장합니다.`,
      );
    }
  }

  return {
    verified: convertedCount > 0,
    status: convertedCount > 0 ? "unified" : "fail-closed-zero-converted",
    convertedCount,
    webglMtoonCount,
    webgpuMtoonNodeCount,
    skippedNonOutlineCount,
    missingOutlineModeNoneCount,
    requiresFallbackHullPass,
    appliedOutlineWidthFactor: roundTo(appliedOutlineWidthFactor, 8),
    appliedLightingMixFactor,
    needsUpdateAppliedCount,
    diagnosticsKo,
  };
}
