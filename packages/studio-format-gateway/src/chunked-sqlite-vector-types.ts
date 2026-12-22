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
   * 점 +32의 플래그(`CLIP_VECTOR_POINT_FLAG`). 읽은 그대로 싣는다(30차 개정 R1: CSP는 읽을 때 32비트를 다 두고 저장할 때 하위 24비트만 쓴다. 위
   * 비트는 편집 중의 선택 상태다).
   */
  readonly flags: Uint32Array;
  /** 점 +36의 필압(0~1). 나머지 칸(+40~+87)은 가져오기의 `vectorPointDetails`가 참일 때만 `details`에 싣는다(27차 개정). */
  readonly pressure: Float32Array;
  /**
   * 점 꼬리의 구간 조종점(18차 개정, 30차 개정 R1). 꼬리는 점 시작에서 머리 +12의 점 공통 크기(88)만큼 뒤에 있고, 담긴 수는 점 크기가 아니라
   * 객체의 곡선 종류(`curve`)가 정한다: 2차 베지에는 점마다 (x, y) 하나, 3차 베지에는 (x1, y1, x2, y2) 둘이 점 순서로 이어진다. 점 i의 것은 점
   * i에서 다음 점(닫힌 모양의 마지막 점이면 첫 점)으로 가는 구간의 조종점이고 열린 모양의 마지막 점 값은 쓰이지 않는다. 꺾은선·스플라인이거나
   * 점이 없으면 null.
   */
  readonly controls: Float64Array | null;
  /**
   * 점 +16~+31의 구간 외접 사각형과 +40~+87의 나머지 칸(27차 개정, 30차 개정에서 사각형을 더했다). 가져오기의 `vectorPointDetails`가 참일 때만
   * 만들고 아니면 null이다.
   */
  readonly details: ClipVectorPointDetails | null;
}

/**
 * 점 플래그(점 +32)의 비트(27차·31차 개정 R1·R0).
 * - `corner`(0x1): 모서리 점. 스플라인이 여기서 끊긴다(양쪽 구간이 이 점 너머의 점을 보지 않는다).
 * - `cornerExtension`(0x2): 모서리 연장을 찍는다. 점에서 `CLIP_VECTOR_POINT_VALUE`의 `cornerX`·`cornerY` 방향으로 `cornerLength`만큼 곧게 찍어 모서리를
 *   뾰족하게 한다. R0에서는 늘 0x1과 함께 있었다. 30차 개정까지는 이 비트를 모서리로 적었다(S1 05).
 * - `sharpStart`(0x10): 나가는 구간의 시작 폭·불투명도를, `sharpEnd`(0x20): 들어오는 구간의 끝 폭·불투명도를 구간의 다른 끝 점에서 구한다: 폭 =
 *   (1 − h) × 다른 끝의 폭 배율 × 0.2, 불투명도 = 흐름 × 다른 끝의 불투명도 배율 × h. h는 끝 모양 그림을 쓰는 브러시면 0, 아니면 `Hardness`다. 굳은
 *   둥근 붓은 폭이 0으로 뾰족해진다.
 * - `directWidth`(0x1000)·`directOpacity`(0x2000): 폭·불투명도 배율에 브러시 효과가 이미 곱해져 있다. 구간의 두 끝에 다 있으면 난수 항만 걸고, 한
 *   끝에만 있으면 표지가 없는 쪽의 배율을 구간 내내 쓴다.
 * R0에는 0x40(0x43으로)과 0x200(꺾은선 획)도 있다. 뜻은 확인하지 못했다.
 */
export const CLIP_VECTOR_POINT_FLAG = Object.freeze({
  corner: 0x1,
  cornerExtension: 0x2,
  sharpStart: 0x10,
  sharpEnd: 0x20,
  directWidth: 0x1000,
  directOpacity: 0x2000,
} as const);

/**
 * 점 +16~+31과 +40~+87(27차 개정, 30차 개정, 설계 문서 3.9절). 뜻은 CLIP STUDIO PAINT 5.1.5(맥)가 점을 저장하고 구간을 그리는 코드를 정적
 * 분석해(R1) 정했고 CELSYS 공식 샘플(R0)의 분포로 맞춰 보았다. 열마다 타입 배열을 두면 객체마다 배열이 너무 많아져 실수 열 칸은 점마다 이어
 * 붙인 배열 하나에 담는다.
 */
