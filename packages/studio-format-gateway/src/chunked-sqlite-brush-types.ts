/**
 * `.clip` 브러시 설정의 타입(28차 개정, 설계 문서 3.13절). 해석과 계산 식은 `chunked-sqlite-brush.ts`에 있다. 문서 결과 타입
 * (`chunked-sqlite-document-types.ts`)이 이 파일의 타입을 다시 내보낸다.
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
   * 쪽이 따로 본다(`clipBrushThickness` 등).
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
   * 남긴다(`clip-brush-effector-invalid`).
   */
  readonly effectors: Readonly<Record<ClipBrushEffectorColumn, ClipBrushEffector | null>>;
  /**
   * 실수 열의 값(`CLIP_BRUSH_VALUE_COLUMNS`: `FlowBase`, `ThicknessBase`, `RotationBase` …). 열이 없거나 칸이 유한한 수가 아니면(NULL 포함) 빠진다.
   * CSP는 NULL 칸을 읽지 않고 생성자 기본값을 둔다(그 값은 따라가지 않았다). 뜻을 확인한 열은 설계 문서 3.13절 표에 있다.
   */
  readonly values: Readonly<Partial<Record<string, number>>>;
  /** 정수 열의 값(`CLIP_BRUSH_INTEGER_COLUMNS`: `StyleFlag`, `RotationEffector`, `CompositeMode` …). 빠지는 규칙은 `values`와 같다. */
  readonly integers: Readonly<Partial<Record<string, number>>>;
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
