// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

import { calculateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";

import { STUDIO_LIFT3D_LIMITS } from "./studio-lift3d-contract";
import {
  STUDIO_LIFT3D_DECODE_MAX_DIMENSION,
  decodeStudioLift3dFile,
  studioLift3dDecodeErrorMessage,
  studioLift3dDecodeSize,
  studioLift3dTextureMimeType,
} from "./studio-lift3d-image-decode";
import { encodeTestPng } from "./studio-lift3d.test-fixture";

describe("Studio Lift 3D 이미지 디코드 경계", () => {
  it("텍스처로 실을 수 있는 형식만 통과시킨다", () => {
    expect(studioLift3dTextureMimeType("image/png")).toBe("image/png");
    expect(studioLift3dTextureMimeType("image/webp")).toBe("image/webp");
    expect(studioLift3dTextureMimeType("image/gif")).toBeNull();
    expect(studioLift3dTextureMimeType(undefined)).toBeNull();
  });

  it("작은 이미지는 그대로 두고 큰 이미지만 종횡비를 지켜 줄인다", () => {
    expect(studioLift3dDecodeSize(800, 600)).toEqual({ width: 800, height: 600 });

    const reduced = studioLift3dDecodeSize(8000, 4000);
    expect(reduced.width).toBe(STUDIO_LIFT3D_DECODE_MAX_DIMENSION);
    expect(reduced.height).toBe(STUDIO_LIFT3D_DECODE_MAX_DIMENSION / 2);
  });

  it("아무리 가늘어도 한 변이 0 이 되지 않는다", () => {
    expect(studioLift3dDecodeSize(9000, 3).height).toBe(1);
  });

  it("극단적 세로비는 축소 뒤 한 변이 최소치 밑으로 내려간다", () => {
    // 원본(8192×30)은 한 변 8px 이상이라 원본 기준 검사는 통과한다. 축소 결과를 함께 보지
    // 않으면 이 이미지가 파이프라인까지 내려가 엉뚱한 사유로 거절된다.
    const reduced = studioLift3dDecodeSize(8192, 30);
    expect(reduced.height).toBeLessThan(STUDIO_LIFT3D_LIMITS.minSourceDimension);
  });

  it("실패 사유마다 사용자가 읽을 문장이 있다", () => {
    for (const code of [
      "decode-failed",
      "too-large",
      "too-narrow",
      "too-small",
      "unsupported-type",
    ] as const) {
      expect(studioLift3dDecodeErrorMessage(code).length).toBeGreaterThan(0);
    }
  });
});

function metadataChunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  view.setUint32(bytes.length - 4, calculateStudioCrc32(bytes.subarray(4, -4)));
  return bytes;
}

