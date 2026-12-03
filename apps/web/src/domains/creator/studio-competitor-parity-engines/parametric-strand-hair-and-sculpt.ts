/**
 * 파라메트릭 베지어 가닥 헤어 생성기 & 해부학 등신 비율 블렌드 트리.
 * Three.js 정적 의존성 없이 데스크톱/모바일 삼각형 예산과 두상 콜라이더 비관통 계약을 강제한다.
 */

export type Vec3 = readonly [number, number, number];
export type HairRegion = "bangs" | "side_lock" | "back_volume" | "ponytail" | "ahoge";
export type HairCrossSection = "diamond" | "ribbon" | "capsule";
export type HairBudgetProfile = "desktop" | "mobile";

export interface HeadColliderSpec {
  readonly center: Vec3;
  readonly radiusMeters: number;
  readonly clearanceMeters: number;
}

export interface ParametricHairConfig {
  readonly region: HairRegion;
  readonly strandCount: number;
  readonly lengthSegments?: number;
  readonly crossSection?: HairCrossSection;
  readonly lengthMeters?: number;
  readonly rootWidthMeters?: number;
  readonly taper01?: number;
  readonly twistTurns?: number;
  readonly curlAmplitudeMeters?: number;
  readonly curlFrequency?: number;
  readonly gravitySag01?: number;
  readonly headCollider?: HeadColliderSpec;
  readonly profile?: HairBudgetProfile;
  readonly maxTriangles?: number;
  readonly seed?: number;
}

export interface HairStrandSample {
  readonly t: number;
  readonly position: Vec3;
  readonly widthMeters: number;
  readonly twistRad: number;
  readonly clampedByCollider: boolean;
}

export interface GeneratedHairStrand {
  readonly strandId: string;
  readonly region: HairRegion;
  readonly crossSection: HairCrossSection;
  readonly triangleCount: number;
  readonly samples: readonly HairStrandSample[];
}

export interface ParametricHairResult {
  readonly region: HairRegion;
  readonly profile: HairBudgetProfile;
  readonly crossSection: HairCrossSection;
  readonly requestedStrandCount: number;
  readonly emittedStrandCount: number;
  readonly segmentsPerStrand: number;
  readonly totalTriangles: number;
  readonly triangleBudget: number;
  readonly budgetClamped: boolean;
  readonly clampedPointCount: number;
  readonly minHeadSurfaceDistanceMeters: number;
  readonly strands: readonly GeneratedHairStrand[];
}

export const DEFAULT_HEAD_COLLIDER: HeadColliderSpec = Object.freeze({
  center: [0, 1.56, 0] as const,
  radiusMeters: 0.105,
  clearanceMeters: 0.008,
});

export const HAIR_TRIANGLE_BUDGETS: Readonly<Record<HairBudgetProfile, number>> = Object.freeze({
  desktop: 18_000,
  mobile: 6_000,
});

const TRIS_PER_SEG: Readonly<Record<HairCrossSection, number>> = Object.freeze({
  ribbon: 2,
  diamond: 8,
  capsule: 12,
});
const CAP_TRIS: Readonly<Record<HairCrossSection, number>> = Object.freeze({
  ribbon: 0,
  diamond: 4,
  capsule: 8,
});
const MIN_SEGMENTS = 3;
const MAX_SEGMENTS = 32;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function evalCubicBezier(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  const b1 = 3 * uu * t;
  const b2 = 3 * u * tt;
  return [
    uuu * p0[0] + b1 * p1[0] + b2 * p2[0] + ttt * p3[0],
    uuu * p0[1] + b1 * p1[1] + b2 * p2[1] + ttt * p3[1],
    uuu * p0[2] + b1 * p1[2] + b2 * p2[2] + ttt * p3[2],
  ];
}

