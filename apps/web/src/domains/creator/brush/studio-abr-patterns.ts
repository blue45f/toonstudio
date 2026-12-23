/**
 * 포토샵 브러시 파일이 들고 온 무늬(`patt` 구획)를 읽어 질감 타일로 옮긴다.
 *
 * 무늬는 하나씩 따로 읽는다. 파일을 읽는 라이브러리는 모르는 형식(CMYK·Lab·16비트·줄 압축한 인덱스 색)의 무늬가 하나라도
 * 있으면 파일 전체를 포기한다. 못 읽은 무늬는 건너뛰므로 그 무늬를 쓰는 브러시만 절차적 노이즈로 남는다.
 */

import { isStudioBrushGrainPatternSize, studioBrushGrainPatternTiler, type StudioBrushGrainPatternTile } from "./studio-brush-grain-pattern-tile";
import { normalizedAbrId } from "./studio-brush-pack-abr-helpers";

import type { Abr, PatternInfo } from "ag-psd";

type ReadAbr = (bytes: Uint8Array, options: { logMissingFeatures: boolean }) => Abr;

/** 버전 둘(u16)이 앞에 온다. */
const HEAD_BYTES = 4;
/** `8BIM` · 이름 · 길이(u32). */
const SECTION_HEAD_BYTES = 12;
const MAX_SECTIONS = 4_096;
const MAX_PATTERN_RECORDS = 512;
const MAX_TOTAL_PATTERN_PIXELS = 32 * 1_024 * 1_024;
const MAX_PATTERN_CHANNELS = 64;
const MAX_PATTERN_NAME_CHARS = 4_096;

interface Section {
  readonly name: string;
  /** 구획 전체(머리와 4바이트 맞춤 포함)와 본문의 자리. */
  readonly start: number;
  readonly from: number;
  readonly to: number;
  readonly end: number;
}

const paddedTo4 = (length: number) => Math.ceil(length / 4) * 4;

/** 머리 뒤에 이어지는 구획. 모양이 어긋나면 null이다. */
function sectionsOf(bytes: Uint8Array): Section[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  const sections: Section[] = [];
  for (let start = HEAD_BYTES; start < bytes.length;) {
    if (sections.length >= MAX_SECTIONS) return null;
    const from = start + SECTION_HEAD_BYTES;
    if (from > bytes.length || text(start) !== "8BIM") return null;
    const length = view.getUint32(start + 8), to = from + length;
    if (to > bytes.length) return null;
    const end = Math.min(bytes.length, from + paddedTo4(length));
    sections.push({ name: text(start + 4), start, from, to, end });
    start = end;
  }
  return sections;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/** 선언 길이가 0인 레코드도 하나로 센다. 파일을 미리 모두 복제하지 않는다. */
function* patternRecordsOf(bytes: Uint8Array, { from, to }: Section): Generator<{ at: number; end: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = from; at + 4 <= to;) {
    const end = Math.min(to, at + 4 + paddedTo4(view.getUint32(at)));
    yield { at, end };
    at = end;
  }
}

/** 라이브러리는 VMAL 크기를 읽자마자 RGBA/RLE 배열을 만든다. 실제 레코드 안에서 먼저 크기와 채널을 검증한다. */
function patternPixels(bytes: Uint8Array, at: number, end: number, remaining: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = at + 4;
  const take = (size: number) => {
    if (!Number.isSafeInteger(size) || size < 0 || size > end - cursor) throw new RangeError("무늬 레코드 범위");
    const start = cursor; cursor += size; return start;
  };
  const u32 = () => view.getUint32(take(4));
  const bounds = () => ({ top: u32(), left: u32(), bottom: u32(), right: u32() });
  try {
    if (u32() !== 1) return 0;
    const mode = u32();
    if (mode !== 1 && mode !== 2 && mode !== 3) return 0;
    take(4); // x, y
    const nameChars = u32();
    if (nameChars > MAX_PATTERN_NAME_CHARS) return 0;
    take(nameChars * 2);
    take(view.getUint8(take(1)));
    if (mode === 2) take(768 + 4); // 인덱스 팔레트
    if (u32() !== 3) return 0;
    u32(); // VMAL 선언 길이. 각 채널은 실제 레코드 끝으로 검증한다.
    const outer = bounds();
    const width = outer.right - outer.left, height = outer.bottom - outer.top, pixels = width * height;
    if (!isStudioBrushGrainPatternSize(width, height) || pixels > remaining) return 0;
    const count = u32();
    if (count > MAX_PATTERN_CHANNELS) return 0;
    let channelBudget = pixels * 4;
    for (let channel = 0; channel < count + 2; channel += 1) {
      if (!u32()) continue;
      const length = u32();
      if (length < 23 || length > end - cursor || u32() !== 8) return 0;
      const rect = bounds(), depth = view.getUint16(take(2)), compression = view.getUint8(take(1));
      if (rect.left < outer.left || rect.top < outer.top || rect.right > outer.right || rect.bottom > outer.bottom
        || rect.right <= rect.left || rect.bottom <= rect.top || depth !== 8) return 0;
      const channelPixels = (rect.right - rect.left) * (rect.bottom - rect.top), payload = length - 23;
      channelBudget -= channelPixels;
      if (channelBudget < 0) return 0;
      if (compression === 0 ? payload < channelPixels : compression !== 1 || mode === 2 || payload < (rect.bottom - rect.top) * 2) return 0;
      take(payload);
    }
    return pixels;
  } catch { return 0; }
}

