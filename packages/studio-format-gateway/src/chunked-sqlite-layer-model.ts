/**
 * @file chunked-sqlite-layer-model.ts
 * @description `CSFCHUNK` 문서 DB의 `Layer` 행을 해석하는 순수 함수: 열 목록, 값 환산, 레이어 종류 판정, 합성 모드 표, 레이어 트리 평탄화.
 *
 * 근거 수준(중요): 열 이름·값의 의미·트리 규칙은 **제3자가 공개한 명세**에서 가져왔다(9차 개정에서 CELSYS 공식 샘플로 집계만 해 봤다).
 * - S1 nanikasheila/CLIP_STUDIO_PAINT_Format `docs/spec/03-canvas-and-layers.md`, `schema-catalog.md` (MIT, 실제 파일 719개로 대조했다고 밝힘.
 *   합성 모드 표는 저자가 CSP와 대조했다고 적음)
 * - S2 wamsoft/clipparse `docs/CLIP_FORMAT.md` (MIT, 실제 파일 4개 측정)
 * 두 출처가 같게 적은 것: 레이어 트리는 `LayerFirstChildIndex`(첫 자식) + `LayerNextIndex`(다음 형제) 연결 목록이고 값은 `Layer.MainId`, 0으로 끝난다.
 * 첫 자식이 가장 아래 레이어다. `LayerOpacity`는 0~256(256 = 100%). `LayerType` 256 = 루트, 1584 = 용지. `LayerFolder`의 비트 0 = 폴더.
 * `LayerClip`이 0이 아니면 아래 레이어에 클리핑. 합성 모드 값 29개는 두 출처가 모두 같다(S2 §9의 표도 같은 29개). 한쪽만 적은 것: 컷 틀 폴더의
 * 표지 `ComicFrameLineMipmap`과 "마스크를 저장하지 않는다"(S1만), `LayerLock`의 비트 의미(S2만: 비트 0 편집 잠금, 비트 4 투명 픽셀 잠금. S1은 0이
 * 아니면 잠금이라고만 적고 비트별 의미는 미해명이라고 적음), `LayerVisibility`의 비트(S1: 비트 0 표시·비트 1 마스크 사용(확인됨), S2: 0/1만.
 * 비트 0은 `visible`, 비트 1은 `mask.enabled`로 쓴다). 두 출처가 달라 해석하지 않은 것: `LayerFolder` 비트 4(S1: 팔레트에서 열림, S2: 접힘).
 * 이 코드는 해석한 값과 함께 원본도 그대로 노출한다.
 * 항목별 교차 확인 표는 `docs/design/chunked-sqlite-document-reader-secondary-spec-2026-10-29.md`에 있다.
 */

import { CLIP_DOCUMENT_LIMITS, type ClipLayerKind, type ClipSqliteColumn, type ClipSqliteValue } from "./chunked-sqlite-document-types";
import { decodeLegacyLayerNameBytes } from "./legacy-layer-name-decoder";

import type { ClipPreviewColor, ClipRgb } from "./chunked-sqlite-layer-color";

// ---------------------------------------------------------------------------
// 값 환산
// ---------------------------------------------------------------------------

/** SQLite 정수 셀을 안전 정수로 환산한다. 정수가 아니거나 범위를 넘으면 null. */
export function readClipInteger(value: ClipSqliteValue | undefined): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isSafeInteger(converted) && BigInt(converted) === value ? converted : null;
  }
  return null;
}

/** SQLite 실수 셀을 유한한 수로 환산한다. */
export function readClipNumber(value: ClipSqliteValue | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") {
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : null;
  }
  return null;
}

const UTF8 = new TextDecoder("utf-8");
const UTF8_STRICT = new TextDecoder("utf-8", { fatal: true });

function decodeClipBlobText(value: Uint8Array, maxCharacters: number): string {
  const maxBytes = maxCharacters * 4;
  if (value.byteLength > maxBytes) {
    return UTF8.decode(value.subarray(0, maxBytes));
  }
  try {
    return UTF8_STRICT.decode(value);
  } catch {
    const recovered = decodeLegacyLayerNameBytes(value);
    if (recovered.detectedEncoding === "cp949" || recovered.detectedEncoding === "shift-jis") {
      return recovered.text;
    }
    return UTF8.decode(value);
  }
}

/** 텍스트 셀(BLOB로 저장된 UTF-8 및 레거시 CP949/Shift-JIS 포함)을 `maxCharacters` 코드 단위까지만 읽는다. */
export function readClipText(value: ClipSqliteValue | undefined, maxCharacters: number): string | null {
  let text: string;
  if (typeof value === "string") text = value;
  else if (value instanceof Uint8Array) text = decodeClipBlobText(value, maxCharacters);
  else return null;
  return text.length <= maxCharacters ? text : truncateClipText(text, maxCharacters);
}

/**
 * 글자열을 앞의 `maxCharacters`자(UTF-16 단위)로 자른다. 자른 끝에 서로게이트 쌍의 앞 절반만 남으면 버린다. 결과는 원래 글자열과 떨어진
 * 사본이다: V8은 잘라 낸 글자열이 원래 글자열을 붙잡으므로, 그대로 두면 짧게 자른 이름·본문이 큰 칸 글자열을 결과와 함께 남긴다.
 */
