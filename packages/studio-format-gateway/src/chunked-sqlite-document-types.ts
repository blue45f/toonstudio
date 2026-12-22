/**
 * @file chunked-sqlite-document-types.ts
 * @description `CSFCHUNK` 문서(`.clip`) 가져오기의 공개 타입, 오류 클래스, 안전 한도, 주입하는 SQLite 판독기 인터페이스.
 *
 * 읽기 코덱 전체의 근거 수준과 항목별 교차 확인은 `chunked-sqlite-document.ts` 머리말과
 * `docs/design/chunked-sqlite-document-reader-secondary-spec-2026-10-29.md`에 있다. 이 문서의 타입에는 어떤 값이 제3자 명세에서 온
 * 가정인지 필드 설명에 적었다.
 */

import type { ClipBrushPictures } from "./chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";
import type { ClipFillStyle } from "./chunked-sqlite-fill-style";
import type { ClipTimelineTransform } from "./chunked-sqlite-keyframe";
import type { ClipPreviewColor, ClipRgb } from "./chunked-sqlite-layer-color";
import type { ClipLayerMaterial } from "./chunked-sqlite-material";
import type { ClipTextContent } from "./chunked-sqlite-text-types";
import type { ClipTimeline, ClipTimelineItem } from "./chunked-sqlite-timeline";
import type { ClipVectorContent } from "./chunked-sqlite-vector-types";
import type { FormatIssue } from "./format-common";

export type ClipDocumentErrorCode =
  | "aborted"
  | "source-invalid"
  /** 필수 옵션(`openSqlite`)이 함수가 아니다. */
  | "options-invalid"
  | "source-too-large"
  /** 컨테이너가 `CSFCHUNK`가 아니거나 SQLite 구역을 찾을 수 없다. */
  | "container-invalid"
  /** SQLite 문서 DB의 필수 표(`Canvas`, `Layer`)나 루트 폴더를 찾을 수 없다. */
  | "database-invalid"
  /** 주입한 SQLite 판독기가 열기·조회에 실패했다. 원인은 `cause`에 있다. */
  | "reader-failed"
  | "limit-exceeded"
  /** 호출자가 넘긴 한도 값이 올바르지 않거나 고정 한도보다 높다. */
  | "limit-invalid";

export class ClipDocumentError extends Error {
  constructor(
    message: string,
    readonly code: ClipDocumentErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ClipDocumentError";
  }
}

// ---------------------------------------------------------------------------
// 주입하는 SQLite 판독기
// ---------------------------------------------------------------------------

/** SQLite 셀 값. 정수 열은 `number` 또는 `bigint`로 돌려줘도 된다(가져오기가 안전 정수로 환산한다). */
export type ClipSqliteValue = string | number | bigint | Uint8Array | null;

/**
 * - `value`: 셀 그대로.
 * - `present`: 셀이 NULL이 아니면 1, 아니면 0. 큰 BLOB 열이 있는지만 알고 싶을 때 쓴다(내용을 옮기지 않는다).
 * - `length`: 셀의 바이트 길이(TEXT는 DB 인코딩의 바이트 수, BLOB은 바이트 수). NULL이면 NULL. 판독기는 `octet_length(열)`로 묻는다(SQLite
 *   3.43 이상. 셀을 엔진에 올리지 않는다. TEXT에 쓴 `length(열)`은 글자 수라 첫 NUL에서 멈추고 셀도 엔진에 올린다).
 */
export type ClipSqliteColumnMode = "value" | "present" | "length";

export interface ClipSqliteColumn {
  /** 열 이름. 가져오기가 `tableColumns`로 확인한 이름만 넘기므로 판독기는 식별자로 인용(quote)해 쓰면 된다. */
  readonly name: string;
  readonly mode?: ClipSqliteColumnMode;
  /**
   * `value` 모드에서만: 셀의 앞부분만 잘라 돌려 달라는 요청. BLOB은 앞의 `limit`바이트, TEXT는 앞의 `(textLimit ?? limit) × 4`바이트(DB 인코딩의
   * 바이트)로 자른다. 판독기는 데이터베이스 안에서 자르고 잘린 값만 옮기되 셀의 형식은 바꾸지 않는다: TEXT는 글자열로, BLOB은 `Uint8Array`로
   * 돌려주고, 빈 TEXT·빈 BLOB은 NULL이 아니라 빈 값으로 돌려준다(SQLite의 `substr`은 빈 BLOB에 NULL을 낸다. 획 연결 열의 종류 판정이 NULL
   * 여부에 기댄다). 예: TEXT는 `coalesce(CAST(substr(CAST(열 AS BLOB), 1, (textLimit ?? limit) × 4) AS TEXT), '')`, BLOB은
   * `coalesce(substr(열, 1, limit), x'')`(시험용 `node:sqlite` 판독기의 식). TEXT를 글자로 세지 않는 것은 SQLite의 글자 수가 첫 NUL에서
   * 멈추고(`substr`·`length`), 잘못된 UTF-8에서는 첫 바이트 뒤의 이어짐 바이트(0x80~0xBF)를 몇 개든 한 글자로 세기 때문이다. 올바른 UTF-8이면
   * `(textLimit ?? limit)`글자는 늘 이 안에 든다. 잘린 끝의 불완전한 글자는 받는 쪽이 대체 문자로 읽는다. 이 요청이 막는 것은 **큰 셀이
   * JavaScript 힙으로 옮겨지는 것**이다. SQLite 엔진은 `substr`을 계산하려고 셀 전체를 엔진 메모리에 올릴 수 있으므로(2차 독립 검토 측정:
   * 96 MiB BLOB 한 칸에 `substr`을 적용하면 프로세스 메모리가 약 95 MiB 늘었고 `length()`는 늘지 않았다) 엔진 쪽 메모리는 이 요청으로 막히지
   * 않는다. 엔진 메모리가 문제인 환경(32비트 wasm 힙 등)의 판독기는 바이트 길이(`octet_length(열)`, SQLite 3.43 이상. 셀을 엔진에 올리지
   * 않는다)로 먼저 크기를 보고, 상한보다 크면 셀을 읽지 않고 셀과 같은 형식의 표지 값(BLOB은 `limit`바이트 이하, TEXT는 UTF-16
   * `(textLimit ?? limit) × 4`단위 이하. `textLimit`이 0이면 빈 글자)을 돌려주는 식으로 구현해도 된다. 가져오기는 돌려받은 셀이 이 약속보다
   * 길면 `reader-failed`로 멈춘다. 다만 앞부분을 값으로 쓰는 열(`TextLayerString`, 레이어 이름·UUID, `BrushStyle`의 효과 칸 열 15개,
   * `BrushEffectorGraphData.ControlPoints`)에는 표지 값이 아니라 실제 앞부분을 돌려줘야 한다(표지 값을 돌려주면 그 값이 본문·이름·브러시 효과·
   * 그래프 점으로 읽힌다). 이 저장소의 시험용 `node:sqlite` 판독기는 늘 실제 앞부분을 돌려준다. 호출자는 허용 상한보다 1 큰 값을 요청하는 곳
   * (`Offscreen.Attribute`, 텍스트 칸 넷, 그래프의 `ControlPoints`)에서만 돌려받은 길이가 그 값에 이르면 원래 셀이 상한을 넘었다고 판단한다.
   * 이름·UUID·외부 ID·브러시 효과 칸과 정수 열은 정확히 허용 길이만 요청하며 넘침을 따로 알리지 않는다(효과 칸은 CSP도 앞 40바이트 안쪽만
   * 읽는다). 정수·실수 셀은 그대로 돌려준다.
   */
  readonly limit?: number;
  /**
   * `value` 모드에서 `limit`과 함께만: 셀이 TEXT일 때 `limit` 대신 쓰는 수(0 이상, TEXT는 이 수 × 4바이트로 자른다). BLOB만 뜻이 있는 칸
   * (텍스트 서식·배열 칸, 미리보기, `Offscreen.Attribute`)과 정수 열은 0을 넘겨 TEXT 내용을 옮기지 않는다(형식을 알 수 있게 빈 글자가 온다).
   * 이름·UUID(`maxTextCharacters`의 기본값)와 외부 ID(1,024)는 TEXT도 BLOB과 같은 바이트 수까지만 받는다.
   */
  readonly textLimit?: number;
}