function clampOutsideHeadCollider(
  point: Vec3,
  collider: HeadColliderSpec,
): { readonly position: Vec3; readonly clamped: boolean; readonly surfaceDistance: number } {
  const minRadius = collider.radiusMeters + collider.clearanceMeters;
  const dx = point[0] - collider.center[0];
  const dy = point[1] - collider.center[1];
  const dz = point[2] - collider.center[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= minRadius) {
    return { position: point, clamped: false, surfaceDistance: dist - collider.radiusMeters };
  }
  const nx = dist > 1e-9 ? dx / dist : 0;
  const ny = dist > 1e-9 ? dy / dist : 1;
  const nz = dist > 1e-9 ? dz / dist : 0;
  const pushed = minRadius + 1e-6;
  return {
    position: [
      collider.center[0] + nx * pushed,
      collider.center[1] + ny * pushed,
      collider.center[2] + nz * pushed,
    ],
    clamped: true,
    surfaceDistance: pushed - collider.radiusMeters,
  };
}

const trianglesForStrand = (section: HairCrossSection, segments: number): number =>
  segments * TRIS_PER_SEG[section] + CAP_TRIS[section];

function resolveRegionControlPoints(
  region: HairRegion,
  u01: number,
  lengthMeters: number,
  gravitySag01: number,
  collider: HeadColliderSpec,
  jitter: number,
): readonly [Vec3, Vec3, Vec3, Vec3] {
  const [cx, cy, cz] = collider.center;
  const r = collider.radiusMeters + collider.clearanceMeters + 0.004;
  const sag = gravitySag01 * lengthMeters * 0.42;

  if (region === "bangs") {
    const angle = (u01 - 0.5) * 1.15 + jitter * 0.04;
    const x0 = cx + Math.sin(angle) * r * 0.82;
    const z0 = cz + Math.cos(angle) * r * 0.85;
    const y0 = cy + r * 0.72;
    return [
      [x0, y0, z0],
      [x0 * 1.06, y0 - lengthMeters * 0.28, z0 + 0.032],
      [x0 * 1.08, y0 - lengthMeters * 0.65 - sag * 0.4, z0 + 0.025],
      [x0 * 1.04, y0 - lengthMeters - sag * 0.6, z0 + 0.012],
    ];
  }
  if (region === "side_lock") {
    const side = u01 < 0.5 ? -1 : 1;
    const localU = u01 < 0.5 ? u01 * 2 : (u01 - 0.5) * 2;
    const x0 = cx + side * (r * 0.96);
    const y0 = cy + r * 0.48;
    const z0 = cz + r * 0.18 + (localU - 0.5) * r * 0.55;
    return [
      [x0, y0, z0],
      [x0 + side * 0.024, y0 - lengthMeters * 0.3, z0 + 0.015],
      [x0 + side * 0.018, y0 - lengthMeters * 0.7 - sag * 0.5, z0 + 0.012],
      [x0 + side * 0.006, y0 - lengthMeters - sag, z0 + 0.01],
    ];
  }
  if (region === "ponytail") {
    const radial = u01 * Math.PI * 2;
    const spread = 0.022 + Math.abs(jitter) * 0.012;
    const knot: Vec3 = [cx, cy + r * 0.34, cz - r * 1.02];
    return [
      knot,
      [knot[0] + Math.cos(radial) * spread, knot[1] + 0.055 - sag * 0.25, knot[2] - lengthMeters * 0.28],
      [knot[0] + Math.cos(radial) * spread * 1.7, knot[1] - lengthMeters * 0.42 - sag * 0.65, knot[2] - lengthMeters * 0.45],
      [knot[0] + Math.cos(radial) * spread * 1.2, knot[1] - lengthMeters * 0.92 - sag, knot[2] - lengthMeters * 0.32],
    ];
  }
  if (region === "ahoge") {
    const root: Vec3 = [cx + (u01 - 0.5) * 0.03, cy + r * 1.02, cz + 0.01];
    return [
      root,
      [root[0] + 0.018, root[1] + lengthMeters * 0.55, root[2] - 0.012],
      [root[0] + 0.052, root[1] + lengthMeters * 0.85 - sag * 0.35, root[2] - 0.018],
      [root[0] + 0.075, root[1] + lengthMeters * 0.35 - sag * 0.65, root[2] - 0.01],
    ];
  }
  const azimuth = Math.PI + (u01 - 0.5) * 2.1 + jitter * 0.04;
  const x0 = cx + Math.sin(azimuth) * r * 0.92;
  const z0 = cz + Math.cos(azimuth) * r * 0.92;
  const y0 = cy + r * 0.58;
  return [
    [x0, y0, z0],
    [x0 * 1.08, y0 - lengthMeters * 0.24, z0 - 0.036],
    [x0 * 1.12, y0 - lengthMeters * 0.62 - sag * 0.45, z0 - 0.044],
    [x0 * 1.05, y0 - lengthMeters - sag, z0 - 0.025],
  ];
}

