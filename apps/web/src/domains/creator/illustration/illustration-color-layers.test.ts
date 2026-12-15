import { deflateSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ILLUSTRATION_COLOR_PIXEL_BUDGET, illustrationColorLayerLimit, partitionIllustrationColors, separateIllustrationColorResult,
} from "./illustration-color-layers";
import type { IllustrationPixelLayer } from "./illustration-layer-separation";
import { inspectIllustrationOutputImage, ILLUSTRATION_MAX_RESULT_BYTES } from "./illustration-output-validation";
import type { IllustrationRaster } from "./illustration-raster";

const mocks = vi.hoisted(() => ({
  decode: vi.fn<(source: string, signal?: AbortSignal) => Promise<IllustrationRaster>>(),
  encode: vi.fn<(source: IllustrationRaster) => string>(),
  yield: vi.fn<() => Promise<void>>(),
  bytes: vi.fn<(dataUrl: string) => number>(),
}));
vi.mock("../workspace/pixel-edit-async", () => ({ yieldStudioMainThread: mocks.yield }));
vi.mock("./illustration-raster", async (loadOriginal) => ({
  ...await loadOriginal<typeof import("./illustration-raster")>(),
  decodeIllustrationImage: mocks.decode, encodeIllustrationPng: mocks.encode,
}));
vi.mock("./illustration-output-validation", async (loadOriginal) => {
  const actual = await loadOriginal<typeof import("./illustration-output-validation")>();
  mocks.bytes.mockImplementation(actual.illustrationPngByteLength);
  return { ...actual, illustrationPngByteLength: mocks.bytes };
});

type Rgba = readonly [number, number, number, number];
const RED: Rgba = [240, 24, 32, 255];
const GREEN: Rgba = [24, 224, 40, 255];
const BLUE: Rgba = [32, 48, 232, 255];

function raster(colors: readonly Rgba[], width = colors.length, height = 1): IllustrationRaster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) data.set(colors[pixel % colors.length], pixel * 4);
  return { width, height, data };
}

function owner(layers: readonly IllustrationPixelLayer[], pixel: number): number {
  return layers.findIndex((layer) => layer.data[pixel * 4 + 3] > 0);
}

/** 소속 수·원래 RGBA·합성 alpha와 premultiplied RGB를 별도로 확인한다. */
function expectExactPartition(layers: readonly IllustrationPixelLayer[], source: IllustrationRaster): void {
  expect(layers.length).toBeGreaterThan(0);
  expect(layers.length).toBeLessThanOrEqual(illustrationColorLayerLimit(source.width, source.height));
  for (const layer of layers) {
    expect([layer.width, layer.height, layer.data.length]).toEqual([source.width, source.height, source.data.length]);
    expect(layer.blendMode).toBe("normal");
    expect(layer.data).not.toBe(source.data);
  }
  for (let offset = 0; offset < source.data.length; offset += 4) {
    const assigned = layers.filter((layer) => layer.data[offset + 3] > 0);
    expect(assigned).toHaveLength(source.data[offset + 3] === 0 ? 0 : 1);
    if (assigned[0]) expect([...assigned[0].data.subarray(offset, offset + 4)]).toEqual([...source.data.subarray(offset, offset + 4)]);
    expect(layers.reduce((sum, layer) => sum + layer.data[offset + 3], 0)).toBe(source.data[offset + 3]);
    for (let channel = 0; channel < 3; channel += 1) {
      const premultiplied = layers.reduce((sum, layer) => sum + layer.data[offset + channel] * layer.data[offset + 3], 0);
      expect(premultiplied).toBe(source.data[offset + channel] * source.data[offset + 3]);
      // alpha=0의 숨은 RGB도 버리지 않으며 한 곳에만 저장한다.
      expect(layers.reduce((sum, layer) => sum + layer.data[offset + channel], 0)).toBe(source.data[offset + channel]);
    }
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
  return value >>> 0;
});
function chunk(name: string, value: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(name, "ascii"), value]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 255] ^ crc >>> 8;
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(value.length); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, checksum]);
}
/** 구조·CRC 검사를 실제로 통과하는 PNG. 브라우저 디코드/인코드 경계만 대체한다. */
function png(source: IllustrationRaster): string {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(source.width, 0); header.writeUInt32BE(source.height, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((source.width * 4 + 1) * source.height);
  for (let row = 0; row < source.height; row += 1) {
    raw.set(source.data.subarray(row * source.width * 4, (row + 1) * source.width * 4), row * (source.width * 4 + 1) + 1);
  }
  return "data:image/png;base64," + Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array()),
  ]).toString("base64");
}

