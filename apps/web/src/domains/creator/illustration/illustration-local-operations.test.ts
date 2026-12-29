import { deflateSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import { runLocalIllustrationOperation, type LocalIllustrationOptions } from "./illustration-local-operations";
import { inspectIllustrationOutputImage, ILLUSTRATION_MAX_RESULT_BYTES, verifyIllustrationOutputImage } from "./illustration-output-validation";
import { inspectIllustrationDataUrl, type IllustrationRaster } from "./illustration-raster";

const mocks = vi.hoisted(() => ({ decode: vi.fn(), encode: vi.fn(), foreground: vi.fn(), readPixels: vi.fn(), upscale: vi.fn(), nanopixel: vi.fn(), close: vi.fn() }));
vi.mock("./illustration-raster", async (loadOriginal) => ({
  ...await loadOriginal<typeof import("./illustration-raster")>(), decodeIllustrationImage: mocks.decode, encodeIllustrationPng: mocks.encode,
}));
vi.mock("./illustration-output-validation", async (loadOriginal) => ({
  ...await loadOriginal<typeof import("./illustration-output-validation")>(), readIllustrationOutputPixels: mocks.readPixels,
}));
vi.mock("../wasm64/onnx-foreground", () => ({ removeBackgroundWithGeneralSubject: mocks.foreground }));
vi.mock("../wasm64/onnx-upscale", () => ({ upscaleImageOnDevice: mocks.upscale }));
vi.mock("../export/studio-nanopixel-browser-runner", () => ({ upscaleCanvasPixelsWithNanopixel: mocks.nanopixel }));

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
/** 실제 PNG 구조로 만들어 모델 응답의 헤더 검증을 우회하지 않는다. */
function png(source: IllustrationRaster, extra?: Uint8Array): string {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(source.width, 0); header.writeUInt32BE(source.height, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((source.width * 4 + 1) * source.height);
  for (let y = 0; y < source.height; y += 1) raw.set(source.data.subarray(y * source.width * 4, (y + 1) * source.width * 4), y * (source.width * 4 + 1) + 1);
  const chunks = [chunk("IHDR", header), ...(extra ? [chunk("tEXt", extra)] : []), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  return "data:image/png;base64," + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]).toString("base64");
}
function source(width = 2, height = 2): IllustrationRaster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) data.set([80, 120, 160, [0, 64, 128, 255][pixel % 4]], pixel * 4);
  return { width, height, data };
}
const options: LocalIllustrationOptions = {
  separateBackground: false, upscaleFactor: 4, transparentOutput: true,
  lightAzimuth: 45, lightElevation: 45, lightStrength: 0.6, shadowStyle: "soft",
};
const SOURCE = png(source());
const large = { width: 8, height: 8, dataUrl: png(source(8, 8)), executionProvider: "wasm" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.decode.mockResolvedValue(source());
  mocks.encode.mockImplementation(png);
  mocks.foreground.mockResolvedValue(SOURCE);
  mocks.readPixels.mockResolvedValue(source());
  mocks.upscale.mockResolvedValue(large);
  mocks.nanopixel.mockResolvedValue(large);
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    return { width: view.getUint32(16), height: view.getUint32(20), close: mocks.close };
  });
});
afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); });