/**
 * 베지어 기반 파라메트릭 가닥 헤어를 생성한다.
 * 삼각형 예산 초과 시 세그먼트 수를 먼저 줄이고, 그래도 초과하면 가닥 수를 예산 안으로 제한한다.
 */
export function generateParametricHairStrands(config: ParametricHairConfig): ParametricHairResult {
  assertFinite(config.strandCount, "strandCount");
  if (config.strandCount < 0) throw new RangeError("strandCount must be >= 0");

  const profile: HairBudgetProfile = config.profile ?? "desktop";
  const crossSection: HairCrossSection = config.crossSection ?? "diamond";
  const collider: HeadColliderSpec = config.headCollider ?? DEFAULT_HEAD_COLLIDER;
  assertFinite(collider.radiusMeters, "headCollider.radiusMeters");
  assertFinite(collider.clearanceMeters, "headCollider.clearanceMeters");
  if (collider.radiusMeters <= 0 || collider.clearanceMeters < 0) {
    throw new RangeError("headCollider radius must be > 0 and clearance >= 0");
  }

  const triangleBudget =
    config.maxTriangles !== undefined
      ? Math.max(0, Math.floor(config.maxTriangles))
      : HAIR_TRIANGLE_BUDGETS[profile];
  const requestedStrandCount = Math.floor(config.strandCount);
  let segmentsPerStrand = Math.round(clamp(config.lengthSegments ?? 10, MIN_SEGMENTS, MAX_SEGMENTS));
  let emittedStrandCount = requestedStrandCount;
  let budgetClamped = false;

  if (requestedStrandCount > 0) {
    while (
      segmentsPerStrand > MIN_SEGMENTS &&
      requestedStrandCount * trianglesForStrand(crossSection, segmentsPerStrand) > triangleBudget
    ) {
      segmentsPerStrand -= 1;
      budgetClamped = true;
    }
    const minTris = trianglesForStrand(crossSection, segmentsPerStrand);
    if (requestedStrandCount * minTris > triangleBudget) {
      emittedStrandCount = Math.floor(triangleBudget / minTris);
      budgetClamped = true;
    }
  }

  const lengthMeters = clamp(config.lengthMeters ?? 0.28, 0.04, 1.4);
  const rootWidth = clamp(config.rootWidthMeters ?? 0.024, 0.004, 0.08);
  const taper01 = clamp(config.taper01 ?? 0.85, 0, 0.98);
  const twistTurns = clamp(config.twistTurns ?? 0.25, -4, 4);
  const curlAmp = clamp(config.curlAmplitudeMeters ?? 0.008, 0, 0.08);
  const curlFreq = clamp(config.curlFrequency ?? 2, 0, 12);
  const gravitySag01 = clamp(config.gravitySag01 ?? 0.35, 0, 1);

  const rng = createMulberry32(config.seed ?? 20261201);
  const strands: GeneratedHairStrand[] = [];
  let totalTriangles = 0;
  let clampedPointCount = 0;
  let minSurfaceDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < emittedStrandCount; i += 1) {
    const u01 = emittedStrandCount === 1 ? 0.5 : i / (emittedStrandCount - 1);
    const [p0, p1, p2, p3] = resolveRegionControlPoints(
      config.region,
      u01,
      lengthMeters,
      gravitySag01,
      collider,
      (rng() - 0.5) * 2,
    );
    const samples: HairStrandSample[] = [];
    for (let step = 0; step <= segmentsPerStrand; step += 1) {
      const t = step / segmentsPerStrand;
      const base = evalCubicBezier(p0, p1, p2, p3, t);
      const phase = t * Math.PI * 2 * curlFreq + i * 0.7;
      const env = Math.sin(t * Math.PI);
      const resolved = clampOutsideHeadCollider(
        [base[0] + Math.sin(phase) * curlAmp * env, base[1], base[2] + Math.cos(phase) * curlAmp * env],
        collider,
      );
      if (resolved.clamped) clampedPointCount += 1;
      if (resolved.surfaceDistance < minSurfaceDist) minSurfaceDist = resolved.surfaceDistance;
      samples.push({
        t,
        position: resolved.position,
        widthMeters: rootWidth * (1 - taper01 * t),
        twistRad: t * twistTurns * Math.PI * 2,
        clampedByCollider: resolved.clamped,
      });
    }
    const triCount = trianglesForStrand(crossSection, segmentsPerStrand);
    totalTriangles += triCount;
    strands.push({
      strandId: `${config.region}-strand-${i + 1}`,
      region: config.region,
      crossSection,
      triangleCount: triCount,
      samples,
    });
  }

  return {
    region: config.region,
    profile,
    crossSection,
    requestedStrandCount,
    emittedStrandCount,
    segmentsPerStrand,
    totalTriangles,
    triangleBudget,
    budgetClamped,
    clampedPointCount,
    minHeadSurfaceDistanceMeters: emittedStrandCount === 0 ? collider.clearanceMeters : minSurfaceDist,
    strands,
  };
}

