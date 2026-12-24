import { calculateStudioCrc32, finalizeStudioCrc32, STUDIO_CRC32_INITIAL_STATE, updateStudioCrc32 } from "../studio-crc32";

import type { StudioJsonSegments } from "./studio-json-segments";

/** 그림처럼 긴 ASCII 구간. 글자 대신 길이와 CRC-32 를 적는다. */
export interface StudioKeyValueOutlineRun {
  readonly length: number;
  readonly crc32: number;
}

/**
 * 저장된 글이 어떠해야 하는지 적은 목록. 차례로 이으면 글 전체가 된다. 짧은 부분은 글 그대로 적어 한 글자까지 견주고,
 * 긴 구간은 저널이 본문 조각을 확인할 때와 같은 길이와 CRC-32 로 견준다. 그림이 든 원고를 스레드 사이로 옮기지 않으려고 쓴다.
 */
export type StudioKeyValueOutline = readonly (string | StudioKeyValueOutlineRun)[];

const TEXT_ENCODER = new TextEncoder();
const WINDOW_LENGTH = 1 << 16;

function crc32OfAsciiText(text: string): number {
  const window = new Uint8Array(WINDOW_LENGTH);
  let state = STUDIO_CRC32_INITIAL_STATE;
  for (let start = 0; start < text.length; start += WINDOW_LENGTH) {
    const { written } = TEXT_ENCODER.encodeInto(text.slice(start, start + WINDOW_LENGTH), window);
    state = updateStudioCrc32(state, window, 0, written);
  }
  return finalizeStudioCrc32(state);
}

/**
 * 조각으로 만든 글을 목록으로 적는다. 앞서 적은 그림의 CRC 는 기억해 두어 새로 들어온 그림만 계산한다.
 * 기억은 마지막에 적은 글의 그림만 붙잡는다.
 */
export function createStudioKeyValueOutliner(): (segments: StudioJsonSegments) => StudioKeyValueOutline {
  type Measured = StudioKeyValueOutlineRun & { readonly text: string };
  let known: ReadonlyMap<number, readonly Measured[]> = new Map();
  return (segments) => {
    const used = new Map<number, Measured[]>();
    const outline = segments.map(({ text, verbatim }) => {
      if (!verbatim) return text;
      const alike = used.get(text.length) ?? [];
      const measured = [...alike, ...known.get(text.length) ?? []].find((entry) => entry.text === text)
        ?? { text, length: text.length, crc32: crc32OfAsciiText(text) };
      if (!alike.includes(measured)) used.set(text.length, [...alike, measured]);
      return { length: measured.length, crc32: measured.crc32 };
    });
    known = used;
    return outline;
  };
}

function isUint(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

export function isStudioKeyValueOutline(value: unknown): value is StudioKeyValueOutline {
  return Array.isArray(value) && value.every((part: unknown) => typeof part === "string"
    || (typeof part === "object" && part !== null
      && isUint(Reflect.get(part, "length"), Number.MAX_SAFE_INTEGER) && isUint(Reflect.get(part, "crc32"), 0xffff_ffff)));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

/** 저장된 글의 UTF-8 바이트가 적은 대로인지 본다. */
export function matchesStudioKeyValueOutline(stored: Uint8Array, outline: StudioKeyValueOutline): boolean {
  let offset = 0;
  const take = (byteLength: number): Uint8Array => stored.subarray(offset, offset += byteLength);
  return outline.every((part) => {
    if (typeof part === "string") {
      const text = TEXT_ENCODER.encode(part);
      return sameBytes(take(text.byteLength), text);
    }
    const run = take(part.length);
    return run.byteLength === part.length && calculateStudioCrc32(run) === part.crc32;
  }) && offset === stored.byteLength;
}
