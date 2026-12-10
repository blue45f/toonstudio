/**
 * @file chunked-sqlite-vector-types.ts
 * @description `.clip` 벡터 목록의 객체·점 타입. 가져오기의 공개 타입(`chunked-sqlite-document-types.ts`)이 다시 내보낸다.
 *              사실의 출처와 근거 수준은 설계 문서 3.9절에 있다.
 */

/** 벡터 객체의 점들. 열마다 타입 배열 하나다(점 객체를 만들지 않아 메모리를 줄인다). 좌표는 레이어 화소다. */
export interface ClipVectorPoints {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /**
   * 점 +32의 플래그(하위 24비트만 저장된다). 0x2는 모서리(S1 05. 27차 개정 R1: 이 점에서 모서리 연장을 찍는다). 27차 개정 R1: 0x1000이면 폭을,
   * 0x2000이면 불투명도를 브러시 효과 없이 점의 배율 값으로 바로 쓴다. 0x10이 있는 점은 나가는 구간의 시작 폭·불투명도를, 0x20이 있는 점은 들어오는
   * 구간의 끝 폭·불투명도를 이웃 점의 값에서 다시 계산한다(계산 내용은 따라가지 않았다). 나머지 비트는 미해명이다.
   */
  readonly flags: Uint32Array;
  /** 점 +36의 필압(0~1). 나머지 칸(+40~+87)은 가져오기의 `vectorPointDetails`가 참일 때만 `details`에 싣는다(27차 개정). */
  readonly pressure: Float32Array;
  /**
   * 점 +88부터의 구간 조종점(18차 개정). 점 크기 104면 점마다 (x, y) 하나, 120이면 (x1, y1, x2, y2) 둘이 점 순서로 이어진다. 점 i의 것은 점 i에서
   * 다음 점(닫힌 모양의 마지막 점이면 첫 점)으로 가는 구간의 조종점이고 열린 모양의 마지막 점 값은 쓰이지 않는다. 점 크기 88이거나 점이 없으면 null.
   */
  readonly controls: Float64Array | null;
  /** 점 +40~+87의 나머지 칸(27차 개정). 가져오기의 `vectorPointDetails`가 참일 때만 만들고 아니면 null이다. */
  readonly details: ClipVectorPointDetails | null;
}

/**
 * 점 +40~+87(27차 개정, 설계 문서 3.9절). 뜻은 CLIP STUDIO PAINT 5.1.5(맥)가 점을 저장하고 구간을 그리는 코드를 정적 분석해(R1) 정했고 CELSYS
 * 공식 샘플(R0)의 분포로 맞춰 보았다. 열마다 타입 배열을 두면 객체마다 배열이 너무 많아져 실수 열 칸은 점마다 이어 붙인 배열 하나에 담는다.
 */
export interface ClipVectorPointDetails {
  /** 점마다 실수 `CLIP_VECTOR_POINT_VALUE.stride`(10)개를 점 순서로 이어 붙였다. 점 i의 칸 k는 `values[i * stride + k]`다. */
  readonly values: Float32Array;
  /** 점 +80의 난수 상태(u32). 그 점에서 시작하는 구간을 그리기 시작할 때의 값이다(획의 처음은 획의 난수 시드). */
  readonly randomState: Uint32Array;
  /** 점 +84의 끝 모양 순서 카운터(i32). 여러 끝 모양을 차례로 쓰는 브러시가 찍을 때마다 하나씩 늘리는 값의 구간 시작 값이다(획의 처음은 0). */
  readonly tipCounter: Int32Array;
}

/**
 * `ClipVectorPointDetails.values`의 칸 자리(27차 개정). 기본값이 있는 칸은 CSP가 새 점에 넣는 값이다.
 * - `tilt`(+40): 펜 기울기(도 ÷ 90, 0~1). `velocity`(+44): 속도(0~1). `angle`(+48): 각도(도). 0이면 없음이고 구간 안에서는 360도를 감아 돌며 잇는다.
 * - `fade`(+52): 입·출 계수(기본 1). 필압·기울기·속도·난수처럼 브러시 효과의 입력이다.
 * - `width`(+56): 폭 배율(기본 1). 브러시 크기 효과(필압 등)를 건 크기에 곱한다. 점 플래그 0x1000이면 크기 효과를 건너뛰고 이 배율을 바로 쓴다.
 * - `opacity`(+60): 불투명도(흐름) 배율(기본 1). 흐름 효과를 건 값에 곱하고 0x2000이면 흐름 효과를 건너뛰고 바로 쓴다.
 * - `cornerLength`(+64)·`cornerX`(+68)·`cornerY`(+72): 모서리 연장의 길이(px)와 단위 방향. 점 플래그 0x2(모서리)일 때 이 점에서 그 방향으로 길이만큼
 *   곧게 찍어 모서리를 뾰족하게 한다.
 * - `stampOffset`(+76): 그 점에서 시작하는 구간의 첫 찍기 자리(구간 시작에서 잰 길이, px). 앞 구간에서 남은 찍기 간격이다.
 */
export const CLIP_VECTOR_POINT_VALUE = Object.freeze({
  stride: 10,
  tilt: 0,
  velocity: 1,
  angle: 2,
  fade: 3,
  width: 4,
  opacity: 5,
  cornerLength: 6,
  cornerX: 7,
  cornerY: 8,
  stampOffset: 9,
} as const);