export interface ClipSqliteSelect {
  readonly table: string;
  /** 돌려주는 행의 값은 이 순서를 따른다. */
  readonly columns: readonly ClipSqliteColumn[];
  /** 정수 열이 `in`에 든 행만. 값은 최대 `CLIP_SQLITE_MAX_IN_VALUES`개이고 판독기는 매개변수로 바인딩한다. */
  readonly where?: { readonly column: string; readonly in: readonly number[] };
  /** `SELECT DISTINCT`. */
  readonly distinct?: boolean;
  /** 이 열의 오름차순. 생략하면 rowid 순서다. */
  readonly orderBy?: string;
  /** 돌려줄 최대 행 수. 판독기는 이를 넘겨 돌려주면 안 된다. */
  readonly limit: number;
}

/** `where.in`에 담을 수 있는 최대 값 개수(SQLite 매개변수 한도 안쪽). */
export const CLIP_SQLITE_MAX_IN_VALUES = 500;

/**
 * 읽기 전용으로 연 SQLite 문서 DB. 신뢰할 수 없는 파일이므로 판독기는 (가능하면) 읽기 전용 + 방어 모드(`trusted_schema = OFF` 등)로 열고,
 * **일반 표만** 읽으며(아래 `tableColumns`), 가져오기가 만든 `SELECT`만 실행해야 한다. 가져오기는 열·표 이름을 상수와 `tableColumns` 결과에서만 만든다.
 * SQLite 엔진 안에서 쓰는 시간과 메모리(손상된 페이지 탐색, 큰 셀에 대한 `substr` 등)는 가져오기의 한도(`maxWorkBytes` 등)와 중단 신호가
 * 셀 수도 끊을 수도 없으므로 판독기 쪽의 책임이다. 이 저장소의 시험·검사 도구용 판독기(`tests/corpus/formats/node-sqlite-clip-reader.ts`)는
 * `sqlite_master`의 정의 글자가 `CREATE TABLE`로 시작하는 표만 읽는다.
 */
export interface ClipSqliteDatabase {
  /**
   * 일반 표(정의가 `CREATE TABLE`인 표)의 열 이름 목록. 그런 표가 없으면 null. 같은 이름이 뷰나 가상 표면 표가 없는 것으로 보고 null을
   * 돌려야 한다: 뷰를 읽으면 파일이 정한 질의(재귀 CTE 등)가, 가상 표를 읽으면 그 모듈의 코드가 실행되고 그 시간은 위 한도 밖이다.
   */
  tableColumns(table: string): Promise<readonly string[] | null>;
  select(request: ClipSqliteSelect): Promise<readonly (readonly ClipSqliteValue[])[]>;
  close(): Promise<void> | void;
}

export interface ClipSqliteOpenContext {
  readonly signal?: AbortSignal;
}

/** SQLite 문서 DB 바이트로 판독기를 연다. 가져오기 코덱은 SQLite를 번들하지 않으므로 호출자가 구현을 넘긴다. */
export type ClipSqliteOpener = (
  databaseBytes: Uint8Array,
  context: ClipSqliteOpenContext,
) => Promise<ClipSqliteDatabase> | ClipSqliteDatabase;

// ---------------------------------------------------------------------------
// 한도·옵션
// ---------------------------------------------------------------------------

export interface ClipDocumentLimits {
  /** 입력 파일 최대 바이트. 입력은 비공개 사본으로 한 번 복사되므로 이 값만큼의 연속 메모리가 필요하다. */
  readonly maxSourceBytes: number;
  /** 가져올 레이어(폴더 포함) 최대 개수. */
  readonly maxLayers: number;
  /** 폴더 중첩의 최대 깊이(최상위 레이어의 깊이는 0, 그 폴더의 자식은 1). 더 깊은 레이어는 읽지 않는다. */
  readonly maxGroupDepth: number;
  /** 캔버스 한 변의 최대 픽셀 수. */
  readonly maxCanvasDimension: number;
  /** 오프스크린(레이어 하나 또는 마스크 하나)의 출력 최대 픽셀 수. 넘으면 그 오프스크린은 디코드하지 않는다. */
  readonly maxLayerPixels: number;
  /**
   * 모든 레이어의 RGBA8 출력과 모든 마스크 값(1바이트/픽셀)을 합친 최대 바이트. 레이어를 모두 먼저 풀고 마스크는 그 뒤에 푼다. 같은
   * 오프스크린을 가리키는 레이어마다 따로 복사본을 주므로 복사본도 센다. 풀다가 실패한 버퍼는 버려지므로 센 몫을 되돌려 준다. 넘겨받는 함수
   * (`pixelSink`)가 있으면 아직 넘기지 않은 버퍼의 합이다(넘긴 버퍼의 몫은 되돌려 받는다. 설계 문서 5.4절).
   */
  readonly maxDecodedBytes: number;
  /**
   * 디코드 작업량의 합(바이트로 환산, **되돌려 주지 않는 누계**). 오프스크린마다 레코드 수 x 1,024, 출력 버퍼를 만들고 채우는 데 그 크기,
   * 데이터가 있는 블록마다 해제 후 크기와 DEFLATE 블록 수 x 4,096을 더한다. `maxDecodedBytes`는 살아 있는 버퍼의 합이고 실패하면
   * 돌려주므로, 같은 큰 버퍼를 잡았다 버리기를 되풀이하는 입력이나 얇은 띠 하나가 수천 블록을 푸는 입력을 막지 못한다. 이 한도가 적대적 입력이
   * 작은 출력과 작은 파일로 큰 CPU를 쓰는 것을 막는다. 가득 찬 블록은 출력 크기의 약 2.3~2.6배를 쓰므로(Node zlib 수준 1로 만든 327,680바이트
   * 블록 4종의 측정) 기본값(4 GiB)은 `maxDecodedBytes`(1 GiB)를 가득 채운 문서도 받는다. 넘겨받는 함수(`pixelSink`)가 있으면 기본값이
   * `CLIP_STREAMING_MAX_WORK_BYTES`(16 GiB)다.
   */
  readonly maxWorkBytes: number;
  /** 미리보기 PNG 최대 바이트. 넘으면 읽지 않는다. */
  readonly maxPreviewBytes: number;
  /** 레이어 이름·UUID에서 읽는 문자 수 상한. 넘는 부분은 자른다. */
  readonly maxTextCharacters: number;
  /** 진단 목록 하나의 최대 길이(적대적 입력이 목록을 부풀리지 못하게 한다). */
  readonly maxIssues: number;
}