export function truncateClipText(text: string, maxCharacters: number): string {
  const clipped = text.slice(0, maxCharacters);
  return (/[\ud800-\udbff]$/u.test(clipped) ? clipped.slice(0, -1) : clipped).split("").join("");
}

// ---------------------------------------------------------------------------
// 열 목록
// ---------------------------------------------------------------------------

const lengthOf = (name: string): ClipSqliteColumn => ({ name, mode: "length" });

/**
 * 정수·실수만 쓰는 열의 요청. 수는 그대로 오고, 잘못 든 BLOB은 앞 16바이트만, TEXT는 빈 글자로 온다(`textLimit` 0). 이 열들은 수만 읽으므로
 * (`readClipInteger`·`readClipNumber`, 획 표지는 NULL 여부) 결과는 같고, 큰 셀이 JavaScript 힙으로 옮겨지지 않는다.
 */
export function clipNumberColumn(name: string): ClipSqliteColumn {
  return { name, limit: 16, textLimit: 0 };
}
const numeric = clipNumberColumn;

/** `Layer`의 행 ID 열(`_PW_ID`, S1 02: SQLite 행 ID). 정수만 쓴다. */
export const CLIP_ROW_ID_COLUMN: ClipSqliteColumn = Object.freeze(clipNumberColumn("_PW_ID"));
/**
 * `Layer`의 캔버스 열. 칸을 다시 읽을 때 레이어 행의 셀과 그대로 견주므로(TEXT 친화도의 '1.0'처럼 SQL 비교로만 그 캔버스인 값도 있다) TEXT도
 * 받는다: 잘못 든 BLOB은 16바이트, TEXT는 64바이트(16 × 4)까지 온다.
 */
export const CLIP_CANVAS_ID_COLUMN: ClipSqliteColumn = Object.freeze({ name: "CanvasId", limit: 16 });

/**
 * 이름·UUID 열에서 판독기에게 요청하는 최대 바이트 수. BLOB은 앞의 이 바이트 수, TEXT는 `textLimit`(`maxTextCharacters`의 기본값) × 4로 같은
 * 바이트 수만 온다. 호출자가 정할 수 있는 `maxTextCharacters`는 기본값 이하로만 내릴 수 있고, 기본값 + 1개의 UTF-16 단위는 UTF-8로도 UTF-16으로도
 * 이 바이트 수 안에 들므로(한 단위가 3바이트 이하) 어느 설정에서도 `readClipText`가 자를 몫과 넘침을 포함한다. 이 값은 큰 셀이 메모리에 올라오는
 * 것을 막는 상한일 뿐이고 결과의 글자 수 상한은 `maxTextCharacters`가 정한다.
 */
export const CLIP_TEXT_CELL_LIMIT = CLIP_DOCUMENT_LIMITS.maxTextCharacters * 4;
const bounded = (name: string): ClipSqliteColumn => ({ name, limit: CLIP_TEXT_CELL_LIMIT, textLimit: CLIP_DOCUMENT_LIMITS.maxTextCharacters });

/**
 * 벡터 관리자 열(30차 개정, `projectClipVectorManager`가 읽는 열): 관리자 표지, 연결 열 셋, 옛 BLOB 목록 열 셋. 옛 BLOB 열은 내용을 옮기지
 * 않고 바이트 길이만 묻는다(내용은 목록을 읽을 때 레이어 하나씩 따로 읽는다).
 */
export const CLIP_LAYER_VECTOR_COLUMNS: readonly ClipSqliteColumn[] = Object.freeze([
  numeric("VectorNormalType"),
  numeric("VectorNormalStrokeIndex"),
  numeric("VectorNormalFillIndex"),
  numeric("VectorNormalBalloonIndex"),
  lengthOf("VectorNormalStroke"),
  lengthOf("VectorNormalFill"),
  lengthOf("VectorNormalBalloon"),
]);

/**
 * `Layer`에서 읽는 열. 큰 BLOB 열(텍스트·그라데이션·필터 정보, 옛 벡터 목록 열)은 내용을 옮기지 않고 바이트 길이만 묻고, 이름·UUID는 앞
 * 4,096바이트만, 정수 열(벡터 연결 열 셋 포함)은 수만 읽는다(`clipNumberColumn`). 파일에 없는 열은 가져오기가
 * `tableColumns`로 걸러내고 "값 없음"으로 다룬다(명세: 표와 열은 처음 필요할 때 만들어지므로 없는 열은 오류가 아니다).
 */
