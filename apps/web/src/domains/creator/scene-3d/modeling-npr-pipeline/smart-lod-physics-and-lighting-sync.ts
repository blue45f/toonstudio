/**
 * Smart LOD·KTX2 VRAM 예산 선택기 · 물리 프록시 콜라이더 생성기 및
 * 2D 컷 조명 DNA · 8개 언어 `LOCALE_SIGN_*` UV 슬롯 · 시맨틱 3D 에셋 검색 배럴 모듈.
 */

import type { Vec3Tuple } from "./parametric-3d-kitbash-editor";

export {
  GLOBAL_SIGNAGE_LOCALES,
  LOCALE_SIGN_SLOT_PATTERN,
  resolveLocaleSignageSlots,
  scoreSemantic3dAssets,
  syncLightingDnaFrom2dCut,
  type Cut2dLightingDnaInput,
  type GlobalSignageLocale,
  type LightingDnaSyncResult,
  type LocaleSignageResolutionInput,
  type LocaleSignageResolutionResult,
  type LocaleSignageSlotInput,
  type ResolvedLocaleSignageSlot,
  type SeasonalSkinMoodId,
  type Semantic3dAssetMatch,
  type Semantic3dAssetQuery,
  type Semantic3dAssetRecord,
} from "./lighting-dna-and-locale-signage-sync";

export type PhysicsAssetCategory = "furniture" | "door" | "wall-panel" | "prop" | "character-prop";
export type PhysicsColliderShape = "obb" | "capsule" | "convex-hull";
export type SmartLodTier = "LOD0" | "LOD1" | "LOD2";
export type SmartLodDeviceTarget = "mobile-60fps" | "desktop-studio";
export type Ktx2CompressionMode = "uastc" | "etc1s";

export const MIN_STRUCTURAL_WALL_THICKNESS_M = 0.02;
export const MIN_PROP_WALL_THICKNESS_M = 0.005;
export const MAX_ALLOWED_PENETRATION_M = 0.002;
export const MAX_CONVEX_HULL_PROXY_VERTICES = 32;

export const SMART_LOD_DEVICE_BUDGETS: Readonly<Record<SmartLodDeviceTarget, {
  readonly maxTriangles: number;
  readonly maxVramMb: number;
  readonly maxTextureResPx: number;
  readonly targetFrameMs: number;
}>> = Object.freeze({
  "mobile-60fps": { maxTriangles: 150_000, maxVramMb: 96, maxTextureResPx: 1024, targetFrameMs: 16.67 },
  "desktop-studio": { maxTriangles: 500_000, maxVramMb: 384, maxTextureResPx: 2048, targetFrameMs: 16.67 },
});

export interface PhysicsColliderAssetInput {
  readonly assetId: string;
  readonly category: PhysicsAssetCategory;
  readonly boundsMin: Vec3Tuple;
  readonly boundsMax: Vec3Tuple;
  readonly rotationYDeg?: number;
  readonly preferredShape?: "auto" | PhysicsColliderShape;
  readonly sampleVertexCount?: number;
}

export interface PhysicsProxyCollider {
  readonly assetId: string;
  readonly category: PhysicsAssetCategory;
  readonly shape: PhysicsColliderShape;
  readonly center: Vec3Tuple;
  readonly halfExtents: Vec3Tuple;
  readonly rotationYDeg: number;
  readonly volumeM3: number;
  readonly minThicknessM: number;
  readonly wallThicknessRisk: boolean;
  readonly floorPenetrationRisk: boolean;
  readonly capsuleRadiusM?: number;
  readonly capsuleHeightM?: number;
  readonly convexHullVertexBudget?: number;
}

export interface ColliderPenetrationIssue {
  readonly assetA: string;
  readonly assetB: string;
  readonly penetrationDepthM: number;
}

