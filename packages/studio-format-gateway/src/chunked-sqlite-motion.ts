/**
 * @file chunked-sqlite-motion.ts
 * @description `.clip` 타임라인 항목의 동작 문서("cmt " 서명)를 풀고, 정한 시각에 항목이 보이는지와 값(보일 셀의 이름, 위치·배율·회전·불투명도)을
 *              계산한다(31차 개정, 설계 문서 3.14절). 어느 항목이 어느 레이어의 것인지와 현재 프레임은 `chunked-sqlite-timeline.ts`가 읽는다.
 *
 * 근거: 문서의 배치는 제3자 명세(S1 08)가 적은 것이고 CELSYS 공식 샘플(R0)의 문서 240개를 모두 이 배치로 풀었다(머리의 CRC-32도 모두 맞았다. 앞의
 * zlib 스트림에 Adler-32가 있어 판독기는 CRC-32를 따로 견주지 않는다). 시각과 값의 규칙은 CLIP STUDIO PAINT 5.1.5(macOS)의 재생 코드를 정적
 * 분석해(R1) 알아냈고, 샘플의 현재 프레임을 이 규칙으로 정하면 CSP가 저장한 미리보기와 맞았다. 디컴파일한 코드는 옮기지 않았다.
 *
 * - 외부 블록의 데이터: `u32 LE` zlib 길이, zlib 스트림.
 * - 푼 문서: `"cmt "`, 판(`"0100"` 단정도 | `"0110"` 배정도), `"binc"`, `u32` CRC-32, `u32` 문자열 수, 문자열(`u8` 길이 + UTF-8) 열, 뿌리 노드. 수는 모두
 *   리틀 엔디언이다.
 * - 노드: (`"0110"`만 `u32` 셋: 머리 크기와 속성·자식 자리), `u32` 이름, `u32` 형(둘 다 문자열 번호), 값, `u32` 속성 수와 (`u32` 이름, `u32` 값) 쌍,
 *   `u32` 자식 수와 자식 노드. 형이 `이름[]`이면 값은 `u32` 개수와 원소들이다.
 * - 시각의 단위는 1/60초다. 항목은 구간(`TimeClip`)의 시작 이상 끝 미만에서만 보이고, 구간은 동작의 시각(`MotionClip`)으로 비례해 옮긴다.
 */

import { inflateZlib, ZlibInflateError } from "./zlib-inflate";

export type ClipMotionErrorCode = "format" | "unsupported" | "limit";

export class ClipMotionError extends Error {
  constructor(
    message: string,
    readonly code: ClipMotionErrorCode,
  ) {
    super(message);
    this.name = "ClipMotionError";
  }
}

export interface ClipMotionLimits {
  /** 푼 문서 하나의 최대 바이트(R0 최대 6,971). */
  readonly maxDocumentBytes: number;
  /** 문자열 표의 최대 개수(R0 최대 184). */
  readonly maxStrings: number;
  /** 노드의 최대 개수(R0 최대 53). */
  readonly maxNodes: number;
  /** 노드의 최대 깊이(R0 최대 6). */
  readonly maxDepth: number;
}

export const CLIP_MOTION_LIMITS: ClipMotionLimits = Object.freeze({
  maxDocumentBytes: 4_194_304,
  maxStrings: 65_536,
  maxNodes: 65_536,
  maxDepth: 32,
});

/** 동작 문서의 노드. 수 형의 값은 `numbers`에(두 값·세 값짜리는 이어 붙인다), 글자 형의 값은 `strings`에 들고 값이 없는 형(`null`)은 둘 다 빈다. */
export interface ClipMotionNode {
  readonly name: string;
  readonly type: string;
  readonly numbers: readonly number[];
  readonly strings: readonly string[];
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly ClipMotionNode[];
}

const HEADER_BYTES = 16;
const UTF8 = new TextDecoder("utf-8");

/** 수 형의 원소: 수의 개수와 수 하나의 바이트 수, 읽는 함수. 문서의 형 이름 표에 있는 것만 둔다(`Quat`·`Matrix44`는 R0에 없어 배치를 모른다). */
interface NumberType {
  readonly count: number;
  readonly bytes: number;
  readonly read: (view: DataView, at: number) => number;
}