export const CLIP_DOCUMENT_LIMITS: ClipDocumentLimits = Object.freeze({
  maxSourceBytes: 1_073_741_824,
  maxLayers: 20_000,
  maxGroupDepth: 64,
  maxCanvasDimension: 262_144,
  maxLayerPixels: 134_217_728,
  maxDecodedBytes: 1_073_741_824,
  maxWorkBytes: 4_294_967_296,
  maxPreviewBytes: 33_554_432,
  maxTextCharacters: 1_024,
  maxIssues: 500,
});

export interface ClipDocumentImportOptions {
  /** SQLite 문서 DB를 여는 함수. 필수다. */
  readonly openSqlite: ClipSqliteOpener;
  /** 호출자는 한도를 낮추기만 할 수 있다. */
  readonly limits?: Partial<ClipDocumentLimits>;
  readonly signal?: AbortSignal;
  /** false면 구조만 읽고 픽셀·마스크 값은 디코드하지 않는다. 기본은 true. */
  readonly decodePixels?: boolean;
  /**
   * 있으면 레이어 픽셀과 마스크 값을 풀자마자 레이어마다 넘기고 결과의 `pixels`·`mask.values`는 null로 둔다(설계 문서 5.4절). 이때는
   * - 초기 값이 비어 있는 오프스크린(색은 투명, 마스크는 보임)을 저장된 블록이 덮는 사각형으로 잘라 담는다(결과의 `extent`도 그 사각형이다).
   * - `maxDecodedBytes`는 아직 넘기지 않은 버퍼에만 걸린다(넘긴 버퍼의 몫은 되돌려 받는다).
   * - `maxWorkBytes`의 기본값이 `CLIP_STREAMING_MAX_WORK_BYTES`(16 GiB)다. 큰 실제 파일이 쓰는 작업량 때문이다(R0에서 최대 9.8 GiB).
   * 함수가 던지면 가져오기를 멈추고 그 오류를 그대로 던진다. 넘긴 버퍼는 가져오기가 다시 쓰지 않으므로 함수가 가져도 된다.
   */
  readonly pixelSink?: ClipPixelSink;
  /**
   * 참이면 벡터 점의 구간 사각형(+16~+31)과 나머지 칸(+40~+87)을 `ClipVectorPoints.details`에 싣는다(27차·30차 개정). 기본은
   * false(null). 점 하나에 64바이트가 더 들고 객체마다 타입 배열 넷이 생긴다(설계 문서 5.3절).
   */
  readonly vectorPointDetails?: boolean;
  /**
   * 참이면 벡터 객체가 가리키는 브러시 설정(획과 말풍선 테두리의 `brushStyleId`)을 읽어 결과의 `brushStyles`에 싣는다(28차 개정, 설계 문서
   * 3.13절). 기본은 false(null).
   */
  readonly vectorBrushStyles?: boolean;
  /**
   * 참이면 `vectorBrushStyles`로 읽은 설정이 쓰는 끝 모양 묶음과 종이 질감을 그림까지 읽어 결과의 `brushPictures`에 싣는다(31차 개정, 설계 문서
   * 3.19·3.20절). `decodePixels`가 false여도 읽고, 그림은 `maxDecodedBytes`에 든다. 기본은 false(null).
   */
  readonly vectorBrushPictures?: boolean;
  /**
   * 참이면 벡터 객체가 가리키는 채움 설정(채움 객체와 말풍선 안쪽의 `fillStyleId`)을 읽어 결과의 `fillStyles`에 싣는다(31차 개정, 설계 문서
   * 3.13절). 기본은 false(null).
   */
  readonly vectorFillStyles?: boolean;
}

/** 레이어를 하나씩 넘겨받을 때 `maxWorkBytes`의 기본값(16 GiB). 호출자는 이보다 낮게만 정할 수 있다. */
export const CLIP_STREAMING_MAX_WORK_BYTES = 17_179_869_184;

/** 레이어 하나의 픽셀 또는 마스크 값을 넘겨받는 함수. */
export type ClipPixelSink = (delivery: ClipPixelDelivery) => void | Promise<void>;

/** `pixelSink`가 받는 버퍼 하나. */
export interface ClipPixelDelivery {
  /** 결과 `layers`의 위치. */
  readonly index: number;
  /** `Layer.MainId`. */
  readonly id: number;
  /** `pixels`면 RGBA8 직선 알파(가로 우선, 너비 x 높이 x 4바이트), `mask`면 픽셀당 1바이트(0 = 가림, 255 = 보임). */
  readonly target: "pixels" | "mask";
  /** 버퍼가 덮는 이미지 좌표 사각형(레이어의 `extent` 또는 `mask.extent`와 같다). 비어 있는 버퍼는 넘기지 않는다. */
  readonly extent: ClipExtent;
  readonly data: Uint8Array;
}

// ---------------------------------------------------------------------------
// 결과
// ---------------------------------------------------------------------------

/** 레이어 종류. 판정 순서와 근거는 `chunked-sqlite-layer-model.ts`에 있다(제3자 명세의 순서를 따른다). */
export type ClipLayerKind =
  | "folder"
  /** 폴더이면서 `ComicFrameLineMipmap`이 있는 레이어(컷 틀 폴더). 자식 연결은 일반 폴더와 같다. 표지와 "마스크를 저장하지 않는다"는 제3자 명세 S1만 적었다(S2에는 없다). */
  | "frame-folder"
  | "paper"
  | "raster"
  | "text"
  | "vector"
  | "fill"
  | "adjustment"
  /** 타임라인의 소리를 담은 레이어(31차 개정). 그릴 것이 없다. */
  | "audio"
  | "model3d"
  | "image-material"
  | "story-info"
  /** 애니메이션 키프레임이 켜진 `LayerType` 0 레이어(R0 실측). 변환 전 그림을 읽고 현재 프레임의 변환은 `ClipLayer.transform`에 싣는다(31차 개정). */
  | "keyframe"
  | "other";

