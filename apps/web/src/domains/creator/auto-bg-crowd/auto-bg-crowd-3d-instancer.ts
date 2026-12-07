/**
 * 50~500명 규모 3D 군중 다층 깊이·LOD 인스턴싱·4종 행동 실루엣 변주 생성기.
 * - 원시 HEX 대신 OKLCH → sRGB 정규화 색상(0..1) 사용
 * - 주인공 시야 안전 회랑(Safe Corridor) 침범 0건 + 개체 간 겹침 완화
 */

import {
  buildOklchScenePalette,
  clampNumber,
  createSeededRng,
  getCrowdStyleSpec,
  getThemeSpec,
  hashStringSeed,
  oklchToSrgbRgba,
  type AutoBgThemeId,
  type CrowdStyleId,
  type DepthTier,
  type TimeOfDay,
} from "./auto-bg-crowd-palettes";
import { DEPTH_TIER_PROFILES, type CutRect } from "./auto-bg-crowd-crowd-layer";

export type CrowdBehaviorVariant = "walking" | "conversing" | "idle" | "spectating";
export type Crowd3dLodTier = "LOD0_HIGH" | "LOD1_MEDIUM" | "LOD2_IMPOSTOR";

export const CROWD_BEHAVIOR_LABELS_KO: Readonly<Record<CrowdBehaviorVariant, string>> = Object.freeze({
  walking: "보행",
  conversing: "대화",
  idle: "대기",
  spectating: "관중",
});

export const CROWD_LOD_TRIANGLES: Readonly<Record<Crowd3dLodTier, number>> = Object.freeze({
  LOD0_HIGH: 1480,
  LOD1_MEDIUM: 380,
  LOD2_IMPOSTOR: 12,
});

export interface Crowd3dBehaviorWeights {
  readonly walking?: number;
  readonly conversing?: number;
  readonly idle?: number;
  readonly spectating?: number;
}

export interface Crowd3dInstancingInput {
  readonly theme: AutoBgThemeId;
  readonly timeOfDay: TimeOfDay;
  readonly targetCount: number;
  readonly seed?: number;
  readonly stageWidthM?: number;
  readonly stageDepthM?: number;
  readonly protagonistBox?: CutRect;
  readonly vanishingPointX?: number;
  readonly cutWidth?: number;
  readonly behaviorWeights?: Crowd3dBehaviorWeights;
}

export interface Crowd3dAgentInstance {
  readonly id: string;
  readonly index: number;
  readonly styleId: CrowdStyleId;
  readonly behavior: CrowdBehaviorVariant;
  readonly depthTier: DepthTier;
  readonly lodTier: Crowd3dLodTier;
  readonly positionM: readonly [number, number, number];
  readonly yawRad: number;
  readonly heightScale: number;
  readonly shoulderWidthM: number;
  readonly radiusM: number;
  readonly stridePhase: number;
  readonly torsoLeanDeg: number;
  readonly rgba01: readonly [number, number, number, number];
}

export interface Crowd3dInstancingMetrics {
  readonly totalAgents: number;
  readonly byDepthTier: Readonly<Record<DepthTier, number>>;
  readonly byLodTier: Readonly<Record<Crowd3dLodTier, number>>;
  readonly byBehavior: Readonly<Record<CrowdBehaviorVariant, number>>;
  readonly corridorCollisions: number;
  readonly overlapPairsRemaining: number;
  readonly instancedTriangles: number;
  readonly uninstancedTriangles: number;
  readonly triangleReductionPercent: number;
  readonly drawCallBatches: number;
}

export interface Crowd3dInstancingPlan {
  readonly theme: AutoBgThemeId;
  readonly timeOfDay: TimeOfDay;
  readonly seed: number;
  readonly stageWidthM: number;
  readonly stageDepthM: number;
  readonly safeCorridorXSpanM: readonly [number, number];
  readonly agents: readonly Crowd3dAgentInstance[];
  readonly metrics: Crowd3dInstancingMetrics;
}

