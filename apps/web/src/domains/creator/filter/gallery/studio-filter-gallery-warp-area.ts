/**
 * 필터 갤러리 · CSP 왜곡이 함께 쓰는 범위(Area) — 범위·반지름·모양·중심 X·Y 매개변수와 그 타원.
 *
 * CSP 사용 설명서 Filters › Distort(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)의 곡면·핀치·소용돌이·
 * 파문·어안 렌즈는 같은 Area 설정(선택 범위 전체, 또는 반지름·모양으로 지정)과 캔버스 위 빨간 × 중심 끌기를 둔다. 여기서는 범위
 * 선택, 반지름(짧은 변의 %)·모양(%) 슬라이더, 중심 X·Y(그림 크기의 %) 슬라이더로 받는다. 그림 전체는 그림에 내접한 타원이고, 모양
 * 양수는 가로를, 음수는 세로를 좁힌다(설명서: 양수면 가로로 좁은 범위). 반지름·모양을 타원 반지름으로 바꾸는 셈은 여기서 정했다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const WARP_AREAS = [["entire", "그림 전체"], ["radius", "반지름·모양으로 지정"]] as const;
type WarpArea = (typeof WARP_AREAS)[number][0];

export const WARP_AREA = paramSelect<WarpArea>("area", "범위", paramChoices(...WARP_AREAS), "entire");
export const WARP_RADIUS = paramSlider("radius", "반지름", 1, 100, 40, "%");
export const WARP_SHAPE = paramSlider("shape", "모양", -90, 90, 0, "%");
export const WARP_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
export const WARP_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");

/** 범위 매개변수 다섯(범위·반지름·모양·중심 X·Y). 효과 매개변수 목록 끝에 이 순서로 붙인다. */
export const WARP_AREA_PARAMS = [WARP_AREA, WARP_RADIUS, WARP_SHAPE, WARP_CENTER_X, WARP_CENTER_Y] as const;

/** 범위 타원(픽셀). entire 는 그림 전체를 고른 경우다. */
export interface WarpAreaEllipse {
  readonly entire: boolean;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
}

/** 범위 매개변수를 width × height 그림의 타원으로 읽는다. */
export function readWarpAreaEllipse(params: StudioFilterGalleryParams, width: number, height: number): WarpAreaEllipse {
  const centerX = (readSlider(params, WARP_CENTER_X) / 100) * width, centerY = (readSlider(params, WARP_CENTER_Y) / 100) * height;
  if (readSelect(params, WARP_AREA) === "entire") return { entire: true, centerX, centerY, radiusX: width / 2, radiusY: height / 2 };
  const base = (readSlider(params, WARP_RADIUS) / 100) * Math.min(width, height);
  const shape = readSlider(params, WARP_SHAPE) / 100;
  return {
    entire: false,
    centerX,
    centerY,
    radiusX: Math.max(0.5, base * (1 - Math.max(0, shape))),
    radiusY: Math.max(0.5, base * (1 + Math.min(0, shape))),
  };
}