function generated(source: IllustrationRaster) {
  return { dataUrl: png(source), width: source.width, height: source.height, model: "actual-flat-color-model" };
}

beforeEach(async () => {
  vi.resetAllMocks();
  const actual = await vi.importActual<typeof import("./illustration-output-validation")>("./illustration-output-validation");
  mocks.bytes.mockImplementation(actual.illustrationPngByteLength);
  mocks.decode.mockResolvedValue(raster([RED, GREEN, BLUE]));
  mocks.encode.mockImplementation(png);
  mocks.yield.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("밑색의 실제 색상군 분리", () => {
  it("빨강·초록·파랑 영역은 각각 편집 가능한 한 레이어로 모인다", () => {
    const source = raster([RED, GREEN, BLUE, RED, GREEN, BLUE]);
    const layers = partitionIllustrationColors(source);
    expect(layers).toHaveLength(3);
    expect(new Set([owner(layers, 0), owner(layers, 1), owner(layers, 2)]).size).toBe(3);
    expect(owner(layers, 0)).toBe(owner(layers, 3));
    expect(owner(layers, 1)).toBe(owner(layers, 4));
    expect(owner(layers, 2)).toBe(owner(layers, 5));
    expect(layers.map((layer) => layer.name.split(" · ")[1]).sort()).toEqual(["#18E028", "#2030E8", "#F01820"]);
    expect(layers.every((layer) => /^밑색 [1-3] · #[0-9A-F]{6}$/u.test(layer.name))).toBe(true);
    expectExactPartition(layers, source);
  });

  it("알파 1부터 255까지 색을 유지하며 같은 RGB는 같은 레이어에 놓인다", () => {
    const colors: Rgba[] = [];
    for (let alpha = 1; alpha <= 255; alpha += 1) colors.push([240, 24, 32, alpha], [24, 224, 40, alpha]);
    colors.push([77, 88, 99, 0]);
    const source = raster(colors);
    const before = source.data.slice();
    const layers = partitionIllustrationColors(source);
    expect(layers).toHaveLength(2);
    for (let pixel = 0; pixel < 510; pixel += 1) expect(owner(layers, pixel)).toBe(owner(layers, pixel % 2));
    expectExactPartition(layers, source);
    expect(source.data).toEqual(before);
  });

  it("색상 수가 많아도 최대 여덟 장이며 모든 픽셀의 원래 색을 보존한다", () => {
    const source = raster([RED], 64, 32);
    for (let pixel = 0; pixel < source.width * source.height; pixel += 1) {
      source.data.set([pixel * 37 % 256, pixel * 61 % 256, pixel * 83 % 256, pixel % 256], pixel * 4);
    }
    const before = source.data.slice();
    const first = partitionIllustrationColors(source);
    const second = partitionIllustrationColors(source);
    expect(first).toHaveLength(8);
    expect(first).toEqual(second);
    expectExactPartition(first, source);
    expect(source.data).toEqual(before);
    expect(new Set(first.map((layer) => layer.data.buffer)).size).toBe(first.length);
  });

  it("한 색과 완전 투명 원본은 불필요한 빈 레이어를 만들지 않는다", () => {
    const single = raster([RED], 4, 4);
    const transparent = raster([[12, 34, 56, 0], [201, 202, 203, 0]]);
    expect(partitionIllustrationColors(single)).toHaveLength(1);
    const empty = partitionIllustrationColors(transparent);
    expect(empty).toHaveLength(1);
    expect(empty[0].name).toContain("투명");
    expectExactPartition(empty, transparent);
    expectExactPartition(partitionIllustrationColors(single), single);
  });

  it("입력과 출력 합계가 16MP를 넘지 않도록 큰 이미지의 최대 레이어 수를 줄인다", () => {
    expect(illustrationColorLayerLimit(1024, 1024)).toBe(8);
    expect(illustrationColorLayerLimit(2048, 1024)).toBe(7);
    expect(illustrationColorLayerLimit(2048, 2048)).toBe(3);
    const source = raster([RED, GREEN, BLUE, [240, 230, 40, 255], [230, 40, 230, 255], [32, 232, 232, 255], [20, 20, 20, 255], [235, 235, 235, 255]], 2048, 2048);
    const layers = partitionIllustrationColors(source);
    expect(layers).toHaveLength(3);
    expect(source.width * source.height + layers.reduce((sum, layer) => sum + layer.width * layer.height, 0)).toBeLessThanOrEqual(ILLUSTRATION_COLOR_PIXEL_BUDGET);
    // 대용량에서는 전체 배열을 assertion에 출력하지 않고 각 입력색의 실제 소속을 확인한다.
    for (let pixel = 0; pixel < 8; pixel += 1) {
      const target = layers[owner(layers, pixel)];
      expect([...target.data.subarray(pixel * 4, pixel * 4 + 4)]).toEqual([...source.data.subarray(pixel * 4, pixel * 4 + 4)]);
    }
  });

  it("원본 4MP·변 길이·픽셀 배열 제한과 사전 취소를 할당 전에 검사한다", () => {
    expect(() => illustrationColorLayerLimit(2048, 2049)).toThrow("안전 한도");
    expect(() => illustrationColorLayerLimit(8193, 1)).toThrow("안전 한도");
    expect(() => illustrationColorLayerLimit(0, 4)).toThrow("안전 한도");
    expect(() => partitionIllustrationColors({ width: 2, height: 2, data: new Uint8ClampedArray(4) })).toThrow("길이");
    const source = raster([RED, GREEN]);
    const before = source.data.slice();
    const controller = new AbortController(); controller.abort();
    expect(() => partitionIllustrationColors(source, controller.signal)).toThrowError(expect.objectContaining({ name: "AbortError" }));
    expect(source.data).toEqual(before);
  });
});

describe("생성 결과의 색상별 PNG·PSD 연결 준비", () => {
  it("실제 모델과 원본 PNG 미리보기를 유지하고 검증된 레이어를 차례대로 인코딩한다", async () => {
    const source = raster([RED, GREEN, BLUE]);
    const response = generated(source);
    mocks.decode.mockResolvedValue(source);
    const result = await separateIllustrationColorResult(response);
    expect(result.model).toBe(response.model);
    expect(result.previewDataUrl).toBe(response.dataUrl);
    expect(result.resampling).toBe("nearest");
    expect(result.layers).toHaveLength(3);
    expect(result.previewDataUrl).not.toBe(result.layers[0].dataUrl);
    expect(result.note).toContain("3개 편집 레이어");
    expect(result.note).toContain("입력 크기에 따라");
    expect(mocks.decode).toHaveBeenCalledWith(response.dataUrl, undefined);
    expect(mocks.encode).toHaveBeenCalledTimes(3);
    expect(mocks.yield.mock.calls.length).toBeGreaterThan(3);
    for (let index = 0; index < result.layers.length; index += 1) {
      const layer = result.layers[index];
      expect(layer).toMatchObject({ width: source.width, height: source.height, blendMode: "normal" });
      expect(inspectIllustrationOutputImage(layer.dataUrl, layer.width, layer.height).type).toBe("image/png");
      const encoded: IllustrationRaster = mocks.encode.mock.calls[index][0];
      expect(layer.dataUrl).toBe(png(encoded));
    }
    expectExactPartition(mocks.encode.mock.calls.map((call, index) => ({
      ...call[0], name: result.layers[index].name, blendMode: "normal" as const,
    })), source);
  });

  it("헤더·디코드 크기와 모델 정보가 다른 결과를 새 레이어로 반환하지 않는다", async () => {
    const response = generated(raster([RED, GREEN, BLUE]));
    await expect(separateIllustrationColorResult({ ...response, width: 2 })).rejects.toThrow("헤더");
    expect(mocks.decode).not.toHaveBeenCalled();
    await expect(separateIllustrationColorResult({ ...response, model: "" })).rejects.toThrow("모델");
    mocks.decode.mockResolvedValue(raster([RED, GREEN]));
    await expect(separateIllustrationColorResult(response)).rejects.toThrow("실제 크기");
    expect(mocks.encode).not.toHaveBeenCalled();
  });

  it("외부 URL과 16MiB 초과 입력은 디코딩 전에 거절한다", async () => {
    const response = generated(raster([RED]));
    await expect(separateIllustrationColorResult({ ...response, dataUrl: "https://example.test/image.png" })).rejects.toThrow("이미지 데이터");
    const oversized = "data:image/png;base64," + "A".repeat(Math.ceil(16 * 1024 * 1024 / 3) * 4 + 4);
    await expect(separateIllustrationColorResult({ ...response, dataUrl: oversized })).rejects.toThrow("16MiB");
    expect(mocks.decode).not.toHaveBeenCalled();
    expect(mocks.encode).not.toHaveBeenCalled();
  });

  it("레이어 PNG 합계 72MiB 경계는 순차 누적하며 초과한 결과를 반환하지 않는다", async () => {
    const source = raster([RED, GREEN]); mocks.decode.mockResolvedValue(source);
    // 거대한 파일을 할당하지 않고 바이트 계수 경계만 대체한다. 실제 PNG 구조 검사는 계속 실행한다.
    mocks.bytes.mockReturnValue(ILLUSTRATION_MAX_RESULT_BYTES / 2);
    expect((await separateIllustrationColorResult(generated(source))).layers).toHaveLength(2);
    mocks.encode.mockClear(); mocks.bytes.mockReturnValue(ILLUSTRATION_MAX_RESULT_BYTES / 2 + 1);
    await expect(separateIllustrationColorResult(generated(source))).rejects.toThrow("72MiB");
    expect(mocks.encode).toHaveBeenCalledTimes(2);
  });

  it("인코더가 잘린 PNG나 다른 크기를 만들면 즉시 중단한다", async () => {
    const source = raster([RED, GREEN, BLUE]);
    mocks.encode.mockReturnValueOnce("data:image/png;base64,YQ==");
    await expect(separateIllustrationColorResult(generated(source))).rejects.toThrow("잘렸어요");
    mocks.encode.mockClear(); mocks.encode.mockReturnValueOnce(png(raster([RED])));
    await expect(separateIllustrationColorResult(generated(source))).rejects.toThrow("헤더");
    expect(mocks.encode).toHaveBeenCalledOnce();
  });

  it("사전 취소는 입력을 읽지 않고 디코드 대기 중 취소는 늦은 결과를 사용하지 않는다", async () => {
    const source = raster([RED, GREEN, BLUE]);
    const cancelled = new AbortController(); cancelled.abort();
    await expect(separateIllustrationColorResult(generated(source), cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.decode).not.toHaveBeenCalled();
    let finish: ((value: IllustrationRaster) => void) | undefined;
    mocks.decode.mockImplementation(() => new Promise<IllustrationRaster>((resolve) => { finish = resolve; }));
    const controller = new AbortController();
    const pending = separateIllustrationColorResult(generated(source), controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(mocks.decode).toHaveBeenCalledOnce());
    controller.abort(); await rejected;
    if (!finish) throw new Error("디코드 대기가 시작되지 않았어요.");
    finish(source);
    await Promise.resolve();
    expect(mocks.encode).not.toHaveBeenCalled();
  });

  it("대용량 픽셀 계산의 작업 양보에서 취소를 처리하고 원본을 수정하지 않는다", async () => {
    const source = raster([RED, GREEN, BLUE], 512, 512);
    const before = source.data.slice();
    mocks.decode.mockResolvedValue(source);
    const controller = new AbortController();
    mocks.yield.mockImplementationOnce(async () => { controller.abort(); });
    await expect(separateIllustrationColorResult(generated(source), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.yield).toHaveBeenCalledOnce();
    expect(mocks.encode).not.toHaveBeenCalled();
    expect(source.data).toEqual(before);
  });

  it("레이어 하나를 인코딩한 뒤 취소하면 다음 인코딩과 부분 결과 반환을 하지 않는다", async () => {
    const source = raster([RED, GREEN, BLUE]);
    const controller = new AbortController();
    mocks.yield.mockImplementation(async () => { if (mocks.encode.mock.calls.length === 1) controller.abort(); });
    await expect(separateIllustrationColorResult(generated(source), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.encode).toHaveBeenCalledOnce();
  });
});
