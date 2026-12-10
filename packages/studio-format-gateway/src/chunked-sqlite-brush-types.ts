/**
 * `.clip` 브러시 설정의 타입(28차 개정. 29차 개정에서 수 열을 CSP가 읽는 열 전부로 넓히고 기본값과 둘째 설정을 더했다. 설계 문서 3.13절). 해석과 효과
 * 식은 `chunked-sqlite-brush.ts`, 읽기는 `chunked-sqlite-brush-reader.ts`, 기본값은 `chunked-sqlite-brush-defaults.ts`, 한 번 찍는 값은
 * `chunked-sqlite-brush-stamp.ts`에 있다. 문서 결과 타입(`chunked-sqlite-document-types.ts`)이 이 파일의 타입을 다시 내보낸다.
 */

/** 효과 BLOB 열(15개). 모두 같은 배치다. `RotationEffector`·`RotationEffectorInSpray`는 이름과 달리 정수 열이라 여기 없다. */
export type ClipBrushEffectorColumn =
  | "SizeEffector"
  | "OpacityEffector"
  | "FlowEffector"
  | "IntervalEffector"
  | "ThicknessEffector"
  | "TextureDensityEffector"
  | "MixColorEffector"
  | "MixAlphaEffector"
  | "BlurEffector"
  | "SubColorEffector"
  | "SpraySizeEffector"
  | "SprayDensityEffector"
  | "HueChangeEffector"
  | "SaturationChangeEffector"
  | "ValueChangeEffector";

/** 실수 열(33개, R1: CSP의 브러시 설정 읽기가 실수로 받는 열 전부). 끝의 둘은 R0의 표에 없고 R1에만 있다. */
export type ClipBrushValueColumn =
  | "PenRadius"
  | "FlowBase"
  | "Hardness"
  | "IntervalBase"
  | "ThicknessBase"
  | "RotationBase"
  | "RotationInSprayBase"
  | "RotationRandom"
  | "RotationRandomInSpray"
  | "TextureScale"
  | "TextureRotate"
  | "TextureOffsetX"
  | "TextureOffsetY"
  | "TextureBrightness"
  | "TextureContrast"
  | "TextureDensityBase"
  | "MixColorBase"
  | "MixAlphaBase"
  | "ColorExtension"
  | "BlurBase"
  | "SubColorBase"
  | "HueChangeBase"
  | "SaturationChangeBase"
  | "ValueChangeBase"
  | "SpraySizeBase"
  | "SprayDensityBase"
  | "SprayBias"
  | "WaterEdgeRadius"
  | "WaterEdgeAlphaPower"
  | "WaterEdgeValuePower"
  | "WaterEdgeBlur"
  | "WaterEdgeStrength"
  | "WaterEdgeVividness";

/**
 * 정수 열(22개, R1: CSP의 브러시 설정 읽기가 32비트 정수로 받는 열 전부). 행을 잇는 `NextIndex`·`DualStyleIndex`는 설정의 값이 아니라 여기 없다.
 * `MipmapIndexToPlot`·`BrushColorMixingMode`·`BrushLMSLinearity`·`BlurKind`·`WaterEdgeStyle`은 R0의 표에 없고 R1에만 있다.
 */
export type ClipBrushIntegerColumn =
  | "StyleFlag"
  | "AntiAlias"
  | "MipmapIndexToPlot"
  | "AutoIntervalType"
  | "RotationEffector"
  | "RotationEffectorInSpray"
  | "PatternStyle"
  | "CompositeMode"
  | "DualCompositeMode"
  | "TexturePattern"
  | "TextureFlag"
  | "TextureComposite"
  | "UseWaterColor"
  | "WaterColorType"
  | "BrushColorMixingMode"
  | "BrushLMSLinearity"
  | "BlurKind"
  | "ChangeDrawColorTarget"
  | "SprayFlag"
  | "FixedSpray"
  | "WaterEdgeFlag"
  | "WaterEdgeStyle";

