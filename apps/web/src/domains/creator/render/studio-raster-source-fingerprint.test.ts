import { afterEach, describe, expect, it, vi } from "vitest";

import * as svgExport from "../export/studio-svg-export";
import type { El } from "../studio-element-model";

import { isStudioEditableRasterCopyPlanCurrent, planStudioEditableRasterCopy } from "./studio-raster-edit-preparation";
import {
  EDITABLE_RASTER_COPY_MAX_SOURCE_BYTES,
  fingerprintEditableRasterCopySource,
  measureEditableRasterCopySource,
  type EditableRasterCopyFingerprintSource,
} from "./studio-raster-source-fingerprint";

vi.mock("../export/studio-svg-export", async (importOriginal) => {
  const original = await importOriginal<typeof import("../export/studio-svg-export")>();
  return { ...original, exportPageToSvg: vi.fn(original.exportPageToSvg) };
});

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function pictureUrl(seed: number, length: number): string {
  let state = seed;
  let body = "";
  while (body.length < length) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0;
    body += BASE64[state >>> 26];
  }
  return `data:image/png;base64,${body}`;
}
const FIRST = pictureUrl(1, 90_000);
const SECOND = pictureUrl(2, 70_001);
const CHANGED = pictureUrl(3, 90_000);

const image = (id: string, src: string, extra: object = {}): Extract<El, { type: "image" }> =>
  ({ id, type: "image", src, x: 10, y: 20.5, width: 320, height: 240, rotation: 0, ...extra });
const STROKE: El = { id: "d", type: "draw", points: [1, 2, 30, 40.5], stroke: "#112233", strokeWidth: 3 };

/** 키를 정렬한 JSON 을 통째로 만들어 바이트마다 접는 풀이. */
function plainFingerprint(input: EditableRasterCopyFingerprintSource): string {
  const normalize = (entry: unknown): unknown => {
    if (entry === null || typeof entry !== "object") return entry;
    if (Array.isArray(entry)) return entry.map(normalize);
    return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined)
      .toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([key, value]) => [key, normalize(value)]));
  };
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (const byte of new TextEncoder().encode(JSON.stringify(normalize({
    width: input.width, height: input.height, elements: input.sourceElements, clipPanels: input.clipPanels, theme: input.theme ?? null,
    background: input.includeBackground ? { color: input.bg ?? null, gradient: input.bgGrad ?? null } : null,
  })))) {
    first = Math.imul(first ^ byte, 0x01000193) >>> 0;
    second = Math.imul(second ^ byte, 0x85ebca6b) >>> 0;
    second = (second ^ (second >>> 13)) >>> 0;
  }
  return `editable-raster-copy-v1:${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

const source = (sourceElements: readonly El[], extra: Partial<EditableRasterCopyFingerprintSource> = {}): EditableRasterCopyFingerprintSource =>
  ({ width: 800, height: 2_000, sourceElements, clipPanels: [], includeBackground: true, bg: "#fffdf8", bgGrad: ["#ffffff", "#eeeeee"], ...extra });

afterEach(() => { vi.mocked(svgExport.exportPageToSvg).mockClear(); });

describe("편집용 래스터 복사본의 원본 지문", () => {
  it("예전에 내던 값과 같다", () => {
    const elements = [image("a", FIRST), image("b", SECOND, { name: "두 번째 그림" }), STROKE];
    expect(fingerprintEditableRasterCopySource(source(elements))).toBe("editable-raster-copy-v1:fe39d3d70c992672");
    expect(fingerprintEditableRasterCopySource(source([image("a", CHANGED), ...elements.slice(1)]))).toBe("editable-raster-copy-v1:33e0485263edb7b0");
  });

  it("앞 호출이 접어 둔 그림이 있어도 통째로 접은 값과 같다", () => {
    const a = image("a", FIRST), b = image("b", SECOND, { layerMask: { dataUrl: FIRST, 10: SECOND, 9: "아홉", 없음: undefined } });
    const pages: readonly (readonly El[])[] = [
      [a, b, STROKE],
      [a, b, { ...STROKE, strokeWidth: 9 }],
      [a, b, { ...STROKE, strokeWidth: 9 }, image("c", CHANGED)],
      [{ ...a, x: 11 }, b, STROKE],
      [{ ...a, src: CHANGED }, b, STROKE],
      [b, a],
      [STROKE, a, a, b],
      [image("quote", `${FIRST}"`), image("wide", `${SECOND}é😀`), a],
      [STROKE],
      [],
      [a, b, STROKE],
    ];
    for (const [index, elements] of pages.entries()) {
      for (const extra of [{}, { includeBackground: false }, { bg: undefined, bgGrad: null, theme: "classic" as const }]) {
        const input = source(elements, extra);
        expect(fingerprintEditableRasterCopySource(input), String(index)).toBe(plainFingerprint(input));
      }
      expect(measureEditableRasterCopySource(elements)).toBe(new TextEncoder().encode(JSON.stringify(elements)).byteLength);
    }
  });

  it("그대로인 그림은 두 번째부터 접지 않는다", () => {
    const pictures = [image("a", FIRST), image("b", SECOND)];
    fingerprintEditableRasterCopySource(source([...pictures, STROKE]));
    const encode = vi.spyOn(TextEncoder.prototype, "encodeInto");
    try {
      fingerprintEditableRasterCopySource(source([...pictures, { ...STROKE, strokeWidth: 4 }]));
      expect(encode).not.toHaveBeenCalled();
      fingerprintEditableRasterCopySource(source([image("a", CHANGED), pictures[1], STROKE]));
      expect(encode).toHaveBeenCalled();
    } finally {
      encode.mockRestore();
    }
  });
});

