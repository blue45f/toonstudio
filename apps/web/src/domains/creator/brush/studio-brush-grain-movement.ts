/**
 * 그레인 움직임(Procreate 핸드북 Brush Studio › Grain › Movement).
 *
 * 공개 문서의 뜻: 0% 는 결이 캔버스에 붙어 있어 붓이 그 위를 문지르는 "질감(texturized)" 이고, 100% 는 결이 dab 마다 붓과 함께
 * 굴러가는 "굴리기(rolling)" 다. 여기서는 결 표본의 기준점을 원래 기준점(캔버스 고정이면 원점, 획 고정이면 획 시작점)에서
 * dab 중심 쪽으로 movement 만큼 옮겨 그 사이를 잇는다. 100% 면 모든 dab 이 같은 결 무늬를 찍는다(사상은 여기서 정함).
 *
 * movement 가 0 이거나 없으면 기준점과 공간이 그대로라 저장된 획의 결 바이트가 바뀌지 않는다.
 */
import type { StudioBrushGrainSpace } from "./studio-brush-material-dynamics";

export const STUDIO_BRUSH_GRAIN_MOVEMENT_LIMITS = { min: 0, max: 1 } as const;

/** 정규화된 grain 에 붙일 movement 항목. 0 이하·비정상 값이면 키를 만들지 않아 기존 정규 JSON 을 지킨다. */
export function studioBrushGrainMovementEntry(value: unknown): { movement?: number } {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return {};
  return { movement: Math.min(STUDIO_BRUSH_GRAIN_MOVEMENT_LIMITS.max, value) };
}

export interface StudioBrushGrainMovementAnchor {
  readonly space: StudioBrushGrainSpace;
  readonly strokeOriginX: number | undefined;
  readonly strokeOriginY: number | undefined;
}

/**
 * movement 를 반영한 결 기준점. 결 표본은 `(x − 기준점) / scale` 로 읽으므로, 획 고정 공간에 옮긴 기준점을 넘기면 된다.
 * movement 가 없으면 입력을 그대로 돌려준다.
 */
export function resolveStudioBrushGrainMovementAnchor(
  grain: { readonly space: StudioBrushGrainSpace; readonly movement?: number },
  centerX: number,
  centerY: number,
  strokeOriginX: number | undefined,
  strokeOriginY: number | undefined,
): StudioBrushGrainMovementAnchor {
  const movement = grain.movement ?? 0;
  if (!(movement > 0) || !Number.isFinite(centerX) || !Number.isFinite(centerY)) {
    return { space: grain.space, strokeOriginX, strokeOriginY };
  }
  const strokeFixed = grain.space === "stroke-fixed";
  const baseX = strokeFixed && Number.isFinite(strokeOriginX) ? strokeOriginX! : 0;
  const baseY = strokeFixed && Number.isFinite(strokeOriginY) ? strokeOriginY! : 0;
  const t = Math.min(1, movement);
  return {
    space: "stroke-fixed",
    strokeOriginX: baseX + (centerX - baseX) * t,
    strokeOriginY: baseY + (centerY - baseY) * t,
  };
}
