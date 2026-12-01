/**
 * @file chunked-sqlite-text-types.ts
 * @description `.clip` 텍스트·작품 정보 레이어의 글자 묶음 타입. 가져오기의 공개 타입(`chunked-sqlite-document-types.ts`)이 다시 내보낸다.
 *              사실의 출처와 근거 수준은 설계 문서 3.8절에 있다.
 */


/** 서식 레코드 하나(ID와 길이). 뜻을 모르는 레코드도 목록에 남긴다. */
export interface ClipTextRecord {
  readonly id: number;
  readonly byteLength: number;
}

/**
 * 서식 레코드 42의 외접 사각형. 순서 `(x0, y0, x1, y1)`은 S2만 실측으로 적었다(S1은 `i32 × 4`라고만 적었다). 오른쪽은 포함 좌표로 보인다
 * (S2: `x1 - x0`이 그려 둔 이미지의 폭 - 1. S1: 그 이미지는 외접 사각형보다 1 px 크다). 높이는 이미지와 맞지 않을 때가 있다고 S2가 적었다.
 */
export interface ClipTextBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 글자 묶음 하나(말풍선 하나에 든 글자, 또는 말풍선 없는 글자 덩어리). */
export interface ClipTextGroup {
  /** 본문(UTF-8을 푼 글자). */
  readonly text: string;
  /** 본문을 한도에서 잘랐는지. */
  readonly textTruncated: boolean;
  /** 서식 레코드 32: 글꼴 크기(pt). 원본은 100배한 정수다. */
  readonly fontSizePt: number | null;
  /** 서식 레코드 57: 글꼴 이름과 PostScript 이름. */
  readonly fontName: string | null;
  readonly fontPostScriptName: string | null;
  /**
   * 서식 레코드 42: 외접 사각형(레이어 화소). `balloonIndex`가 0보다 크면 그 말풍선 객체의 외접 사각형(머리 +24) 중심(내림)을 기준으로 한
   * 상대 좌표다(S1 06).
   */
  readonly bounds: ClipTextBounds | null;
  /** 서식 레코드 45: 이 묶음이 든 말풍선 번호(1부터, 꼬리를 뺀 말풍선 객체를 목록 순서대로 센다). 0이면 말풍선이 없다. */
  readonly balloonIndex: number | null;
  /** 서식 레코드 50: CSP가 이 묶음을 그려 둔 이미지의 `Offscreen.MainId`. 0이면 그려 둔 이미지가 없다. */
  readonly renderedOffscreenId: number | null;
  /** 서식 레코드 63: 묶음의 폭과 높이(px). */
  readonly size: { readonly width: number; readonly height: number } | null;
  /** 서식 레코드 64: 네 모서리. 글자 기준점에서 잰 1/100 px 단위 정수 그대로다(세로쓰기는 기준점이 오른쪽 위). */
  readonly cornersCentipixels: readonly { readonly x: number; readonly y: number }[] | null;
  /** 서식 레코드 목록(ID와 길이). */
  readonly records: readonly ClipTextRecord[];
  /** 글자 이미지를 놓는 데 쓰는 서식 레코드(22차 개정, R1). 서식 칸이 없으면 null. */
  readonly layout: ClipTextLayout | null;
  /**
   * CSP가 그려 둔 글자 이미지(레코드 50)의 왼쪽 위를 놓는 캔버스 좌표(22차 개정, R1·R0): 말풍선 중심 + 레코드 42의 왼쪽 위 + 레이어
   * 오프셋(설계 문서 3.8절). 회전·기울기·뒤집기(23차 개정)와 정렬 오프셋(24차 개정)은 CSP의 식대로 더 옮긴다. 이미지가 없거나 자리를 정할
   * 수 없으면 null.
   */
  readonly imageOrigin: { readonly x: number; readonly y: number } | null;
}

/**
 * 글자 이미지의 자리에 관여하는 서식 레코드(22차 개정, R1: CSP의 서식 처리 함수 0x10298bdea가 `PWTextObject`의 칸에 넣는 값). 레코드가 없으면
 * 각 값은 변환 없음(0도, 뒤집지 않음, 정렬 오프셋 없음)이다.
 */
export interface ClipTextLayout {
  /** 레코드 58: 회전(도) = 값 / 10 − 180. */
  readonly rotationDegrees: number;
  /** 레코드 59·60: 가로·세로 기울기(도) = 값 / 10 − 90. 렌더러 판이 1002보다 크고 레코드 66이 1이면 CSP는 쓰지 않는다. */
  readonly skewXDegrees: number;
  readonly skewYDegrees: number;
  /** 레코드 61·62: 좌우·상하 뒤집기. */
  readonly flipHorizontal: boolean;
  readonly flipVertical: boolean;
  /** 레코드 49: 글자 렌더러의 판(R0는 모두 1000). */
  readonly rendererVersion: number | null;
  /** 레코드 53이 1이면 CSP가 정렬 오프셋을 더한다(판이 1002보다 크고 레코드 66이 1이면 더하지 않는다). */
  readonly alignmentOffset: boolean;
  /**
   * 레코드 55: 정렬 오프셋의 방식(24차 개정, R1). 가로쓰기는 0·1·2가 틀 안의 위·가운데·아래, 세로쓰기는 오른쪽·가운데·왼쪽 맞춤에 해당한다.
   * 레코드가 없으면 0(CSP의 기본값).
   */
  readonly alignmentMode: number;
  /** 레코드 33(글꼴 스타일, `PWFont::SetFontStyle`)의 비트 0x10: 세로쓰기(24차 개정, R1 `PWTextObject::IsVertical`). */
  readonly vertical: boolean;
  /** 레코드 66이 1인지. */
  readonly modernLayout: boolean;
  /** 레코드 54의 첫 값: 글자 뒤 배경을 칠하는지(이 코덱은 칠하지 않는다). */
  readonly background: boolean;
}

/**
 * 레이어 하나의 글자 묶음. 묶음의 뜻은 위치로 정해진다. 첫 묶음(`groups[0]`)은 `TextLayerString`·`TextLayerAttributes`, 둘째부터는 두 배열
 * 열에서 온다. 첫 칸 둘이 NULL이어도 배열에 묶음이 있으면 `groups[0]`은 빈 본문·서식 없음으로 자리를 지킨다(작품 정보 레이어의 작가명이 작품명
 * 자리로 올라오지 않게).
 */
export interface ClipTextContent {
  readonly groups: readonly ClipTextGroup[];
}
