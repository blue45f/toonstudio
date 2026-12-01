/**
 * `.clip` 텍스트 레이어의 글자 묶음(본문과 서식 레코드)을 해석한다. 사실의 출처와 근거 수준은 설계 문서 3.8절에 있다.
 *
 * - 첫 묶음은 `TextLayerString`(본문, UTF-8)과 `TextLayerAttributes`(서식)에 있다.
 * - 둘째부터의 묶음은 `TextLayerStringArray`·`TextLayerAttributesArray`에 묶음마다 `u32le 길이` + 내용으로 이어 붙어 있다.
 * - 서식은 `u32le ID, u32le 길이, 길이만큼의 바이트`의 반복이다. 뜻을 아는 ID만 풀고 나머지는 ID와 길이만 남긴다.
 *
 * 작품 정보 레이어(`LayerType` 800)도 같은 열을 쓴다. 이 모듈은 묶음을 그대로 돌려주고 뜻을 붙이지 않는다.
 */

import { ClipDocumentError } from "./chunked-sqlite-document-types";
import { clipDiagnosticText } from "./chunked-sqlite-issues";
import { readClipTextCells, type ClipTextColumn } from "./chunked-sqlite-layer-cells";
import { truncateClipText } from "./chunked-sqlite-layer-model";

import type { ClipReaderContext } from "./chunked-sqlite-document-reader";
import type { ClipSqliteValue, ClipTextContent, ClipTextGroup, ClipTextLayout, ClipTextRecord } from "./chunked-sqlite-document-types";
import type { ClipIssueList } from "./chunked-sqlite-issues";

/** 글자 묶음 해석의 상한. 판독기에게 요청하는 칸 크기(바이트)와 결과 크기를 함께 정한다. */
export interface ClipTextLimits {
  /** 묶음 하나의 본문 글자 수(UTF-16 코드 단위). 넘으면 자르고 알린다. */
  readonly maxGroupCharacters: number;
  /** 레이어 하나의 묶음 수. 넘는 묶음은 읽지 않고 알린다. */
  readonly maxGroups: number;
  /** 묶음 하나의 서식 레코드 수. 넘는 레코드는 읽지 않고 알린다. */
  readonly maxRecordsPerGroup: number;
  /** `TextLayerString` 칸의 바이트 수. 넘으면 앞부분만 본문으로 읽는다. */
  readonly maxStringCellBytes: number;
  /** `TextLayerAttributes` 칸의 바이트 수. 넘으면 서식을 읽지 않는다. */
  readonly maxAttributesCellBytes: number;
  /** 두 배열 칸 각각의 바이트 수. 넘으면 그 배열을 읽지 않는다. */
  readonly maxArrayCellBytes: number;
}

export const CLIP_TEXT_LIMITS: ClipTextLimits = Object.freeze({
  maxGroupCharacters: 16_384,
  maxGroups: 256,
  maxRecordsPerGroup: 1024,
  maxStringCellBytes: 16_384 * 4,
  maxAttributesCellBytes: 65_536,
  maxArrayCellBytes: 1_048_576,
});

/** 텍스트 칸 넷. 판독기가 돌려준 값을 그대로 넘긴다(없는 열이나 NULL은 null). */
export interface ClipTextCells {
  readonly string: ClipSqliteValue;
  readonly attributes: ClipSqliteValue;
  readonly stringArray: ClipSqliteValue;
  readonly attributesArray: ClipSqliteValue;
}

export interface ClipTextIssue {
  readonly code: string;
  readonly message: string;
}

export interface ClipTextParseResult {
  readonly content: ClipTextContent;
  readonly issues: readonly ClipTextIssue[];
}