const SINGLE = { bytes: 4, read: (view: DataView, at: number) => view.getFloat32(at, true) };
const DOUBLE = { bytes: 8, read: (view: DataView, at: number) => view.getFloat64(at, true) };
const NUMBER_TYPES: ReadonlyMap<string, NumberType> = new Map([
  ["Byte", { count: 1, bytes: 1, read: (view: DataView, at: number) => view.getUint8(at) }],
  ["SByte", { count: 1, bytes: 1, read: (view: DataView, at: number) => view.getInt8(at) }],
  ["UInt16", { count: 1, bytes: 2, read: (view: DataView, at: number) => view.getUint16(at, true) }],
  ["Int16", { count: 1, bytes: 2, read: (view: DataView, at: number) => view.getInt16(at, true) }],
  ["UInt32", { count: 1, bytes: 4, read: (view: DataView, at: number) => view.getUint32(at, true) }],
  ["Int32", { count: 1, bytes: 4, read: (view: DataView, at: number) => view.getInt32(at, true) }],
  ["Single", { count: 1, ...SINGLE }],
  ["Double", { count: 1, ...DOUBLE }],
  ["Float2", { count: 2, ...SINGLE }],
  ["Float3", { count: 3, ...SINGLE }],
  ["Double2", { count: 2, ...DOUBLE }],
  ["Double3", { count: 3, ...DOUBLE }],
]);

const EMPTY_NUMBERS: readonly number[] = Object.freeze([]);
const EMPTY_STRINGS: readonly string[] = Object.freeze([]);

/** 외부 블록의 데이터(길이 칸과 zlib 스트림)에서 동작 문서를 푼다. */
export function inflateClipMotionDocument(data: Uint8Array, limits: ClipMotionLimits = CLIP_MOTION_LIMITS): Uint8Array {
  if (data.byteLength < 4) throw new ClipMotionError("동작 문서의 길이 칸이 없다", "format");
  const length = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true);
  if (length > data.byteLength - 4) throw new ClipMotionError(`동작 문서의 압축 길이 ${length}가 데이터 ${data.byteLength - 4}바이트를 넘는다`, "format");
  try {
    return inflateZlib(data.subarray(4, 4 + length), { maxOutputBytes: limits.maxDocumentBytes }).output;
  } catch (error) {
    if (!(error instanceof ZlibInflateError)) throw error;
    throw new ClipMotionError(`동작 문서의 압축을 풀지 못했다(${error.code})`, error.code === "limit" ? "limit" : "format");
  }
}

/** 푼 동작 문서를 노드 나무로 읽는다. 배치에 맞지 않거나 모르는 형이 있으면 `ClipMotionError`를 던진다. */
export function parseClipMotionDocument(bytes: Uint8Array, limits: ClipMotionLimits = CLIP_MOTION_LIMITS): ClipMotionNode {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  const take = (size: number): number => {
    const at = offset;
    if (size > bytes.byteLength - at) throw new ClipMotionError(`동작 문서가 ${at}바이트에서 끊겼다`, "format");
    offset = at + size;
    return at;
  };
  const u32 = (): number => view.getUint32(take(4), true);
  const signature = (): string => {
    const at = take(4);
    return UTF8.decode(bytes.subarray(at, at + 4));
  };

  if (bytes.byteLength < HEADER_BYTES || signature() !== "cmt ") throw new ClipMotionError("동작 문서의 서명이 아니다", "format");
  const version = signature();
  if ((version !== "0100" && version !== "0110") || signature() !== "binc") {
    throw new ClipMotionError("동작 문서의 판이나 부호화 방식을 모른다", "unsupported");
  }
  const positioned = version === "0110";
  take(4);

  const stringCount = u32();
  if (stringCount > limits.maxStrings) throw new ClipMotionError(`동작 문서의 문자열 ${stringCount}개가 한도 ${limits.maxStrings}개를 넘는다`, "limit");
  const table: string[] = [];
  for (let index = 0; index < stringCount; index += 1) {
    const length = view.getUint8(take(1));
    const at = take(length);
    table.push(UTF8.decode(bytes.subarray(at, at + length)));
  }
  const text = (): string => {
    const index = u32();
    const value = table[index];
    if (value === undefined) throw new ClipMotionError(`동작 문서에 없는 문자열 ${index}를 가리킨다`, "format");
    return value;
  };

  const readValue = (type: string): Pick<ClipMotionNode, "numbers" | "strings"> => {
    if (type === "null") return { numbers: EMPTY_NUMBERS, strings: EMPTY_STRINGS };
    const list = type.endsWith("[]");
    const element = list ? type.slice(0, -2) : type;
    if (element === "String") {
      const count = list ? u32() : 1;
      if (count * 4 > bytes.byteLength - offset) throw new ClipMotionError(`동작 문서의 배열 ${count}개가 남은 데이터를 넘는다`, "format");
      return { numbers: EMPTY_NUMBERS, strings: Array.from({ length: count }, text) };
    }
    const layout = NUMBER_TYPES.get(element);
    if (layout === undefined) throw new ClipMotionError("동작 문서의 값에 배치를 모르는 형이 있다", "unsupported");
    const count = (list ? u32() : 1) * layout.count;
    const at = take(count * layout.bytes);
    return { numbers: Array.from({ length: count }, (_, index) => layout.read(view, at + index * layout.bytes)), strings: EMPTY_STRINGS };
  };

  let nodes = 0;
  const readNode = (depth: number): ClipMotionNode => {
    nodes += 1;
    if (nodes > limits.maxNodes) throw new ClipMotionError(`동작 문서의 노드가 한도 ${limits.maxNodes}개를 넘는다`, "limit");
    if (depth > limits.maxDepth) throw new ClipMotionError(`동작 문서의 깊이가 한도 ${limits.maxDepth}단계를 넘는다`, "limit");
    if (positioned) take(12);
    const name = text();
    const type = text();
    const value = readValue(type);
    const attributes = new Map<string, string>();
    for (let left = u32(); left > 0; left -= 1) attributes.set(text(), text());
    const children: ClipMotionNode[] = [];
    for (let left = u32(); left > 0; left -= 1) children.push(readNode(depth + 1));
    return { name, type, ...value, attributes, children };
  };
  return readNode(1);
}

