// @vitest-environment node

import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import { resampleStudioLift3dImage } from "../lift3d/studio-lift3d-mask";
import { encodeStudioLift3dUncompressedPng } from "../lift3d/studio-lift3d-sample-presets";
import { buildReverseProp } from "./reverse-prop-lift";
import { isolateReversePropBody, reversePropOutline } from "./reverse-prop-outline";
import { readStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";

// 두 인코더가 쓴 필터(0·Sub)를 직접 풀어, 캔버스가 감추는 투명 픽셀의 RGB까지 확인한다.
function readRgba(png: Uint8Array) {
  const file = Buffer.from(png);
  const width = file.readUInt32BE(16), height = file.readUInt32BE(20);
  const chunks = [];
  for (let offset = 8; offset < file.length;) {
    const size = file.readUInt32BE(offset);
    if (file.toString("ascii", offset + 4, offset + 8) === "IDAT") chunks.push(file.subarray(offset + 8, offset + 8 + size));
    offset += 12 + size;
  }
  const scan = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const pixels = new Uint8ClampedArray(stride * height);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = scan[start];
    if (filter !== 0 && filter !== 1) throw new Error("알 수 없는 PNG 필터");
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      pixels[i] = (scan[start + x + 1] + (filter && x >= 4 ? pixels[i - 4] : 0)) & 255;
    }
  }
  return { width, height, pixels };
}

const width = 65, height = 75;
function drawing(factor = 1) {
  const native = (size: number) => {
    const data = new Uint8ClampedArray(width * height * size * size * 4);
    for (let y = 0; y < height * size; y++) for (let x = 0; x < width * size; x++) {
      const inBody = x < 34 * size && y >= 3 * size && y < 72 * size;
      const dot = x >= 50 * size && y >= 60 * size;
      const color = inBody ? [127, x, 91, 255] : dot ? [249, 87, 153, 255] : [93, 191, 50, 0];
      data.set(color, 4 * (y * width * size + x));
    }
    return data;
  };
  const source = { pixels: native(1), width, height };
  const original = native(factor);
  const bytes = encodeStudioLift3dUncompressedPng(width * factor, height * factor, original);
  const decoded: StudioLift3dDecodedFile = {
    source, bytes, fileName: "drawing.png", naturalWidth: width * factor, naturalHeight: height * factor,
    mimeType: "image/png", texture: { mimeType: "image/png", bytes },
  };
  const outline = reversePropOutline(decoded, resampleStudioLift3dImage(source, height));
  if (!outline) throw new Error("두 조각으로 구성한 그림의 분리 실패");
  return { decoded, outline, original };
}

afterEach(() => vi.unstubAllGlobals());

describe("원고의 떨어진 조각을 제외한 소품", () => {
  it("원본을 그대로 두고 실제 GLB의 제외 영역과 투명한 곳에서 알파와 색을 전부 지운다", async () => {
    const { decoded, outline, original } = drawing();
    const { body, preview } = await isolateReversePropBody(decoded, outline, new AbortController().signal);
    expect(decoded.source.pixels).toEqual(original);
    expect(body.bytes).not.toBe(decoded.bytes);
    expect(body.texture?.bytes).toBe(body.bytes);
    const { glb } = buildReverseProp(body, "판", { heightCm: 14, thicknessPercent: 9, flatBack: false, mirrorX: true });
    const { binary } = readStudioVrmExportGlb(glb.bytes);
    const offset = binary.length - Math.ceil(body.bytes.length / 4) * 4;
    const texture = binary.subarray(offset, offset + body.bytes.length);
    expect(texture).toEqual(new Uint8Array(await preview.arrayBuffer()));
    const { pixels } = readRgba(texture);
    expect(pixels).toEqual(body.source.pixels);
    expect(pixels.every((value, i) => {
      const pixel = Math.floor(i / 4);
      return value === (outline.cells[pixel] ? original[i] : 0);
    })).toBe(true);
    expect(reversePropOutline(body, resampleStudioLift3dImage(body.source, height))).toBeNull();
  });

  it("형상보다 큰 원화는 원래 픽셀 수를 유지하고 다음 띠까지 같은 조각만 남긴다", async () => {
    const { decoded, outline, original } = drawing(2);
    const { naturalWidth: w, naturalHeight: h } = decoded;
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: w, height: h, close }));
    let row = 0;
    const ctx = {
      drawImage: (_image: unknown, _x: number, y: number) => { row = y; },
      clearRect: vi.fn(),
      getImageData: (_x: number, _y: number, _width: number, count: number) => ({
        data: original.slice(row * w * 4, (row + count) * w * 4),
      }),
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    vi.stubGlobal("document", { createElement: () => canvas });
    const { body } = await isolateReversePropBody(decoded, outline, new AbortController().signal);
    expect(close).toHaveBeenCalledOnce();
    expect(canvas).toMatchObject({ width: 0, height: 0 });
    const image = readRgba(body.bytes);
    expect(image.width).toBe(w);
    expect(image.height).toBe(h);
    expect(image.pixels.every((value, i) => {
      const pixel = Math.floor(i / 4);
      const cell = Math.floor(pixel / (2 * w)) * width + Math.floor((pixel % w) / 2);
      return value === (outline.cells[cell] ? original[i] : 0);
    })).toBe(true);
  });

  it("취소하거나 큰 그림을 다시 읽지 못하면 원본으로 대체하지 않는다", async () => {
    const { decoded, outline } = drawing(2);
    const task = new AbortController();
    task.abort();
    await expect(isolateReversePropBody(decoded, outline, task.signal)).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    await expect(isolateReversePropBody(decoded, outline, new AbortController().signal)).rejects.toThrow(/지우지/u);
  });
});
