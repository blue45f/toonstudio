const fields = ["headScale", "legRatio", "torsoRatio", "shoulderRatio", "armRatio"] as const;
type BodyField = (typeof fields)[number];

/** 배역별 스킨 보정 비율이다. 키와 장면상의 위치는 모델의 변환으로 관리한다. */
export type StageBodyProportions = Readonly<Record<BodyField, number>>;

export const DEFAULT_STAGE_BODY_PROPORTIONS: StageBodyProportions = Object.freeze({
  headScale: 1, legRatio: 1, torsoRatio: 1, shoulderRatio: 1, armRatio: 1,
});

function range(min: number, max: number): readonly [number, number] {
  return Object.freeze([min, max] as const);
}

export const STAGE_BODY_PROPORTION_LIMITS = Object.freeze({
  headScale: range(0.84, 1.28),
  legRatio: range(0.86, 1.16),
  torsoRatio: range(0.92, 1.10),
  shoulderRatio: range(0.90, 1.12),
  armRatio: range(0.90, 1.12),
});

/** 다섯 값이 모두 유효할 때만 새 사본을 만든다. 저장된 수치를 반올림하거나 범위에 맞춰 바꾸지 않는다. */
export function normalizeStageBodyProportions(raw: unknown): StageBodyProportions | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
  const prototype: unknown = Object.getPrototypeOf(raw);
  if ((prototype !== Object.prototype && prototype !== null) || Reflect.ownKeys(raw).length !== fields.length) return;
  const result = { ...DEFAULT_STAGE_BODY_PROPORTIONS };
  for (const key of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    const value: unknown = descriptor?.value;
    const [min, max] = STAGE_BODY_PROPORTION_LIMITS[key];
    if (!descriptor?.enumerable || typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) return;
    result[key] = value;
  }
  return result;
}