describe("지문이 붙잡는 그림", () => {
  it("한도를 넘는 원고는 접고 나서 놓아 주고, 한도 안의 원고만 다음에 이어 쓴다", () => {
    const measure = (elements: readonly El[]) => {
      const encode = vi.spyOn(TextEncoder.prototype, "encodeInto");
      try {
        const fingerprint = fingerprintEditableRasterCopySource(source(elements));
        return { fingerprint, characters: encode.mock.calls.reduce((total, [text]) => total + text.length, 0) };
      } finally {
        encode.mockRestore();
      }
    };
    const small = [image("a", FIRST)];
    const huge = [image("a", FIRST), image("huge", `data:image/png;base64,${"A".repeat(EDITABLE_RASTER_COPY_MAX_SOURCE_BYTES)}`)];
    const total = huge.reduce((sum, { src }) => sum + src.length, 0);
    const first = measure(huge);
    expect(first.characters).toBe(total);
    expect(measure(huge)).toEqual(first);
    measure(small);
    expect(measure(small).characters).toBe(0);
  });
});

describe("원본 크기 한도", () => {
  const input = (elements: readonly El[], maxSourceBytes?: number) =>
    ({ pageId: "page", width: 800, height: 2_000, elements, budgets: maxSourceBytes === undefined ? undefined : { maxSourceBytes } });

  it("한도를 한 바이트라도 넘으면 지문과 SVG 를 만들지 않고 거절한다", () => {
    const elements = [image("a", FIRST, { name: "한글 이름" }), STROKE];
    const bytes = new TextEncoder().encode(JSON.stringify(elements)).byteLength;
    const fold = vi.spyOn(Math, "imul");
    try {
      expect(planStudioEditableRasterCopy(input(elements, bytes - 1), true)).toEqual({
        ok: false, code: "source-budget-exceeded", reason: { code: "sourceBudgetExceeded.bytes" },
      });
      expect(fold).not.toHaveBeenCalled();
    } finally {
      fold.mockRestore();
    }
    expect(svgExport.exportPageToSvg).not.toHaveBeenCalled();
    expect(planStudioEditableRasterCopy(input(elements, bytes), true)).toMatchObject({ ok: true });
  });

  it("그림을 담은 계획도 원본이 바뀌면 낡은 것으로 본다", () => {
    const elements = [image("a", FIRST), STROKE];
    const planned = planStudioEditableRasterCopy(input(elements), true);
    if (!planned.ok) throw new Error(planned.code);
    expect(isStudioEditableRasterCopyPlanCurrent(planned.plan, input(elements.map((element) => ({ ...element }))))).toBe(true);
    expect(isStudioEditableRasterCopyPlanCurrent(planned.plan, input([image("a", CHANGED), STROKE]))).toBe(false);
    expect(isStudioEditableRasterCopyPlanCurrent(planned.plan, input([image("a", FIRST), { ...STROKE, strokeWidth: 4 }]))).toBe(false);
  });
});