// ---------------------------------------------------------------------------
// 구간과 곡선
// ---------------------------------------------------------------------------

export interface ClipMotionSpan {
  readonly start: number;
  readonly end: number;
}

/** 값 하나: 수(하나 또는 둘)와 글자표. 셀을 고르는 값(`ImageCelName`)은 글자표가 셀의 이름이다. */
export interface ClipMotionValue {
  readonly numbers: readonly number[];
  readonly tag: string | null;
}

/** 키프레임 곡선(`FCurve`). 두 값짜리 값은 축마다 곡선이 하나씩이다. 목록들의 차례는 키의 차례와 같다. */
export interface ClipMotionCurve {
  /** 값의 이름(`Type` 속성: `ImageCelName`, `ImagePosition` 등). */
  readonly name: string;
  /** `Axis` 속성: X면 0, Y면 1, 없으면 null. */
  readonly axis: 0 | 1 | null;
  readonly frames: readonly number[];
  readonly values: readonly number[];
  readonly leftSlopes: readonly number[];
  readonly rightSlopes: readonly number[];
  readonly interpolations: readonly string[];
  readonly tags: readonly string[];
}

/** 항목이 보이는 구간 하나(`ActionNodeClip`). */
export interface ClipMotionClip {
  /** 타임라인 위의 구간(1/60초). 시작 이상 끝 미만에서 항목이 보인다. */
  readonly time: ClipMotionSpan;
  /** 키의 시각으로 잰 구간. */
  readonly motion: ClipMotionSpan;
  /** 구간이 정한 값(`Param`). 곡선이 없는 값은 이 값이 그대로 쓰인다. */
  readonly values: ReadonlyMap<string, ClipMotionValue>;
  readonly curves: readonly ClipMotionCurve[];
}

const child = (node: ClipMotionNode, name: string): ClipMotionNode | undefined => node.children.find((entry) => entry.name === name);

function readSpan(node: ClipMotionNode, name: string): ClipMotionSpan {
  const span = child(node, name);
  const start = span === undefined ? undefined : child(span, "Start")?.numbers[0];
  const end = span === undefined ? undefined : child(span, "End")?.numbers[0];
  if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end)) {
    throw new ClipMotionError(`동작 문서의 ${name}에 올바른 시작과 끝이 없다`, "format");
  }
  return { start, end };
}

function readCurve(node: ClipMotionNode): ClipMotionCurve | null {
  const name = node.attributes.get("Type");
  if (name === undefined) return null;
  const axis = node.attributes.get("Axis");
  const numbers = (key: string): readonly number[] => child(node, key)?.numbers ?? EMPTY_NUMBERS;
  const strings = (key: string): readonly string[] => child(node, key)?.strings ?? EMPTY_STRINGS;
  return {
    name,
    axis: axis === "X" ? 0 : axis === "Y" ? 1 : null,
    frames: numbers("Frame"),
    values: numbers("Value"),
    leftSlopes: numbers("LeftSlope"),
    rightSlopes: numbers("RightSlope"),
    interpolations: strings("Interp"),
    tags: strings("Tag"),
  };
}