const RECORD_FONT_SIZE = 32;
const RECORD_BOUNDS = 42;
const RECORD_BALLOON = 45;
const RECORD_RENDERED = 50;
const RECORD_FONT = 57;
const RECORD_SIZE = 63;
const RECORD_CORNERS = 64;
/** 글자 이미지의 자리에 관여하는 레코드(22차 개정, R1: CSP의 서식 처리 함수 0x10298bdea가 받는 길이와 같다). */
const RECORD_RENDERER_VERSION = 49;
const RECORD_ALIGNMENT = 53;
const RECORD_BACKGROUND = 54;
const RECORD_ROTATION = 58;
const RECORD_SKEW_X = 59;
const RECORD_SKEW_Y = 60;
const RECORD_FLIP_HORIZONTAL = 61;
const RECORD_FLIP_VERTICAL = 62;
const RECORD_MODERN_LAYOUT = 66;
/** 정렬 오프셋의 방식과 세로쓰기 판정(24차 개정, R1: 레코드 55는 `PWTextObject`의 정렬 방식 칸, 레코드 33은 `PWFont::SetFontStyle`의 값). */
const RECORD_ALIGNMENT_MODE = 55;
const RECORD_FONT_STYLE = 33;
/** 글꼴 스타일의 세로쓰기 비트(R1 `PWTextObject::IsVertical` 0x10298534c: `GetFontStyle()`의 비트 4). */
const FONT_STYLE_VERTICAL = 0x10;
/** 길이가 정해진 레코드. 57(글꼴)은 길이가 바뀌므로 따로 푼다. 11(범위별 글꼴 크기)은 S1이 추측으로 적어 풀지 않는다. */
const FIXED_RECORD_LENGTHS: ReadonlyMap<number, number> = new Map([
  [RECORD_FONT_SIZE, 4],
  [RECORD_BOUNDS, 16],
  [RECORD_BALLOON, 4],
  [RECORD_RENDERED, 4],
  [RECORD_SIZE, 8],
  [RECORD_CORNERS, 32],
  [RECORD_RENDERER_VERSION, 4],
  [RECORD_ALIGNMENT, 4],
  [RECORD_BACKGROUND, 20],
  [RECORD_ROTATION, 4],
  [RECORD_SKEW_X, 4],
  [RECORD_SKEW_Y, 4],
  [RECORD_FLIP_HORIZONTAL, 4],
  [RECORD_FLIP_VERTICAL, 4],
  [RECORD_MODERN_LAYOUT, 4],
  [RECORD_ALIGNMENT_MODE, 4],
  [RECORD_FONT_STYLE, 4],
]);
const RECORD_HEADER_BYTES = 8;
const ARRAY_LENGTH_BYTES = 4;

const UTF8_STRICT = new TextDecoder("utf-8", { fatal: true });

/** 본문 바이트를 글자로 바꾼다. 본문은 UTF-8이라고 두 명세가 적었다. 엄격히 풀 수 없으면 잘못된 바이트를 대체 문자로 바꾼다. */
function decodeUtf8(bytes: Uint8Array): string {
  try {
    return UTF8_STRICT.decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** 칸 크기 한도에서 자른 UTF-8 앞부분을 푼다. 끝에서 끊긴 글자 하나는 버린다(스트림 모드는 끝난 글자만 내보낸다). */
function decodeUtf8Prefix(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes, { stream: true });
}

function clipCharacters(text: string, maxCharacters: number): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= maxCharacters) return { text, truncated: false };
  return { text: truncateClipText(text, maxCharacters), truncated: true };
}

/** BLOB 칸을 바이트로 받는다. NULL은 null, 다른 형식(글자·수)은 읽지 않고 알린다. 한도를 넘으면 읽지 않고 알린다. */
function blobCell(value: ClipSqliteValue, column: string, maxBytes: number, issues: ClipTextIssue[]): Uint8Array | null {
  if (value === null) return null;
  if (!(value instanceof Uint8Array)) {
    issues.push({ code: "clip-text-cell-type-unexpected", message: `${column}가 BLOB이 아니라서 읽지 않았다` });
    return null;
  }
  if (value.byteLength > maxBytes) {
    issues.push({ code: "clip-text-cell-oversized", message: `${column}가 ${maxBytes}바이트를 넘어 읽지 않았다` });
    return null;
  }
  return value;
}