export const CLIP_LAYER_COLUMNS: readonly ClipSqliteColumn[] = Object.freeze([
  numeric("MainId"),
  bounded("LayerName"),
  numeric("LayerType"),
  bounded("LayerUuid"),
  numeric("LayerVisibility"),
  numeric("LayerOpacity"),
  numeric("LayerComposite"),
  numeric("LayerClip"),
  numeric("LayerLock"),
  numeric("LayerFolder"),
  numeric("ReferLayer"),
  numeric("LayerFirstChildIndex"),
  numeric("LayerNextIndex"),
  numeric("LayerOffsetX"),
  numeric("LayerOffsetY"),
  numeric("LayerRenderOffscrOffsetX"),
  numeric("LayerRenderOffscrOffsetY"),
  numeric("LayerMaskOffsetX"),
  numeric("LayerMaskOffsetY"),
  numeric("LayerMaskOffscrOffsetX"),
  numeric("LayerMaskOffscrOffsetY"),
  numeric("LayerRenderMipmap"),
  numeric("LayerLayerMaskMipmap"),
  numeric("DrawColorEnable"),
  numeric("DrawColorMainRed"),
  numeric("DrawColorMainGreen"),
  numeric("DrawColorMainBlue"),
  numeric("DrawToRenderOffscreenType"),
  lengthOf("TextLayerString"),
  lengthOf("GradationFillInfo"),
  lengthOf("FilterLayerInfo"),
  numeric("FirstLayerObject"),
  lengthOf("ResizableImageInfo"),
  numeric("ComicFrameLineMipmap"),
  ...CLIP_LAYER_VECTOR_COLUMNS,
  numeric("LayerEffectAttached"),
  numeric("EffectRangeType"),
  // 표현색(R0 실측, 설계 문서 3.3절)과 애니메이션 키프레임 표지(R0, 3.3절).
  numeric("LayerColorTypeIndex"),
  numeric("LayerColorTypeBlackChecked"),
  numeric("LayerColorTypeWhiteChecked"),
  numeric("TimeLineLayerKeyFrameEnabled"),
  // 키프레임 변환을 적용하기 전의 그림과 마스크(31차 개정, 3.14절).
  numeric("TimeLineOriginalMipmap"),
  numeric("TimeLineRenderOriginalOffsetX"),
  numeric("TimeLineRenderOriginalOffsetY"),
  numeric("ResizableOriginalMipmap"),
  numeric("TimeLineOriginalMaskMipmap"),
  numeric("TimeLineMaskOriginalOffsetX"),
  numeric("TimeLineMaskOriginalOffsetY"),
  // 클리핑 기준을 가르는 표지(31차 개정, 3.15절).
  numeric("AnimationFolder"),
  numeric("OutputAttribute"),
  numeric("DraftLayer"),
  // 특수 자(38차 개정, 3.27절).
  numeric("SpecialRulerManager"),
  numeric("RulerRange"),
  numeric("SelectAreaLayerInfo"),
  numeric("AudioLayer"),
  lengthOf("VoiceSpeakParam"),
  // 레이어 컬러의 보조 색과 표현색 미리보기(31차 개정, 3.16절).
  numeric("DrawColorSubRed"),
  numeric("DrawColorSubGreen"),
  numeric("DrawColorSubBlue"),
  numeric("UsePreviewColorType"),
  numeric("PreviewColorTypeIndex"),
  numeric("PreviewColorTypeBlackChecked"),
  numeric("PreviewColorTypeWhiteChecked"),
  numeric("PreviewColorTypeColorToAlpha"),
  numeric("PreviewColorTypeApplyOpacity"),
  numeric("PreviewColorTypeThresholdImage"),
  numeric("PreviewColorTypeThresholdAlpha"),
]);

// ---------------------------------------------------------------------------
// 합성 모드
// ---------------------------------------------------------------------------

/** `Layer.LayerComposite` 값 → 모드 ID. S1이 CSP와 대조했다고 적은 표이며 29개 값 모두 S2 §9의 표와 같다. */
const COMPOSITE_MODES = new Map<number, string>([
  [0, "normal"],
  [1, "darken"],
  [2, "multiply"],
  [3, "color-burn"],
  [4, "linear-burn"],
  [5, "subtract"],
  [6, "darker-color"],
  [7, "lighten"],
  [8, "screen"],
  [9, "color-dodge"],
  [10, "glow-dodge"],
  [11, "add"],
  [12, "glow-add"],
  [13, "lighter-color"],
  [14, "overlay"],
  [15, "soft-light"],
  [16, "hard-light"],
  [17, "vivid-light"],
  [18, "linear-light"],
  [19, "pin-light"],
  [20, "hard-mix"],
  [21, "difference"],
  [22, "exclusion"],
  [23, "hue"],
  [24, "saturation"],
  [25, "color"],
  [26, "luminosity"],
  [30, "pass-through"],
  [36, "divide"],
]);

export const CLIP_PASS_THROUGH_COMPOSITE = 30;

/** 알려진 합성 모드의 ID. 모르는 값이면 null. */
export function clipCompositeModeId(raw: number): string | null {
  return COMPOSITE_MODES.get(raw) ?? null;
}

// ---------------------------------------------------------------------------
// 행 모델
// ---------------------------------------------------------------------------

/**
 * `Layer.VectorNormal*Index`: 획·채움·말풍선 목록의 `VectorObjectList.MainId`(S1 05). CSP처럼 부호 없는 32비트로 읽는다(30차 개정, R1: 음수는
 * 2^32를 더한 값). 열이 없거나 NULL이거나 정수가 아니면 null이다(CSP는 0으로 두고 목록을 찾지 않는다).
 */
export interface ClipLayerVectorLinks {
  readonly stroke: number | null;
  readonly fill: number | null;
  readonly balloon: number | null;
}

/** 옛 BLOB 목록 열(`VectorNormalStroke`·`VectorNormalFill`·`VectorNormalBalloon`)의 바이트 길이. 열이 없거나 NULL이면 null. */
export interface ClipLayerVectorStored {
  readonly stroke: number | null;
  readonly fill: number | null;
  readonly balloon: number | null;
}

