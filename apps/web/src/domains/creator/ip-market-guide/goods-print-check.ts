/**
 * 굿즈를 맡기기 전에 작가가 적은 크기와 여백을 점검한다.
 *
 * 300 DPI와 3mm는 인쇄소가 흔히 요구하는 값이고 업체마다 다르다. 적지 않은 값은 통과로 보지 않고 확인하라고 한다.
 */

const PRINT_DPI = 300;
const PRINT_MARGIN_MM = 3;
const MM_PER_INCH = 25.4;

export interface GoodsPrintSpec {
  /** 완성 크기. */
  readonly widthMm: number;
  readonly heightMm: number;
  /** 재단선 밖으로 더 그린 폭. */
  readonly bleedMm: number | null;
  /** 글자와 얼굴을 재단선에서 안쪽으로 들인 폭. */
  readonly safeMarginMm: number | null;
  readonly imageWidthPx: number | null;
  readonly imageHeightPx: number | null;
  readonly color: "cmyk" | "rgb" | "unknown";
  /** 아크릴이나 스티커처럼 모양대로 자르는 굿즈. */
  readonly dieCut: boolean;
  readonly hasCutLine: boolean;
  readonly rightsChecked: boolean;
}

export type GoodsPrintItemId = "resolution" | "bleed" | "safe-margin" | "color" | "cut-line" | "rights";
export type GoodsPrintState = "ok" | "fix" | "ask";

export interface GoodsPrintResult {
  /** 300 DPI로 인쇄하려면 필요한 가로와 세로 픽셀. */
  readonly neededPx: readonly [width: number, height: number];
  /** 그림을 이 크기로 인쇄할 때의 해상도. 픽셀을 적지 않았으면 null이다. */
  readonly dpi: number | null;
  readonly items: readonly { readonly id: GoodsPrintItemId; readonly state: GoodsPrintState }[];
}

export function checkGoodsPrint(spec: GoodsPrintSpec): GoodsPrintResult {
  const [width, height] = [spec.widthMm, spec.heightMm].map((mm) => (mm + (spec.bleedMm ?? 0) * 2) / MM_PER_INCH) as [number, number];
  const dpi = spec.imageWidthPx === null || spec.imageHeightPx === null
    ? null
    : Math.floor(Math.min(spec.imageWidthPx / width, spec.imageHeightPx / height));
  const atLeast = (value: number | null, least: number): GoodsPrintState => (value === null ? "ask" : value >= least ? "ok" : "fix");
  return {
    neededPx: [Math.ceil(width * PRINT_DPI), Math.ceil(height * PRINT_DPI)],
    dpi,
    items: [
      { id: "resolution", state: atLeast(dpi, PRINT_DPI) },
      { id: "bleed", state: atLeast(spec.bleedMm, PRINT_MARGIN_MM) },
      { id: "safe-margin", state: atLeast(spec.safeMarginMm, PRINT_MARGIN_MM) },
      { id: "color", state: spec.color === "cmyk" ? "ok" : "ask" },
      ...(spec.dieCut ? [{ id: "cut-line", state: spec.hasCutLine ? "ok" : "fix" } as const] : []),
      { id: "rights", state: spec.rightsChecked ? "ok" : "ask" },
    ],
  };
}
