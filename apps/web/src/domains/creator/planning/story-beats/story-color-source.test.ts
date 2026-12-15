import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeStoryColorBitmap, inspectStoryColorBytes, readStoryColorSource, storyColorBlobFromDataUrl, storyColorHash } from "./story-color-source";
import { STORY_COLOR_LIMITS } from "./story-color-model";
import { colorTestDeferred, colorTestLineart, colorTestPng, colorTestSource } from "./story-color-test-fixtures";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
describe("채색 실제 원본 해독 경계", () => {
  it("실제 PNG CRC·치수를 확인하고 원본 bytes와 SHA를 유지한다", async () => {
    const blob = colorTestPng(); const before = new Uint8Array(await blob.arrayBuffer());
    const bitmap: ImageBitmap = { width: 160, height: 80, close: vi.fn() }; const decode = vi.fn(async () => bitmap); vi.stubGlobal("createImageBitmap", decode);
    const source = await readStoryColorSource(blob, "원본.png");
    expect(source.blob).toBe(blob); expect(source.sha256).toBe(storyColorHash(before));
    expect(source.provenance).toEqual({ schemaVersion: 1, origin: "unknown", sourceSha256: source.sha256 });
    expect(inspectStoryColorBytes(before, "image/png")).toEqual({ width: 160, height: 80, mime: "image/png" });
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(before); expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith(blob, { imageOrientation: "none", colorSpaceConversion: "default", premultiplyAlpha: "none" });
  });
  it("PNG CRC 손상·SVG·허위 MIME·초과 해상도는 디코더 실행 전에 거부한다", async () => {
    const source = await colorTestSource(); const bytes = new Uint8Array(await source.blob.arrayBuffer()); const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
    const crcBroken = Uint8Array.from(bytes); crcBroken[29] ^= 1;
    await expect(readStoryColorSource(new Blob([crcBroken.buffer], { type: "image/png" }), "손상.png")).rejects.toThrow();
    await expect(readStoryColorSource(new Blob(["<svg></svg>"], { type: "image/svg+xml" }), "위조.svg")).rejects.toThrow();
    await expect(readStoryColorSource(new Blob([bytes.buffer], { type: "image/jpeg" }), "위조.jpg")).rejects.toThrow();
    const oversized = Uint8Array.from(bytes); new DataView(oversized.buffer).setUint32(16, STORY_COLOR_LIMITS.maxDimension + 1);
    await expect(readStoryColorSource(new Blob([oversized.buffer], { type: "image/png" }), "초과.png")).rejects.toThrow(/8192/u);
    expect(decode).not.toHaveBeenCalled();
  });
  it("12MiB 한도와 실제 픽셀 해독 불일치를 실패로 알린다", async () => {
    const source = await colorTestSource(); const close = vi.fn(); vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 80, height: 160, close })));
    await expect(decodeStoryColorBitmap(source)).rejects.toThrow(/실제 해독 크기/u); expect(close).toHaveBeenCalledTimes(1);
    await expect(readStoryColorSource(new Blob([new Uint8Array(STORY_COLOR_LIMITS.maxSourceBytes + 1)], { type: "image/png" }), "초과.png")).rejects.toThrow(/12MiB/u);
  });
  it("해독 중 취소는 즉시 거절하고 뒤늦게 완성된 ImageBitmap을 닫는다", async () => {
    const source = await colorTestSource(); const gate = colorTestDeferred<ImageBitmap>(); const decode = vi.fn(() => gate.promise); vi.stubGlobal("createImageBitmap", decode);
    const controller = new AbortController(); const result = decodeStoryColorBitmap(source, controller.signal);
    await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(1)); const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" }); controller.abort(); await rejected;
    const bitmap: ImageBitmap = { width: 160, height: 80, close: vi.fn() }; gate.resolve(bitmap); await Promise.resolve(); expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
  it("known-AI 원본 출처를 유지하고 다른 파일 해시를 가져오지 않는다", async () => {
    const source = await colorTestSource(colorTestLineart(), true); vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 160, height: 80, close() {} })));
    const read = await readStoryColorSource(source.blob, source.name, undefined, source.provenance); expect(read.provenance).toEqual(source.provenance);
    await expect(readStoryColorSource(source.blob, source.name, undefined, { schemaVersion: 1, origin: "ai-generated", sourceSha256: "0".repeat(64) })).rejects.toThrow(/해시/u);
  });
  it("클라우드 주소·blob URL·SVG data URL을 원고 이미지로 받아 외부 fetch하지 않는다", () => {
    for (const value of ["https://example.com/original.png", "blob:https://example.com/id", "data:image/svg+xml;base64,PHN2Zy8+"]) expect(() => storyColorBlobFromDataUrl(value)).toThrow();
  });
});