describe("로컬 처리 엔진 연결", () => {
  it("U2Netp의 알파만 원본에 적용하며 원본 알파를 증가시키지 않는다", async () => {
    const original = source(), before = original.data.slice();
    mocks.decode.mockResolvedValue(original);
    mocks.readPixels.mockResolvedValue({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(220) });
    const result = await runLocalIllustrationOperation({ tool: "remove-background", sourceDataUrl: SOURCE, options });
    expect(mocks.foreground).toHaveBeenCalledWith(SOURCE, { signal: undefined });
    expect(result.model).toBe("U-2-Netp");
    expect(result.resampling).toBeUndefined();
    expect(result.layers[0]).toMatchObject({ width: 2, height: 2, blendMode: "normal" });
    const encoded: IllustrationRaster = mocks.encode.mock.calls[0][0];
    expect([...encoded.data]).toEqual([80, 120, 160, 0, 80, 120, 160, 64, 80, 120, 160, 128, 80, 120, 160, 220]);
    expect(original.data).toEqual(before);
  });

  it("다른 크기의 전경 마스크를 원본에 적용하지 않는다", async () => {
    mocks.readPixels.mockResolvedValue(source(3, 2));
    await expect(runLocalIllustrationOperation({ tool: "remove-background", sourceDataUrl: SOURCE, options })).rejects.toThrow("원본과");
    expect(mocks.encode).not.toHaveBeenCalled();
  });

  it("배경 분리를 고른 경우에만 모델을 호출하고 네 장 또는 여덟 장을 반환한다", async () => {
    const four = await runLocalIllustrationOperation({ tool: "separate-layers", sourceDataUrl: SOURCE, options });
    expect(four.layers).toHaveLength(4);
    expect(four.resampling).toBe("nearest");
    expect(mocks.foreground).not.toHaveBeenCalled();
    const eight = await runLocalIllustrationOperation({ tool: "separate-layers", sourceDataUrl: SOURCE, options: { ...options, separateBackground: true } });
    expect(eight.layers).toHaveLength(8);
    expect(eight.resampling).toBe("nearest");
    expect(eight.note).toContain("근사 레이어");
    expect(mocks.foreground).toHaveBeenCalledOnce();
  });

  it("배경 분리 출력 예산은 모델 로딩 전에 검사한다", async () => {
    mocks.decode.mockResolvedValue({ width: 2048, height: 1025, data: new Uint8ClampedArray(2048 * 1025 * 4) });
    await expect(runLocalIllustrationOperation({ tool: "separate-layers", sourceDataUrl: SOURCE, options: { ...options, separateBackground: true } }))
      .rejects.toThrow("안전 한도");
    expect(mocks.foreground).not.toHaveBeenCalled();
  });

  it("명암은 원본 크기의 세 레이어와 실제 혼합 모드로 반환한다", async () => {
    const result = await runLocalIllustrationOperation({ tool: "shading", sourceDataUrl: SOURCE, options });
    expect(result.layers.map(layer => layer.blendMode)).toEqual(["screen", "multiply", "normal"]);
    expect(result.layers.every(layer => layer.width === 2 && layer.height === 2)).toBe(true);
    expect(result.note).toContain("실루엣");
    expect(result.resampling).toBeUndefined();
    expect(mocks.upscale).not.toHaveBeenCalled();
  });

  it("4배 모델 결과의 PNG 실제 해상도를 유지하고 검증한 비트맵을 해제한다", async () => {
    const result = await runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options });
    expect(result.model).toBe("Real-ESRGAN");
    expect(result.resampling).toBeUndefined();
    expect(result.layers[0]).toMatchObject({ width: 8, height: 8, dataUrl: large.dataUrl });
    expect(mocks.nanopixel).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it("4배 모델이 없을 때만 보간을 사용하며 처리 방식을 명시한다", async () => {
    const original = source(); mocks.decode.mockResolvedValue(original);
    mocks.upscale.mockRejectedValue(new Error("모델을 열 수 없음"));
    const result = await runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options });
    expect(result.model).toBe("nanopixel");
    expect(result.note).toContain("AI 확대 모델을 실행하지 못해");
    expect(mocks.nanopixel).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 2, 2, expect.objectContaining({ scale: 4, paperReliefStrength: 0, granulationStrength: 0 }));
    expect(mocks.nanopixel.mock.calls[0][0]).not.toBe(original.data);
    expect(mocks.nanopixel.mock.calls[0][0]).toEqual(original.data);
  });

  it("생성형 AI를 꺼 두면 4배 모델을 부르지 않고 보간으로 확대하며, 모델이 고장 났다고 하지 않는다", async () => {
    setGenerativeAiOn(false);
    const result = await runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options });
    expect(mocks.upscale).not.toHaveBeenCalled();
    expect(mocks.nanopixel).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 2, 2, expect.objectContaining({ scale: 4 }));
    expect(result.model).toBe("nanopixel"); expect(result.note).toContain("생성형 AI를 꺼 두어서"); expect(result.note).not.toContain("실행하지 못해");
  });

  it("생성형 AI를 꺼 두어도 배경 제거와 입체 명암은 그대로 된다", async () => {
    setGenerativeAiOn(false);
    mocks.readPixels.mockResolvedValue({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(220) });
    expect((await runLocalIllustrationOperation({ tool: "remove-background", sourceDataUrl: SOURCE, options })).model).toBe("U-2-Netp");
    expect((await runLocalIllustrationOperation({ tool: "shading", sourceDataUrl: SOURCE, options })).layers).toHaveLength(3);
    expect(mocks.foreground).toHaveBeenCalledOnce();
  });

  it("2배 보간은 4배 모델을 호출하지 않는다", async () => {
    mocks.nanopixel.mockResolvedValue({ width: 4, height: 4, dataUrl: png(source(4, 4)) });
    const result = await runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options: { ...options, upscaleFactor: 2 } });
    expect(result.layers[0]).toMatchObject({ width: 4, height: 4 });
    expect(result.model).toBe("nanopixel");
    expect(mocks.upscale).not.toHaveBeenCalled();
  });

  it("출력 16MP 제한은 엔진 실행보다 먼저 검사한다", async () => {
    mocks.decode.mockResolvedValue(source(1025, 1025));
    await expect(runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options })).rejects.toThrow("안전 한도");
    expect(mocks.upscale).not.toHaveBeenCalled();
    expect(mocks.nanopixel).not.toHaveBeenCalled();
  });

  it("잘못된 응답 크기와 PNG 헤더는 모델 실패로 숨겨 재실행하지 않는다", async () => {
    mocks.upscale.mockResolvedValueOnce({ ...large, width: 9 });
    await expect(runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options })).rejects.toThrow("배율");
    mocks.upscale.mockResolvedValueOnce({ ...large, dataUrl: png(source(4, 4)) });
    await expect(runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options })).rejects.toThrow("헤더");
    expect(mocks.nanopixel).not.toHaveBeenCalled();
  });

  it("AbortError는 보간 재시도를 하지 않고 그대로 전달한다", async () => {
    mocks.upscale.mockRejectedValue(new DOMException("중단", "AbortError"));
    await expect(runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options })).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.nanopixel).not.toHaveBeenCalled();
    const controller = new AbortController(); controller.abort();
    mocks.decode.mockClear();
    await expect(runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options, signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.decode).not.toHaveBeenCalled();
  });

  it("취소 뒤 늦게 완료된 모델 결과는 검증·반환하지 않는다", async () => {
    let finish: ((image: typeof large) => void) | undefined;
    mocks.upscale.mockImplementation(() => new Promise<typeof large>((resolve) => { finish = resolve; }));
    const controller = new AbortController();
    const pending = runLocalIllustrationOperation({ tool: "upscale", sourceDataUrl: SOURCE, options, signal: controller.signal });
    await vi.waitFor(() => expect(mocks.upscale).toHaveBeenCalledOnce());
    controller.abort();
    if (!finish) throw new Error("모델 대기 함수가 준비되지 않음");
    finish(large);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.nanopixel).not.toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it("청색 스케치 변환은 투명 픽셀을 유지하면서 윤곽과 어두운 획을 #3B82C4 톤으로 강조한다", async () => {
    const input: IllustrationRaster = {
      width: 3,
      height: 1,
      data: new Uint8ClampedArray([
        0, 0, 0, 0,
        255, 255, 255, 255,
        0, 0, 0, 255,
      ]),
    };
    const before = input.data.slice();
    mocks.decode.mockResolvedValue(input);
    const result = await runLocalIllustrationOperation({ tool: "blue-sketch", sourceDataUrl: SOURCE, options });
    expect(result.model).toBe("blue-pencil sketch");
    expect(result.layers).toHaveLength(1);
    expect(result.layers[0]).toMatchObject({ name: "청색 스케치", blendMode: "multiply", width: 3, height: 1 });
    const encoded: IllustrationRaster = mocks.encode.mock.calls[0][0];
    expect([...encoded.data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    const edgeR = encoded.data[4], edgeG = encoded.data[5], edgeB = encoded.data[6];
    expect(edgeB).toBeGreaterThan(edgeG);
    expect(edgeG).toBeGreaterThan(edgeR);
    expect(edgeR).toBeLessThan(255);
    expect([...encoded.data.subarray(8, 12)]).toEqual([0x3b, 0x82, 0xc4, 255]);
    expect(input.data).toEqual(before);
    expect(mocks.foreground).not.toHaveBeenCalled();
    expect(mocks.upscale).not.toHaveBeenCalled();
  });

  it("청색 제거 선화 정리는 b - max(r, g) > 28 픽셀과 흰 배경을 투명화하고 선화를 #1E1C24로 남긴다", async () => {
    const input: IllustrationRaster = {
      width: 5,
      height: 1,
      data: new Uint8ClampedArray([
        0x3b, 0x82, 0xc4, 255,
        80, 100, 129, 255,
        80, 100, 128, 255,
        255, 255, 255, 255,
        20, 20, 24, 255,
      ]),
    };
    const before = input.data.slice();
    mocks.decode.mockResolvedValue(input);
    const result = await runLocalIllustrationOperation({ tool: "clean-lineart", sourceDataUrl: SOURCE, options });
    expect(result.model).toBe("blue-suppression lineart");
    expect(result.layers).toHaveLength(1);
    expect(result.layers[0]).toMatchObject({ name: "정리 선화", blendMode: "normal", width: 5, height: 1 });
    const encoded: IllustrationRaster = mocks.encode.mock.calls[0][0];
    expect([...encoded.data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    expect([...encoded.data.subarray(4, 8)]).toEqual([0, 0, 0, 0]);
    expect([...encoded.data.subarray(8, 12)]).toEqual([0x1e, 0x1c, 0x24, 255]);
    expect([...encoded.data.subarray(12, 16)]).toEqual([0, 0, 0, 0]);
    expect([...encoded.data.subarray(16, 20)]).toEqual([0x1e, 0x1c, 0x24, 255]);
    expect(input.data).toEqual(before);
    expect(mocks.foreground).not.toHaveBeenCalled();
    expect(mocks.upscale).not.toHaveBeenCalled();
  });
});

describe("입력과 결과 이미지의 서로 다른 예산", () => {
  it("72MiB 결과 예산은 16MiB 입력 제한과 구분한다", () => {
    expect(ILLUSTRATION_MAX_RESULT_BYTES).toBe(72 * 1024 * 1024);
    const metadata = Buffer.concat([Buffer.from("note\0"), Buffer.alloc(16 * 1024 * 1024, 65)]);
    const result = png(source(1, 1), metadata);
    expect(() => inspectIllustrationDataUrl(result)).toThrow("16MiB");
    expect(inspectIllustrationOutputImage(result, 1, 1).type).toBe("image/png");
  });

  it("범위 밖 출력 차원·외부 URL·과도한 base64는 디코딩 전에 거절한다", () => {
    expect(() => inspectIllustrationOutputImage(large.dataUrl, 4097, 4096)).toThrow("안전 한도");
    expect(() => inspectIllustrationOutputImage("https://example.com/result.png", 1, 1)).toThrow("PNG");
    expect(() => inspectIllustrationOutputImage("data:image/png;base64," + "A".repeat(100_663_300), 1, 1)).toThrow("72MiB");
  });

  it("디코더가 다른 크기를 반환하면 비트맵을 닫고 거절한다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 9, height: 8, close: mocks.close }));
    await expect(verifyIllustrationOutputImage(large.dataUrl, 8, 8)).rejects.toThrow("실제 크기");
    expect(mocks.close).toHaveBeenCalledOnce();
  });
});