/**
 * 레이어의 벡터 관리자(30차 개정, R1: CSP 5.1.5가 레이어 행을 읽는 함수, 설계 문서 3.9절). CSP는 `VectorNormalType`이 NULL이 아니고(값은 보지
 * 않는다) 연결 열 셋이나 옛 BLOB 목록 열 셋 가운데 NULL이 아닌 칸이 있을 때만 레이어의 벡터를 읽는다. 연결 열에 NULL이 아닌 칸이 하나라도
 * 있으면 연결 열로 목록 행을 찾고(`index`), 없으면 옛 BLOB 열 셋을 목록 데이터로 읽는다(`columns`). CSP는 캔버스에 브러시 설정 관리자가 없을
 * 때도 벡터를 읽지 않지만 이 판독기는 그 조건을 보지 않는다.
 */
export interface ClipLayerVectorManager {
  /** `VectorNormalType`(R0: 0·2 일반, 1 말풍선 목록만 그림, 3 컷 테두리 목록). CSP처럼 부호 있는 32비트로 읽는다. 정수가 아니면 null. */
  readonly type: number | null;
  readonly source: "index" | "columns";
  /** 연결 열 셋. 0이거나 null인 목록은 찾지 않는다(`source`가 `index`일 때만 쓴다). */
  readonly links: ClipLayerVectorLinks;
  /** 옛 BLOB 목록 열의 바이트 길이(`source`가 `columns`일 때만 쓴다). */
  readonly stored: ClipLayerVectorStored;
}

export interface ClipLayerMarkers {
  readonly text: boolean;
  readonly fill: boolean;
  readonly filter: boolean;
  readonly model3d: boolean;
  readonly imageMaterial: boolean;
  readonly frameLine: boolean;
  readonly vectorStroke: boolean;
  /** `AudioLayer`·`SelectAreaLayerInfo`·`VoiceSpeakParam`이 NULL이 아닌지(31차 개정, R1. R0에는 오디오 레이어만 있다). */
  readonly audio: boolean;
  readonly selectionArea: boolean;
  readonly voice: boolean;
}

/**
 * 키프레임 변환을 적용하기 전의 그림과 마스크의 연결(`Mipmap.MainId`)과 오프셋(31차 개정, 설계 문서 3.14절). 렌더 밉맵과 마스크 밉맵에는 변환한 결과가
 * 든다. 없으면 0이다.
 */
export interface ClipLayerOriginal {
  /** `TimeLineOriginalMipmap`. */
  readonly mipmap: number;
  /** `ResizableOriginalMipmap`: 화상 소재의 원본. 키프레임이 없는 화상 소재에도 있다(R0). */
  readonly materialMipmap: number;
  /** `TimeLineRenderOriginalOffset{X,Y}`: 원본의 렌더 오프셋. */
  readonly offsetX: number;
  readonly offsetY: number;
  /** `TimeLineOriginalMaskMipmap`. */
  readonly maskMipmap: number;
  /** `TimeLineMaskOriginalOffset{X,Y}`: 원본 마스크의 렌더 오프셋. */
  readonly maskOffsetX: number;
  readonly maskOffsetY: number;
}