/**
 * `u32le 길이` + 내용의 반복을 자른다. 길이가 남은 바이트를 넘으면 거기서 멈추고 알린다. 묶음 수 한도는 길이와 내용이 다 있는 묶음에만
 * 적용한다(한도 뒤의 망가진 꼬리는 한도가 아니라 형식 오류로 알린다).
 */
function splitLengthPrefixed(bytes: Uint8Array, column: string, maxParts: number, issues: ClipTextIssue[]): Uint8Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  let offset = 0;
  while (offset < bytes.byteLength) {
    if (bytes.byteLength - offset < ARRAY_LENGTH_BYTES) {
      issues.push({ code: "clip-text-array-malformed", message: `${column}의 위치 ${offset}에 묶음 길이(4바이트)를 읽을 바이트가 모자란다` });
      break;
    }
    const length = view.getUint32(offset, true);
    const rest = bytes.byteLength - offset - ARRAY_LENGTH_BYTES;
    if (length > rest) {
      issues.push({ code: "clip-text-array-malformed", message: `${column}의 묶음 길이 ${length}가 남은 ${rest}바이트를 넘는다` });
      break;
    }
    if (parts.length >= maxParts) {
      issues.push({ code: "clip-text-groups-exceeded", message: `${column}에 묶음이 더 있지만 레이어당 묶음 한도를 넘어 읽지 않았다` });
      break;
    }
    offset += ARRAY_LENGTH_BYTES;
    parts.push(bytes.subarray(offset, offset + length));
    offset += length;
  }
  return parts;
}

type ParsedAttributes = Omit<ClipTextGroup, "text" | "textTruncated">;

const EMPTY_ATTRIBUTES: ParsedAttributes = Object.freeze({
  fontSizePt: null,
  fontName: null,
  fontPostScriptName: null,
  bounds: null,
  balloonIndex: null,
  renderedOffscreenId: null,
  size: null,
  cornersCentipixels: null,
  records: Object.freeze([]),
  layout: null,
  imageOrigin: null,
});

/**
 * 레코드 57: `u16 ?, u16 길이, UTF-8 이름, u16 길이, PostScript 이름`(리틀 엔디언). 길이 필드가 레코드 밖을 가리키면 null. 명세는 그 뒤에
 * 다른 필드가 있다고 적지 않았지만 없다고도 적지 않았으므로 뒤에 남은 바이트는 따지지 않는다.
 */
function parseFontRecord(payload: Uint8Array): { readonly name: string; readonly postScriptName: string } | null {
  if (payload.byteLength < 4) return null;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const nameEnd = 4 + view.getUint16(2, true);
  if (nameEnd + 2 > payload.byteLength) return null;
  const postScriptEnd = nameEnd + 2 + view.getUint16(nameEnd, true);
  if (postScriptEnd > payload.byteLength) return null;
  return { name: decodeUtf8(payload.subarray(4, nameEnd)), postScriptName: decodeUtf8(payload.subarray(nameEnd + 2, postScriptEnd)) };
}

