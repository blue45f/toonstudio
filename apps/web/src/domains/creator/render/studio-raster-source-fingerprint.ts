/**
 * 편집용 래스터 복사본의 원본 지문과 크기.
 *
 * SVG 내보내기는 지연 모듈이 실린 뒤 결과가 달라질 수 있어 문서 소유권의 근거로 쓰지 못한다. 그래서 그림에 영향을 주는 원본 상태만
 * 키 순서와 무관한 글로 적어 접는다. 그림은 한 장이 수 MB 라서, 앞이 그대로인 그림은 저번에 접은 결과를 이어 쓴다.
 */
import {
  stringifyStudioJsonSegments,
  studioJsonSegmentsByteLength,
  type StudioJsonForm,
} from "../storage/studio-json-segments";

import type { SvgExportTheme } from "../export/studio-svg-export-types";
import type { El } from "../studio-element-model";
import type { StudioRasterClipPanels } from "./studio-raster-edit-clip-panels";

export const EDITABLE_RASTER_COPY_NAMESPACE = "editable-raster-copy-v1";
export const EDITABLE_RASTER_COPY_MAX_SOURCE_BYTES = 16 * 1024 * 1024;

const TEXT_ENCODER = new TextEncoder();
const PICTURE_BYTES = new Uint8Array(1 << 16);

function canonicalValue(value: unknown): unknown {
  const ancestors = new Set<object>();
  const normalize = (entry: unknown): unknown => {
    if (entry === null || typeof entry !== "object") return entry;
    if (ancestors.has(entry)) throw new TypeError("circular raster fingerprint source");
    ancestors.add(entry);
    try {
      if (Array.isArray(entry)) return entry.map(normalize);
      const record = entry as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .filter((key) => record[key] !== undefined)
          .toSorted()
          .map((key) => [key, normalize(record[key])]),
      );
    } finally {
      ancestors.delete(entry);
    }
  };
  return normalize(value);
}

/** 값이 없는 키를 빼고 정렬한 글. 정수 모양의 키는 객체에 다시 담을 때 앞으로 모이므로 그 순서까지 맞춘다. */
const CANONICAL_FORM: StudioJsonForm = {
  keysOf: (record) => Object.keys(Object.fromEntries(
    Object.keys(record).filter((key) => Reflect.get(record, key) !== undefined).toSorted().map((key) => [key, null]),
  )),
  stringify: (value) => JSON.stringify(canonicalValue(value)),
};

interface FingerprintState {
  readonly first: number;
  readonly second: number;
}

function foldBytes(state: FingerprintState, bytes: Uint8Array): FingerprintState {
  let first = state.first | 0;
  let second = state.second | 0;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    first = Math.imul(first ^ byte, 0x01000193);
    second = Math.imul(second ^ byte, 0x85ebca6b);
    second ^= second >>> 13;
  }
  return { first, second };
}

/** ASCII 글을 큰 버퍼 없이 접는다. */
function foldAsciiText(state: FingerprintState, text: string): FingerprintState {
  let folded = state;
  for (let start = 0; start < text.length; start += PICTURE_BYTES.length) {
    const { written } = TEXT_ENCODER.encodeInto(text.slice(start, start + PICTURE_BYTES.length), PICTURE_BYTES);
    folded = foldBytes(folded, PICTURE_BYTES.subarray(0, written));
  }
  return folded;
}

interface FoldedPicture {
  readonly text: string;
  readonly from: FingerprintState;
  readonly to: FingerprintState;
}

/** 마지막 지문에 든 그림들. 계획이 낡았는지 볼 때는 한도를 넘는 원고도 접으므로, 한도 안의 그림만 붙잡는다. */
let foldedPictures: readonly FoldedPicture[] = [];

export interface EditableRasterCopyFingerprintSource {
  readonly width: number;
  readonly height: number;
  readonly sourceElements: readonly El[];
  readonly clipPanels: StudioRasterClipPanels;
  readonly theme?: SvgExportTheme;
  readonly includeBackground: boolean;
  readonly bg?: string;
  readonly bgGrad?: readonly string[] | null;
}

export function fingerprintEditableRasterCopySource(input: EditableRasterCopyFingerprintSource): string {
  const segments = stringifyStudioJsonSegments({
    width: input.width,
    height: input.height,
    elements: input.sourceElements,
    clipPanels: input.clipPanels,
    theme: input.theme ?? null,
    background: input.includeBackground
      ? { color: input.bg ?? null, gradient: input.bgGrad ?? null }
      : null,
  }, CANONICAL_FORM);
  const pictures: FoldedPicture[] = [];
  let state: FingerprintState = { first: 0x811c9dc5 | 0, second: 0x9e3779b9 | 0 };
  for (const { text, verbatim } of segments) {
    if (!verbatim) {
      state = foldBytes(state, TEXT_ENCODER.encode(text));
      continue;
    }
    const { first, second } = state;
    const known = foldedPictures.find((picture) =>
      picture.from.first === first && picture.from.second === second && picture.text === text);
    const picture = known ?? { text, from: state, to: foldAsciiText(state, text) };
    pictures.push(picture);
    state = picture.to;
  }
  foldedPictures = pictures.reduce((total, { text }) => total + text.length, 0) <= EDITABLE_RASTER_COPY_MAX_SOURCE_BYTES ? pictures : [];
  const hex = (value: number): string => (value >>> 0).toString(16).padStart(8, "0");
  return `${EDITABLE_RASTER_COPY_NAMESPACE}:${hex(state.first)}${hex(state.second)}`;
}

/** 원본 요소를 JSON 으로 적었을 때의 UTF-8 바이트 수. */
export function measureEditableRasterCopySource(elements: readonly unknown[]): number {
  return studioJsonSegmentsByteLength(stringifyStudioJsonSegments(elements));
}