/** 효과 그래프 하나(`BrushEffectorGraphData` 한 행 또는 CSP의 기본 곡선). 점은 저장 순서이고 16개까지다. */
export interface ClipBrushGraph {
  /** `BrushEffectorGraphData.MainId`. CSP의 기본 곡선이면 null. */
  readonly id: number | null;
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/**
 * 브러시 효과 하나(효과 BLOB 한 칸). 효과는 기준값에 차례로 곱하는 배율이다: 필압, 기울기, 속도, (호출자가 켤 때) 난수, 입·출. 계산은
 * `applyClipBrushEffector`다.
 */
export interface ClipBrushEffector {
  /**
   * 원본 비트. 0x10 필압, 0x20 기울기, 0x40 속도, 0x80 난수, 0x100 입·출(`CLIP_BRUSH_EFFECTOR_FLAG`). 효과 계산은 0x1을 보지 않고, 그 값을 쓰는
   * 쪽이 따로 본다(`clipBrushThickness`, `clipBrushStamp` 등).
   */
  readonly flags: number;
  /** 필압 효과의 최소(f32). 배율은 최소 + (1 − 최소) × 그래프(필압)다. 비트가 없으면 0. */
  readonly pressureMin: number;
  /** 기울기 효과의 최소·최대(f32). 배율은 최소 + (최대 − 최소) × 그래프(기울기)다. 최대 칸이 없으면 1. */
  readonly tiltMin: number;
  readonly tiltMax: number;
  /** 속도·난수·입출 효과의 최소(f32). 배율은 최소 + (1 − 최소) × 입력이다. 비트가 없으면 0. */
  readonly velocityMin: number;
  readonly randomMin: number;
  readonly fadeMin: number;
  /** BLOB에 적힌 그래프 번호(`BrushEffectorGraphData.MainId`). 비트가 없거나(속도는 옛 배치라서) 칸이 없으면 null. */
  readonly pressureGraphId: number | null;
  readonly tiltGraphId: number | null;
  readonly velocityGraphId: number | null;
  /**
   * 계산에 쓰는 그래프. 비트가 있으면 늘 있다: 번호의 그래프를 읽은 그래프 목록에서 찾지 못하면(속도는 번호 칸이 없어도) CSP처럼 그 효과의 기본
   * 곡선(`CLIP_BRUSH_DEFAULT_GRAPHS`, `id`가 null)이다. 비트가 없으면 null.
   */
  readonly pressureGraph: ClipBrushGraph | null;
  readonly tiltGraph: ClipBrushGraph | null;
  readonly velocityGraph: ClipBrushGraph | null;
}

/** 브러시 설정 하나(`BrushStyle` 한 행, 28차 개정). */
export interface ClipBrushStyle {
  /** `BrushStyle.MainId`. */
  readonly id: number;
  /**
   * 효과 칸(15개). 열이 없거나 칸이 NULL·빈 BLOB이면 CSP처럼 효과가 없는 기본값(비트 0, 기울기 최대 1)이다. 칸을 풀지 못하면 null이고 경고를
   * 남긴다(`clip-brush-effector-invalid`. CSP는 그 칸에서 예외를 던지고 브러시 읽기 코드에는 받는 곳이 없다, 설계 문서 3.13절).
   */
  readonly effectors: Readonly<Record<ClipBrushEffectorColumn, ClipBrushEffector | null>>;
  /**
   * 실수 열의 값(`CLIP_BRUSH_VALUE_COLUMNS` 33개가 늘 다 있다, 29차 개정). 열이 없거나 칸이 NULL이면 CSP가 설정을 만들 때 두는 기본값
   * (`CLIP_BRUSH_VALUE_DEFAULTS`)이다. 칸이 수가 아니거나 유한하지 않아도 기본값을 싣고 `clip-brush-value-invalid`로 알린다.
   */
  readonly values: Readonly<Record<ClipBrushValueColumn, number>>;
  /**
   * 정수 열의 값(`CLIP_BRUSH_INTEGER_COLUMNS` 22개가 늘 다 있다, 29차 개정). CSP처럼 칸의 아래 32비트를 쓴다(열에 따라 부호가 있거나 없다). 기본값
   * (`CLIP_BRUSH_INTEGER_DEFAULTS`)을 싣는 경우는 `values`와 같다.
   */
  readonly integers: Readonly<Record<ClipBrushIntegerColumn, number>>;
  /**
   * `BrushStyle.DualStyleIndex`(29차 개정, R1에만 있는 열). 0이면 둘째 설정이 없다. 열이 없거나 칸이 NULL이면 0이다. `dualStyle`로 읽힌 설정 자신은
   * 늘 0이다(CSP는 둘째 설정 행의 연결 열을 읽지 않는다).
   */
  readonly dualStyleId: number;
  /**
   * 이중 브러시의 둘째 설정(29차 개정). CSP는 `DualStyleIndex`가 0이 아니면 그 번호의 행을 사슬과 상관없이 바로 찾아 이 설정에 딸린 설정으로 읽는다.
   * 번호가 0이거나 행이 없으면 null이다. R0에는 이 열이 있는 파일이 없다.
   */
  readonly dualStyle: ClipBrushStyle | null;
}

/**
 * 효과 계산의 입력(획의 한 점). 점 칸(설계 문서 3.9절)에서 오는 값이다: 필압(+36), 기울기(+40, 도 ÷ 90), 속도(+44), 입·출 계수(+52).
 */
export interface ClipBrushInput {
  readonly pressure: number;
  readonly tilt: number;
  readonly velocity: number;
  readonly fade: number;
}