/** 서식 레코드 열을 푼다. 같은 ID가 되풀이되면 처음 것을 쓴다. 레코드 수 한도는 머리와 내용이 다 있는 레코드에만 적용한다. */
function parseAttributes(bytes: Uint8Array, where: string, maxRecords: number, issues: ClipTextIssue[]): ParsedAttributes {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records: ClipTextRecord[] = [];
  const firstPayload = new Map<number, Uint8Array>();
  let offset = 0;
  while (offset < bytes.byteLength) {
    if (bytes.byteLength - offset < RECORD_HEADER_BYTES) {
      issues.push({ code: "clip-text-attributes-malformed", message: `${where}: 위치 ${offset}에 레코드 머리(8바이트)를 읽을 바이트가 모자란다` });
      break;
    }
    const id = view.getUint32(offset, true);
    const length = view.getUint32(offset + 4, true);
    const rest = bytes.byteLength - offset - RECORD_HEADER_BYTES;
    if (length > rest) {
      issues.push({ code: "clip-text-attributes-malformed", message: `${where}: 레코드 ${id}의 길이 ${length}가 남은 ${rest}바이트를 넘는다` });
      break;
    }
    if (records.length >= maxRecords) {
      issues.push({ code: "clip-text-records-exceeded", message: `${where}: 서식 레코드가 ${maxRecords}개를 넘어 나머지는 읽지 않았다` });
      break;
    }
    offset += RECORD_HEADER_BYTES;
    records.push({ id, byteLength: length });
    if (!firstPayload.has(id)) firstPayload.set(id, bytes.subarray(offset, offset + length));
    offset += length;
  }

  const fixed = (id: number): DataView | null => {
    const payload = firstPayload.get(id);
    if (payload === undefined) return null;
    const expected = FIXED_RECORD_LENGTHS.get(id);
    if (payload.byteLength !== expected) {
      issues.push({ code: "clip-text-record-length-unexpected", message: `${where}: 레코드 ${id}의 길이가 ${String(expected)}바이트가 아니라 ${payload.byteLength}바이트라서 풀지 않았다` });
      return null;
    }
    return new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  };

  const fontSize = fixed(RECORD_FONT_SIZE);
  const bounds = fixed(RECORD_BOUNDS);
  const balloon = fixed(RECORD_BALLOON);
  const rendered = fixed(RECORD_RENDERED);
  const size = fixed(RECORD_SIZE);
  const corners = fixed(RECORD_CORNERS);
  const fontPayload = firstPayload.get(RECORD_FONT);
  const font = fontPayload === undefined ? null : parseFontRecord(fontPayload);
  if (fontPayload !== undefined && font === null) {
    issues.push({ code: "clip-text-record-length-unexpected", message: `${where}: 레코드 ${RECORD_FONT}(글꼴)의 길이 필드가 레코드 길이 ${fontPayload.byteLength}바이트와 맞지 않아 풀지 않았다` });
  }
  // 레코드가 없으면 CSP의 기본값(0도, 뒤집지 않음, 정렬 오프셋 없음)이다. 회전·기울기는 CSP처럼 값 / 10 − 180·90(도)으로 바꾼다.
  const u32 = (id: number): number | null => fixed(id)?.getUint32(0, true) ?? null;
  const rotation = u32(RECORD_ROTATION);
  const skewX = u32(RECORD_SKEW_X);
  const skewY = u32(RECORD_SKEW_Y);
  const layout: ClipTextLayout = {
    rotationDegrees: rotation === null ? 0 : rotation / 10 - 180,
    skewXDegrees: skewX === null ? 0 : skewX / 10 - 90,
    skewYDegrees: skewY === null ? 0 : skewY / 10 - 90,
    flipHorizontal: (u32(RECORD_FLIP_HORIZONTAL) ?? 0) !== 0,
    flipVertical: (u32(RECORD_FLIP_VERTICAL) ?? 0) !== 0,
    rendererVersion: u32(RECORD_RENDERER_VERSION),
    alignmentOffset: u32(RECORD_ALIGNMENT) === 1,
    modernLayout: u32(RECORD_MODERN_LAYOUT) === 1,
    background: (u32(RECORD_BACKGROUND) ?? 0) !== 0,
    alignmentMode: u32(RECORD_ALIGNMENT_MODE) ?? 0,
    vertical: ((u32(RECORD_FONT_STYLE) ?? 0) & FONT_STYLE_VERTICAL) !== 0,
  };

  return {
    fontSizePt: fontSize === null ? null : fontSize.getUint32(0, true) / 100,
    fontName: font === null ? null : font.name,
    fontPostScriptName: font === null ? null : font.postScriptName,
    bounds: bounds === null ? null : { left: bounds.getInt32(0, true), top: bounds.getInt32(4, true), right: bounds.getInt32(8, true), bottom: bounds.getInt32(12, true) },
    balloonIndex: balloon === null ? null : balloon.getUint32(0, true),
    renderedOffscreenId: rendered === null ? null : rendered.getUint32(0, true),
    size: size === null ? null : { width: size.getInt32(0, true), height: size.getInt32(4, true) },
    cornersCentipixels: corners === null ? null : [0, 8, 16, 24].map((at) => ({ x: corners.getInt32(at, true), y: corners.getInt32(at + 4, true) })),
    records,
    layout,
    imageOrigin: null,
  };
}

