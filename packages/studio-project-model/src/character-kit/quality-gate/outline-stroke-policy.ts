/**
 * 만화 펜선 비등방 필압 외곽선·헤어 내부선 정리·선택 실루엣 하이라이트 순수 계산 모듈.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 캘리그래피 닙(G펜 가로·세로 비등방 선폭) 기하와
 * 해상도 비례 후처리 실루엣 수식만으로 작성했다.
 */
import type { PartRole } from "../contracts";

export interface OutlinePressureAspect {
  /** 가로 뷰 법선 방향 두께 배율 */
  readonly widthScale: number;
  /** 세로 뷰 법선 방향 두께 배율 */
  readonly heightScale: number;
}

export const OUTLINE_PRESSURE_ON_ASPECT: OutlinePressureAspect = Object.freeze({
  widthScale: 1.5,
  heightScale: 0.3,
});

export const OUTLINE_PRESSURE_OFF_ASPECT: OutlinePressureAspect = Object.freeze({
  widthScale: 1.0,
  heightScale: 1.0,
});

/** 필압 외곽선 활성화 여부에 따른 가로·세로 두께 배율을 반환한다. */
export function resolveOutlinePressureAspect(outlinePressure: boolean): OutlinePressureAspect {
  return outlinePressure ? OUTLINE_PRESSURE_ON_ASPECT : OUTLINE_PRESSURE_OFF_ASPECT;
}

/** 뷰 공간 법선(nx, ny)과 기준 굵기로부터 비등방 펜선 오프셋 벡터를 계산한다. */
export function computeAnisotropicOutlineOffset(
  normalViewXY: readonly [number, number],
  baseBold: number,
  outlinePressure: boolean,
): readonly [number, number] {
  const aspect = resolveOutlinePressureAspect(outlinePressure);
  return [
    normalViewXY[0] * baseBold * aspect.widthScale,
    normalViewXY[1] * baseBold * aspect.heightScale,
  ];
}

/** 머리카락 내부 겹침 윤곽선(inline)을 생략할지 판정한다. */
export function shouldSuppressHairInline(role: PartRole, disableHairInline: boolean): boolean {
  return disableHairInline && (role === "hair" || role === "hair-accessory");
}

export type SelectionOutlineColorSlot = 0 | 1 | 2;

export interface SelectionOutlineEffectInput {
  readonly lineThickness?: number;
  readonly lineIntensity?: number;
  readonly fillAmount?: number;
  readonly colorIndex?: SelectionOutlineColorSlot;
  readonly scaleWithScreenSize?: boolean;
  readonly viewportHeightPx?: number;
  readonly cornerOutlines?: boolean;
}

export interface SelectionOutlineEffectConfig {
  readonly effectiveLineThickness: number;
  readonly lineIntensity: number;
  readonly fillAmount: number;
  readonly colorHex: string;
  readonly cornerSampleMultiplier: 1 | 2;
}

export const SELECTION_OUTLINE_COLORS: Readonly<Record<SelectionOutlineColorSlot, string>> = Object.freeze({
  0: "#ff8000",
  1: "#00bfff",
  2: "#ffd93d",
});

function finiteOrFallback(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 뷰포트 해상도에 비례하는 선택 파츠 실루엣 두께·채움·색상을 계산한다. */
export function computeSelectionOutlineEffect(
  input: SelectionOutlineEffectInput = {},
): SelectionOutlineEffectConfig {
  const baseThickness = Math.min(6, Math.max(0, finiteOrFallback(input.lineThickness, 1.25)));
  const lineIntensity = Math.min(2, Math.max(0, finiteOrFallback(input.lineIntensity, 0.5)));
  const fillAmount = Math.min(1, Math.max(0, finiteOrFallback(input.fillAmount, 0.2)));
  const colorIndex: SelectionOutlineColorSlot =
    input.colorIndex === 0 || input.colorIndex === 1 || input.colorIndex === 2
      ? input.colorIndex
      : 0;
  const scaleWithScreenSize = input.scaleWithScreenSize ?? true;
  const viewportHeightPx = Math.max(1, finiteOrFallback(input.viewportHeightPx, 1080));
  const cornerOutlines = input.cornerOutlines ?? false;

  const screenScale = scaleWithScreenSize
    ? Math.min(4, Math.max(0.5, viewportHeightPx / 1080))
    : 1;

  return Object.freeze({
    effectiveLineThickness: Number((baseThickness * screenScale).toFixed(4)),
    lineIntensity,
    fillAmount,
    colorHex: SELECTION_OUTLINE_COLORS[colorIndex],
    cornerSampleMultiplier: cornerOutlines ? 2 : 1,
  });
}
