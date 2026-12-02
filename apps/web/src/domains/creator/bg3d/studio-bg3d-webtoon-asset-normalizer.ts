/**
 * 외부 AI 3D 생성기·Blender·SketchUp GLB 에셋을 웹툰 제작 규격으로 자동 진단·정규화하는 순수 모듈.
 *
 * - Three.js·Babylon.js 의존성 없이 GLB 바이너리 헤더와 JSON 청크를 직접 파싱한다.
 * - 바닥 접지(Y=0), 실측 웹툰 스케일(소품·캐릭터·실내 공간), 기기별 삼각형·재질 예산,
 *   원클릭 웹툰 선화·명암 프리셋 3종을 계산한다.
 */

import {
  diagnoseStudioBg3dGlbUnitAndAxis,
  type StudioBg3dGlbUnitAxisReport,
} from "./studio-bg3d-glb-unit-axis-diagnostics";
import type { StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document-types";

export type WebtoonAssetScaleCategory = "prop" | "character" | "room";
export type WebtoonAssetDeviceProfile = "mobile" | "desktop";
export type WebtoonAssetBudgetStatus = "ready" | "caution" | "over-budget";
export type WebtoonNprQuickLookId =
  | "crisp-ink"
  | "watercolor-pastel"
  | "dramatic-backlight";

export interface WebtoonScaleCategorySpec {
  readonly id: WebtoonAssetScaleCategory;
  readonly labelKo: string;
  readonly hintKo: string;
  readonly targetHeightMeters: number;
  readonly comfortMinMeters: number;
  readonly comfortMaxMeters: number;
}

export const WEBTOON_ASSET_SCALE_CATEGORIES: readonly WebtoonScaleCategorySpec[] = Object.freeze([
  Object.freeze({
    id: "prop",
    labelKo: "소품",
    hintKo: "무기·식기·책상 위 물건 (약 0.45m 기준)",
    targetHeightMeters: 0.45,
    comfortMinMeters: 0.08,
    comfortMaxMeters: 1.25,
  }),
  Object.freeze({
    id: "character",
    labelKo: "캐릭터",
    hintKo: "인물·마네킹·전신 모델 (약 1.68m 기준)",
    targetHeightMeters: 1.68,
    comfortMinMeters: 1.4,
    comfortMaxMeters: 2.0,
  }),
  Object.freeze({
    id: "room",
    labelKo: "실내 공간",
    hintKo: "방·카페·복도·배경 세트 (천장 3.2m 기준)",
    targetHeightMeters: 3.2,
    comfortMinMeters: 2.2,
    comfortMaxMeters: 9.0,
  }),
]);

export interface WebtoonNprQuickLookPreset {
  readonly id: WebtoonNprQuickLookId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly inkLineWeightPx: number;
  readonly toneBandCount: 3 | 4;
  readonly linePatch: Partial<StudioBg3dLineOutputSettings>;
  readonly tonePatch: Partial<StudioBg3dToneOutputSettings>;
  readonly atmospherePresetId: StudioBg3dWebtoonAtmospherePresetId | null;
}

export const WEBTOON_NPR_QUICK_LOOK_PRESETS: readonly WebtoonNprQuickLookPreset[] = Object.freeze([
  Object.freeze({
    id: "crisp-ink",
    labelKo: "크리스프 잉크 선화",
    summaryKo: "1.6px 또렷한 외곽선과 3단 셀 명암으로 배경과 인물 선을 맞춰요.",
    inkLineWeightPx: 1.6,
    toneBandCount: 3,
    linePatch: Object.freeze({
      enabled: true,
      widthPx: 1.6,
      depthEnabled: true,
      depthOutlineOnly: true,
      textureLineEnabled: false,
      interiorSuppressionEnabled: true,
      interiorSuppressionStrength: 0.55,
    }),
    tonePatch: Object.freeze({
      mode: "cel",
      type: "color",
      levels: 3,
      opacity: 0.9,
    }),
    atmospherePresetId: null,
  }),
  Object.freeze({
    id: "watercolor-pastel",
    labelKo: "수채 파스텔 배경",
    summaryKo: "1.3px 부드러운 선과 4단 밝은 명암, 화사한 아침 채광을 적용해요.",
    inkLineWeightPx: 1.3,
    toneBandCount: 4,
    linePatch: Object.freeze({
      enabled: true,
      widthPx: 1.3,
      depthEnabled: true,
      depthOutlineOnly: true,
      textureLineEnabled: false,
      interiorSuppressionEnabled: true,
      interiorSuppressionStrength: 0.7,
    }),
    tonePatch: Object.freeze({
      mode: "cel",
      type: "color",
      levels: 4,
      opacity: 0.78,
    }),
    atmospherePresetId: "morning",
  }),
  Object.freeze({
    id: "dramatic-backlight",
    labelKo: "드라마틱 역광 컷",
    summaryKo: "2.0px 굵은 선화와 3단 고대비 명암, 강렬한 역광 분위기를 한 번에 입혀요.",
    inkLineWeightPx: 2.0,
    toneBandCount: 3,
    linePatch: Object.freeze({
      enabled: true,
      widthPx: 2.0,
      depthEnabled: true,
      depthOutlineOnly: true,
      textureLineEnabled: false,
      interiorSuppressionEnabled: true,
      interiorSuppressionStrength: 0.45,
    }),
    tonePatch: Object.freeze({
      mode: "cel",
      type: "color",
      levels: 3,
      opacity: 0.95,
    }),
    atmospherePresetId: "backlight",
  }),
]);

export function getWebtoonNprQuickLookPreset(
  id: WebtoonNprQuickLookId,
): WebtoonNprQuickLookPreset {
  return (
    WEBTOON_NPR_QUICK_LOOK_PRESETS.find((item) => item.id === id) ??
    WEBTOON_NPR_QUICK_LOOK_PRESETS[0]!
  );
}

export interface GlbBinaryInspectionSuccess {
  readonly ok: true;
  readonly byteSize: number;
  readonly meshCount: number;
  readonly nodeCount: number;
  readonly materialCount: number;
  readonly triangleCount: number;
  readonly nodeNames: readonly string[];
  readonly hasBounds: boolean;
  readonly rawBoundsMin: readonly [number, number, number];
  readonly rawBoundsMax: readonly [number, number, number];
  readonly rawSize: readonly [number, number, number];
  readonly unitAxisReport: StudioBg3dGlbUnitAxisReport;
}

export interface GlbBinaryInspectionFailure {
  readonly ok: false;
  readonly code: "too-small" | "invalid-magic" | "unsupported-version" | "missing-json" | "invalid-json";
  readonly messageKo: string;
}

export type GlbBinaryInspectionResult =
  | GlbBinaryInspectionSuccess
  | GlbBinaryInspectionFailure;

export interface WebtoonAssetNormalizationPlan {
  readonly category: WebtoonAssetScaleCategory;
  readonly deviceProfile: WebtoonAssetDeviceProfile;
  readonly scaleFactor: number;
  readonly normalizedSizeMeters: readonly [number, number, number];
  readonly floorGroundOffsetY: number;
  readonly needsFloorGrounding: boolean;
  readonly recommendedXRotationDeg: number;
  readonly budgetStatus: WebtoonAssetBudgetStatus;
  readonly budgetBadgeKo: string;
  readonly budgetLimits: {
    readonly maxTriangles: number;
    readonly maxMaterials: number;
    readonly maxFileBytes: number;
  };
  readonly warningsKo: readonly string[];
  readonly summaryKo: string;
}

const GLB_HEADER_BYTES = 12;
const GLB_CHUNK_HEADER_BYTES = 8;
const GLB_MAGIC = 0x46546c67;
const GLB_VERSION_2 = 2;
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a;

interface GltfPrimitiveLike {
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly indices?: unknown;
  readonly mode?: unknown;
}

interface GltfAccessorLike {
  readonly count?: unknown;
  readonly min?: unknown;
  readonly max?: unknown;
}

interface GltfMeshLike {
  readonly primitives?: unknown;
}

interface GltfNodeLike {
  readonly name?: unknown;
}

interface GltfRootLike {
  readonly accessors?: unknown;
  readonly materials?: unknown;
  readonly meshes?: unknown;
  readonly nodes?: unknown;
}

function asArray<T>(value: unknown): readonly T[] {
  return Array.isArray(value) ? (value as readonly T[]) : [];
}

function isVec3Numbers(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    typeof value[0] === "number" && Number.isFinite(value[0]) &&
    typeof value[1] === "number" && Number.isFinite(value[1]) &&
    typeof value[2] === "number" && Number.isFinite(value[2])
  );
}

