/**
 * 포토샵 브러시 파일이 들고 온 무늬(`patt` 구획)를 읽어 질감 타일로 옮긴다.
 *
 * 무늬는 하나씩 따로 읽는다. 파일을 읽는 라이브러리는 모르는 형식(CMYK·Lab·16비트·줄 압축한 인덱스 색)의 무늬가 하나라도
 * 있으면 파일 전체를 포기한다. 못 읽은 무늬는 건너뛰므로 그 무늬를 쓰는 브러시만 절차적 노이즈로 남는다.
 */

import { studioBrushGrainPatternTiler, type StudioBrushGrainPatternTile } from "./studio-brush-grain-pattern-tile";
import { normalizedAbrId } from "./studio-brush-pack-abr-helpers";

import type { Abr, PatternInfo } from "ag-psd";

type ReadAbr = (bytes: Uint8Array, options: { logMissingFeatures: boolean }) => Abr;

/** 버전 둘(u16)이 앞에 온다. */
const HEAD_BYTES = 4;
/** `8BIM` · 이름 · 길이(u32). */
const SECTION_HEAD_BYTES = 12;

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

/** `patt` 본문을 무늬 하나씩으로 나눠, 저마다 무늬 하나뿐인 파일로 만든다. */
function patternFilesOf(bytes: Uint8Array, { start, from, to }: Section): Uint8Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files: Uint8Array[] = [];
  for (let at = from; at + 4 <= to;) {
    const end = Math.min(to, at + 4 + paddedTo4(view.getUint32(at)));
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, end - at);
    files.push(join([bytes.subarray(0, HEAD_BYTES), bytes.subarray(start, start + 8), length, bytes.subarray(at, end)]));
    at = end;
  }
  return files;
}

export function readStudioAbr(bytes: Uint8Array, readAbr: ReadAbr): Abr {
  const read = (file: Uint8Array) => readAbr(file, { logMissingFeatures: false });
  const sections = sectionsOf(bytes);
  if (!sections) return read(bytes);
  const patterns = sections.filter(({ name }) => name === "patt").flatMap((section) => patternFilesOf(bytes, section)).flatMap((file) => {
    try {
      return read(file).patterns;
    } catch {
      // 이 무늬를 쓰는 브러시는 «텍스처 무늬 그림»을 바꿔 그렸다고 표시된다.
      return [];
    }
  });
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
  const found = new Map(patterns.filter(({ bounds }) => bounds.w > 0 && bounds.h > 0).map((pattern) => [normalizedAbrId(pattern.id), pattern]));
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