const BEHAVIOR_ORDER: readonly CrowdBehaviorVariant[] = ["walking", "conversing", "idle", "spectating"];

const DEFAULT_WEIGHTS_BY_THEME: Readonly<Record<AutoBgThemeId, Required<Crowd3dBehaviorWeights>>> = Object.freeze({
  "seoul-street": { walking: 0.48, conversing: 0.22, idle: 0.22, spectating: 0.08 },
  "cozy-cafe": { walking: 0.14, conversing: 0.48, idle: 0.3, spectating: 0.08 },
  "rofan-ballroom": { walking: 0.22, conversing: 0.38, idle: 0.18, spectating: 0.22 },
  "school-hallway": { walking: 0.38, conversing: 0.34, idle: 0.2, spectating: 0.08 },
  "han-river-night": { walking: 0.42, conversing: 0.24, idle: 0.2, spectating: 0.14 },
  "wuxia-inn": { walking: 0.2, conversing: 0.4, idle: 0.24, spectating: 0.16 },
  "rainy-alley": { walking: 0.54, conversing: 0.16, idle: 0.24, spectating: 0.06 },
  "concert-plaza": { walking: 0.12, conversing: 0.16, idle: 0.14, spectating: 0.58 },
});

function pickWeightedBehavior(
  rng: () => number,
  weights: Required<Crowd3dBehaviorWeights>,
): CrowdBehaviorVariant {
  const total = weights.walking + weights.conversing + weights.idle + weights.spectating;
  if (total <= 0) return "walking";
  let cursor = rng() * total;
  for (const key of BEHAVIOR_ORDER) {
    cursor -= weights[key];
    if (cursor <= 0) return key;
  }
  return "walking";
}

function classifyLodTier(depthMeters: number): Crowd3dLodTier {
  if (depthMeters <= 7.5) return "LOD0_HIGH";
  if (depthMeters <= 17.5) return "LOD1_MEDIUM";
  return "LOD2_IMPOSTOR";
}

function classifyDepthTier(depthMeters: number, stageDepthM: number): DepthTier {
  const ratio = depthMeters / Math.max(12, stageDepthM);
  if (ratio < 0.2) return "foreground";
  if (ratio < 0.56) return "midground";
  return "background";
}

function resolveProtagonistCorridor(input: Crowd3dInstancingInput, stageWidthM: number): readonly [number, number] {
  const cutWidth = Math.max(320, input.cutWidth ?? 1200);
  const centerPx = input.protagonistBox
    ? input.protagonistBox.x + input.protagonistBox.width * 0.5
    : input.vanishingPointX ?? cutWidth * 0.5;
  const normalizedCenter = clampNumber(centerPx / cutWidth - 0.5, -0.36, 0.36);
  const centerX = normalizedCenter * stageWidthM * 0.55;
  const halfCorridor = input.protagonistBox
    ? clampNumber((input.protagonistBox.width / cutWidth) * stageWidthM * 0.42, 1.15, 2.6)
    : 1.45;
  return [Number((centerX - halfCorridor).toFixed(3)), Number((centerX + halfCorridor).toFixed(3))];
}

function pushOutsideCorridor(x: number, depthM: number, span: readonly [number, number]): number {
  if (depthM > 14) return x;
  const [left, right] = span;
  if (x <= left || x >= right) return x;
  return Math.abs(x - left) <= Math.abs(right - x) ? left - 0.18 : right + 0.18;
}