export interface ClipVectorPointDetails {
  /**
   * 점 +16~+31의 구간 외접 사각형(i32 × 4: 왼쪽·위·오른쪽·아래, 레이어 화소)을 점 순서로 이어 붙였다(30차 개정). 점 i에서 다음 점으로 가는 구간이
   * 그린 자리를 덮는다. CSP는 저장된 객체를 그릴 때 그리기 영역과 겹치지 않는 구간을 이 사각형으로 건너뛰고(다시 계산하지 않는다), 머리의
   * 외접 사각형은 점 사각형들의 합이다(R0의 객체 77,581개 모두).
   */
  readonly segmentBounds: Int32Array;
  /**
   * 점마다 실수 `CLIP_VECTOR_POINT_VALUE.stride`(10)개를 점 순서로 이어 붙였다. 점 i의 칸 k는 `values[i * stride + k]`다. CSP처럼 읽을 때
   * 모서리 길이(`cornerLength`)가 1e-8보다 작으면 모서리 방향(`cornerX`·`cornerY`)을 0으로 둔다(30차 개정 R1. NaN은 그대로다).
   */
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
 * - `cornerLength`(+64)·`cornerX`(+68)·`cornerY`(+72): 모서리 연장의 길이(px)와 단위 방향. 점 플래그 `cornerExtension`일 때 찍는다.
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

/**
 * 구간을 잇는 곡선(18차 개정, 30차 개정 R1). CSP는 객체 플래그를 0x20(2차 베지에), 0x40(3차 베지에), 0x80(스플라인) 순서로 보아 처음 있는 비트로
 * 점의 종류를 정하고 셋 다 없으면 꺾은선이다(0x10은 보지 않는다).
 */
export type ClipVectorCurve = "polyline" | "quadratic-bezier" | "cubic-bezier" | "spline";

/**
 * 벡터 객체의 종류(30차 개정 R1). CSP는 객체 머리가 아니라 목록이 정한다: 레이어의 획·채움·말풍선 목록마다 그 종류의 객체를 만들고 종류별
 * 칸(공통 머리 뒤 획 16·채움 4·말풍선 24바이트)을 읽는다.
 */
export type ClipVectorObjectKind = "stroke" | "fill" | "balloon";

/**
 * 객체 플래그(머리 +20)의 비트(30차 개정 R1·R0). 종류 비트는 객체를 만들 때 붙는다(획 0x1, 채움 0x102, 말풍선 0x108, 자 0x4). 곡선 비트는
 * `ClipVectorCurve`의 순서로 본다. `closed`(0x100)는 닫힌 모양이다. `cornerMode`(0x1000)는 편집할 때 모서리를 다시 만드는 방식의 표지로, 그리기에는
 * 쓰지 않는다. CSP는 저장할 때 `saved`(하위 24비트)만 쓰고, 위 8비트는 편집 중의 선택 상태다. 0x2000은 그리기 도구가 붙이지만 뜻을 확인하지
 * 못했다.
 */
export const CLIP_VECTOR_OBJECT_FLAG = Object.freeze({
  stroke: 0x1,
  fill: 0x2,
  ruler: 0x4,
  balloon: 0x8,
  polyline: 0x10,
  quadraticBezier: 0x20,
  cubicBezier: 0x40,
  spline: 0x80,
  closed: 0x100,
  cornerMode: 0x1000,
  saved: 0xffffff,
} as const);

/**
 * 말풍선 칸 +0의 플래그(30차 개정 R1). CSP의 말풍선 도구는 0x120(채움만)·0x170(선만)·0x130(선과 채움), 꼬리 도구는 0x111, 컷 틀은 0x410을 만든다.
 * - `tail`(0x1): 꼬리. 그 앞에서 가장 가까운, 이 비트가 없는 객체가 주 말풍선이고 테두리 브러시·선 크기·색은 주 말풍선의 것을 쓴다.
 * - `linked`(0x2): 앞 말풍선을 따라 함께 고르고 옮긴다. `outline`(0x10): 테두리를 그린다(만들 때의 기본값).
 * - `noFill`(0x40): 주 말풍선에 있으면 안쪽을 채우지 않는다. `merge`(0x100): 같은 목록의 다른 닫힌 모양 안에 드는 테두리 찍기를 숨겨 겹친
 *   말풍선을 합쳐 보이게 한다. `ownFill`(0x200): 자기 채움 설정과 불투명도 1을 쓰고, `merge`의 판정을 뒤집는다.
 * - `frame`(0x400): 컷 틀. 뒤의 컷 틀 안에 드는 앞 객체의 테두리 찍기를 숨긴다. `noSnap`(0x1000): 맞춤을 끈다.
 * - 0x20은 도구가 붙이지만 읽는 코드를 찾지 못했다.
 */
export const CLIP_VECTOR_BALLOON_FLAG = Object.freeze({
  tail: 0x1,
  linked: 0x2,
  outline: 0x10,
  noFill: 0x40,
  merge: 0x100,
  ownFill: 0x200,
  frame: 0x400,
  noSnap: 0x1000,
} as const);

/**
 * 벡터 객체 하나(획, 채움, 말풍선, 꼬리, 컷 틀). 설계 문서 3.9절. 30차 개정(R1·R0): 머리는 공통 머리(+0~, CSP 5.1.5는 76바이트, R0는 72바이트)
 * 뒤에 종류별 칸이 오고, 칸의 뜻은 객체의 종류(`kind`)가 정한다. 종류별 칸의 필드는 그 종류가 아니면 null이다.
 */
export interface ClipVectorObject {
  /** 객체 종류. 가져오기는 목록을 가리킨 레이어 열로 정한다. 종류를 받지 않고 데이터만 풀면 머리 크기와 공통 머리 크기의 차이(16·4·24)로 짐작하고, 맞지 않으면 null이다. */
  readonly kind: ClipVectorObjectKind | null;
  /** 머리 +0의 머리 크기(공통 머리 + 종류별 칸). R0는 획 88·말풍선 96이고 CSP 5.1.5는 획 92·채움 80·말풍선 100을 쓴다. */
  readonly headerSize: number;
  /** 머리 +4의 공통 머리 크기. CSP 5.1.5는 76, R0는 72다. 종류별 칸은 객체 시작에서 이만큼 뒤에 있다. */
  readonly commonSize: number;
  /** 머리 +8의 점 크기. 점은 이 간격으로 이어진다. 2차 베지에는 104, 3차 베지에는 120, 나머지는 88이다(점이 없으면 0일 수 있다). */
  readonly pointSize: number;
  /** 머리 +12의 점 공통 크기(88). 점 꼬리(조종점)는 점 시작에서 이만큼 뒤에 있다(점이 없으면 0일 수 있다). */
  readonly commonPointSize: number;
  /**
   * 머리 +20의 플래그. 읽은 그대로다(`CLIP_VECTOR_OBJECT_FLAG`. CSP는 저장할 때 하위 24비트만 쓴다). R0의 획은 0x2081·0x3081 등, 말풍선은 0x118·0x188
   * 등이었다.
   */
  readonly flags: number;
  /** 곡선 종류(18차 개정, 30차 개정 R1). 플래그 0x20, 0x40, 0x80 순서로 보아 처음 있는 비트로 정하고 셋 다 없으면 꺾은선이다. */
  readonly curve: ClipVectorCurve;
  /**
   * 닫힌 모양인지: 플래그 0x100(30차 개정 R1·R0. 29차 개정까지는 0x1000과 도형 종류로 정했다). 닫힌 모양은 마지막 점에서 첫 점으로 가는 구간도
   * 그린다. 채움 객체와 말풍선의 안쪽은 이 비트와 상관없이 늘 닫힌 다각형으로 채우고(짝홀 규칙), 0x100이 있을 때만 닫는 구간이 곡선이다.
   */
  readonly closed: boolean;
  /** 머리 +24의 외접 사각형(레이어 화소). 점의 구간 사각형들의 합이다. */
  readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  /**
   * 머리 +40의 주 색과 +52의 보조 색(각 32비트 값의 상위 8비트). 획은 주 색으로 그린다. 채움 객체는 주 색으로 채운다. 말풍선은 주 말풍선의
   * 주 색이 테두리, 보조 색이 안쪽이다(30차 개정 R1).
   */
  readonly mainColor: { readonly r: number; readonly g: number; readonly b: number };
  readonly subColor: { readonly r: number; readonly g: number; readonly b: number };
  /**
   * 머리 +64의 불투명도(f64, 보통 1). 27차 개정 R1: CSP의 객체 불투명도와 획 불투명도가 모두 이 칸이다. R0의 객체 77,581개는 모두 1이었다. 30차
   * 개정 R1: 말풍선 안쪽의 불투명도는 자기 `ownFill`이면 1, 주 말풍선이 `noFill`이면 0, 아니면 주 말풍선의 이 값이다.
   */
  readonly opacity: number;
  /**
   * 머리 +72의 u32(30차 개정 R1). 공통 머리가 76 이상일 때만 있고 72면 null이다(CSP는 0으로 둔다). 0이 아니면 CSP는 점에 저장된 찍기 상태
   * (+76·+80·+84)를 버리고 객체의 시드부터 모든 구간을 다시 계산해 덮어쓴 뒤 0으로 돌린다. 0이면 저장된 상태로 구간마다 이어 그린다(브러시
   * 설정의 `StyleFlag` 0x20도 다시 계산하게 한다).
   */
  readonly redraw: number | null;
  /**
   * 획: 칸 +0의 브러시 설정(`BrushStyle.MainId`). 말풍선: 칸 +4의 테두리 브러시 설정(0은 설정 없음. 꼬리는 주 말풍선의 것을 쓴다). 채움: null.
   * 설정은 가져오기의 `vectorBrushStyles`가 참이면 결과의 `brushStyles`에서 찾는다(28차 개정).
   */
  readonly brushStyleId: number | null;
  /** 획: 칸 +4의 브러시 크기(f64, 반지름 px). 다른 종류는 null. */
  readonly brushSize: number | null;
  /**
   * 채움: 칸 +0의 채움 설정(`FillStyle.MainId`). 말풍선: 칸 +8의 안쪽 채움 설정(0은 설정 없음. `ownFill`이 아니면 주 말풍선의 것을 쓴다). 획:
   * null. 29차 개정까지 `shapeBrushStyleIds`의 둘째 번호였다.
   */
  readonly fillStyleId: number | null;
  /** 말풍선: 칸 +12의 테두리 크기(f64, 획의 `brushSize`와 같은 단위). `outline`이 없으면 CSP는 0으로 본다. 다른 종류는 null. */
  readonly lineSize: number | null;
  /** 말풍선: 칸 +0의 플래그(`CLIP_VECTOR_BALLOON_FLAG`). 29차 개정까지 `shapeType`이었다. 다른 종류는 null. */
  readonly balloonFlags: number | null;
  /**
   * 획: 칸 +12, 말풍선: 칸 +20의 난수 시드(u32, 객체를 만든 순간의 밀리초 틱). 그리기의 난수 상태가 이 값에서 시작하고(이중 브러시는
   * `seed × 0x41C64E6D + 0x12D687`), 첫 점의 `randomState`와 보통 같다. 꼬리는 자기 시드로 그린다. 채움: null.
   */
  readonly seed: number | null;
  readonly points: ClipVectorPoints;
}

/** 벡터 목록 하나. 색인 경로에서는 `VectorObjectList` 한 행, 옛 BLOB 열 경로에서는 `Layer`의 BLOB 열 하나다(30차 개정). */
export interface ClipVectorList {
  /** 색인 경로: `VectorObjectList.MainId`(목록을 가리킨 레이어 색인 열의 값). 옛 BLOB 열 경로: null. */
  readonly id: number | null;
  /**
   * 목록을 가리킨 레이어 열: `VectorNormalStrokeIndex`(옛 열 `VectorNormalStroke`)는 획, `VectorNormalFillIndex`(`VectorNormalFill`)는 채움,
   * `VectorNormalBalloonIndex`(`VectorNormalBalloon`)는 말풍선이다. 목록의 객체 종류(`ClipVectorObject.kind`)가 이것이다.
   */
  readonly role: ClipVectorObjectKind;
  readonly objects: readonly ClipVectorObject[];
  readonly pointCount: number;
  /** 객체를 끝까지 읽지 못했는지(한도, 손상, 외부 블록을 판정할 수 없음). 저장된 데이터가 없어 빈 목록이면 false다. */
  readonly truncated: boolean;
}

/**
 * 레이어의 벡터 내용(30차 개정 R1). CSP가 벡터 관리자를 만드는 레이어(`VectorNormalType`이 NULL이 아니고 색인 열이나 옛 BLOB 열에 값이 있다)에만
 * 있다.
 */
export interface ClipVectorContent {
  /**
   * `Layer.VectorNormalType`의 정수 값(정수가 아니면 null). CSP는 1이면 말풍선 목록만(안쪽 다음 테두리), 아니면 채움 목록 다음 획 목록을 그린다.
   * 3은 컷 틀 레이어로, 말풍선 목록을 컷 틀 경로가 그린다. R0는 0·2(획), 1·3(말풍선)이었다.
   */
  readonly vectorType: number | null;
  /**
   * 목록을 찾은 길. `index`: 색인 열(`VectorNormal*Index`) 가운데 NULL이 아닌 것이 있어 0이 아닌 색인마다 `VectorObjectList`의 행 하나를 찾았다.
   * `columns`: 색인 열이 모두 NULL이라 `Layer`의 옛 BLOB 열 셋에서 목록 셋을 만들었다(빈 열은 빈 목록).
   */
  readonly source: "index" | "columns";
  /** 목록. 획, 채움, 말풍선 순서다. */
  readonly lists: readonly ClipVectorList[];
  /** 문서의 목록 행 조회가 한도에 닿아 이 레이어의 목록 행을 찾았는지 알 수 없으면 true(빠진 목록이 있을 수 있다). */
  readonly listsTruncated: boolean;
}