export interface ClipLayerRow {
  readonly id: number;
  readonly name: string;
  readonly layerType: number;
  readonly uuid: string | null;
  readonly visibility: number;
  readonly opacity: number;
  readonly composite: number;
  readonly clip: number;
  readonly lock: number;
  readonly folder: number;
  readonly refer: number;
  readonly firstChild: number;
  readonly next: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly renderOffsetX: number;
  readonly renderOffsetY: number;
  readonly maskOffsetX: number;
  readonly maskOffsetY: number;
  readonly maskRenderOffsetX: number;
  readonly maskRenderOffsetY: number;
  readonly renderMipmap: number;
  readonly maskMipmap: number;
  readonly drawColorEnabled: boolean;
  readonly drawColor: ClipRgb | null;
  /** `DrawColorSub*`: 레이어 컬러의 보조 색(31차 개정). 열이 없는 파일이 있다. */
  readonly drawSubColor: ClipRgb | null;
  /** 켜져 있는 표현색 미리보기(31차 개정). 폴더에는 걸리지 않는다. */
  readonly previewColor: ClipPreviewColor | null;
  /** `DrawToRenderOffscreenType` 원본 값. 열이 없거나 정수가 아니면 null. 렌더 오프셋 해석(S1과 S2의 어긋남)을 검증할 때 상관을 보려고 노출한다. */
  readonly drawToRenderType: number | null;
  readonly markers: ClipLayerMarkers;
  /** 벡터 관리자(30차 개정). CSP가 이 레이어의 벡터를 읽지 않으면 null이다. 레이어 속성과 같은 행에서 읽는다. */
  readonly vectorManager: ClipLayerVectorManager | null;
  /** `LayerEffectAttached`가 1인지(S1 03·스키마 목록: 레이어 효과가 켜짐). 효과의 설정은 `chunked-sqlite-effects.ts`가 따로 읽는다. */
  readonly effectsAttached: boolean;
  /** `EffectRangeType`이 0이 아닌지: 레이어 효과를 마스크로 자른 모양에 거는지(31차 개정). */
  readonly masksBeforeEffects: boolean;
  /**
   * 표현색: `LayerColorTypeIndex`(R0 실측: 0 컬러, 1 그레이, 2 모노크롬)와 검정·흰색 체크(`LayerColorType{Black,White}Checked`, 값이 없으면 켜짐).
   * `LayerColorTypeIndex`가 없거나 정수가 아니면 null이다.
   */
  readonly expressionColor: { readonly index: number; readonly black: boolean; readonly white: boolean } | null;
  /** `TimeLineLayerKeyFrameEnabled`가 1인지(애니메이션 키프레임이 켜진 레이어, R0 실측). */
  readonly keyframeEnabled: boolean;
  readonly original: ClipLayerOriginal;
  /** `AnimationFolder`가 0이 아닌지: 바로 아래 레이어들이 애니메이션 셀이다. */
  readonly animationFolder: boolean;
  /** `SpecialRulerManager`: 이 레이어의 특수 자를 묶은 행의 번호(38차 개정). 자가 없으면 0이다. */
  readonly rulerManager: number;
  /** `RulerRange`: 자가 듣는 범위의 번호(38차 개정). 칸이 없으면 null이다. */
  readonly rulerRange: number | null;
  /** 출력 속성(31차 개정, R1): 0 보통, 1 밑그림, 그 밖은 특수. `OutputAttribute`가 없으면 옛 열 `DraftLayer`가 0이 아닌지로 정한다. */
  readonly outputAttribute: number;
  /** 값이 있지만 안전 정수가 아니라 기본값으로 읽은 정수 열의 이름(행 투영이 정한 기본값을 쓴 열). 없으면 빈 배열. */
  readonly invalidColumns: readonly string[];
  /** `LayerVisibility`가 NULL이거나 열이 없어 보임(1)으로 읽었는지. */
  readonly visibilityMissing: boolean;
  /**
   * 이 행의 행 ID(`_PW_ID`, S1 02의 SQLite 행 ID). `readClipLayerRows`가 `Layer`에 그 열이 있을 때 채우며 안전 정수가 아니면 null이다. 텍스트
   * 칸을 이 행에서 읽는 데 쓴다. 같은 캔버스에 `MainId`와 행 ID가 모두 같은 행이 또 있거나, `_PW_ID` 열이 없는 표에서 같은 캔버스에 `MainId`가
   * 되풀이되면 어느 행의 칸인지 가려낼 수 없어 null이다(그 밖에 `_PW_ID` 열이 없으면 채우지 않는다).
   */
  readonly rowId?: number | null;
  /**
   * 이 행의 `CanvasId` 셀(판독기가 `CLIP_CANVAS_ID_COLUMN`대로 자른 값 그대로). `readClipLayerRows`가 `Layer`에 그 열이 있을 때만 채운다. 텍스트
   * 칸을 다시 읽을 때 돌아온 행이 같은 캔버스의 행인지 이 값과 견주어 본다(정수로 읽히지 않는 TEXT 친화도의 값도 그대로 견준다).
   */
  readonly canvasCell?: ClipSqliteValue;
}

/** 열 이름으로 셀을 꺼내는 함수. 파일에 없는 열이면 undefined. */
export type ClipRowCells = (column: string) => ClipSqliteValue | undefined;

/** 4,294,967,295(흰색)처럼 상위 8비트에 채널을 담은 32비트 값에서 8비트 채널을 꺼낸다. */
function colorChannel(raw: number): number {
  return Math.floor(raw / 0x1000000) & 0xff;
}

/** 셀이 NULL이 아니고 열도 있는지(값의 형식은 보지 않는다). */
function isPresent(cell: ClipSqliteValue | undefined): boolean {
  return cell !== undefined && cell !== null;
}

const NO_COLUMNS: readonly string[] = Object.freeze([]);

const VECTOR_INDEX_COLUMNS = ["VectorNormalStrokeIndex", "VectorNormalFillIndex", "VectorNormalBalloonIndex"] as const;
type VectorStoredColumn = "VectorNormalStroke" | "VectorNormalFill" | "VectorNormalBalloon";

/**
 * 벡터 관리자 열(`CLIP_LAYER_VECTOR_COLUMNS`)을 환산한다. `projectClipLayerRow`와 레이어 행 없이 칸을 읽는 경로가 함께 쓴다. `integer`는 정수
 * 열을 읽는 함수다(행 투영은 안전 정수가 아닌 값을 `invalidColumns`에 남기는 함수를 넘긴다).
 */
export function projectClipVectorManager(
  cells: ClipRowCells,
  integer: (column: string) => number | null = (column) => readClipInteger(cells(column)),
): ClipLayerVectorManager | null {
  if (!isPresent(cells("VectorNormalType"))) return null;
  // CSP는 결과(값을 받았는지)만 본다: 연결 열이 NULL이 아니면 0이어도 연결 열로 찾는다(R0에 셋 다 0인 레이어가 있다).
  const indexed = VECTOR_INDEX_COLUMNS.some((column) => isPresent(cells(column)));
  const stored = (column: VectorStoredColumn): number | null => (isPresent(cells(column)) ? (integer(column) ?? 0) : null);
  const blobs: ClipLayerVectorStored = { stroke: stored("VectorNormalStroke"), fill: stored("VectorNormalFill"), balloon: stored("VectorNormalBalloon") };
  if (!indexed && blobs.stroke === null && blobs.fill === null && blobs.balloon === null) return null;
  // 연결 열은 부호 없는 32비트, 관리자 표지는 부호 있는 32비트로 받는다(CSP의 칸 형식).
  const link = (column: (typeof VECTOR_INDEX_COLUMNS)[number]): number | null => {
    const value = integer(column);
    return value === null ? null : value >>> 0;
  };
  const type = integer("VectorNormalType");
  return {
    type: type === null ? null : type | 0,
    source: indexed ? "index" : "columns",
    links: { stroke: link("VectorNormalStrokeIndex"), fill: link("VectorNormalFillIndex"), balloon: link("VectorNormalBalloonIndex") },
    stored: blobs,
  };
}