/** 첫 본문 칸을 푼다. TEXT로 저장된 칸(글자)도 받는다. */
function decodeFirstBody(value: ClipSqliteValue, limits: ClipTextLimits, issues: ClipTextIssue[]): { readonly text: string; readonly truncated: boolean } {
  if (value === null) return { text: "", truncated: false };
  if (typeof value === "string") {
    // TEXT 칸은 판독기가 앞의 칸 한도 × 4바이트로 자르므로 UTF-16 단위로 칸 한도를 넘으면 잘린 본문이다(글자 수 한도와 상관없다).
    if (value.length <= limits.maxStringCellBytes) return clipCharacters(value, limits.maxGroupCharacters);
    const whole = truncateClipText(value, limits.maxStringCellBytes);
    return { text: clipCharacters(whole, limits.maxGroupCharacters).text, truncated: true };
  }
  if (!(value instanceof Uint8Array)) {
    issues.push({ code: "clip-text-cell-type-unexpected", message: "TextLayerString이 글자나 BLOB이 아니라서 읽지 않았다" });
    return { text: "", truncated: false };
  }
  if (value.byteLength > limits.maxStringCellBytes) {
    const clipped = clipCharacters(decodeUtf8Prefix(value.subarray(0, limits.maxStringCellBytes)), limits.maxGroupCharacters);
    return { text: clipped.text, truncated: true };
  }
  return clipCharacters(decodeUtf8(value), limits.maxGroupCharacters);
}

/**
 * 텍스트 칸 넷을 글자 묶음으로 푼다. 묶음의 뜻은 위치로 정해지므로(S1 06) 첫 본문·서식 칸이 모두 NULL이어도 배열에 묶음이 있으면 첫 묶음
 * 자리를 빈 본문·서식 없음으로 채운다. 넷 모두 비었으면 묶음은 0개다. 둘째부터의 본문과 서식은 앞에서부터 짝짓고, 짝이 없는 본문은 서식
 * 없이, 짝이 없는 서식은 빈 본문으로 넣는다. 두 배열 모두에 묶음이 있는데 수가 다를 때만 알린다.
 */
