/** 배치 창과 편집기 사이에서 같은 단위와 범위를 사용한다. */
export const MAX_MODEL_HEIGHT_CM = 1200;
export const modelHeightFloorCm = (role: string) => role === "prop" ? 1 : 5;

export type ModelTurnDegrees = -90 | 0 | 90 | 180;

export function isModelTurn(value: unknown): value is ModelTurnDegrees {
  return value === 0 || value === 90 || value === 180 || value === -90;
}

export function rotateModelQuarterTurn(angle: ModelTurnDegrees, step: -1 | 1): ModelTurnDegrees {
  const next = angle + 90 * step;
  if (isModelTurn(next)) return next;
  return next === 270 ? -90 : 180;
}