/** 구간을 잇는 곡선(18차 개정): 객체 플래그 0x10 직선, 0x20 2차 베지에, 0x40 3차 베지에, 0x80 스플라인. */
export type ClipVectorCurve = "polyline" | "quadratic-bezier" | "cubic-bezier" | "spline";

/** 벡터 객체 하나(획, 말풍선, 꼬리, 컷 틀 등). 설계 문서 3.9절. */
export interface ClipVectorObject {
  /** 머리 크기(76·88·92·96). 88은 자유 곡선, 96은 도형(종류는 `shapeType`). */
  readonly headerSize: number;
  /** 점 크기(88·104·120). 104는 2차 베지에의 조종점 하나, 120은 3차 베지에의 조종점 둘을 더 담는다(`points.controls`). */
  readonly pointSize: number;
  /** 머리 +20의 플래그 원본(S1 05). 0x1000은 닫힌 도형이고 0x10·0x20·0x40·0x80은 곡선 종류다(`curve`. 타원 말풍선은 0x188). */
  readonly flags: number;
  /**
   * 곡선 종류(R1·R0). CSP의 구간 계산 함수처럼 플래그 0x80, 0x40, 0x10, 0x20 순서로 보아 처음 있는 비트로 정하고 넷 다 없으면 null이다.
   * R0의 객체는 모두 넷 가운데 하나만 가졌고 2차 베지에는 점 크기 104, 3차 베지에는 120이었다.
   */
  readonly curve: ClipVectorCurve | null;
  /**
   * 닫힌 모양으로 그리는지. 플래그 0x1000이 있거나 도형 종류가 말풍선(0x130)·꼬리(0x111·0x311)·컷 틀(0x410)이면 참이다. S1 05: 말풍선은
   * 0x1000이 없어도(타원 0x188) 모두 닫힌 모양이고 같은 레이어의 말풍선과 꼬리는 합쳐 안쪽을 채운다. S1 03: 컷 틀의 마스크는 틀 경로의 안쪽이다.
   */
  readonly closed: boolean;
  /** 머리 +24의 외접 사각형(레이어 화소). */
  readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  /** 머리 +40의 주 색과 +52의 보조 색(각 32비트 값의 상위 8비트). */
  readonly mainColor: { readonly r: number; readonly g: number; readonly b: number };
  readonly subColor: { readonly r: number; readonly g: number; readonly b: number };
  /** 머리 +64의 불투명도(f64, 보통 1). 27차 개정 R1: CSP의 객체 불투명도와 획 불투명도가 모두 이 칸이다. R0의 객체 77,581개는 모두 1이었다. */
  readonly opacity: number;
  /**
   * 머리 88: 브러시 설정(`BrushStyle.MainId`)과 브러시 크기(반지름, px). 다른 머리에서는 null. 설정은 가져오기의 `vectorBrushStyles`가 참이면 결과의
   * `brushStyles`에서 찾는다(28차 개정. 0은 설정 없음).
   */
  readonly brushStyleId: number | null;
  readonly brushSize: number | null;
  /**
   * 머리 96: 도형 종류(0x130 말풍선, 0x111·0x311 꼬리, 0x410 컷 틀), 설정 번호 둘, 선 크기. 다른 머리에서는 null. 설정 번호의 첫째는 테두리의
   * `BrushStyle.MainId`이고(`brushStyles`에서 찾는다. 0은 설정 없음) 둘째는 브러시 설정이 아니라 안쪽 채움의 `FillStyle.MainId`다(29차 개정에서
   * R1로 바로잡았다: CSP는 둘째 번호를 채움 설정 목록에서 찾는다. 판독기는 `FillStyle`을 읽지 않으므로 번호만 싣는다. 이름은 28차 개정의 것이다).
   */
  readonly shapeType: number | null;
  readonly shapeBrushStyleIds: readonly [number, number] | null;
  readonly lineSize: number | null;
  readonly points: ClipVectorPoints;
}

/** 벡터 목록 하나(`VectorObjectList` 한 행). */
export interface ClipVectorList {
  /** `VectorObjectList.MainId`. */
  readonly id: number;
  /**
   * 레이어의 `VectorNormalStrokeIndex`·`VectorNormalFillIndex`·`VectorNormalBalloonIndex` 가운데 이 목록을 가리키는 것. 어느 것도 아니면 `other`다.
   * 연결 열은 레이어 속성을 읽은 행에서 함께 읽는다.
   */
  readonly role: "stroke" | "fill" | "balloon" | "other";
  readonly objects: readonly ClipVectorObject[];
  readonly pointCount: number;
  /** 객체를 끝까지 읽지 못했는지(한도, 손상, 외부 블록을 판정할 수 없음). 저장된 데이터가 없어 빈 목록이면 false다. */
  readonly truncated: boolean;
}

export interface ClipVectorContent {
  readonly lists: readonly ClipVectorList[];
  /** 문서의 목록 수 한도(`clip-vector-document-limit`) 때문에 이 레이어의 목록 행을 다 읽었는지 알 수 없으면 true(빠진 목록이 있을 수 있다). */
  readonly listsTruncated: boolean;
}