/**
 * 켜져 있는 표현색 미리보기. CSP처럼 필요한 열이 하나라도 비었거나 폴더면 없는 것으로 본다. 기준값은 32비트 값의 맨 위 바이트이고, 0이면 1로 읽는다.
 */
function projectClipPreviewColor(integer: (column: string) => number | null, isFolder: boolean): ClipPreviewColor | null {
  const index = integer("PreviewColorTypeIndex");
  const black = integer("PreviewColorTypeBlackChecked");
  const white = integer("PreviewColorTypeWhiteChecked");
  const applyOpacity = integer("PreviewColorTypeApplyOpacity");
  const imageThreshold = integer("PreviewColorTypeThresholdImage");
  const alphaThreshold = integer("PreviewColorTypeThresholdAlpha");
  const isUsed = (integer("UsePreviewColorType") ?? 0) !== 0;
  const colorToAlpha = (integer("PreviewColorTypeColorToAlpha") ?? 0) !== 0;
  if (!isUsed || isFolder || (index !== 1 && index !== 2)) return null;
  if (black === null || white === null || applyOpacity === null || imageThreshold === null || alphaThreshold === null) return null;
  const threshold = (value: number): number => Math.max(1, value >>> 24);
  return {
    mode: index === 1 ? "gray" : "monochrome",
    black: black !== 0,
    white: white !== 0,
    colorToAlpha,
    applyOpacity: applyOpacity !== 0,
    imageThreshold: threshold(imageThreshold),
    alphaThreshold: threshold(alphaThreshold),
  };
}

/**
 * 한 행을 `ClipLayerRow`로 환산한다. `MainId`가 없거나 양의 정수가 아니면 null(그 행은 건너뛴다).
 * 값이 없거나 형식이 맞지 않는 열은 기본값을 쓴다: 표시 1, 불투명도 256, 나머지는 0(색·연결 열은 null). 값이 있는데 안전 정수가 아니라
 * 기본값을 쓴 정수 열은 `invalidColumns`에, `LayerVisibility`가 없어 보임으로 읽은 것은 `visibilityMissing`에 남긴다(읽는 쪽이 알린다).
 */
