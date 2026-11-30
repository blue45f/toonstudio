/** 한 입력 지점에 찍는 개수와 편차. 기본값은 종전의 고정 5개를 재현한다. */
export interface StudioScatterCountSettings {
  count: number;
  jitter: number;
}

export const DEFAULT_STUDIO_SCATTER_COUNT = 5;
export const MAX_STUDIO_SCATTER_COUNT = 12;

export function normalizeStudioScatterCount(value: unknown): StudioScatterCountSettings | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const count = "count" in value && typeof value.count === "number" && Number.isFinite(value.count)
    ? Math.max(1, Math.min(MAX_STUDIO_SCATTER_COUNT, Math.round(value.count))) : DEFAULT_STUDIO_SCATTER_COUNT;
  const jitter = "jitter" in value && typeof value.jitter === "number" && Number.isFinite(value.jitter)
    ? Math.max(0, Math.min(1, value.jitter)) : 0;
  return count === DEFAULT_STUDIO_SCATTER_COUNT && jitter === 0 ? undefined : { count, jitter };
}

export function resolveStudioScatterCount(count: number, jitter: number, randomUnit: number, limit: number): number {
  return Math.max(1, Math.min(limit, count + Math.round((randomUnit * 2 - 1) * count * jitter)));
}

export interface StudioWebScatterStampSpec {
  readonly countJitter?: number;
  readonly stampsPerStation: number;
  readonly radius: number;
  readonly seed: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC: StudioWebScatterStampSpec =
  Object.freeze({
    stampsPerStation: DEFAULT_STUDIO_SCATTER_COUNT,
    radius: 18,
    seed: 0x57_a7_0001,
    baseSize: 12,
  });
