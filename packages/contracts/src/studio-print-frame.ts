/**
 * 인쇄 원고의 재단 안내선: 종이를 자르는 재단선, 그 밖으로 그림을 더 그려 두는 도련, 중요한 그림과 글을 두는 기본 틀.
 *
 * 화면에서 자리만 알려 주고 내보내는 그림에는 들어가지 않는다. 자리는 페이지의 화소이고 페이지 밖으로 나갈 수 있다.
 */
export interface StudioPrintFrameBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioPrintFrame {
  readonly trim: StudioPrintFrameBox;
  /** 재단선 바깥으로 그림을 더 그려 두는 폭. 없으면 0이다. */
  readonly bleed: number;
  readonly inner: StudioPrintFrameBox | null;
}

/** 페이지 하나에 적는 수의 최대. 펼침면은 왼쪽과 오른쪽을 차례로 적는다. */
export const STUDIO_PRINT_FRAME_MAX_COUNT = 2;
/** 자리와 크기의 최대(px). */
export const STUDIO_PRINT_FRAME_MAX_PIXELS = 100_000;

const hasExactKeys = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const isPixels = (value: unknown, least: number): value is number =>
  typeof value === "number" && value >= least && value <= STUDIO_PRINT_FRAME_MAX_PIXELS;

function isStudioPrintFrameBox(value: unknown): value is StudioPrintFrameBox {
  return hasExactKeys(value, ["x", "y", "width", "height"])
    && isPixels(value.x, -STUDIO_PRINT_FRAME_MAX_PIXELS) && isPixels(value.y, -STUDIO_PRINT_FRAME_MAX_PIXELS)
    && isPixels(value.width, 0) && value.width > 0 && isPixels(value.height, 0) && value.height > 0;
}

function isStudioPrintFrame(value: unknown): value is StudioPrintFrame {
  return hasExactKeys(value, ["trim", "bleed", "inner"]) && isStudioPrintFrameBox(value.trim)
    && isPixels(value.bleed, 0) && (value.inner === null || isStudioPrintFrameBox(value.inner));
}

/** 페이지에 적을 수 있는 재단 안내선인지. 저장본과 실시간 변경처럼 밖에서 온 값을 받을 때 쓴다. */
export function isStudioPrintFrames(value: unknown): value is readonly StudioPrintFrame[] {
  return Array.isArray(value) && value.length > 0 && value.length <= STUDIO_PRINT_FRAME_MAX_COUNT && value.every(isStudioPrintFrame);
}