export function projectClipLayerRow(cells: ClipRowCells, maxTextCharacters: number): ClipLayerRow | null {
  const id = readClipInteger(cells("MainId"));
  if (id === null || id <= 0) return null;
  const invalid: string[] = [];
  const integer = (column: string): number | null => {
    const cell = cells(column);
    const value = readClipInteger(cell);
    if (value === null && cell !== null && cell !== undefined) invalid.push(column);
    return value;
  };
  const layerColor = (name: "DrawColorMain" | "DrawColorSub"): ClipRgb | null => {
    const red = integer(`${name}Red`);
    const green = integer(`${name}Green`);
    const blue = integer(`${name}Blue`);
    return red !== null && green !== null && blue !== null && red >= 0 && green >= 0 && blue >= 0
      ? { r: colorChannel(red), g: colorChannel(green), b: colorChannel(blue) }
      : null;
  };
  const drawColor = layerColor("DrawColorMain");
  // 종류 표지 열이 "있다"고 보는 기준은 이 구현의 가정이다: 열 값은 BLOB 열이면 바이트 길이, 정수 열이면 값 자체이고 0보다 커야 한다. S1은
  // 표지 열이 NULL이 아니면 그 종류라고만 적었으므로, 길이가 0인 BLOB을 그 종류로 보지 않는 것은 출처가 없는 선택이다. 획 연결 열
  // (`VectorNormalStrokeIndex`)만은 NULL이 아니면(0이어도) 획이 있다고 본다(3.3절).
  const exists = (column: string): boolean => (integer(column) ?? 0) > 0;
  const visibilityCell = cells("LayerVisibility");
  const colorTypeIndex = integer("LayerColorTypeIndex");
  const folder = integer("LayerFolder") ?? 0;
  return {
    id,
    name: readClipText(cells("LayerName"), maxTextCharacters) ?? "",
    layerType: integer("LayerType") ?? 0,
    uuid: readClipText(cells("LayerUuid"), maxTextCharacters),
    visibility: integer("LayerVisibility") ?? 1,
    opacity: integer("LayerOpacity") ?? 256,
    composite: integer("LayerComposite") ?? 0,
    clip: integer("LayerClip") ?? 0,
    lock: integer("LayerLock") ?? 0,
    folder,
    refer: integer("ReferLayer") ?? 0,
    firstChild: integer("LayerFirstChildIndex") ?? 0,
    next: integer("LayerNextIndex") ?? 0,
    offsetX: integer("LayerOffsetX") ?? 0,
    offsetY: integer("LayerOffsetY") ?? 0,
    renderOffsetX: integer("LayerRenderOffscrOffsetX") ?? 0,
    renderOffsetY: integer("LayerRenderOffscrOffsetY") ?? 0,
    maskOffsetX: integer("LayerMaskOffsetX") ?? 0,
    maskOffsetY: integer("LayerMaskOffsetY") ?? 0,
    maskRenderOffsetX: integer("LayerMaskOffscrOffsetX") ?? 0,
    maskRenderOffsetY: integer("LayerMaskOffscrOffsetY") ?? 0,
    renderMipmap: integer("LayerRenderMipmap") ?? 0,
    maskMipmap: integer("LayerLayerMaskMipmap") ?? 0,
    drawColorEnabled: (integer("DrawColorEnable") ?? 0) !== 0,
    drawColor,
    drawSubColor: layerColor("DrawColorSub"),
    previewColor: projectClipPreviewColor(integer, (folder & 1) !== 0),
    drawToRenderType: integer("DrawToRenderOffscreenType"),
    markers: {
      text: exists("TextLayerString"),
      fill: exists("GradationFillInfo"),
      filter: exists("FilterLayerInfo"),
      model3d: exists("FirstLayerObject"),
      imageMaterial: exists("ResizableImageInfo"),
      frameLine: exists("ComicFrameLineMipmap"),
      vectorStroke: isPresent(cells("VectorNormalStrokeIndex")),
      audio: isPresent(cells("AudioLayer")),
      selectionArea: isPresent(cells("SelectAreaLayerInfo")),
      voice: isPresent(cells("VoiceSpeakParam")),
    },
    vectorManager: projectClipVectorManager(cells, integer),
    effectsAttached: integer("LayerEffectAttached") === 1,
    masksBeforeEffects: (integer("EffectRangeType") ?? 0) !== 0,
    expressionColor:
      colorTypeIndex === null
        ? null
        : { index: colorTypeIndex, black: (integer("LayerColorTypeBlackChecked") ?? 1) !== 0, white: (integer("LayerColorTypeWhiteChecked") ?? 1) !== 0 },
    keyframeEnabled: integer("TimeLineLayerKeyFrameEnabled") === 1,
    original: {
      mipmap: integer("TimeLineOriginalMipmap") ?? 0,
      materialMipmap: integer("ResizableOriginalMipmap") ?? 0,
      offsetX: integer("TimeLineRenderOriginalOffsetX") ?? 0,
      offsetY: integer("TimeLineRenderOriginalOffsetY") ?? 0,
      maskMipmap: integer("TimeLineOriginalMaskMipmap") ?? 0,
      maskOffsetX: integer("TimeLineMaskOriginalOffsetX") ?? 0,
      maskOffsetY: integer("TimeLineMaskOriginalOffsetY") ?? 0,
    },
    animationFolder: (integer("AnimationFolder") ?? 0) !== 0,
    rulerManager: integer("SpecialRulerManager") ?? 0,
    rulerRange: integer("RulerRange"),
    outputAttribute: integer("OutputAttribute") ?? ((integer("DraftLayer") ?? 0) !== 0 ? 1 : 0),
    invalidColumns: invalid.length === 0 ? NO_COLUMNS : invalid,
    visibilityMissing: visibilityCell === null || visibilityCell === undefined,
  };
}

/** 표현색 번호의 모드(R0 실측: 컬러 레이어는 색 오프스크린, 그레이는 8비트, 모노크롬은 1비트로 저장된다). 모르는 번호는 null. */
export function clipExpressionColorMode(index: number): "color" | "gray" | "monochrome" | null {
  return index === 0 ? "color" : index === 1 ? "gray" : index === 2 ? "monochrome" : null;
}

/**
 * 렌더 오프스크린이 알파 한 평면(덮임 정도)일 때 칠할 회색(0 검정, 255 흰색). 표현색이 그레이·모노크롬이고 검정·흰색 가운데 하나만 켜진
 * 레이어만 그렇게 저장된다(R0 실측: 그 레이어 21개 모두 알파 한 평면이었고, 둘 다 켜진 레이어는 회색 평면을 따로 저장했다). 그 밖에는 null.
 */
export function clipCoverageGray(row: Pick<ClipLayerRow, "expressionColor">): number | null {
  const color = row.expressionColor;
  if (color === null || (color.index !== 1 && color.index !== 2) || color.black === color.white) return null;
  return color.black ? 0 : 255;
}

// ---------------------------------------------------------------------------
// 종류 판정
// ---------------------------------------------------------------------------

const LAYER_TYPE_PAPER = 1584;
const LAYER_TYPE_STORY_INFO = 800;
const LAYER_TYPE_FILTER_BIT = 4096;
const LAYER_TYPE_RASTER_BIT = 1;
const LAYER_TYPE_MASK_BIT = 2;