function roundMeters(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundScaleFactor(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function countPrimitiveTriangles(
  primitive: GltfPrimitiveLike,
  accessors: readonly GltfAccessorLike[],
): number {
  const mode = typeof primitive.mode === "number" ? primitive.mode : 4;
  // glTF primitive modes: 4=TRIANGLES, 5=TRIANGLE_STRIP, 6=TRIANGLE_FAN
  if (mode !== 4 && mode !== 5 && mode !== 6) return 0;

  let elementCount = 0;
  if (typeof primitive.indices === "number" && Number.isInteger(primitive.indices)) {
    const acc = accessors[primitive.indices];
    if (typeof acc?.count === "number" && Number.isFinite(acc.count) && acc.count > 0) {
      elementCount = acc.count;
    }
  } else if (primitive.attributes && typeof primitive.attributes.POSITION === "number") {
    const acc = accessors[primitive.attributes.POSITION];
    if (typeof acc?.count === "number" && Number.isFinite(acc.count) && acc.count > 0) {
      elementCount = acc.count;
    }
  }

  if (elementCount < 3) return 0;
  if (mode === 4) return Math.floor(elementCount / 3);
  return Math.max(0, elementCount - 2);
}

/**
 * 바이너리 GLB 헤더와 JSON 청크를 안전하게 검사해 삼각형 수, 재질 수, 원본 치수, 단위·축 진단을 추출한다.
 */
export function parseGlbBinaryInspection(
  bytes: Uint8Array,
): GlbBinaryInspectionResult {
  if (bytes.byteLength < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES) {
    return {
      ok: false,
      code: "too-small",
      messageKo: "GLB 파일 크기가 너무 작거나 손상되어 구조를 읽을 수 없어요.",
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    return {
      ok: false,
      code: "invalid-magic",
      messageKo: "표준 바이너리 GLB 파일이 아니에요. .glb 확장자 파일을 선택해 주세요.",
    };
  }

  const version = view.getUint32(4, true);
  if (version !== GLB_VERSION_2) {
    return {
      ok: false,
      code: "unsupported-version",
      messageKo: `지원하지 않는 GLB 버전(${version})이에요. glTF 2.0(.glb)으로 내보내 주세요.`,
    };
  }

  const jsonLength = view.getUint32(GLB_HEADER_BYTES, true);
  const jsonType = view.getUint32(GLB_HEADER_BYTES + 4, true);
  const jsonStart = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES;
  const jsonEnd = jsonStart + jsonLength;
  if (jsonType !== GLB_JSON_CHUNK_TYPE || jsonLength === 0 || jsonEnd > bytes.byteLength) {
    return {
      ok: false,
      code: "missing-json",
      messageKo: "GLB 내부 장면 정보를 찾지 못했어요. 파일이 완전히 저장됐는지 확인해 주세요.",
    };
  }

  let parsed: GltfRootLike;
  try {
    const text = new TextDecoder("utf-8").decode(bytes.subarray(jsonStart, jsonEnd));
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("not-object");
    }
    parsed = raw as GltfRootLike;
  } catch {
    return {
      ok: false,
      code: "invalid-json",
      messageKo: "GLB 장면 정보가 손상되어 읽을 수 없어요.",
    };
  }

  const accessors = asArray<GltfAccessorLike>(parsed.accessors);
  const meshes = asArray<GltfMeshLike>(parsed.meshes);
  const nodes = asArray<GltfNodeLike>(parsed.nodes);
  const materials = asArray<unknown>(parsed.materials);

  let triangleCount = 0;
  let hasBounds = false;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const mesh of meshes) {
    const primitives = asArray<GltfPrimitiveLike>(mesh.primitives);
    for (const primitive of primitives) {
      triangleCount += countPrimitiveTriangles(primitive, accessors);
      const posIndex = primitive.attributes?.POSITION;
      if (typeof posIndex === "number" && Number.isInteger(posIndex)) {
        const posAccessor = accessors[posIndex];
        if (posAccessor && isVec3Numbers(posAccessor.min) && isVec3Numbers(posAccessor.max)) {
          hasBounds = true;
          minX = Math.min(minX, posAccessor.min[0]);
          minY = Math.min(minY, posAccessor.min[1]);
          minZ = Math.min(minZ, posAccessor.min[2]);
          maxX = Math.max(maxX, posAccessor.max[0]);
          maxY = Math.max(maxY, posAccessor.max[1]);
          maxZ = Math.max(maxZ, posAccessor.max[2]);
        }
      }
    }
  }

  const rawBoundsMin: readonly [number, number, number] = hasBounds
    ? [roundMeters(minX), roundMeters(minY), roundMeters(minZ)]
    : [0, 0, 0];
  const rawBoundsMax: readonly [number, number, number] = hasBounds
    ? [roundMeters(maxX), roundMeters(maxY), roundMeters(maxZ)]
    : [0, 0, 0];
  const rawSize: readonly [number, number, number] = hasBounds
    ? [
        roundMeters(Math.max(0, maxX - minX)),
        roundMeters(Math.max(0, maxY - minY)),
        roundMeters(Math.max(0, maxZ - minZ)),
      ]
    : [0, 0, 0];

  const nodeNames = nodes
    .map((node) => (typeof node?.name === "string" ? node.name.trim() : ""))
    .filter((name) => name.length > 0);

  const unitAxisReport = diagnoseStudioBg3dGlbUnitAndAxis({
    rawSize,
    rawMinY: rawBoundsMin[1],
    nodeNames,
  });

  return Object.freeze({
    ok: true,
    byteSize: bytes.byteLength,
    meshCount: meshes.length,
    nodeCount: nodes.length,
    materialCount: Math.max(materials.length, meshes.length > 0 ? 1 : 0),
    triangleCount,
    nodeNames: Object.freeze(nodeNames),
    hasBounds,
    rawBoundsMin,
    rawBoundsMax,
    rawSize,
    unitAxisReport,
  });
}

function getBudgetLimits(profile: WebtoonAssetDeviceProfile) {
  return profile === "mobile"
    ? Object.freeze({
        maxTriangles: 150_000,
        maxMaterials: 4,
        maxFileBytes: 6 * 1024 * 1024,
      })
    : Object.freeze({
        maxTriangles: 500_000,
        maxMaterials: 8,
        maxFileBytes: 20 * 1024 * 1024,
      });
}

/**
 * GLB 분석 결과와 창작자가 고른 용도(소품·캐릭터·실내 공간)를 바탕으로
 * 바닥 Y=0 접지 오프셋, 웹툰 실측 배율, 예산 등급, 한국어 처방을 산출한다.
 */
export function computeWebtoonAssetNormalizationPlan(
  inspection: GlbBinaryInspectionSuccess,
  category: WebtoonAssetScaleCategory,
  deviceProfile: WebtoonAssetDeviceProfile = "desktop",
): WebtoonAssetNormalizationPlan {
  const spec =
    WEBTOON_ASSET_SCALE_CATEGORIES.find((item) => item.id === category) ??
    WEBTOON_ASSET_SCALE_CATEGORIES[0]!;
  const limits = getBudgetLimits(deviceProfile);

  const unitFactor = inspection.unitAxisReport.recommendedScaleFactor;
  const zUpRotated = inspection.unitAxisReport.recommendedXRotationDeg === -90;

  // Z-up으로 누운 모델은 회전 보정 후 Z 크기가 실제 높이(Y)가 된다.
  const effectiveHeightAfterUnit = zUpRotated
    ? inspection.rawSize[2] * unitFactor
    : inspection.rawSize[1] * unitFactor;
  const effectiveMaxAfterUnit = Math.max(
    inspection.rawSize[0] * unitFactor,
    inspection.rawSize[1] * unitFactor,
    inspection.rawSize[2] * unitFactor,
  );
  const referenceExtent = effectiveHeightAfterUnit > 1e-4
    ? effectiveHeightAfterUnit
    : effectiveMaxAfterUnit;

  let categoryFactor = 1;
  if (
    referenceExtent > 1e-4 &&
    (referenceExtent < spec.comfortMinMeters || referenceExtent > spec.comfortMaxMeters)
  ) {
    categoryFactor = spec.targetHeightMeters / referenceExtent;
  }

  const scaleFactor = roundScaleFactor(
    Math.max(0.00001, Math.min(1000, unitFactor * categoryFactor)),
  );
  const normalizedSizeMeters: readonly [number, number, number] = zUpRotated
    ? [
        roundMeters(inspection.rawSize[0] * scaleFactor),
        roundMeters(inspection.rawSize[2] * scaleFactor),
        roundMeters(inspection.rawSize[1] * scaleFactor),
      ]
    : [
        roundMeters(inspection.rawSize[0] * scaleFactor),
        roundMeters(inspection.rawSize[1] * scaleFactor),
        roundMeters(inspection.rawSize[2] * scaleFactor),
      ];

  const scaledMinY = (zUpRotated ? -inspection.rawBoundsMax[2] : inspection.rawBoundsMin[1]) * scaleFactor;
  const floorGroundOffsetY = roundMeters(-scaledMinY);
  const needsFloorGrounding = Math.abs(floorGroundOffsetY) >= 0.005;

  const warningsKo: string[] = [];
  let overBudget = false;
  let caution = false;

  if (inspection.triangleCount > limits.maxTriangles) {
    overBudget = true;
    warningsKo.push(
      `면 수(${inspection.triangleCount.toLocaleString("ko-KR")}면)가 ${deviceProfile === "mobile" ? "모바일" : "데스크톱"} 권장 상한(${limits.maxTriangles.toLocaleString("ko-KR")}면)을 넘어요. 경량화 후 배치하면 끊김을 줄일 수 있어요.`,
    );
  } else if (inspection.triangleCount > limits.maxTriangles * 0.75) {
    caution = true;
    warningsKo.push(
      `면 수(${inspection.triangleCount.toLocaleString("ko-KR")}면)가 권장 상한의 75%를 넘어요. 한 장면에 여러 개 복제할 때는 주의해 주세요.`,
    );
  }

  if (inspection.materialCount > limits.maxMaterials) {
    caution = true;
    warningsKo.push(
      `재질 슬롯(${inspection.materialCount}개)이 권장(${limits.maxMaterials}개 이하)보다 많아요. 비슷한 재질을 합치면 렌더링이 더 빨라져요.`,
    );
  }

  if (inspection.byteSize > limits.maxFileBytes) {
    overBudget = true;
    const sizeMb = (inspection.byteSize / (1024 * 1024)).toFixed(1);
    const maxMb = (limits.maxFileBytes / (1024 * 1024)).toFixed(0);
    warningsKo.push(`파일 용량(${sizeMb}MB)이 권장 상한(${maxMb}MB)을 초과했어요.`);
  }

  if (inspection.unitAxisReport.hasWarning) {
    warningsKo.push(inspection.unitAxisReport.guidanceKo);
  }

  const budgetStatus: WebtoonAssetBudgetStatus = overBudget
    ? "over-budget"
    : caution
      ? "caution"
      : "ready";
  const budgetBadgeKo =
    budgetStatus === "ready"
      ? "웹툰 즉시 배치 가능"
      : budgetStatus === "caution"
        ? "경량화 권장"
        : "예산 초과 · 면 수 점검";

  const scaleSummary = Math.abs(scaleFactor - 1) >= 0.01
    ? `${scaleFactor}배 크기 자동 맞춤`
    : "원본 실측 크기 유지";
  const groundSummary = needsFloorGrounding
    ? `바닥 높이 ${floorGroundOffsetY >= 0 ? "+" : ""}${floorGroundOffsetY}m 보정(Y=0 접지)`
    : "바닥 Y=0 접지 완료";
  const summaryKo = `${spec.labelKo} 규격(${normalizedSizeMeters[1]}m 높이) · ${scaleSummary} · ${groundSummary}`;

  return Object.freeze({
    category,
    deviceProfile,
    scaleFactor,
    normalizedSizeMeters,
    floorGroundOffsetY,
    needsFloorGrounding,
    recommendedXRotationDeg: inspection.unitAxisReport.recommendedXRotationDeg,
    budgetStatus,
    budgetBadgeKo,
    budgetLimits: limits,
    warningsKo: Object.freeze(warningsKo),
    summaryKo,
  });
}

/**
 * 번들된 히어로 GLB URL을 표준 검증 경로(`importModelFiles`)로 넘길 수 있는 `File`로 내려받는다.
 */
export async function fetchHeroGlbAsVerifiedFile(
  asset: { readonly id: string; readonly glbUrl: string },
  fetcher: typeof fetch = globalThis.fetch,
  signal?: AbortSignal,
): Promise<File> {
  if (typeof fetcher !== "function") {
    throw new Error("네트워크 파일 요청 기능을 사용할 수 없어요.");
  }
  const response = await fetcher(asset.glbUrl, {
    credentials: "same-origin",
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new Error(`3D 히어로 세트 파일을 불러오지 못했어요 (HTTP ${response.status}).`);
  }
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const inspected = parseGlbBinaryInspection(bytes);
  if (!inspected.ok) {
    throw new Error(inspected.messageKo);
  }
  return new File([buffer], `${asset.id}.glb`, { type: "model/gltf-binary" });
}