export interface AnatomicalProportionInput {
  readonly headToBodyRatio: number;
  readonly headHeightMeters?: number;
  readonly shoulderFactor?: number;
  readonly waistFactor?: number;
  readonly limbLengthFactor?: number;
}

export interface AnatomicalProportionSpec {
  readonly headToBodyRatio: number;
  readonly normalizedBlend01: number;
  readonly totalHeightMeters: number;
  readonly headHeightMeters: number;
  readonly neckLengthMeters: number;
  readonly torsoLengthMeters: number;
  readonly pelvisHeightMeters: number;
  readonly thighLengthMeters: number;
  readonly shinLengthMeters: number;
  readonly footHeightMeters: number;
  readonly upperArmLengthMeters: number;
  readonly forearmLengthMeters: number;
  readonly shoulderWidthMeters: number;
  readonly waistWidthMeters: number;
  readonly hipWidthMeters: number;
  readonly verticalChainSumMeters: number;
  readonly invariantsValid: boolean;
}

export const MIN_HEAD_TO_BODY_RATIO = 5.5;
export const MAX_HEAD_TO_BODY_RATIO = 8.5;

/**
 * 5.5~8.5 등신 비율을 해부학 분절(목·상체·골반·팔·다리·어깨·허리)로 연속 보간한다.
 */