export function parseClipTextLayer(cells: ClipTextCells, limits: ClipTextLimits = CLIP_TEXT_LIMITS): ClipTextParseResult {
  const issues: ClipTextIssue[] = [];
  const groups: ClipTextGroup[] = [];
  const pushGroup = (body: { readonly text: string; readonly truncated: boolean }, format: Uint8Array | null): void => {
    const where = `묶음 ${groups.length + 1}`;
    if (body.truncated) issues.push({ code: "clip-text-truncated", message: `${where}: 본문이 한도를 넘어 앞부분만 읽었다` });
    const attributes = format === null ? EMPTY_ATTRIBUTES : parseAttributes(format, where, limits.maxRecordsPerGroup, issues);
    groups.push({ text: body.text, textTruncated: body.truncated, ...attributes });
  };

  const firstPresent = cells.string !== null || cells.attributes !== null;
  if (firstPresent) pushGroup(decodeFirstBody(cells.string, limits, issues), blobCell(cells.attributes, "TextLayerAttributes", limits.maxAttributesCellBytes, issues));

  // 첫 묶음 자리 하나를 뺀 수만큼 배열에서 읽는다.
  const remaining = Math.max(0, limits.maxGroups - 1);
  const stringArray = blobCell(cells.stringArray, "TextLayerStringArray", limits.maxArrayCellBytes, issues);
  const attributesArray = blobCell(cells.attributesArray, "TextLayerAttributesArray", limits.maxArrayCellBytes, issues);
  const bodies = stringArray === null ? [] : splitLengthPrefixed(stringArray, "TextLayerStringArray", remaining, issues);
  const formats = attributesArray === null ? [] : splitLengthPrefixed(attributesArray, "TextLayerAttributesArray", remaining, issues);
  // 첫 칸 둘이 NULL이어도 첫 묶음 자리를 지켜 배열의 묶음이 둘째 자리부터 오게 한다.
  if (!firstPresent && (bodies.length > 0 || formats.length > 0)) pushGroup({ text: "", truncated: false }, null);
  // 한쪽 배열이 비었으면 알리지 않는다: 작품 정보 레이어는 작가명을 본문 배열에만 둔다고 S1이 적었고 서식 배열은 적지 않았다.
  if (bodies.length > 0 && formats.length > 0 && bodies.length !== formats.length) {
    issues.push({
      code: "clip-text-group-count-mismatch",
      message: `둘째부터의 묶음 수가 본문 ${bodies.length}개, 서식 ${formats.length}개로 다르다. 앞에서부터 짝지었다`,
    });
  }
  for (let index = 0; index < Math.max(bodies.length, formats.length); index += 1) {
    const body = bodies[index];
    pushGroup(body === undefined ? { text: "", truncated: false } : clipCharacters(decodeUtf8(body), limits.maxGroupCharacters), formats[index] ?? null);
  }
  return { content: { groups }, issues };
}

// ---------------------------------------------------------------------------
// 가져오기 경로
// ---------------------------------------------------------------------------

/** 문서 하나에서 읽는 글자 묶음 전체의 상한. 넘으면 그 레이어 뒤의 텍스트는 읽지 않는다(레이어 하나의 상한은 `CLIP_TEXT_LIMITS`). */
export interface ClipTextDocumentLimits {
  /** 본문과 글꼴 이름(레코드 57의 두 이름)의 글자 수(UTF-16 코드 단위) 합. */
  readonly maxCharacters: number;
  readonly maxRecords: number;
  /** 묶음 수. 빈 묶음도 하나씩 센다(빈 묶음만으로 메모리를 크게 부풀리지 못하게). */
  readonly maxGroups: number;
}

export const CLIP_TEXT_DOCUMENT_LIMITS: ClipTextDocumentLimits = Object.freeze({ maxCharacters: 4_194_304, maxRecords: 262_144, maxGroups: 262_144 });

/** 한도 때문에 생긴 진단. 파일이 틀렸다는 뜻이 아니므로 `unsupported`의 resource로 보낸다. 나머지 진단은 `warnings`의 semantic이다. */
const RESOURCE_CODES: ReadonlySet<string> = new Set([
  "clip-text-truncated",
  "clip-text-groups-exceeded",
  "clip-text-records-exceeded",
  "clip-text-cell-oversized",
]);

/** 글자 묶음을 읽을 레이어: 결과 배열의 위치, `Layer.MainId`, 진단에 붙일 경로. */
export interface ClipTextTarget {
  readonly index: number;
  readonly id: number;
  readonly path: string;
}

