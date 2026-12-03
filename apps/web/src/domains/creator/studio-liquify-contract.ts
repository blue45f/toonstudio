/** Lightweight UI/pointer contract kept outside the on-demand pixel engine. */
export const STUDIO_LIQUIFY_MODES = [
  "push",
  "twirl-clockwise",
  "twirl-counterclockwise",
  "pinch",
  "bloat",
  // Procreate Liquify 의 Crystals·Edge: 획에서 밖으로 조각마다 다르게 밀기, 획 방향 선으로 빨아들이기.
  "crystals",
  "edge",
  // CSP Liquify 의 Push left·Push right: 획 진행 방향의 왼쪽·오른쪽으로 픽셀을 민다.
  "push-left",
  "push-right",
] as const;

export type StudioLiquifyMode = (typeof STUDIO_LIQUIFY_MODES)[number];

/** 이동 방향이 필요한 모드(밀기·왼쪽 밀기·오른쪽 밀기) — 두 점 이상이어야 dab 이 생긴다. */
export function isDirectionalStudioLiquifyMode(mode: StudioLiquifyMode): boolean {
  return mode === "push" || mode === "push-left" || mode === "push-right";
}

export const LIQUIFY_RADIUS_RANGE = { min: 20, max: 240, step: 5 } as const;
export const LIQUIFY_RADIUS_DEFAULT = 80;
export const LIQUIFY_STRENGTH_RANGE = { min: 10, max: 100, step: 5 } as const;
export const LIQUIFY_STRENGTH_DEFAULT = 50;
export const LIQUIFY_HARDNESS_RANGE = { min: 0, max: 100, step: 5 } as const;
export const LIQUIFY_HARDNESS_DEFAULT = 50;
export const LIQUIFY_MIN_RADIUS_RANGE = { min: 0, max: 100, step: 5 } as const;
export const LIQUIFY_MIN_RADIUS_DEFAULT = 20;
export const LIQUIFY_STABILIZER_RANGE = { min: 0, max: 100, step: 5 } as const;
export const LIQUIFY_STABILIZER_DEFAULT = 0;
export const LIQUIFY_SPACING_RANGE = { min: 10, max: 75, step: 5 } as const;
export const LIQUIFY_SPACING_DEFAULT = 35;
/** Procreate Liquify Distortion·Momentum 대응 흐트러짐·관성(%). 0 이면 이전 획과 같다. */
export const LIQUIFY_DISTORTION_RANGE = { min: 0, max: 100, step: 5 } as const;
export const LIQUIFY_DISTORTION_DEFAULT = 0;
export const LIQUIFY_MOMENTUM_RANGE = { min: 0, max: 100, step: 5 } as const;
export const LIQUIFY_MOMENTUM_DEFAULT = 0;
/** 관성 100% 에서 손을 뗀 뒤 효과가 이어지는 거리(브러시 반경의 배수, 여기서 정한 값). */
export const LIQUIFY_MOMENTUM_MAX_RADII = 3;

/** 관성(0..1)이 마지막 dab 너머로 dab 을 이어 놓는 거리(px). 굽기 영역 계획도 같은 값으로 넓힌다. */
export function liquifyMomentumReachPx(radiusPx: number, momentum: number | undefined): number {
  if (!Number.isFinite(radiusPx) || radiusPx <= 0 || momentum === undefined || !Number.isFinite(momentum)) return 0;
  return Math.min(1, Math.max(0, momentum)) * LIQUIFY_MOMENTUM_MAX_RADII * radiusPx;
}

/** Worker 프로토콜과 순수 엔진이 함께 사용하는 직렬화/할당 안전 상한. */
export const LIQUIFY_MAX_INPUT_POINTS = 20_000;
/** dx+dy Float32Array 합계 128MiB. */
export const LIQUIFY_MAX_FIELD_CELLS = 16_777_216;
/** 한 stroke가 누적할 수 있는 최대 변위는 brush 반경의 이 배수로 제한된다. */
export const LIQUIFY_MAX_DISPLACEMENT_RADIUS_RATIO = 2;

/** Percent-based UI values are normalized to 0..1 once at the pixel-engine boundary. */
export interface StudioLiquifyBrushDynamics {
  readonly hardness?: number;
  readonly minimumRadiusRatio?: number;
  readonly pressureAffectsRadius?: boolean;
  readonly pressureAffectsStrength?: boolean;
  readonly stabilizer?: number;
  readonly spacingRatio?: number;
  /** 흐트러짐(0..1): dab 마다 밀기 방향·비틀림을 결정적 잡음으로 흔든다(liquify/studio-liquify-stroke-dynamics.ts). */
  readonly distortion?: number;
  /** 관성(0..1): 손을 뗀 뒤 획이 나가던 쪽으로 효과를 이어 간다. */
  readonly momentum?: number;
}

const LIQUIFY_MODE_SET: ReadonlySet<string> = new Set(STUDIO_LIQUIFY_MODES);

export function normalizeStudioLiquifyMode(mode: unknown): StudioLiquifyMode {
  return typeof mode === "string" && LIQUIFY_MODE_SET.has(mode)
    ? (mode as StudioLiquifyMode)
    : "push";
}