export interface PhysicsProxySceneResult {
  readonly colliders: readonly PhysicsProxyCollider[];
  readonly penetrationIssues: readonly ColliderPenetrationIssue[];
  readonly wallThicknessRiskCount: number;
  readonly floorPenetrationCount: number;
  readonly passedPhysicsGate: boolean;
  readonly summaryKo: string;
}

export interface SmartLodAssetInput {
  readonly assetId: string;
  readonly baseTriangles: number;
  readonly screenCoverageRatio: number;
  readonly textureCount: number;
  readonly preferredKtx2Mode?: Ktx2CompressionMode;
}

export interface SmartLodAssetDecision {
  readonly assetId: string;
  readonly assignedLod: SmartLodTier;
  readonly effectiveTriangles: number;
  readonly textureResPx: number;
  readonly ktx2Mode: Ktx2CompressionMode;
  readonly ktx2VramMb: number;
  readonly uncompressedVramMb: number;
  readonly wasDowngradedForBudget: boolean;
}

export interface SmartLodBudgetInput {
  readonly deviceTarget: SmartLodDeviceTarget;
  readonly assets: readonly SmartLodAssetInput[];
}

export interface SmartLodBudgetResult {
  readonly deviceTarget: SmartLodDeviceTarget;
  readonly withinBudget: boolean;
  readonly status: "pass" | "budget-exceeded";
  readonly totalEffectiveTriangles: number;
  readonly totalKtx2VramMb: number;
  readonly totalUncompressedVramMb: number;
  readonly vramSavingsPct: number;
  readonly downgradedAssetCount: number;
  readonly decisions: readonly SmartLodAssetDecision[];
  readonly summaryKo: string;
}

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u;
const DEG_TO_RAD = Math.PI / 180;
const LOD_TRIANGLE_RATIO: Readonly<Record<SmartLodTier, number>> = Object.freeze({ LOD0: 1, LOD1: 0.45, LOD2: 0.18 });
const LOD_TEX_SCALE: Readonly<Record<SmartLodTier, number>> = Object.freeze({ LOD0: 1, LOD1: 0.5, LOD2: 0.25 });

const roundTo = (v: number, digits = 4): number => {
  const s = 10 ** digits;
  const r = Math.round(v * s) / s;
  return Object.is(r, -0) ? 0 : r;
};
const compareLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function assertFiniteRange(name: string, v: number, min: number, max: number): number {
  if (!Number.isFinite(v) || v < min || v > max) {
    throw new RangeError(`${name} 값은 [${min}, ${max}] 범위의 유한한 숫자여야 합니다(입력: ${String(v)}).`);
  }
  return v;
}

function assertVec3(name: string, v: Vec3Tuple): Vec3Tuple {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new RangeError(`${name} 값은 유한한 3차원 숫자 튜플이어야 합니다.`);
  }
  return v;
}

function assertSafeId(name: string, id: string): string {
  if (typeof id !== "string" || !SAFE_ID_RE.test(id)) {
    throw new RangeError(`${name} 식별자가 유효하지 않습니다.`);
  }
  return id;
}

function satObbOverlapDepthXz(a: PhysicsProxyCollider, b: PhysicsProxyCollider): number {
  const yOverlap = Math.min(a.center[1] + a.halfExtents[1], b.center[1] + b.halfExtents[1])
    - Math.max(a.center[1] - a.halfExtents[1], b.center[1] - b.halfExtents[1]);
  if (yOverlap <= 0) return 0;

  const axesFor = (deg: number): readonly [readonly [number, number], readonly [number, number]] => {
    const rad = deg * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [[c, -s], [s, c]];
  };
  const [aAxis0, aAxis1] = axesFor(a.rotationYDeg);
  const [bAxis0, bAxis1] = axesFor(b.rotationYDeg);
  const dx = b.center[0] - a.center[0];
  const dz = b.center[2] - a.center[2];
  let minOverlap = yOverlap;

  for (const axis of [aAxis0, aAxis1, bAxis0, bAxis1]) {
    const projDist = Math.abs(dx * axis[0] + dz * axis[1]);
    const rA = a.halfExtents[0] * Math.abs(aAxis0[0] * axis[0] + aAxis0[1] * axis[1])
      + a.halfExtents[2] * Math.abs(aAxis1[0] * axis[0] + aAxis1[1] * axis[1]);
    const rB = b.halfExtents[0] * Math.abs(bAxis0[0] * axis[0] + bAxis0[1] * axis[1])
      + b.halfExtents[2] * Math.abs(bAxis1[0] * axis[0] + bAxis1[1] * axis[1]);
    const overlap = rA + rB - projDist;
    if (overlap <= 0) return 0;
    if (overlap < minOverlap) minOverlap = overlap;
  }
  return minOverlap;
}