export interface ClipExtent {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * 위치 계산에 쓴 원본 값. 픽셀의 왼쪽 위 = `layerOffset + renderOffset`, 마스크의 왼쪽 위 = `layerOffset + maskOffset + maskRenderOffset`(제3자 명세 S1).
 * 변환 전 그림을 읽은 키프레임 레이어는 렌더 오프셋 대신 원본의 오프셋을 더하므로 `extent`가 이 식과 다르다(31차 개정).
 */
export interface ClipLayerPlacement {
  readonly layerOffsetX: number;
  readonly layerOffsetY: number;
  readonly renderOffsetX: number;
  readonly renderOffsetY: number;
  readonly maskOffsetX: number;
  readonly maskOffsetY: number;
  readonly maskRenderOffsetX: number;
  readonly maskRenderOffsetY: number;
  /**
   * `Layer.DrawToRenderOffscreenType` 원본 값(열이 없으면 null). S2는 다른 도구의 경고를 옮겨 "이 값이 NULL이 아니면 렌더 오프셋이 이미 래스터에
   * 반영돼 있어 다시 더하면 안 된다"고 적었으나 S1은 그렇게 적지 않았고 서로 어긋난다. 이 코덱은 S1의 합산을 따르며, 어느 쪽이 맞는지는
   * 실제 파일로 확인할 수 있도록 이 값을 그대로 노출한다.
   */
  readonly drawToRenderOffscreenType: number | null;
}

export interface ClipLayerMask {
  /** 마스크 값이 덮는 이미지 좌표 사각형. */
  readonly extent: ClipExtent;
  /** 저장된 블록이 없는 곳의 값(0 = 가림, 255 = 보임). 제3자 명세는 마스크 바깥이 보통 보임이라고 적었다. */
  readonly defaultValue: number;
  /** `extent`를 채운 값(0~255), 가로 우선, 너비 * 높이 바이트. 디코드하지 않았거나 읽지 못했으면 null. */
  readonly values: Uint8Array | null;
  /** 압축 데이터가 있어 실제로 푼 블록 수. 0이면 마스크 전체가 초기 값이다(저장된 데이터가 없다). */
  readonly storedBlocks: number;
  /** `LayerVisibility`의 비트 1("마스크를 쓴다"). 꺼져 있으면 값이 있어도 합성에 쓰지 않는다. */
  readonly enabled: boolean;
}

export interface ClipLayer {
  /** 결과 배열 안의 순서(깊이 우선, 같은 폴더 안에서는 위쪽 레이어가 먼저). */
  readonly index: number;
  /** `Layer.MainId`. */
  readonly id: number;
  /** 부모 폴더 레이어의 `index`. 최상위면 null. */
  readonly parentIndex: number | null;
  readonly depth: number;
  readonly kind: ClipLayerKind;
  /** `Layer.LayerType` 원본 값. */
  readonly layerType: number;
  readonly name: string;
  readonly uuid: string | null;
  /** `LayerVisibility`의 비트 0(레이어 팔레트의 눈 표시). 타임라인이 숨긴 레이어도 저장된 비트 그대로다. */
  readonly visible: boolean;
  /**
   * CSP가 현재 프레임에 그리는 레이어인지(31차 개정): 자신과 모든 조상 폴더가 보이고 타임라인이 숨기지 않으며, 클리핑된 것은 그 기준도 그렇다.
   */
  readonly effectiveVisible: boolean;
  /** 현재 타임라인에서 이 레이어의 상태(31차 개정). 타임라인이 없거나 꺼져 있거나 이 레이어의 항목이 없으면 null이다. */
  readonly timeline: ClipTimelineItem | null;
  /** 타임라인이 이 레이어를 숨기는지: 현재 프레임이 구간 밖이거나, 애니메이션 폴더에서 고르지 않은 셀이다. 조상이 숨은 것은 여기 싣지 않는다. */
  readonly timelineHidden: boolean;
  /**
   * 키프레임이 정한 현재 프레임의 변환 가운데 아직 적용하지 않은 것(31차 개정, 설계 문서 3.14절). `pixels`·`extent`와 `vector`·`text`·`gradient`는
   * 변환 전의 것이고, 폴더의 변환은 안의 모든 것에 (안쪽 변환을 먼저 하고) 걸린다. 적용할 것이 없으면 null이다. 변환된 렌더만 있는 레이어도 null이다.
   */
  readonly transform: ClipTimelineTransform | null;
  /** `mask`에 아직 적용하지 않은 변환. 마스크는 그림과 따로 움직인다. null이면 마스크는 캔버스에 놓인 그대로다. */
  readonly maskTransform: ClipTimelineTransform | null;
  /** `Layer.LayerVisibility` 원본 값(비트 0 표시, 비트 1 마스크 사용, 비트 2 자 표시. CSP 내부 함수). */
  readonly visibilityRaw: number;
  /** `LayerLock` 비트 0(편집 잠금, CSP 내부 함수). */
  readonly editLocked: boolean;
  /** `LayerLock` 비트 4(투명 픽셀 잠금, CSP 내부 함수). */
  readonly transparencyLocked: boolean;
  /** `LayerLock` 비트 5(위치 잠금, CSP 내부 함수, 19차 개정). */
  readonly positionLocked: boolean;
  /** `LayerLock` 비트 6(화상 픽셀 잠금, CSP 내부 함수, 19차 개정). */
  readonly imageLocked: boolean;
  /** `Layer.LayerLock` 원본 값(CSP는 비트 0·4·5·6만 쓴다. 설계 문서 3.3절). */
  readonly lockRaw: number;
  /** 클리핑이 켜졌는지(`LayerClip` 비트 0, CSP 내부 함수). 실제로 잘리는지는 `clipBase`가 알려 준다. */
  readonly clipToBelow: boolean;
  /**
   * 이 레이어를 자르는 기준의 `index`(31차 개정, 설계 문서 3.15절). 같은 폴더에서 아래로 가며 처음 만나는, 클리핑이 꺼진 레이어다. 클리핑이 꺼졌거나
   * 기준이 없으면 null이다. 클리핑이 켜졌는데 null이면 CSP는 자르지 않고 그린다.
   */
  readonly clipBase: number | null;
  /** 출력 속성(31차 개정): 0 보통, 1 밑그림(CSP가 내보내기에서 뺀다), 그 밖은 특수(R0의 작품 정보 레이어는 3). */
  readonly outputAttribute: number;
  /** `Layer.LayerFolder` 원본 값(비트 0 = 폴더, 비트 4 = 접힘). */
  readonly folderFlags: number;
  /**
   * 폴더가 레이어 팔레트에서 접혀 있는지(`LayerFolder` 비트 0과 4가 모두 켜짐). 합성과 무관한 표시 상태다. 두 명세가 비트 4를 서로 반대로 적었고,
   * 15차 개정에서 R1로 접힘임을 확인했다(설계 문서 4절).
   */
  readonly folderCollapsed: boolean;
  /** 0~1. 원본은 0~256(256 = 100%)이다. 키프레임이 켜진 레이어는 현재 프레임의 값이다(31차 개정). */
  readonly opacity: number;
  /** `Layer.LayerOpacity` 원본 값. */
  readonly opacityRaw: number;
  /** `Layer.LayerComposite` 원본 값. */
  readonly compositeRaw: number;
  /** 알려진 합성 모드의 ID(예: `multiply`). 목록에 없으면 null이며 원본 값은 `compositeRaw`에 남는다. */
  readonly compositeMode: string | null;
  /** 폴더를 따로 합치지 않고 바탕 위에 바로 그리는지. 합성 모드가 통과여도 레이어 효과가 켜진 폴더는 일반 합성으로 따로 합치므로 false다(31차 개정). */
  readonly passThrough: boolean;
  readonly placement: ClipLayerPlacement;
  /** `DrawColorMain*` 열의 레이어 색(S1: 용지의 색도 여기 든다). 세 채널이 모두 없으면 null. 켜진 색인지는 `drawColorEnabled`가 알려 준다. */
  readonly drawColor: ClipRgb | null;
  /** `DrawColorEnable`이 0이 아닌지. 켜져 있으면 레이어의 색을 바꿔 얹는다(`chunked-sqlite-layer-color.ts`). 용지는 `drawColor`가 곧 그 색이다. */
  readonly drawColorEnabled: boolean;
  /** `DrawColorSub*` 열의 레이어 컬러 보조 색. 밝은 색이 이 색이 된다. 열이 없거나 비어 있으면 null이고 흰색으로 본다(31차 개정). */
  readonly drawSubColor: ClipRgb | null;
  /**
   * 표현색(설계 문서 3.3절, R0 실측): `LayerColorTypeIndex`의 모드(0 컬러, 1 그레이, 2 모노크롬, 모르는 번호는 null)와 원본 번호, 검정·흰색 체크.
   * 그레이·모노크롬이고 하나만 켜진 레이어는 렌더가 덮임 정도만 저장돼 있어 그 색(검정 또는 흰색)의 회색 픽셀로 읽는다. 열이 없으면 null이다.
   */
  readonly expressionColor: {
    readonly mode: "color" | "gray" | "monochrome" | null;
    readonly index: number;
    readonly black: boolean;
    readonly white: boolean;
  } | null;
  /** 켜져 있는 표현색 미리보기. `pixels`에는 걸려 있지 않다(`convertClipPreviewPixels`, 31차 개정). */
  readonly previewColor: ClipPreviewColor | null;
  /**
   * `pixels`가 덮는 이미지 좌표 사각형. 픽셀이 없으면 null. 넘겨받는 함수(`pixelSink`)가 있으면 넘긴 버퍼의 사각형이고, 초기 색이 투명하면
   * 저장된 블록의 범위로 잘라 낸 것이다(저장된 블록이 없으면 크기 0).
   */
  readonly extent: ClipExtent | null;
  /** 오프스크린 형식: 색 또는 회색. 픽셀을 읽지 않았으면 null. */
  readonly colorMode: "color" | "gray" | null;
  /** 저장된 블록이 없는 곳의 픽셀(RGBA8). 읽지 않았으면 null. */
  readonly initialPixel: readonly [number, number, number, number] | null;
  /** `extent`를 채운 직선(비 premultiplied) RGBA8, 가로 우선, 너비 * 높이 * 4바이트. 읽지 않았거나 읽지 못했거나 `pixelSink`로 넘겼으면 null. */
  readonly pixels: Uint8Array | null;
  /**
   * 압축 데이터가 있어 실제로 푼 블록 수. 픽셀을 읽지 않았거나 읽지 못했으면 null이고, 0이면 레이어 전체가 초기 색이다(저장된 데이터가 없다).
   * 외부 ID 대조 가정(대소문자 등)이 어긋나면 모든 레이어가 0이 되므로 실제 파일을 검증할 때 먼저 볼 값이다.
   */
  readonly storedBlocks: number | null;
  readonly mask: ClipLayerMask | null;
  /**
   * 텍스트 레이어와 작품 정보 레이어의 글자 묶음(설계 문서 3.8절). 글자를 조판하거나 그리지는 않는다. 다음 경우에 null이다.
   * - 다른 종류의 레이어다.
   * - `Layer`에 텍스트 열이 하나도 없다.
   * - 문서 한도(`clip-text-document-limit`, 경로는 마지막으로 읽은 레이어) 뒤라서 읽지 않았다(레이어 배열 순서로 읽는다).
   * - 레이어로 읽은 `Layer` 행을 다시 집어 오지 못해 칸을 읽지 못했다(`clip-layer-rows-crowded`): 그 행의 행 ID(`_PW_ID`)가 안전 정수가
   *   아니거나, 같은 캔버스에 `MainId`·행 ID가 같은 행이 또 있어(`_PW_ID` 열이 없으면 `MainId`만 같아도) 가려낼 수 없거나, 되풀이된 행 ID·
   *   `MainId`의 다른 행이 조회 한도를 채웠다.
   * - 판독기가 실패해(`clip-text-unreadable`) 읽지 못했다.
   */
  readonly text: ClipTextContent | null;
  /**
   * `VectorObjectList`에서 이 레이어에 딸린 벡터 목록(설계 문서 3.9절). 벡터 레이어의 획, 텍스트 레이어의 말풍선, 컷 틀 폴더의 칸 모양이 여기
   * 든다. 좌표는 레이어 화소이고 그리지는 않는다. 다음 경우에 null이다.
   * - `VectorObjectList`에 이 레이어의 행이 없다. 목록 수 한도 때문에 행을 다 읽었는지 알 수 없으면 null 대신 `listsTruncated`가 true인
   *   값이 온다.
   * - `VectorObjectList`를 읽지 못했거나(`clip-vector-list-unreadable`·`clip-vector-lists-unreadable`), 목록 열이 모자라거나
   *   (`clip-vector-list-columns-missing`), 벡터 레이어 목록이 한도를 넘어 이 레이어를 가려내지 못했다(`clip-vector-list-truncated`).
   * 한 결과 안에서 점 배열(점 없는 객체들)과 객체 배열(같은 외부 블록을 가리키는 목록들)을 함께 쓸 수 있다. 버퍼를 `transfer`로 넘길 때는
   * 버퍼를 중복 없이 모아야 한다.
   */
  readonly vector: ClipVectorContent | null;
  /**
   * `LayerEffectAttached`가 1인지(설계 문서 3.10절. S1 03과 스키마 목록: 레이어 효과가 켜짐). 테두리·톤 같은 효과는 적용하지 않으며
   * (`clip-layer-effect-not-applied`) `pixels`는 효과 전 픽셀이다. 열이 없으면 false다.
   */
  readonly effectsAttached: boolean;
  /**
   * 레이어 효과 설정(`Layer.LayerEffectInfo`, 설계 문서 3.11절). `effectsAttached`가 true인 레이어만 읽는다. 설정이 없거나
   * (`clip-layer-effect-info-missing`) 읽을 수 없거나(`clip-layer-effect-info-invalid`·`clip-layer-effect-info-too-large`·
   * `clip-layer-effect-version-unknown`) 칸을 읽지 못했으면(`clip-layer-effect-unreadable`, `clip-layer-rows-crowded`) null이다.
   */
  readonly effects: ClipLayerEffects | null;
  /**
   * 색조 보정 레이어의 설정(`Layer.FilterLayerInfo`, 설계 문서 3.10절). 보정은 적용하지 않는다. 다른 종류의 레이어거나, 설정이 없거나 머리를
   * 읽을 수 없거나(`clip-adjustment-info-missing`·`clip-adjustment-info-invalid`), 칸을 읽지 못했으면(`clip-adjustment-unreadable`,
   * `clip-layer-rows-crowded`) null이다.
   */
  readonly adjustment: ClipAdjustment | null;
  /**
   * 그라데이션·단색 채움 레이어(`fill`)의 설정(`Layer.GradationFillInfo`, 설계 문서 3.12절). 채움은 그리지 않는다. 다른 종류의 레이어거나,
   * 설정이 없거나 읽을 수 없거나(`clip-layer-gradient-info-missing`·`clip-layer-gradient-info-invalid`·`clip-layer-gradient-info-too-large`),
   * 칸을 읽지 못했으면(`clip-layer-gradient-unreadable`, `clip-layer-rows-crowded`) null이다.
   */
  readonly gradient: ClipLayerGradient | null;
  /**
   * 이미지 소재 레이어(`image-material`)가 그림을 놓는 법(`Layer.ResizableImageInfo`, 31차 개정, 설계 문서 3.18절). `pixels`가 놓기 전의 원본이면
   * `material.original`이 있다. 다른 종류의 레이어거나 읽지 못했으면(`clip-layer-material-*` 진단) null이다.
   */
  readonly material: ClipLayerMaterial | null;
}

/**
 * 레이어 효과의 종류(설계 문서 3.11절): `edge` 테두리, `water-edge` 수채 경계(둘 다 `EffectEdge`의 테두리 효과이고 `EffectWaterEdge` 절의 종류
 * 칸이 1이면 수채 경계다), `tone` 톤(`EffectTone`), `texture-map` 텍스처(`EffectTextureMap`), `line` 선 추출(`EffectLine`).
 */
export type ClipLayerEffectKind = "edge" | "tone" | "texture-map" | "water-edge" | "line";

/** `Layer.LayerEffectInfo`를 푼 결과(설계 문서 3.11절). 효과는 적용하지 않는다. */
export interface ClipLayerEffects {
  /** 머리의 판(0~2). */
  readonly version: number;
  /** 켜진 효과(절 순서. 테두리 효과는 종류에 따라 `edge`나 `water-edge` 하나다). */
  readonly enabled: readonly ClipLayerEffectKind[];
  /** 테두리 효과의 켜짐·굵기(원본 값)·색(8비트). 절이 없으면 null이다. */
  readonly edge: {
    readonly enabled: boolean;
    readonly width: number;
    readonly color: { readonly r: number; readonly g: number; readonly b: number };
  } | null;
  /**
   * 톤 효과의 설정(12차 개정). 절이 없으면 null. 칸의 뜻은 제3자 명세 S1의 검증 기록 V6 6장이고 자리와 형은 R1의 읽기 함수와 같다. 싣지 않는 칸의
   * CSP 이름(19차 개정): +32 `ToneLineAdjust`, +36 늘 0, +44 `ToneNoiseSize`, +48 `ToneNoiseDW`, 판 1의 `ToneOffset`, 판 2의 `ToneUserOffset`.
   */
  readonly tone: {
    readonly enabled: boolean;
    /** 선 수의 기준 해상도(dpi). S1이 본 작품 87개에서는 모두 캔버스 해상도와 같았다. */
    readonly resolution: number;
    /** 망점 모양: 1 원, 2 사각, 4 선(S1. 그 밖의 번호는 뜻을 모른다). */
    readonly dotShape: number;
    /** 농도 방식: 0 이미지에서, 2 고정(S1). */
    readonly densitySource: number;
    /** 고정 농도(%). */
    readonly fixedDensity: number;
    /** 선 수(선/인치). */
    readonly frequency: number;
    /** 각도(도). */
    readonly angle: number;
    /** 레이어 불투명도를 톤 농도에 반영하는지(`EffectApplyOpacity`, 16차 개정). 절이 없으면 null. */
    readonly reflectLayerOpacity: boolean | null;
    /**
     * 톤의 포스터화(`EffectTonePosterize`, 16차 개정): 켜짐과 (밝기 문턱 0~255, 농도 %) 쌍. CSP는 이 쌍으로 256칸 농도 조회표를 만든다(R1). 절이
     * 없거나 쌍의 수가 절 길이와 맞지 않으면(CSP는 이때 기본값을 쓴다) null.
     */
    readonly posterize: { readonly enabled: boolean; readonly levels: readonly { readonly threshold: number; readonly density: number }[] } | null;
  } | null;
  /** 텍스처 효과(`EffectTextureMap`, UI의 "Overlay texture", 16차 개정. 19차 개정에서 칸 이름을 바로잡았다). 절이 없으면 null. */
  readonly textureMap: {
    readonly enabled: boolean;
    /** 강도(CSP `TextureMapEffectRate`, UI의 "Strength". R0: 30). 절이 짧으면 null. */
    readonly effectRate: number | null;
    /** 평균 농도(CSP `TextureMapAverageDensity`, 8비트. 파일은 32비트로 펼친 값을 저장한다. R0: 128). 절이 짧으면 null. */
    readonly averageDensity: number | null;
  } | null;
  /**
   * 테두리 효과의 종류와 수채 경계 설정(`EffectWaterEdge`, 16차 개정). 칸 이름은 CSP의 접근 함수 이름(CSP 내부 함수·`AlphaPower`·
   * `ValuePower`·`BlurPower`·`Style`·`Strength`·`Vividness`, 19차 개정)과 맞는다. 절이 40바이트보다 짧거나 없으면 null.
   */
  readonly waterEdge: {
    /** 테두리 효과의 종류(CSP `EdgeType`): 1 수채 경계, 그 밖(R0는 0)은 테두리. 효과가 켜졌는지는 `edge.enabled`다(19차 개정). */
    readonly edgeType: number;
    readonly radius: number;
    readonly opacity: number;
    readonly darkness: number;
    readonly blurWidth: number;
    /** 새 판에만 있는 칸(R0의 40바이트 절에는 없다). 없으면 null(CSP는 스타일 0, 강도 100, 선명도 50으로 읽는다). */
    readonly style: number | null;
    readonly strength: number | null;
    readonly vividness: number | null;
  } | null;
}

/**
 * 색조 보정의 종류. 번호: 1 밝기·대비, 2 레벨 보정, 3 톤 커브, 4 색상·채도·명도, 5 컬러 밸런스, 6 계조 반전, 7 포스터화, 8 2값화, 9 그라데이션 맵
 * (S2 10절과 R1이 같다), 10 텍스처 맵, 11 그레이스케일, 12 2값 트레이스(R1만: CSP 5.1.5의 종류별 객체를 만드는 함수와 설정 구조체 이름, 13차 개정).
 */
export type ClipAdjustmentKind =
  | "brightness-contrast"
  | "levels"
  | "tone-curve"
  | "hue-saturation-value"
  | "color-balance"
  | "invert"
  | "posterize"
  | "threshold"
  | "gradient-map"
  | "texture-map"
  | "grayscale"
  | "binary-trace";

/** `Layer.FilterLayerInfo`의 머리와 설정(설계 문서 3.10절): `u32 BE 종류`, `u32 BE 설정 크기`, 설정 바이트. */
export interface ClipAdjustment {
  /** 머리의 종류 번호. */
  readonly typeCode: number;
  /** 알려진 종류. 번호가 목록에 없으면 null이다(`clip-adjustment-kind-unknown`). */
  readonly kind: ClipAdjustmentKind | null;
  /**
   * 머리 뒤의 설정 바이트(해석하지 않은 사본. S2 10절은 대개 `i32 BE` 값의 배열이고 톤 커브는 `u16 BE` 점 묶음이라고 적었다). 머리의 크기가
   * BLOB 길이와 맞지 않거나(`clip-adjustment-info-invalid`) BLOB이 한도를 넘으면(`clip-adjustment-info-too-large`) null이다.
   */
  readonly settings: Uint8Array | null;
  /**
   * 설정을 종류별로 푼 값(13차 개정, 2값 트레이스는 15차 개정, 설계 문서 3.10절). 설정 바이트가 없거나, 종류를 모르거나, 바이트가 모자라거나
   * 모양이 맞지 않으면(`clip-adjustment-settings-invalid`) null이다.
   */
  readonly parameters: ClipAdjustmentParameters | null;
}

/** 레벨 보정 기록 하나. 값은 16비트(0~65535)이고 8비트 값을 두 번 쓴 꼴로 저장된다(R0: 0x6363 = 99). */
export interface ClipLevelsChannel {
  readonly inputBlack: number;
  /** 감마점(기본 0x7FFF). 감마 값이 아니라 결과가 한가운데가 되는 입력의 자리다. */
  readonly gamma: number;
  readonly inputWhite: number;
  readonly outputBlack: number;
  readonly outputWhite: number;
}

/** 빨강·초록·파랑의 정수 값(컬러 밸런스, −100~100). */
export interface ClipRgbValues {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/**
 * 색조 보정 설정의 종류별 값(13차 개정). 배치는 CSP 5.1.5의 종류별 읽기 함수(R1), 칸의 뜻은 제3자 명세 S1의 검증 기록 V6b를 따랐다. 레벨·커브의
 * 기록은 0번이 마스터, 1·2·3번이 빨강·초록·파랑이고, CSP는 채널마다 그 채널의 표를 먼저, 마스터의 표를 나중에 적용한다. 4~31번은 RGB 적용에
 * 쓰지 않는다(R1: 조회표를 만드는 함수와 픽셀에 적용하는 함수, 14차 개정).
 */
export type ClipAdjustmentParameters =
  | { readonly kind: "brightness-contrast"; readonly brightness: number; readonly contrast: number }
  /** `channels[0]` 마스터, `[1]`·`[2]`·`[3]` 빨강·초록·파랑(32개, 나머지는 쓰지 않는다). */
  | { readonly kind: "levels"; readonly channels: readonly ClipLevelsChannel[] }
  /** `curves[0]` 마스터, `[1]`·`[2]`·`[3]` 빨강·초록·파랑(32개, 나머지는 쓰지 않는다). */
  | { readonly kind: "tone-curve"; readonly curves: readonly (readonly { readonly x: number; readonly y: number }[])[] }
  | { readonly kind: "hue-saturation-value"; readonly hue: number; readonly saturation: number; readonly value: number }
  | {
      readonly kind: "color-balance";
      readonly preserveLuminosity: boolean;
      readonly shadows: ClipRgbValues;
      readonly midtones: ClipRgbValues;
      readonly highlights: ClipRgbValues;
    }
  | { readonly kind: "posterize"; readonly levels: number }
  | { readonly kind: "threshold"; readonly threshold: number }
  | {
      readonly kind: "gradient-map";
      /** 스톱·혼색·밝기 보정(3.12절과 같다). 설정에 그라데이션이 없으면 null(CSP는 기본 그라데이션을 쓴다). */
      readonly gradient: { readonly stops: readonly ClipGradientStop[]; readonly blendMethod: number; readonly luminanceCorrection: number } | null;
    }
  | { readonly kind: "invert" | "texture-map" | "grayscale" }
  /** 2값 트레이스(15차 개정): 주선과 색 트레스 선의 색을 정하는 설정. 값은 32비트로 펼친 값(0~0xFFFFFFFF)이다. */
  | {
      readonly kind: "binary-trace";
      /** 첫 값(뜻 모름. CSP의 내보내기 설정은 늘 0xD2D2D2D2를 쓰고 픽셀 함수는 읽지 않는다). */
      readonly firstValue: number;
      /** 주선: HSV 명도가 `threshold` 이하인 픽셀을 이 색(8비트)으로 바꾼다. 없으면 null. */
      readonly mainLine: { readonly threshold: number; readonly color: { readonly r: number; readonly g: number; readonly b: number } } | null;
      /** 색 트레스 선(저장 순서). */
      readonly colorLines: readonly ClipBinaryTraceLine[];
    };

/** 2값 트레이스의 색 트레스 선 하나(15차 개정, 설계 문서 3.10절). */
export interface ClipBinaryTraceLine {
  /** 색상 범위의 시작·끝(0~0xFFFFFFFF가 0~360도). 시작이 끝보다 크면 0도를 넘어 감긴 범위다(CSP의 빨강 기본값: 0xE1E1E1E2~0x1E1E1E1E). */
  readonly hueFrom: number;
  readonly hueTo: number;
  /** 이 선으로 볼 최소 채도와 최소 명도(HSV). */
  readonly minSaturation: number;
  readonly minValue: number;
  /** 선의 색(8비트). 맞는 픽셀은 이 색으로 바뀐다. */
  readonly color: { readonly r: number; readonly g: number; readonly b: number };
}

/** 그라데이션 스톱 하나(설계 문서 3.12절). */
export interface ClipGradientStop {
  /** 색과 불투명도(8비트. 파일은 32비트로 펼친 값을 저장하고 상위 8비트를 쓴다). */
  readonly color: { readonly r: number; readonly g: number; readonly b: number; readonly a: number };
  /**
   * 원본 비트(R1): 0x1 도구에서 메인 컬러로 바꾸는 스톱, 0x2 서브 컬러로 바꾸는 스톱, 0x10 저장된 곡선을 쓰는 스톱. 채움 레이어는 앞의 두 비트와 상관없이
   * 저장된 색을 쓴다. R0에서 그라데이션은 0, 단색 채움은 첫 스톱 0x1·둘째 0x2였다.
   */
  readonly flags: number;
  /** 위치(0~1 = 원본 / 32768). */
  readonly position: number;
  /** 위치 원본(0~32768). */
  readonly positionRaw: number;
  /** 이 스톱과 다음 스톱 사이 보간 곡선의 제어점(x, y). `flags`에 0x10이 없으면 CSP는 이 점들 대신 기본 S자 곡선을 쓴다(R1, S1 V6b). */
  readonly curve: readonly { readonly x: number; readonly y: number }[];
}

/** 그라데이션·단색 채움 레이어의 설정(`Layer.GradationFillInfo`, 설계 문서 3.12절). 색과 자리는 `chunked-sqlite-gradient-paint.ts`가 계산한다. */
export interface ClipLayerGradient {
  /** 머리의 판(R0: 2). */
  readonly version: number;
  /** 스톱(저장 순서). `GradationData` 절이 없으면 null(CSP는 기본 그라데이션을 쓴다). */
  readonly stops: readonly ClipGradientStop[] | null;
  /**
   * 혼색 방법(S1 V6b): 0 보통(sRGB 값을 그대로), 1 지각적(CSP 고유), 2 지각적(Photoshop 호환, Oklab), 3 선형(Photoshop 호환). `GradationData`
   * 머리가 16바이트면 0이고, 4 이상이면 CSP처럼 1로 읽는다. 절이 없으면 null.
   */
  readonly blendMethod: number | null;
  /** 밝기 보정(혼색 1에서만 쓴다, S1 V6b). 머리가 16바이트이거나 혼색 번호가 4 이상이면 3. 절이 없으면 null. */
  readonly luminanceCorrection: number | null;
  /**
   * 모양과 위치(`GradationSetting`). 시작·끝점은 레이어 오프셋(`placement.layerOffsetX`·`layerOffsetY`)에서 센 값이다(S1 V6b, R1: CSP가 레이어를
   * 옮길 때 두 점에 같은 양을 더한다). 절이 없으면 null(CSP는 직선, 타원 100x100, 시작점 (0, 0), 끝점 (0, 100)을 쓴다).
   */
  readonly shape: {
    /** 0 직선, 1 원(시작점이 중심이고 타원 폭의 절반이 반지름), 그 밖은 타원(폭·높이의 절반이 반지름이고 `rotation`만큼 돈다). R1. */
    readonly kind: "linear" | "circle" | "ellipse";
    readonly code: number;
    /** 끝 밖을 칠하는 법(R1): 0 끝 색으로 채움, 1 처음부터 되풀이, 2 되접기, 그 밖은 칠하지 않음. */
    readonly repeat: "clamp" | "repeat" | "mirror" | "none";
    readonly repeatCode: number;
    /** 색이 끊어지는 곳을 부드럽게 하는지. */
    readonly antiAlias: boolean;
    readonly ellipseWidth: number;
    readonly ellipseHeight: number;
    readonly rotation: number;
    readonly start: { readonly x: number; readonly y: number };
    readonly end: { readonly x: number; readonly y: number };
  } | null;
  /** 단색 채움이면 그 색(8비트, R0에서는 첫 스톱의 색과 같았다). 그라데이션이거나 판 0이거나 절이 없으면 null. */
  readonly solidFill: { readonly r: number; readonly g: number; readonly b: number } | null;
  /** 디더링을 하는지(R1). `GradationSettingAdd0001`의 마지막 값이고, 판 2 미만이거나 칸이 없으면 false다. `GradationSetting` 절이 없으면 true다. */
  readonly dither: boolean;
}

// 글자 묶음 타입은 `chunked-sqlite-text-types.ts`에 있다(22차 개정에서 옮김).
export type { ClipTextBounds, ClipTextContent, ClipTextGroup, ClipTextLayout, ClipTextRecord } from "./chunked-sqlite-text-types";
// 브러시 설정 타입은 `chunked-sqlite-brush-types.ts`에 있다(28차 개정).
export type {
  ClipBrushEffector,
  ClipBrushEffectorColumn,
  ClipBrushGraph,
  ClipBrushInput,
  ClipBrushIntegerColumn,
  ClipBrushStyle,
  ClipBrushValueColumn,
} from "./chunked-sqlite-brush-types";
// 채움 설정 타입은 `chunked-sqlite-fill-style.ts`에 있다(31차 개정).
export type { ClipFillStyle } from "./chunked-sqlite-fill-style";
// 타임라인 타입은 `chunked-sqlite-timeline.ts`와 `chunked-sqlite-motion.ts`에 있다(31차 개정).
export type { ClipTimeline, ClipTimelineItem } from "./chunked-sqlite-timeline";
export type { ClipTimelineTransform } from "./chunked-sqlite-keyframe";
export type { ClipMotionValue } from "./chunked-sqlite-motion";

// 벡터 목록 타입은 `chunked-sqlite-vector-types.ts`에 있다(28차 개정에서 옮김).
export type {
  ClipVectorContent,
  ClipVectorCurve,
  ClipVectorList,
  ClipVectorObject,
  ClipVectorObjectKind,
  ClipVectorPointDetails,
  ClipVectorPoints,
} from "./chunked-sqlite-vector-types";
export { CLIP_VECTOR_BALLOON_FLAG, CLIP_VECTOR_OBJECT_FLAG, CLIP_VECTOR_POINT_FLAG, CLIP_VECTOR_POINT_VALUE } from "./chunked-sqlite-vector-types";

/** 캔버스 단위(코드 0~8, R1: CSP의 단위 변환 표). 파이카는 인치의 1/6, Q는 0.25 mm, JIS 포인트는 약 0.3514 mm, 디도 포인트는 약 0.3759 mm다. */
export type ClipCanvasUnit = "px" | "cm" | "mm" | "inch" | "pica" | "pt" | "q" | "jis-point" | "didot-point";

export interface ClipCanvasInfo {
  /** `Canvas.MainId`. 행이 여럿이면 CSP처럼 `Project.ProjectCanvas`가 가리키는 행이다(21차 개정, R1). */
  readonly id: number;
  /** 단위 코드(0 px, 1 cm, 2 mm, 3 inch, 4 파이카, 5 pt, 6 Q, 7 JIS 포인트, 8 디도 포인트. 16차 개정에서 R1로 확인). 알 수 없는 코드면 null. */
  readonly unit: ClipCanvasUnit | null;
  readonly unitCode: number;
  /** `CanvasWidth`·`CanvasHeight` 원본 값(단위는 `unit`). */
  readonly widthValue: number;
  readonly heightValue: number;
  /** dpi. `CanvasResolution` 셀이 NULL이면 CSP처럼 72로 읽고 `clip-canvas-resolution-default`로 알린다(19차 개정). */
  readonly resolution: number;
  /** 픽셀 크기. `sizeSource`가 `unit-conversion`이면 단위 변환 결과다(CSP처럼 0에서 먼 쪽으로 반올림한다. 16차 개정, R1). */
  readonly width: number;
  readonly height: number;
  readonly sizeSource: "pixel-unit" | "unit-conversion";
  readonly rootFolderId: number;
  /** `CanvasDefaultColorTypeIndex`(0 컬러, 1 회색, 2 단색). 없으면 null. */
  readonly defaultColorType: number | null;
  /** `CanvasChannelBytes`. 8비트 채널은 1이다. 없으면 null. */
  readonly channelBytes: number | null;
}

/** 진단 코드별 건수. 목록(`warnings`·`unsupported`)은 코드마다 일부만 싣지만 이 건수는 줄이지 않는다. */
export interface ClipDiagnosticCounts {
  readonly warnings: Readonly<Record<string, number>>;
  readonly unsupported: Readonly<Record<string, number>>;
}

export interface ClipDocumentImportResult {
  readonly format: "clip-document";
  /** 이 구현이 따른 명세의 성격. 제3자 공개 문서만 근거이며 실제 파일로 검증하지 않았다. */
  readonly specProfile: "clip-secondary-spec";
  readonly canvas: ClipCanvasInfo;
  readonly layers: readonly ClipLayer[];
  /** `CanvasPreview`의 PNG 원본 바이트(합성한 축소 이미지). 없으면 null. */
  readonly previewPng: Uint8Array | null;
  /** 보존되지만 확인이 필요한 사항. */
  readonly warnings: readonly FormatIssue[];
  /** 의미가 손실되는 사항(읽지 않은 레이어 종류, 디코드하지 못한 픽셀 등). */
  readonly unsupported: readonly FormatIssue[];
  /** 접히기 전의 진단 코드별 총 건수(목록은 코드당 50건에서 접히고 `clip-issues-collapsed`로 요약한다). */
  readonly diagnosticCounts: ClipDiagnosticCounts;
  readonly source: { readonly byteLength: number; readonly sha256: string };
  /**
   * 벡터 객체가 가리키는 브러시 설정(`BrushStyle.MainId` → 설정, 28차 개정). 가져오기의 `vectorBrushStyles`가 참일 때만 만들고 아니면 null이다.
   * CSP처럼 `Canvas.BrushStyleManager`가 가리키는 관리자 행의 사슬에 든 설정만 싣는다(찾지 못한 번호는 `clip-brush-style-unresolved`). 설정의 수
   * 열은 늘 다 차 있고(없는 열과 NULL 칸은 CSP의 기본값), 이중 브러시의 둘째 설정은 `dualStyle`에 딸려 온다(29차 개정).
   */
  readonly brushStyles: ReadonlyMap<number, ClipBrushStyle> | null;
  /**
   * `brushStyles`가 쓰는 끝 모양 묶음과 종이 질감(31차 개정). 가져오기의 `vectorBrushPictures`와 `vectorBrushStyles`가 모두 참일 때만 만들고 아니면
   * null이다. 사슬에 없는 것은 없다(`clip-tip-style-unresolved`, `clip-tip-texture-unresolved`).
   */
  readonly brushPictures: ClipBrushPictures | null;
  /**
   * 벡터 객체가 가리키는 채움 설정(`FillStyle.MainId` → 설정, 31차 개정). 가져오기의 `vectorFillStyles`가 참일 때만 만들고 아니면 null이다. 브러시
   * 설정처럼 관리자 사슬에 든 설정만 싣고(찾지 못한 번호는 `clip-fill-style-unresolved`), 없는 열과 NULL 칸은 CSP의 기본값이다. CSP는 설정을 찾지
   * 못한 채움 객체와 말풍선 안쪽을 칠하지 않는다.
   */
  readonly fillStyles: ReadonlyMap<number, ClipFillStyle> | null;
  /** 현재 타임라인과 현재 프레임(31차 개정). 타임라인이 없거나 꺼져 있으면 null이다. 레이어의 상태는 `ClipLayer.timeline`에 있다. */
  readonly timeline: ClipTimeline | null;
}