// 브라우저 표면만 대역으로 둔다. 원본과 내보낸 파일은 모두 실제로 압축한 PNG다.
function pngSurface(width = 12, height = 8) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  pixels.set([43, 50, 95, 0, 213, 47, 11, 255, 100, 150, 200, 51]);
  pixels.set([90, 12, 233, 0], pixels.length - 4);
  const input = encodeTestPng({ width, height, pixels });
  const file = new File([
    input.slice(0, 33),
    metadataChunk("tEXt", new TextEncoder().encode("Author\0private-artist")),
    metadataChunk("eXIf", new Uint8Array([73, 73, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    input.slice(33),
  ], "drawing.png", { type: "image/png" });
  const bitmap = { width, height, close: vi.fn() };
  const createBitmap = vi.fn(async () => bitmap);
  const surface = pixels.slice();
  const context = {
    drawImage: vi.fn(() => surface.set(pixels)),
    getImageData: vi.fn((_x: number, y: number, w: number, h: number) => ({
      data: surface.slice(y * w * 4, (y + h) * w * 4),
    })),
    putImageData: ({ data }: ImageData, _x: number, y: number) => surface.set(data, y * width * 4),
  };
  const canvas = {
    width: 0, height: 0,
    getContext: () => context,
    toBlob: vi.fn((callback: BlobCallback, type: string) => {
      const png = encodeTestPng({ width: canvas.width, height: canvas.height, pixels: surface });
      callback(new Blob([png.slice()], { type }));
    }),
  };
  vi.stubGlobal("createImageBitmap", createBitmap);
  vi.stubGlobal("document", { createElement: () => canvas });
  return { file, pixels, bitmap, createBitmap, canvas, context };
}

describe("원고 소품 PNG 정리", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([[12, 8], [1601, 133]])("원래 %i × %i 해상도에서 숨은 RGB와 작성자·EXIF만 제거한다", async (width, height) => {
    const { file, pixels, bitmap, canvas, context } = pngSurface(width, height);
    const readOriginal = vi.spyOn(file, "arrayBuffer");
    const decoded = await decodeStudioLift3dFile(file, { cleanPngTexture: true });
    expect(readOriginal).not.toHaveBeenCalled();
    expect(decoded.source).toMatchObject(studioLift3dDecodeSize(width, height));
    expect(decoded.source.pixels.slice(0, 4)).toEqual(new Uint8ClampedArray(4));
    const visible = pixels.slice();
    visible.fill(0, 0, 4);
    visible.fill(0, visible.length - 4);
    expect(decoded.texture?.bytes).toBe(decoded.bytes);
    expect(decoded.bytes).toEqual(encodeTestPng({ width, height, pixels: visible }));
    expect(decoded.naturalWidth).toBe(width);
    expect(decoded.naturalHeight).toBe(height);
    if (width > STUDIO_LIFT3D_DECODE_MAX_DIMENSION) {
      expect(context.getImageData).toHaveBeenLastCalledWith(0, 128, width, height - 128);
    }
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
  });

  it("일반 업로드는 원본 바이트를 그대로 쓰고 캔버스 압축을 거치지 않는다", async () => {
    const { file, canvas } = pngSurface();
    const decoded = await decodeStudioLift3dFile(file);
    expect(decoded.texture?.bytes).toEqual(new Uint8Array(await file.arrayBuffer()));
    expect(canvas.toBlob).not.toHaveBeenCalled();
  });

  it("원본의 용량과 헤더·픽셀 수가 안전한지 비트맵을 열기 전에 확인한다", async () => {
    const { file, createBitmap } = pngSurface();
    const options = { cleanPngTexture: true };
    const header = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(header.buffer);
    view.setUint32(16, 4096);
    view.setUint32(20, 4097);
    const fromHeader = () => new File([header], "drawing.png", { type: "image/png" });
    await expect(decodeStudioLift3dFile(fromHeader(), options)).rejects.toMatchObject({ code: "too-large" });
    view.setUint32(12, 0);
    await expect(decodeStudioLift3dFile(fromHeader(), options)).rejects.toMatchObject({ code: "decode-failed" });
    Object.defineProperty(file, "size", { value: STUDIO_LIFT3D_LIMITS.maxTextureBytes + 1 });
    await expect(decodeStudioLift3dFile(file, options)).rejects.toMatchObject({ code: "too-large" });
    expect(createBitmap).not.toHaveBeenCalled();
  });

  it("압축에 실패하거나 크기 한도를 넘으면 원본을 대신 넣지 않는다", async () => {
    const { file, canvas, bitmap } = pngSurface();
    const tooLarge = new Blob([], { type: "image/png" });
    Object.defineProperty(tooLarge, "size", { value: STUDIO_LIFT3D_LIMITS.maxTextureBytes + 1 });
    const readTooLarge = vi.spyOn(tooLarge, "arrayBuffer");
    canvas.toBlob
      .mockImplementationOnce((done) => done(null))
      .mockImplementationOnce((done) => done(tooLarge))
      .mockImplementationOnce(() => { throw new Error("Canvas is unavailable"); });
    const decode = () => decodeStudioLift3dFile(file, { cleanPngTexture: true });
    await expect(decode()).rejects.toMatchObject({ code: "decode-failed" });
    await expect(decode()).rejects.toMatchObject({ code: "too-large" });
    await expect(decode()).rejects.toMatchObject({ code: "decode-failed" });
    expect(readTooLarge).not.toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledTimes(3);
  });

  it("압축 중 취소하면 늦게 도착한 결과를 읽지 않고 표면을 해제한다", async () => {
    const { file, canvas, bitmap } = pngSurface();
    const controller = new AbortController();
    const result = new Blob([file], { type: "image/png" });
    const read = vi.spyOn(result, "arrayBuffer");
    const started = new Promise<BlobCallback>((resolve) => {
      canvas.toBlob.mockImplementationOnce((done) => resolve(done));
    });
    const pending = decodeStudioLift3dFile(file, { cleanPngTexture: true, signal: controller.signal });
    const finish = await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    finish(result);
    expect(read).not.toHaveBeenCalled();
  });

  it("디코더가 원래 해상도를 줄이거나 캔버스를 잃으면 불완전한 텍스처를 반환하지 않는다", async () => {
    const { file, bitmap, context, canvas } = pngSurface();
    const decode = () => decodeStudioLift3dFile(file, { cleanPngTexture: true });
    bitmap.width = 10;
    await expect(decode()).rejects.toMatchObject({ code: "decode-failed" });
    bitmap.width = 12;
    Object.assign(context, { isContextLost: () => true });
    await expect(decode()).rejects.toMatchObject({ code: "decode-failed" });
    expect(canvas.toBlob).not.toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledTimes(2);
  });
});