/** 가구·문·소품용 OBB/Capsule/Convex-Hull 프록시 콜라이더 생성 및 벽 두께·관통 검사기. */
export function generatePhysicsProxyColliders(assets: readonly PhysicsColliderAssetInput[]): PhysicsProxySceneResult {
  if (!Array.isArray(assets) || assets.length === 0) {
    throw new RangeError("최소 1개 이상의 물리 콜라이더 대상 에셋이 필요합니다.");
  }
  const seenIds = new Set<string>();
  const colliders: PhysicsProxyCollider[] = [];

  for (const asset of assets) {
    const assetId = assertSafeId("assetId", asset.assetId);
    if (seenIds.has(assetId)) throw new RangeError(`중복된 콜라이더 assetId입니다: '${assetId}'.`);
    seenIds.add(assetId);
    const minV = assertVec3(`${assetId}.boundsMin`, asset.boundsMin);
    const maxV = assertVec3(`${assetId}.boundsMax`, asset.boundsMax);
    const dx = maxV[0] - minV[0];
    const dy = maxV[1] - minV[1];
    const dz = maxV[2] - minV[2];
    if (dx <= 0 || dy <= 0 || dz <= 0) {
      throw new RangeError(`${assetId} 경계 상자는 모든 축에서 max > min이어야 합니다.`);
    }
    const rotationYDeg = assertFiniteRange(`${assetId}.rotationYDeg`, asset.rotationYDeg ?? 0, -360, 360);
    const isStructural = asset.category === "door" || asset.category === "wall-panel";
    const minReqThickness = isStructural ? MIN_STRUCTURAL_WALL_THICKNESS_M : MIN_PROP_WALL_THICKNESS_M;
    const minDim = Math.min(dx, dy, dz);
    const wallThicknessRisk = minDim < minReqThickness;
    const floorPenetrationRisk = minV[1] < -0.005;

    const effDx = Math.max(dx, minReqThickness);
    const effDy = Math.max(dy, minReqThickness);
    const effDz = Math.max(dz, minReqThickness);
    const sorted = [effDx, effDy, effDz].sort((x, y) => y - x);
    const elongated = (sorted[0] ?? 1) / Math.max(1e-5, sorted[1] ?? 1) >= 2.2
      && (sorted[1] ?? 1) / Math.max(1e-5, sorted[2] ?? 1) <= 1.5;

    const shape: PhysicsColliderShape =
      asset.preferredShape && asset.preferredShape !== "auto"
        ? asset.preferredShape
        : elongated
          ? "capsule"
          : (asset.category === "prop" || asset.category === "character-prop") && (asset.sampleVertexCount ?? 0) >= 8
            ? "convex-hull"
            : "obb";

    colliders.push({
      assetId,
      category: asset.category,
      shape,
      center: [roundTo((minV[0] + maxV[0]) * 0.5, 4), roundTo((minV[1] + maxV[1]) * 0.5, 4), roundTo((minV[2] + maxV[2]) * 0.5, 4)],
      halfExtents: [roundTo(effDx * 0.5, 4), roundTo(effDy * 0.5, 4), roundTo(effDz * 0.5, 4)],
      rotationYDeg: roundTo(rotationYDeg, 2),
      volumeM3: roundTo(effDx * effDy * effDz, 5),
      minThicknessM: roundTo(minDim, 4),
      wallThicknessRisk,
      floorPenetrationRisk,
      ...(shape === "capsule"
        ? { capsuleRadiusM: roundTo((sorted[1] ?? effDx) * 0.5, 4), capsuleHeightM: roundTo(sorted[0] ?? effDy, 4) }
        : {}),
      ...(shape === "convex-hull"
        ? { convexHullVertexBudget: Math.min(MAX_CONVEX_HULL_PROXY_VERTICES, Math.max(8, Math.round(asset.sampleVertexCount ?? 16))) }
        : {}),
    });
  }

  const penetrationIssues: ColliderPenetrationIssue[] = [];
  for (let i = 0; i < colliders.length; i += 1) {
    for (let j = i + 1; j < colliders.length; j += 1) {
      const a = colliders[i];
      const b = colliders[j];
      if (!a || !b) continue;
      const depth = satObbOverlapDepthXz(a, b);
      if (depth > MAX_ALLOWED_PENETRATION_M) {
        penetrationIssues.push({ assetA: a.assetId, assetB: b.assetId, penetrationDepthM: roundTo(depth, 4) });
      }
    }
  }

  const wallThicknessRiskCount = colliders.filter((c) => c.wallThicknessRisk).length;
  const floorPenetrationCount = colliders.filter((c) => c.floorPenetrationRisk).length;
  const passedPhysicsGate = penetrationIssues.length === 0 && wallThicknessRiskCount === 0 && floorPenetrationCount === 0;
  return {
    colliders,
    penetrationIssues,
    wallThicknessRiskCount,
    floorPenetrationCount,
    passedPhysicsGate,
    summaryKo: passedPhysicsGate
      ? `프록시 콜라이더 ${colliders.length}종 생성 완료(관통·두께·지면 이탈 0건)`
      : `콜라이더 ${colliders.length}종 중 점검 필요(관통 ${penetrationIssues.length}건 · 박막 위험 ${wallThicknessRiskCount}건 · 지면 침하 ${floorPenetrationCount}건)`,
  };
}