export function resolveAnatomicalProportionBlendTree(
  input: AnatomicalProportionInput,
): AnatomicalProportionSpec {
  assertFinite(input.headToBodyRatio, "headToBodyRatio");
  const headHeightMeters = clamp(input.headHeightMeters ?? 0.215, 0.16, 0.28);
  const shoulderFactor = clamp(input.shoulderFactor ?? 1.0, 0.75, 1.4);
  const waistFactor = clamp(input.waistFactor ?? 1.0, 0.7, 1.35);
  const limbFactor = clamp(input.limbLengthFactor ?? 1.0, 0.85, 1.2);

  const ratio = clamp(input.headToBodyRatio, MIN_HEAD_TO_BODY_RATIO, MAX_HEAD_TO_BODY_RATIO);
  const blend01 = (ratio - MIN_HEAD_TO_BODY_RATIO) / (MAX_HEAD_TO_BODY_RATIO - MIN_HEAD_TO_BODY_RATIO);
  const totalHeightMeters = headHeightMeters * ratio;
  const bodyRemaining = totalHeightMeters - headHeightMeters;

  const wNeck = lerp(0.055, 0.052, blend01);
  const wTorso = lerp(0.295, 0.245, blend01);
  const wPelvis = lerp(0.115, 0.103, blend01);
  const wThigh = lerp(0.245, 0.278, blend01) * limbFactor;
  const wShin = lerp(0.23, 0.268, blend01) * limbFactor;
  const wFoot = lerp(0.06, 0.054, blend01);
  const wSum = wNeck + wTorso + wPelvis + wThigh + wShin + wFoot;

  const neckLengthMeters = bodyRemaining * (wNeck / wSum);
  const torsoLengthMeters = bodyRemaining * (wTorso / wSum);
  const pelvisHeightMeters = bodyRemaining * (wPelvis / wSum);
  const thighLengthMeters = bodyRemaining * (wThigh / wSum);
  const shinLengthMeters = bodyRemaining * (wShin / wSum);
  const footHeightMeters = bodyRemaining * (wFoot / wSum);

  const armSpan = bodyRemaining * lerp(0.36, 0.39, blend01) * limbFactor;
  const upperArmLengthMeters = armSpan * 0.53;
  const forearmLengthMeters = armSpan * 0.47;
  const shoulderWidthMeters = headHeightMeters * lerp(1.55, 2.08, blend01) * shoulderFactor;
  const waistWidthMeters = shoulderWidthMeters * lerp(0.68, 0.62, blend01) * waistFactor;
  const hipWidthMeters = shoulderWidthMeters * lerp(0.84, 0.78, blend01);

  const verticalChainSumMeters =
    headHeightMeters + neckLengthMeters + torsoLengthMeters + pelvisHeightMeters +
    thighLengthMeters + shinLengthMeters + footHeightMeters;

  const allValues = [
    totalHeightMeters, headHeightMeters, neckLengthMeters, torsoLengthMeters,
    pelvisHeightMeters, thighLengthMeters, shinLengthMeters, footHeightMeters,
    upperArmLengthMeters, forearmLengthMeters, shoulderWidthMeters, waistWidthMeters, hipWidthMeters,
  ];
  const invariantsValid =
    allValues.every((v) => Number.isFinite(v) && v > 0) &&
    Math.abs(verticalChainSumMeters - totalHeightMeters) < 1e-4;

  return {
    headToBodyRatio: round4(ratio),
    normalizedBlend01: round4(blend01),
    totalHeightMeters: round4(totalHeightMeters),
    headHeightMeters: round4(headHeightMeters),
    neckLengthMeters: round4(neckLengthMeters),
    torsoLengthMeters: round4(torsoLengthMeters),
    pelvisHeightMeters: round4(pelvisHeightMeters),
    thighLengthMeters: round4(thighLengthMeters),
    shinLengthMeters: round4(shinLengthMeters),
    footHeightMeters: round4(footHeightMeters),
    upperArmLengthMeters: round4(upperArmLengthMeters),
    forearmLengthMeters: round4(forearmLengthMeters),
    shoulderWidthMeters: round4(shoulderWidthMeters),
    waistWidthMeters: round4(waistWidthMeters),
    hipWidthMeters: round4(hipWidthMeters),
    verticalChainSumMeters: round4(verticalChainSumMeters),
    invariantsValid,
  };
}
