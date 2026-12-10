/**
 * `.clip` 브러시 설정(`BrushStyle`)의 수 열과, CSP가 그 열에 두는 기본값(29차 개정, 설계 문서 3.13절).
 *
 * CLIP STUDIO PAINT 5.1.5(macOS)는 브러시 설정을 먼저 기본값으로 만들고 행에서 읽은 칸만 그 위에 덮어쓴다. 표에 없는 열은 조회에서 빠지고 NULL 칸은
 * 대입을 건너뛰므로 둘 다 기본값이 남는다(R1: 설정을 만드는 코드와 행을 읽는 코드를 정적 분석했다). 그래서 판독기도 없는 열과 NULL 칸에 같은 기본값을
 * 싣는다. R0의 표에는 이 가운데 일곱 열(`MipmapIndexToPlot`, `BrushColorMixingMode`, `BrushLMSLinearity`, `BlurKind`, `WaterEdgeStyle`,
 * `WaterEdgeStrength`, `WaterEdgeVividness`)이 없고, 옛 파일에는 다른 열도 여럿 없다. 디컴파일한 코드는 옮기지 않았고 값만 적었다.
 */

import type { ClipBrushIntegerColumn, ClipBrushValueColumn } from "./chunked-sqlite-brush-types";
import type { ClipSqliteValue } from "./chunked-sqlite-document-types";

/** 실수 열과 CSP의 기본값(R1). 열의 차례는 CSP가 행에서 읽는 차례다. */
export const CLIP_BRUSH_VALUE_DEFAULTS: Readonly<Record<ClipBrushValueColumn, number>> = Object.freeze({
  PenRadius: 0,
  FlowBase: 1,
  Hardness: 1,
  IntervalBase: 1,
  ThicknessBase: 1,
  RotationBase: 0,
  RotationInSprayBase: 0,
  RotationRandom: 1,
  RotationRandomInSpray: 1,
  TextureScale: 1,
  TextureRotate: 0,
  TextureOffsetX: 0,
  TextureOffsetY: 0,
  TextureBrightness: 0,
  TextureContrast: 0,
  TextureDensityBase: 1,
  MixColorBase: 1,
  MixAlphaBase: 1,
  ColorExtension: 0,
  BlurBase: 0,
  SubColorBase: 0,
  HueChangeBase: 0,
  SaturationChangeBase: 0,
  ValueChangeBase: 0,
  SpraySizeBase: 1,
  SprayDensityBase: 1,
  SprayBias: 1,
  WaterEdgeRadius: 1,
  WaterEdgeAlphaPower: 0,
  WaterEdgeValuePower: 0,
  WaterEdgeBlur: 0,
  WaterEdgeStrength: 1,
  WaterEdgeVividness: 0,
});

/**
 * 정수 열과 CSP의 기본값(R1). `StyleFlag`의 기본값은 0x1C600이다. `PatternStyle`·`TexturePattern`·`FixedSpray`는 다른 표의 행 번호이고 0이면 CSP가
 * 찾지 않는다.
 */
export const CLIP_BRUSH_INTEGER_DEFAULTS: Readonly<Record<ClipBrushIntegerColumn, number>> = Object.freeze({
  StyleFlag: 0x1c600,
  AntiAlias: 2,
  MipmapIndexToPlot: 0,
  AutoIntervalType: 2,
  RotationEffector: 0,
  RotationEffectorInSpray: 0,
  PatternStyle: 0,
  CompositeMode: 0,
  DualCompositeMode: 1,
  TexturePattern: 0,
  TextureFlag: 0,
  TextureComposite: 0,
  UseWaterColor: 0,
  WaterColorType: 0,
  BrushColorMixingMode: 0,
  BrushLMSLinearity: 0,
  BlurKind: 0,
  ChangeDrawColorTarget: 1,
  SprayFlag: 0,
  FixedSpray: 0,
  WaterEdgeFlag: 0,
  WaterEdgeStyle: 0,
});

/** `ClipBrushStyle.values`의 열(33개). */
export const CLIP_BRUSH_VALUE_COLUMNS: readonly ClipBrushValueColumn[] = Object.freeze(Object.keys(CLIP_BRUSH_VALUE_DEFAULTS) as ClipBrushValueColumn[]);

/** `ClipBrushStyle.integers`의 열(22개). */
export const CLIP_BRUSH_INTEGER_COLUMNS: readonly ClipBrushIntegerColumn[] = Object.freeze(Object.keys(CLIP_BRUSH_INTEGER_DEFAULTS) as ClipBrushIntegerColumn[]);

/** CSP가 부호 없는 32비트로 받는 정수 열(R1: 비트 묶음과 행 번호). 나머지 정수 열은 부호 있는 32비트로 받는다. */
const UNSIGNED_COLUMNS: ReadonlySet<ClipBrushIntegerColumn> = new Set<ClipBrushIntegerColumn>([
  "StyleFlag",
  "RotationEffector",
  "RotationEffectorInSpray",
  "PatternStyle",
  "TexturePattern",
  "TextureFlag",
  "UseWaterColor",
  "SprayFlag",
  "FixedSpray",
  "WaterEdgeFlag",
]);

/** 정수 열을 CSP가 부호 없는 32비트로 받는지(R1). */
export function isClipBrushUnsignedColumn(name: ClipBrushIntegerColumn): boolean {
  return UNSIGNED_COLUMNS.has(name);
}

const INT64_MAX = BigInt("9223372036854775807");
const INT64_MIN = BigInt("-9223372036854775808");
const TWO_POW_63 = 2 ** 63;

/**
 * 수 칸을 CSP처럼 32비트 정수로 바꾼다(R1): CSP는 SQLite가 64비트 정수로 돌려준 값의 아래 32비트를 그대로 쓴다(범위를 누르지 않는다). 실수 칸이면
 * SQLite가 먼저 0 쪽으로 버려 64비트 정수로 만들고 범위 밖은 끝값으로 누른다. 수가 아니거나 NaN이면 null이다(SQLite 칸에는 NaN이 없고, 글자·BLOB 칸은
 * CSP가 SQLite의 변환 규칙으로 수를 만들지만 판독기는 그 칸의 내용을 요청하지 않아 따라 하지 않는다).
 */
export function clipBrushInt32(cell: ClipSqliteValue | undefined, unsigned: boolean): number | null {
  let whole: bigint;
  if (typeof cell === "bigint") whole = cell;
  else if (typeof cell !== "number" || Number.isNaN(cell)) return null;
  else if (cell >= TWO_POW_63) whole = INT64_MAX;
  else if (cell <= -TWO_POW_63) whole = INT64_MIN;
  else whole = BigInt(Math.trunc(cell));
  const low = Number(BigInt.asUintN(32, whole));
  return unsigned ? low : low | 0;
}

/**
 * 수 칸을 실수로 바꾼다. 유한한 수만 받는다: CSP는 무한대도 그대로 읽지만(R1: SQLite가 돌려준 실수를 그대로 둔다) 판독기는 설정의 값을 유한한 수로
 * 지키려고 무한대와 NaN을 받지 않는다(null).
 */
export function clipBrushReal(cell: ClipSqliteValue | undefined): number | null {
  const value = typeof cell === "bigint" ? Number(cell) : cell;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