function estimateTextureVramMb(resPx: number, textureCount: number, bytesPerPx: number): number {
  return (resPx * resPx * bytesPerPx * (4 / 3) * textureCount) / (1024 * 1024);
}

/** 화면 점유율 기반 LOD0/LOD1/LOD2 및 KTX2 GPU VRAM 예산 선택기(모바일 60fps vs 데스크톱). */
export function selectSmartLodAndKtx2Budget(input: SmartLodBudgetInput): SmartLodBudgetResult {
  const budget = SMART_LOD_DEVICE_BUDGETS[input.deviceTarget];
  if (!budget) throw new RangeError(`지원하지 않는 deviceTarget입니다: '${String(input.deviceTarget)}'.`);
  if (!Array.isArray(input.assets) || input.assets.length === 0) {
    throw new RangeError("LOD 예산 계산 대상 에셋이 최소 1개 이상 필요합니다.");
  }

  const slots = input.assets.map((item) => {
    const assetId = assertSafeId("assetId", item.assetId);
    const baseTriangles = assertFiniteRange(`${assetId}.baseTriangles`, item.baseTriangles, 12, 10_000_000);
    const coverage = assertFiniteRange(`${assetId}.screenCoverageRatio`, item.screenCoverageRatio, 0, 1);
    const textureCount = assertFiniteRange(`${assetId}.textureCount`, item.textureCount, 0, 16);
    const initialLod: SmartLodTier = coverage >= 0.25 ? "LOD0" : coverage >= 0.08 ? "LOD1" : "LOD2";
    const defaultMode: Ktx2CompressionMode = input.deviceTarget === "mobile-60fps" ? "etc1s" : "uastc";
    return {
      assetId,
      baseTriangles,
      coverage,
      textureCount,
      lod: initialLod,
      ktx2Mode: item.preferredKtx2Mode ?? defaultMode,
      downgraded: false,
    };
  });

  const calcTotals = () => {
    let tris = 0;
    let ktx2Mb = 0;
    let rawMb = 0;
    for (const s of slots) {
      const res = Math.max(256, Math.round(budget.maxTextureResPx * LOD_TEX_SCALE[s.lod]));
      tris += Math.round(s.baseTriangles * LOD_TRIANGLE_RATIO[s.lod]);
      ktx2Mb += estimateTextureVramMb(res, s.textureCount, s.ktx2Mode === "uastc" ? 1.0 : 0.5);
      rawMb += estimateTextureVramMb(budget.maxTextureResPx, s.textureCount, 4.0);
    }
    return { tris, ktx2Mb, rawMb };
  };

  const priorityAsc = [...slots].sort((a, b) => (a.coverage - b.coverage) || compareLex(a.assetId, b.assetId));
  let totals = calcTotals();
  for (let pass = 0; pass < 3 && (totals.tris > budget.maxTriangles || totals.ktx2Mb > budget.maxVramMb); pass += 1) {
    for (const slot of priorityAsc) {
      if (totals.tris <= budget.maxTriangles && totals.ktx2Mb <= budget.maxVramMb) break;
      if (pass === 0 && slot.ktx2Mode === "uastc" && totals.ktx2Mb > budget.maxVramMb) {
        slot.ktx2Mode = "etc1s";
        slot.downgraded = true;
      } else if (slot.lod === "LOD0") {
        slot.lod = "LOD1";
        slot.downgraded = true;
      } else if (slot.lod === "LOD1") {
        slot.lod = "LOD2";
        slot.downgraded = true;
      }
      totals = calcTotals();
    }
  }

  const decisions: SmartLodAssetDecision[] = slots.map((s) => {
    const res = Math.max(256, Math.round(budget.maxTextureResPx * LOD_TEX_SCALE[s.lod]));
    return {
      assetId: s.assetId,
      assignedLod: s.lod,
      effectiveTriangles: Math.round(s.baseTriangles * LOD_TRIANGLE_RATIO[s.lod]),
      textureResPx: res,
      ktx2Mode: s.ktx2Mode,
      ktx2VramMb: roundTo(estimateTextureVramMb(res, s.textureCount, s.ktx2Mode === "uastc" ? 1.0 : 0.5), 3),
      uncompressedVramMb: roundTo(estimateTextureVramMb(budget.maxTextureResPx, s.textureCount, 4.0), 3),
      wasDowngradedForBudget: s.downgraded,
    };
  });

  const withinBudget = totals.tris <= budget.maxTriangles && totals.ktx2Mb <= budget.maxVramMb;
  const vramSavingsPct = totals.rawMb > 1e-6 ? roundTo(((totals.rawMb - totals.ktx2Mb) / totals.rawMb) * 100, 2) : 0;
  return {
    deviceTarget: input.deviceTarget,
    withinBudget,
    status: withinBudget ? "pass" : "budget-exceeded",
    totalEffectiveTriangles: totals.tris,
    totalKtx2VramMb: roundTo(totals.ktx2Mb, 3),
    totalUncompressedVramMb: roundTo(totals.rawMb, 3),
    vramSavingsPct,
    downgradedAssetCount: decisions.filter((d) => d.wasDowngradedForBudget).length,
    decisions,
    summaryKo: withinBudget
      ? `${input.deviceTarget} 예산 통과(${totals.tris.toLocaleString()} tris · KTX2 ${roundTo(totals.ktx2Mb, 1)}MB · 절감 ${vramSavingsPct}%)`
      : `${input.deviceTarget} 예산 초과(${totals.tris.toLocaleString()}/${budget.maxTriangles.toLocaleString()} tris · ${roundTo(totals.ktx2Mb, 1)}/${budget.maxVramMb}MB)`,
  };
}