function readClip(node: ClipMotionNode): ClipMotionClip {
  const info = child(node, "AnimInfo");
  const values = new Map<string, ClipMotionValue>();
  const curves: ClipMotionCurve[] = [];
  for (const entry of info?.children ?? []) {
    if (entry.name === "Param") {
      const name = entry.attributes.get("Name");
      if (name !== undefined) values.set(name, { numbers: entry.numbers, tag: entry.attributes.get("Tag") ?? null });
    } else if (entry.name === "FCurve") {
      const curve = readCurve(entry);
      if (curve !== null) curves.push(curve);
    }
  }
  return { time: readSpan(node, "TimeClip"), motion: readSpan(node, "MotionClip"), values, curves };
}

/** 문서의 구간들(뿌리 아래 `General`의 `ActionNodeClip`). 시작 순서로 돌려준다. */
export function readClipMotionClips(root: ClipMotionNode): ClipMotionClip[] {
  const nodes = child(root, "General")?.children.filter((entry) => entry.name === "ActionNodeClip") ?? [];
  return nodes.map(readClip).sort((left, right) => left.time.start - right.time.start);
}

/** 경계를 프레임에 맞출 때 허용하는 어긋남(프레임). R1의 값이다. */
const FRAME_SNAP = 1e-4;
/** 이보다 짧은 구간은 버린다(1/60초). R1의 값이다. */
const EMPTY_SPAN = 1e-8;

/**
 * 단정도 문서의 구간을 CSP가 고치는 대로 고친다(R1): 길이가 없는 구간은 버리고, 경계가 프레임과 거의 같으면 프레임에 맞춘다. 단정도로 저장한
 * 경계가 프레임보다 조금 작거나 커서 첫 프레임이나 마지막 프레임이 갈리는 것을 막는다. 배정도 문서에는 쓰지 않는다.
 */
export function snapClipMotionClips(clips: readonly ClipMotionClip[], frameRate: number): ClipMotionClip[] {
  const snap = (time: number): number => {
    const frame = (time * frameRate) / 60;
    const whole = Math.round(frame);
    return Math.abs(frame - whole) < FRAME_SNAP ? (whole * 60) / frameRate : time;
  };
  return clips.flatMap((clip) =>
    Math.abs(clip.time.end - clip.time.start) <= EMPTY_SPAN ? [] : [{ ...clip, time: { start: snap(clip.time.start), end: snap(clip.time.end) } }],
  );
}

/** 곡선의 한 시각의 값. 첫 키 앞은 첫 키, 마지막 키 뒤는 마지막 키의 값이고 글자표는 시각을 넘지 않은 마지막 키의 것이다. 키가 없으면 null이다. */
export function sampleClipMotionCurve(curve: ClipMotionCurve, time: number): { readonly value: number; readonly tag: string | null } | null {
  const { frames, values } = curve;
  const count = Math.min(frames.length, values.length);
  if (count === 0) return null;
  let at = 0;
  for (let step = count - 1; at < step; ) {
    const middle = (at + step + 1) >> 1;
    if (frames[middle]! <= time) at = middle;
    else step = middle - 1;
  }
  const value = values[at]!;
  const tag = curve.tags[at] ?? null;
  const interpolation = curve.interpolations[at];
  const start = frames[at]!;
  if (at + 1 >= count || time <= start || interpolation === "Constant") return { value, tag };
  const length = frames[at + 1]! - start;
  const ratio = (time - start) / length;
  const change = values[at + 1]! - value;
  if (interpolation === "Linear") return { value: value + change * ratio, tag };
  // 그 밖(`Default`·`Hermite`, 이름이 없는 옛 곡선)은 3차 에르미트 보간이다.
  const left = ratio - 1;
  const tangents = (curve.rightSlopes[at] ?? 0) * left + (curve.leftSlopes[at + 1] ?? 0) * ratio;
  return { value: value + change * ratio * ratio * (3 - 2 * ratio) + tangents * left * ratio * length, tag };
}

export interface ClipMotionSample {
  /** 시각이 어느 구간 안에 드는지. CSP는 이 값이 거짓이면 항목(폴더면 그 안까지)을 그리지 않는다. */
  readonly active: boolean;
  readonly values: ReadonlyMap<string, ClipMotionValue>;
}

/** 키의 시각은 단정도로 저장돼 있어 CSP는 한 값짜리 곡선을 이만큼 뒤에서 읽는다(R1, 1/60초). */
const KEY_TOLERANCE = 1e-3;

/** 구간 밖의 시각이 값을 빌리는 구간(R1): 앞서 끝난 구간 가운데 가장 가까운 것, 없으면 첫 구간. */
function nearestClip(clips: readonly ClipMotionClip[], time: number): ClipMotionClip | undefined {
  let nearest = clips[0];
  for (const clip of clips) {
    if (clip.time.end <= time) nearest = clip;
  }
  return nearest;
}