/**
 * 레이어 종류를 판정한다. 순서는 S1의 판정 표를 따른다(앞선 조건이 먼저 이긴다): 용지(1584) → 작품 정보(800) → 폴더(`LayerFolder` 비트 0) →
 * 텍스트 → 그라데이션·단색 채움 → 색조 보정(필터 정보 또는 `LayerType` 비트 12) → 오디오(`AudioLayer`, 31차 개정, R1·R0: 3D 레이어처럼
 * `FirstLayerObject`를 갖는다. S1의 표에 없다) → 3D → 화상 소재 → 벡터(`VectorObjectList`에 든 레이어)
 * → 래스터(`LayerType` 비트 0) → 아무것도 그리지 않은 벡터(`LayerType` 0 + 벡터 획 열)와 옛 목록 열만 쓰는 벡터(`LayerType` 0 + 벡터 관리자,
 * 30차 개정) → 애니메이션 키프레임 레이어(`LayerType` 0 + `TimeLineLayerKeyFrameEnabled` 1, R0 실측: S1의 판정 표에 없다). 어느 것도 아니면
 * `other`.
 * `LayerType`의 비트 1(2)은 레이어에 마스크가 있다는 표지라서 값을 비교하기 전에 뗀다(S1 03: 마스크를 붙이면 폴더·벡터는 2, 래스터는 3이 된다).
 * 폴더 가운데 `ComicFrameLineMipmap`이 있는 것은 컷 틀 폴더(`frame-folder`)다(S1만 적음: 마스크를 저장하지 않는다).
 */
export function classifyClipLayer(row: ClipLayerRow, inVectorObjectList: boolean): ClipLayerKind {
  const layerType = (row.layerType & LAYER_TYPE_MASK_BIT) !== 0 ? row.layerType - LAYER_TYPE_MASK_BIT : row.layerType;
  if (layerType === LAYER_TYPE_PAPER) return "paper";
  if (layerType === LAYER_TYPE_STORY_INFO) return "story-info";
  const { markers } = row;
  if ((row.folder & 1) !== 0) return markers.frameLine ? "frame-folder" : "folder";
  if (markers.text) return "text";
  if (markers.fill) return "fill";
  if (markers.filter || (layerType & LAYER_TYPE_FILTER_BIT) !== 0) return "adjustment";
  if (markers.audio) return "audio";
  if (markers.model3d) return "model3d";
  if (markers.imageMaterial) return "image-material";
  if (inVectorObjectList) return "vector";
  if ((layerType & LAYER_TYPE_RASTER_BIT) !== 0) return "raster";
  if (layerType === 0 && (markers.vectorStroke || row.vectorManager !== null)) return "vector";
  if (layerType === 0 && row.keyframeEnabled) return "keyframe";
  return "other";
}

// ---------------------------------------------------------------------------
// 트리
// ---------------------------------------------------------------------------

export interface ClipFlatLayer {
  readonly row: ClipLayerRow;
  readonly parentIndex: number | null;
  readonly depth: number;
}

export interface ClipTreeOptions {
  readonly maxLayers: number;
  readonly maxDepth: number;
}

export type ClipTreeReport = (code: string, message: string) => void;

interface Frame {
  readonly children: readonly number[];
  cursor: number;
  readonly parentIndex: number | null;
  readonly depth: number;
}

/**
 * 루트 폴더에서 시작해 레이어를 깊이 우선으로 평탄화한다. 같은 폴더 안에서는 위쪽 레이어가 먼저 온다(연결 목록은 아래에서 위 순서이므로
 * 뒤집는다). 순환·끊어진 연결·너무 깊은 중첩은 보고하고 그 가지만 버린다. 루트 자신은 결과에 넣지 않는다.
 */
export function flattenClipLayerTree(
  rows: ReadonlyMap<number, ClipLayerRow>,
  rootId: number,
  options: ClipTreeOptions,
  report: ClipTreeReport,
): ClipFlatLayer[] {
  const root = rows.get(rootId);
  if (root === undefined) return [];
  const output: ClipFlatLayer[] = [];
  const visited = new Set<number>([rootId]);

  const collectChildren = (folder: ClipLayerRow): number[] => {
    const ids: number[] = [];
    let cursor = folder.firstChild;
    while (cursor !== 0) {
      if (visited.has(cursor)) {
        report("clip-layer-link-cycle", `레이어 ${cursor}를 이미 읽었는데 다시 연결되어 있다. 이 연결은 따라가지 않는다`);
        break;
      }
      const row = rows.get(cursor);
      if (row === undefined) {
        report("clip-layer-link-missing", `레이어 ${cursor}를 가리키는 연결이 있지만 그 행이 없다`);
        break;
      }
      visited.add(cursor);
      ids.push(cursor);
      cursor = row.next;
    }
    return ids.reverse();
  };

  const stack: Frame[] = [{ children: collectChildren(root), cursor: 0, parentIndex: null, depth: 0 }];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    if (frame.cursor >= frame.children.length) {
      stack.pop();
      continue;
    }
    const row = rows.get(frame.children[frame.cursor]!)!;
    frame.cursor += 1;
    if (output.length >= options.maxLayers) {
      report("clip-layer-limit", `레이어 ${options.maxLayers}개를 넘는 부분은 읽지 않는다`);
      return output;
    }
    const index = output.length;
    output.push({ row, parentIndex: frame.parentIndex, depth: frame.depth });
    if ((row.folder & 1) === 0) {
      if (row.firstChild !== 0) report("clip-layer-children-ignored", `폴더가 아닌 레이어 ${row.id}의 자식 연결은 따라가지 않는다`);
      continue;
    }
    if (frame.depth + 1 > options.maxDepth) {
      if (row.firstChild !== 0) report("clip-group-depth-exceeded", `폴더 ${row.id}의 중첩이 ${options.maxDepth}단계를 넘어 하위 레이어를 읽지 않는다`);
      continue;
    }
    stack.push({ children: collectChildren(row), cursor: 0, parentIndex: index, depth: frame.depth + 1 });
  }
  return output;
}