/**
 * 대상 레이어의 텍스트 칸을 읽어 글자 묶음으로 푼다. 칸은 레이어 16개씩 묶어 한 번에 16행 이하로 읽고(레이어 행을 알고 `Layer`에
 * `_PW_ID`가 있으면 그 행의 행 ID로, 아니면 `MainId`로), 묶음의 행을 다 푼 뒤 다음 묶음을 묻기 전에 버린다. 문서 전체의 글자 수, 서식
 * 레코드 수, 묶음 수가 `CLIP_TEXT_DOCUMENT_LIMITS`를 넘으면 그 레이어까지만 읽고 한 번 알린다. 결과는 대상의 `index`로 찾는다. 읽지
 * 않았거나 읽지 못한 레이어는 결과에 없다(`ClipLayer.text`가 null).
 */
export async function readClipLayerTexts(
  ctx: ClipReaderContext,
  unsupported: ClipIssueList,
  targets: readonly ClipTextTarget[],
  limits: ClipTextLimits = CLIP_TEXT_LIMITS,
  documentLimits: ClipTextDocumentLimits = CLIP_TEXT_DOCUMENT_LIMITS,
): Promise<Map<number, ClipTextContent>> {
  const byId = new Map<number, ClipTextTarget>();
  for (const target of targets) if (!byId.has(target.id)) byId.set(target.id, target);
  const contents = new Map<number, ClipTextContent>();
  let characters = 0;
  let records = 0;
  let groups = 0;
  const cellLimits = {
    TextLayerString: limits.maxStringCellBytes,
    TextLayerAttributes: limits.maxAttributesCellBytes,
    TextLayerStringArray: limits.maxArrayCellBytes,
    TextLayerAttributesArray: limits.maxArrayCellBytes,
  };
  const accept = (id: number, cells: Readonly<Record<ClipTextColumn, ClipSqliteValue>>): boolean => {
    const target = byId.get(id);
    if (target === undefined) return true;
    const parsed = parseClipTextLayer(
      { string: cells.TextLayerString, attributes: cells.TextLayerAttributes, stringArray: cells.TextLayerStringArray, attributesArray: cells.TextLayerAttributesArray },
      limits,
    );
    for (const issue of parsed.issues) {
      if (RESOURCE_CODES.has(issue.code)) unsupported.add("resource", issue.code, issue.message, target.path);
      else ctx.warnings.add("semantic", issue.code, issue.message, target.path);
    }
    contents.set(target.index, parsed.content);
    groups += parsed.content.groups.length;
    for (const group of parsed.content.groups) {
      // 글꼴 이름(레코드 57)도 결과에 남는 글자라서 글자 수에 센다.
      characters += group.text.length + (group.fontName?.length ?? 0) + (group.fontPostScriptName?.length ?? 0);
      records += group.records.length;
    }
    if (characters > documentLimits.maxCharacters || records > documentLimits.maxRecords || groups > documentLimits.maxGroups) {
      unsupported.add(
        "resource",
        "clip-text-document-limit",
        `문서의 글자 묶음이 한도(글자 ${documentLimits.maxCharacters}자, 서식 레코드 ${documentLimits.maxRecords}개, 묶음 ${documentLimits.maxGroups}개 가운데 하나)를 넘어 이 레이어까지만 읽었다(뒤의 레이어는 text가 null)`,
        target.path,
      );
      return false;
    }
    return true;
  };
  try {
    await readClipTextCells(ctx, [...byId.keys()], cellLimits, accept);
  } catch (error) {
    // 텍스트는 보조 정보다. 판독기가 실패해도 가져오기를 멈추지 않고 그때까지 읽은 묶음만 쓴다(중단 신호는 그대로 던진다).
    if (error instanceof ClipDocumentError && error.code === "reader-failed") {
      ctx.warnings.add("semantic", "clip-text-unreadable", `텍스트 칸을 끝까지 읽지 못해 남은 레이어의 글자 묶음은 읽지 않았다(text는 null): ${clipDiagnosticText(error.message, 200)}`);
      return contents;
    }
    throw error;
  }
  return contents;
}
