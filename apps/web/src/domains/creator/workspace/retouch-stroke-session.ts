/** 긋는 동안 이어서 계산하는 픽셀 리터치 획(혼색·문지르기·닷지/번)의 공통 계약. */

import type { RetouchDabPoint } from "./retouch-dab-path";

/** 이미지 안쪽으로 자른, 이번에 바뀌었을 수 있는 네모(픽셀). */
export interface RetouchDirtyRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface RetouchStrokeSession {
  /** 새로 온 점들에서 생기는 도장만 픽셀에 찍고, 바뀐 네모를 돌려준다. 아직 찍을 것이 없으면 null. */
  extend: (added: readonly RetouchDabPoint[]) => RetouchDirtyRect | null;
  /** 획을 끝낸다. 기다리던 도장과 끝점 도장을 찍는다. 점을 어떻게 나눠 넣었든 결과는 같다. */
  finish: () => RetouchDirtyRect | null;
}

export interface RetouchStrokeSessionOptions {
  /** 한 획이 찍을 수 있는 도장 수의 상한. 생략하면 한 번에 굽는 경로의 상한을 쓴다. */
  readonly dabLimit?: number;
  /** 도장을 찍기 직전, 그 도장이 바꿀 수 있는 네모. 획을 취소할 때 되돌릴 픽셀을 이때 떠 둔다. */
  readonly beforeDab?: (rect: RetouchDirtyRect) => void;
}

/** 아무 것도 그리지 않는 획(세기 0, 크기 0 등). */
export const EMPTY_RETOUCH_STROKE_SESSION: RetouchStrokeSession = {
  extend: () => null,
  finish: () => null,
};

export interface RetouchTouchedArea {
  /** 도장을 찍기 전에 부른다. 작은 도장은 닿는 거리를 따로 알려 준다. */
  readonly touch: (center: RetouchDabPoint, reach?: number) => void;
  /** 지난번에 물은 뒤로 바뀐 네모. 없으면 null. */
  readonly take: () => RetouchDirtyRect | null;
}

/** 도장마다 바뀌는 네모(중심에서 reach 픽셀까지)를 모은다. 이미지 밖의 도장은 세지 않는다. */
export function trackRetouchTouchedArea(
  imageWidth: number,
  imageHeight: number,
  fullReach: number,
  beforeDab?: (rect: RetouchDirtyRect) => void,
): RetouchTouchedArea {
  let touched: RetouchDirtyRect | null = null;
  return {
    touch(center, reach = fullReach) {
      const x = Math.max(0, Math.floor(center.x - reach));
      const y = Math.max(0, Math.floor(center.y - reach));
      const width = Math.min(imageWidth, Math.ceil(center.x + reach) + 1) - x;
      const height = Math.min(imageHeight, Math.ceil(center.y + reach) + 1) - y;
      if (!(width > 0 && height > 0)) return;
      const rect = { x, y, width, height };
      beforeDab?.(rect);
      touched = touched ? unionRetouchDirtyRect(touched, rect) : rect;
    },
    take() {
      const rect = touched;
      touched = null;
      return rect;
    },
  };
}

export function unionRetouchDirtyRect(a: RetouchDirtyRect, b: RetouchDirtyRect): RetouchDirtyRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