function motionTime({ time: span, motion }: ClipMotionClip, time: number): number {
  if (time <= span.start || span.end <= span.start) return motion.start;
  if (time >= span.end) return motion.end;
  return motion.start + ((time - span.start) / (span.end - span.start)) * (motion.end - motion.start);
}

/**
 * 한 시각에 항목이 보이는지와 값을 CSP의 재생 규칙대로 구한다(R1). `clips`는 시작 순서다. 값마다 구간의 값, 구간에 없으면 저장된 값(`stored`)에서
 * 시작해 곡선이 있으면 곡선의 값으로 바꾼다. 구간이 하나도 없으면 저장된 값 그대로이고 보이지 않는다.
 *
 * CSP는 저장된 값의 목록에 있는 이름만 계산한다. 저장된 값을 읽지 못한 항목도 다룰 수 있게 구간에만 있는 이름도 계산한다(R0에서는 두 목록의
 * 이름이 같다).
 */
export function sampleClipMotion(clips: readonly ClipMotionClip[], time: number, stored: ReadonlyMap<string, ClipMotionValue>): ClipMotionSample {
  const inside = clips.find((clip) => clip.time.start <= time && time < clip.time.end);
  const clip = inside ?? nearestClip(clips, time);
  const values = new Map(stored);
  if (clip === undefined) return { active: false, values };
  for (const [name, value] of clip.values) values.set(name, value);
  const at = motionTime(clip, time);
  for (const curve of clip.curves) {
    const base = values.get(curve.name);
    const paired = curve.axis !== null || (base !== undefined && base.numbers.length > 1);
    const sample = sampleClipMotionCurve(curve, paired ? at : at + KEY_TOLERANCE);
    if (sample === null) continue;
    const numbers = [...(base?.numbers ?? (paired ? [0, 0] : [0]))];
    numbers[curve.axis ?? 0] = sample.value;
    values.set(curve.name, { numbers, tag: sample.tag ?? base?.tag ?? null });
  }
  return { active: inside !== undefined, values };
}

// ---------------------------------------------------------------------------
// 저장된 값(`TrackValueMap`)
// ---------------------------------------------------------------------------

const UTF16 = new TextDecoder("utf-16be");

/**
 * 항목에 저장된 값(`TrackValueMap` BLOB)을 읽는다: `u32` 첫 항목의 자리, `u32` 개수, 항목마다 `u32` 크기(자신 포함), 이름과 글자표(`u32` 글자 수 +
 * UTF-16BE), `u32` 형(0 실수, 2 정수, 3 실수 둘), 값. 수는 빅 엔디언이다. 저장할 때의 프레임의 값이라 현재 프레임의 값과 다를 수 있다(R0의 파일
 * 둘). 모르는 형의 항목은 건너뛰고, 배치에 맞지 않으면 `ClipMotionError`를 던진다.
 */
export function parseClipMotionValues(bytes: Uint8Array): Map<string, ClipMotionValue> {
  const values = new Map<string, ClipMotionValue>();
  if (bytes.byteLength === 0) return values;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const broken = (): ClipMotionError => new ClipMotionError("저장된 값의 배치가 맞지 않는다", "format");
  if (bytes.byteLength < 8) throw broken();
  let item = view.getUint32(0, false);
  for (let left = view.getUint32(4, false); left > 0; left -= 1) {
    if (item < 8 || item + 4 > bytes.byteLength) throw broken();
    const end = item + view.getUint32(item, false);
    if (end > bytes.byteLength || end < item + 16) throw broken();
    let at = item + 4;
    const text = (): string => {
      if (at + 4 > end) throw broken();
      const length = view.getUint32(at, false) * 2;
      const start = at + 4;
      if (start + length > end) throw broken();
      at = start + length;
      return UTF16.decode(bytes.subarray(start, at));
    };
    const name = text();
    const tag = text();
    if (at + 4 > end) throw broken();
    const type = view.getUint32(at, false);
    at += 4;
    const size = type === 0 ? 8 : type === 2 ? 4 : type === 3 ? 16 : null;
    if (size !== null) {
      if (at + size > end) throw broken();
      const numbers = type === 2 ? [view.getInt32(at, false)] : type === 0 ? [view.getFloat64(at, false)] : [view.getFloat64(at, false), view.getFloat64(at + 8, false)];
      values.set(name, { numbers, tag: tag.length === 0 ? null : tag });
    }
    item = end;
  }
  return values;
}
