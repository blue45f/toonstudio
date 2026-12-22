/**
 * @file chunked-sqlite-text-types.ts
 * @description `.clip` 텍스트·작품 정보 레이어의 글자 묶음 타입. 가져오기의 공개 타입(`chunked-sqlite-document-types.ts`)이 다시 내보낸다.
 *              사실의 출처와 근거 수준은 설계 문서 3.8절에 있다.
 */

import type { ClipRgb } from "./chunked-sqlite-layer-color";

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
  /** 기본 글꼴의 이름(서식 레코드 31, 없으면 글꼴 목록인 레코드 57의 첫 이름)과 그 글꼴의 PostScript 이름(레코드 57). */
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
  /** 글자 색·굵기·정렬·줄 간격과 구간 서식(31차 개정, R1·R0). 서식 칸이 없으면 null. */
  readonly format: ClipTextFormat | null;
  /**
   * CSP가 그려 둔 글자 이미지(레코드 50)의 왼쪽 위를 놓는 캔버스 좌표(22차 개정, R1·R0): 말풍선 중심 + 레코드 42의 왼쪽 위 + 레이어
   * 오프셋(설계 문서 3.8절). 회전·기울기·뒤집기(23차 개정)와 정렬 오프셋(24차 개정)은 CSP의 식대로 더 옮긴다. 이미지가 없거나 자리를 정할
   * 수 없으면 null.
   */
  readonly imageOrigin: { readonly x: number; readonly y: number } | null;
}

/**
 * 글자 이미지의 자리에 관여하는 서식 레코드(22차 개정, R1: CSP의 서식 처리 함수가 CSP 내부 함수의 칸에 넣는 값). 레코드가 없으면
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
  /** 레코드 33(글꼴 스타일, CSP 내부 함수)의 비트 0x10: 세로쓰기(24차 개정, R1 CSP 내부 함수). */
  readonly vertical: boolean;
  /** 레코드 66이 1인지. */
  readonly modernLayout: boolean;
  /** 레코드 54의 첫 값: 글자 뒤 배경을 칠하는지(이 코덱은 칠하지 않는다). */
  readonly background: boolean;
}

/** 값이 걸리는 본문의 구간. 자리는 UTF-16 코드 단위이고 `end`는 들지 않는다. 줄바꿈도 본문에 저장된 그대로(CRLF면 둘로) 센다. */
export interface ClipTextSpan<T> {
  readonly start: number;
  readonly end: number;
  readonly value: T;
}

/** 글꼴 구간(레코드 11)의 값. 굵게·기울임은 구간의 값이 묶음의 기본값을 대신한다. */
export interface ClipTextFontFace {
  readonly bold: boolean;
  readonly italic: boolean;
  /** 이 구간만의 글자 색. null이면 묶음의 색. */
  readonly color: ClipRgb | null;
  /** 글자 크기(pt). 백분율로 저장된 크기는 묶음의 크기에 곱했다. null이면 묶음의 크기. */
  readonly sizePt: number | null;
  /** 글꼴 이름. null이면 묶음의 글꼴. */
  readonly name: string | null;
}

/** 줄 맞춤. 가로쓰기는 왼쪽·오른쪽, 세로쓰기는 위·아래가 `start`·`end`다. 줄마다 첫 글자의 값을 쓴다. */
export type ClipTextAlign = "start" | "end" | "center";

/**
 * 줄 간격. `gap`은 글꼴의 줄 높이에 `gapPt`를 더하고, `percent`는 줄 높이에 `percent` ÷ 100을 곱한다. 어느 쪽인지는 본문 첫 글자의
 * 구간이 글 전체에 정하고, 값은 줄마다 첫 글자의 구간에서 읽는다. 첫 줄에는 쓰지 않는다.
 */
export interface ClipTextLineSpace {
  readonly mode: "gap" | "percent";
  readonly gapPt: number;
  readonly percent: number;
}

/** 글자의 가로·세로 배율(1이 원래 크기). */
export interface ClipTextScale {
  readonly horizontal: number;
  readonly vertical: number;
}

/** 글자 테두리. 두께의 단위 번호는 캔버스 크기의 단위 번호와 같다(0이 픽셀). */
export interface ClipTextEdge {
  readonly width: number;
  readonly unitCode: number;
  readonly color: ClipRgb;
}

/** 구간 서식. 구간이 덮지 않은 글자는 묶음의 기본값을 쓴다. 구간은 저장된 순서(앞에서부터)다. */
export interface ClipTextSpans {
  readonly font: readonly ClipTextSpan<ClipTextFontFace>[];
  readonly align: readonly ClipTextSpan<ClipTextAlign>[];
  readonly lineSpace: readonly ClipTextSpan<ClipTextLineSpace>[];
  /** 자간(pt). */
  readonly letterSpace: readonly ClipTextSpan<number>[];
  readonly scale: readonly ClipTextSpan<ClipTextScale>[];
  readonly underline: readonly ClipTextSpan<boolean>[];
  readonly strikeout: readonly ClipTextSpan<boolean>[];
  readonly outline: readonly ClipTextSpan<boolean>[];
  /** 세로쓰기에서 가로로 눕혀 한 칸에 넣는 글자들(縦中横). */
  readonly horizontalInVertical: readonly ClipTextSpan<boolean>[];
  /** 읽는 글자(루비). */
  readonly ruby: readonly ClipTextSpan<string>[];
}

/** 묶음의 글자 서식: 기본값과 구간 서식. 레코드가 없으면 굵게·기울임·밑줄·취소선은 꺼짐, 정렬은 `start`, 줄 간격은 더하는 값 0이다. */
export interface ClipTextFormat {
  /** 레코드 33의 비트 0x1·0x2·0x4·0x8. */
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strikeout: boolean;
  /** 레코드 34. 없으면 null. */
  readonly color: ClipRgb | null;
  /** 레코드 35. */
  readonly align: ClipTextAlign;
  /** 레코드 37. */
  readonly lineSpace: ClipTextLineSpace;
  /** 레코드 56. 꺼져 있거나 없으면 null. */
  readonly edge: ClipTextEdge | null;
  readonly spans: ClipTextSpans;
}

/**
 * 레이어 하나의 글자 묶음. 묶음의 뜻은 위치로 정해진다. 첫 묶음(`groups[0]`)은 `TextLayerString`·`TextLayerAttributes`, 둘째부터는 두 배열
 * 열에서 온다. 첫 칸 둘이 NULL이어도 배열에 묶음이 있으면 `groups[0]`은 빈 본문·서식 없음으로 자리를 지킨다(작품 정보 레이어의 작가명이 작품명
 * 자리로 올라오지 않게).
 */
export interface ClipTextContent {
  readonly groups: readonly ClipTextGroup[];
}