export function readStudioAbr(bytes: Uint8Array, readAbr: ReadAbr): Abr {
  const read = (file: Uint8Array) => readAbr(file, { logMissingFeatures: false });
  const sections = sectionsOf(bytes);
  if (!sections) throw new Error("ABR 구획의 형식 또는 개수 한도를 확인하지 못했어요.");
  const patterns: PatternInfo[] = [];
  let records = 0, remaining = MAX_TOTAL_PATTERN_PIXELS;
  patternSections: for (const section of sections) {
    if (section.name !== "patt") continue;
    for (const { at, end } of patternRecordsOf(bytes, section)) {
      if (++records > MAX_PATTERN_RECORDS || remaining <= 0) break patternSections;
      const pixels = patternPixels(bytes, at, end, remaining);
      if (!pixels) continue;
      const length = new Uint8Array(4);
      new DataView(length.buffer).setUint32(0, end - at);
      remaining -= pixels; // 실패한 디코더도 이미 배열을 만들었을 수 있다.
      try {
        const file = join([bytes.subarray(0, HEAD_BYTES), bytes.subarray(section.start, section.start + 8), length, bytes.subarray(at, end)]);
        const parsed = read(file).patterns;
        patterns.push(...parsed);
      } catch {
        // 이 무늬를 쓰는 브러시는 «텍스처 무늬 그림»을 바꿔 그렸다고 표시된다.
      }
    }
  }
  const rest = sections.filter(({ name }) => name !== "patt").map(({ start, end }) => bytes.subarray(start, end));
  return { ...read(join([bytes.subarray(0, HEAD_BYTES), ...rest])), patterns };
}

function luminanceOf({ data, bounds: { w, h } }: PatternInfo): Uint8Array {
  return Uint8Array.from({ length: w * h }, (_, index) => (
    Math.round(data[index * 4]! * 0.2126 + data[index * 4 + 1]! * 0.7152 + data[index * 4 + 2]! * 0.0722)
  ));
}

/** 무늬의 id와 크기(1이 100%)로 타일을 찾는다. 파일에 없거나 읽지 못한 무늬는 null이다. */
export function studioAbrPatternTiles(patterns: readonly PatternInfo[]): (id: string, scale: number) => StudioBrushGrainPatternTile | null {
  const found = new Map(patterns.filter(({ data, bounds }) => isStudioBrushGrainPatternSize(bounds.w, bounds.h)
    && data.length === bounds.w * bounds.h * 4).map((pattern) => [normalizedAbrId(pattern.id), pattern]));
  const tilers = new Map<string, ReturnType<typeof studioBrushGrainPatternTiler>>();
  return (id, scale) => {
    const name = normalizedAbrId(id), pattern = found.get(name);
    if (!pattern) return null;
    const tiler = tilers.get(name)
      ?? studioBrushGrainPatternTiler({ width: pattern.bounds.w, height: pattern.bounds.h, luminance: luminanceOf(pattern) });
    tilers.set(name, tiler);
    return tiler(Math.max(0.01, Number.isFinite(scale) ? scale : 1));
  };
}