/** 50~500명 규모 3D 군중 인스턴싱 배치 계획과 LOD·충돌 통계를 생성한다. */
export function generateCrowd3dInstancingPlan(input: Crowd3dInstancingInput): Crowd3dInstancingPlan {
  const totalAgents = Math.round(clampNumber(input.targetCount, 50, 500));
  const stageWidthM = clampNumber(input.stageWidthM ?? 28, 12, 64);
  const stageDepthM = clampNumber(input.stageDepthM ?? 34, 14, 72);
  const seed = input.seed ?? hashStringSeed(`${input.theme}:${input.timeOfDay}:${totalAgents}`);
  const rng = createSeededRng(seed);
  const themeSpec = getThemeSpec(input.theme);
  const palette = buildOklchScenePalette(input.theme, input.timeOfDay);
  const baseWeights = DEFAULT_WEIGHTS_BY_THEME[input.theme];
  const weights: Required<Crowd3dBehaviorWeights> = {
    walking: input.behaviorWeights?.walking ?? baseWeights.walking,
    conversing: input.behaviorWeights?.conversing ?? baseWeights.conversing,
    idle: input.behaviorWeights?.idle ?? baseWeights.idle,
    spectating: input.behaviorWeights?.spectating ?? baseWeights.spectating,
  };
  const corridor = resolveProtagonistCorridor(input, stageWidthM);

  const rawPoints: Array<{ x: number; depthM: number; radiusM: number; behavior: CrowdBehaviorVariant; yaw: number }> = [];
  let cursor = 0;
  while (cursor < totalAgents) {
    const behavior = pickWeightedBehavior(rng, weights);
    const groupSize = behavior === "conversing" && cursor + 1 < totalAgents ? (rng() < 0.35 && cursor + 2 < totalAgents ? 3 : 2) : 1;
    const baseDepth = 1.6 + Math.pow(rng(), 0.78) * (stageDepthM - 2.4);
    const widthAtDepth = stageWidthM * (0.34 + 0.66 * (baseDepth / stageDepthM));
    const anchorX = pushOutsideCorridor((rng() - 0.5) * widthAtDepth, baseDepth, corridor);

    for (let member = 0; member < groupSize && cursor < totalAgents; member += 1) {
      const pairAngle = (member / groupSize) * Math.PI * 2 + rng() * 0.45;
      const groupOffsetR = groupSize > 1 ? 0.56 + rng() * 0.24 : 0;
      const rawX = anchorX + Math.cos(pairAngle) * groupOffsetR;
      const depthM = clampNumber(baseDepth + Math.sin(pairAngle) * groupOffsetR, 1.2, stageDepthM - 0.5);
      const x = pushOutsideCorridor(clampNumber(rawX, -widthAtDepth * 0.52, widthAtDepth * 0.52), depthM, corridor);
      const radiusM = behavior === "conversing" ? 0.42 : behavior === "walking" ? 0.46 : 0.4;
      const yaw =
        behavior === "conversing"
          ? pairAngle + Math.PI
          : behavior === "spectating"
            ? Math.atan2(-x, -Math.max(2, depthM)) + (rng() - 0.5) * 0.22
            : behavior === "walking"
              ? (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.65
              : (rng() - 0.5) * Math.PI * 2;
      rawPoints.push({ x, depthM, radiusM, behavior, yaw });
      cursor += 1;
    }
  }

  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < rawPoints.length; i += 1) {
      const a = rawPoints[i];
      for (let j = i + 1; j < rawPoints.length; j += 1) {
        const b = rawPoints[j];
        const dx = b.x - a.x;
        const dz = b.depthM - a.depthM;
        const minDist = a.radiusM + b.radiusM;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq) || 0.01;
        const push = (minDist - dist) * 0.52;
        const nx = dx / dist;
        const nz = dz / dist;
        a.x = pushOutsideCorridor(a.x - nx * push, a.depthM, corridor);
        b.x = pushOutsideCorridor(b.x + nx * push, b.depthM, corridor);
        a.depthM = clampNumber(a.depthM - nz * push, 1.2, stageDepthM - 0.5);
        b.depthM = clampNumber(b.depthM + nz * push, 1.2, stageDepthM - 0.5);
      }
    }
  }

  const byDepthTier: Record<DepthTier, number> = { foreground: 0, midground: 0, background: 0 };
  const byLodTier: Record<Crowd3dLodTier, number> = { LOD0_HIGH: 0, LOD1_MEDIUM: 0, LOD2_IMPOSTOR: 0 };
  const byBehavior: Record<CrowdBehaviorVariant, number> = { walking: 0, conversing: 0, idle: 0, spectating: 0 };
  const batchKeys = new Set<string>();
  let corridorCollisions = 0;
  let overlapPairsRemaining = 0;

  for (let i = 0; i < rawPoints.length; i += 1) {
    const p = rawPoints[i];
    if (p.depthM <= 14 && p.x > corridor[0] && p.x < corridor[1]) corridorCollisions += 1;
    for (let j = i + 1; j < rawPoints.length; j += 1) {
      const q = rawPoints[j];
      if (Math.hypot(q.x - p.x, q.depthM - p.depthM) < (p.radiusM + q.radiusM) * 0.72) overlapPairsRemaining += 1;
    }
  }

  const agents: Crowd3dAgentInstance[] = rawPoints.map((point, index) => {
    const styleId = themeSpec.preferredCrowdStyles[index % themeSpec.preferredCrowdStyles.length] ?? "commuter-coat";
    const styleSpec = getCrowdStyleSpec(styleId);
    const depthTier = classifyDepthTier(point.depthM, stageDepthM);
    const lodTier = classifyLodTier(point.depthM);
    const profile = DEPTH_TIER_PROFILES[depthTier];
    const [r, g, b] = oklchToSrgbRgba({
      l: clampNumber(palette.crowdBase.l + profile.lightnessDelta + (rng() - 0.5) * 0.08, 0.14, 0.88),
      c: clampNumber(palette.crowdBase.c * profile.chromaScale + (index % 3 === 0 ? 0.03 : 0), 0.01, 0.24),
      h: palette.crowdBase.h + styleSpec.hueShift + (rng() - 0.5) * 18,
    });
    byDepthTier[depthTier] += 1;
    byLodTier[lodTier] += 1;
    byBehavior[point.behavior] += 1;
    batchKeys.add(`${lodTier}:${point.behavior}:${styleId}`);
    return {
      id: `crowd-3d-${index + 1}`,
      index, styleId, behavior: point.behavior, depthTier, lodTier,
      positionM: [Number(point.x.toFixed(3)), 0, Number((-point.depthM).toFixed(3))],
      yawRad: Number(point.yaw.toFixed(4)),
      heightScale: Number((0.91 + rng() * 0.18).toFixed(3)),
      shoulderWidthM: Number((styleSpec.shoulderRatio * 1.48).toFixed(3)),
      radiusM: point.radiusM,
      stridePhase: Number((point.behavior === "walking" ? rng() * Math.PI * 2 : 0).toFixed(3)),
      torsoLeanDeg: Number((point.behavior === "walking" ? 4.5 + rng() * 4 : point.behavior === "conversing" ? 2.5 : 0).toFixed(2)),
      rgba01: [Number((r / 255).toFixed(4)), Number((g / 255).toFixed(4)), Number((b / 255).toFixed(4)), 1],
    };
  });

  const instancedTriangles =
    byLodTier.LOD0_HIGH * CROWD_LOD_TRIANGLES.LOD0_HIGH +
    byLodTier.LOD1_MEDIUM * CROWD_LOD_TRIANGLES.LOD1_MEDIUM +
    byLodTier.LOD2_IMPOSTOR * CROWD_LOD_TRIANGLES.LOD2_IMPOSTOR;
  const uninstancedTriangles = totalAgents * CROWD_LOD_TRIANGLES.LOD0_HIGH;
  const triangleReductionPercent = uninstancedTriangles > 0
    ? Number((((uninstancedTriangles - instancedTriangles) / uninstancedTriangles) * 100).toFixed(1)) : 0;

  return {
    theme: input.theme, timeOfDay: input.timeOfDay, seed, stageWidthM, stageDepthM,
    safeCorridorXSpanM: corridor, agents,
    metrics: {
      totalAgents, byDepthTier, byLodTier, byBehavior, corridorCollisions, overlapPairsRemaining,
      instancedTriangles, uninstancedTriangles, triangleReductionPercent, drawCallBatches: batchKeys.size,
    },
  };
}
