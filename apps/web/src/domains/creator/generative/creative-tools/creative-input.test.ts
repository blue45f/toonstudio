// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { CREATIVE_INPUT_LIMITS, assertCreativeReferenceTotal, readCreativeReference, resizeCreativeImage } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const source: CreativeReference = { id: "source", name: "original.png", kind: "image", role: "source", dataUrl: `data:image/png;base64,${PNG}`, width: 999, height: 999 };
const images: HTMLImageElement[] = [];
const created: Blob[] = [];
const revoked = vi.fn();
let autoLoad = true;
function bytes(base64 = PNG): Uint8Array<ArrayBuffer> { return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)); }

beforeEach(() => {
  images.length = 0; created.length = 0; revoked.mockReset(); autoLoad = true;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) { created.push(blob); return `blob:fixture-${created.length}`; }
    static revokeObjectURL = revoked;
  });
  vi.stubGlobal("Image", function () {
    const image = document.createElement("img"); images.push(image);
    Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 200 }, src: {
      get: () => image.getAttribute("src") ?? "",
      set: (value: string) => { image.setAttribute("src", value); if (value && autoLoad) queueMicrotask(() => image.dispatchEvent(new Event("load"))); },
    } });
    return image;
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (this: HTMLMediaElement) {
    if (!this.getAttribute("src")) return;
    Object.defineProperty(this, "duration", { configurable: true, value: 12 });
    if (this instanceof HTMLVideoElement) Object.defineProperties(this, { videoWidth: { value: 640 }, videoHeight: { value: 360 } });
    queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("제작 원본의 로컬 파일 검증", () => {
  it("원본 바이트를 보존하고 파일명·표시 metadata 대신 디코더의 실제 크기를 사용한다", async () => {
    const file = new File([bytes()], "original.png", { type: "image/png" });
    const result = await readCreativeReference(file, "reference");
    expect(result).toMatchObject({ name: file.name, kind: "image", role: "reference", width: 400, height: 200, dataUrl: source.dataUrl });
    expect(result.id).toBeTruthy(); expect(result.durationSec).toBeUndefined();
    expect(revoked).toHaveBeenCalledWith("blob:fixture-1"); expect(images[0]?.getAttribute("src")).toBeNull();
  });
  it("MIME가 비어 있어도 서명을 읽고, 표시 MIME 위장·비지원·과대 이미지는 디코드 전에 거절한다", async () => {
    await expect(readCreativeReference(new File([bytes()], "without-mime"), "source")).resolves.toMatchObject({ kind: "image" });
    const before = images.length;
    await expect(readCreativeReference(new File([bytes()], "forged.mp4", { type: "video/mp4" }), "source")).rejects.toThrow("실제 바이트");
    await expect(readCreativeReference(new File(["<svg />"], "not.png", { type: "image/png" }), "source")).rejects.toThrow("PNG");
    const bomb = bytes(); new DataView(bomb.buffer).setUint32(16, 8193);
    await expect(readCreativeReference(new File([bomb], "large.png", { type: "image/png" }), "source")).rejects.toThrow("8192");
    expect(images).toHaveLength(before);
  });
  it("원본 파일의 최대 크기와 빈 파일을 읽기 전에 검사한다", async () => {
    const large = new File([bytes()], "large.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: CREATIVE_INPUT_LIMITS.videoBytes + 1 });
    await expect(readCreativeReference(large, "source")).rejects.toThrow("용량");
    expect(created).toHaveLength(0);
    await expect(readCreativeReference(new File([], "empty.png"), "source")).rejects.toThrow("비어");
  });
  it("영상의 실제 길이·치수를 읽고 프레임·마스크 역할에는 영상을 허용하지 않는다", async () => {
    const mp4 = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 105, 115, 111, 50, 109, 112, 52, 49]);
    const file = new File([mp4], "clip.mp4", { type: "video/mp4" });
    await expect(readCreativeReference(file, "reference")).resolves.toMatchObject({ kind: "video", durationSec: 12, width: 640, height: 360 });
    await expect(readCreativeReference(file, "last-frame")).rejects.toThrow("이미지만");
    expect(revoked).toHaveBeenCalledOnce();
  });
  it("WAV 원본의 MIME 별칭을 표준화하고 유한한 실제 길이를 사용한다", async () => {
    const wav = Uint8Array.from([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32]);
    const result = await readCreativeReference(new File([wav], "voice.wav", { type: "audio/x-wav" }), "reference");
    expect(result).toMatchObject({ kind: "audio", durationSec: 12 }); expect(result.dataUrl.startsWith("data:audio/wav;base64,")).toBe(true);
    expect(result.width).toBeUndefined();
  });
  it("미리 취소한 요청과 이미지 디코드 중 취소 모두 이후 결과를 내보내지 않고 객체 주소를 해제한다", async () => {
    const aborted = new AbortController(); aborted.abort();
    await expect(readCreativeReference(new File([bytes()], "source.png"), "source", aborted.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(created).toHaveLength(0);
    autoLoad = false; const controller = new AbortController();
    const pending = readCreativeReference(new File([bytes()], "source.png"), "source", controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => expect(images).toHaveLength(1)); controller.abort(); await rejection;
    expect(revoked).toHaveBeenCalledOnce(); expect(images[0]?.getAttribute("src")).toBeNull();
    images[0]?.dispatchEvent(new Event("load")); expect(created).toHaveLength(1);
  });
  it("합산 크기를 원본 바이트로 계산하고 64MiB 초과와 잘못된 base64를 거절한다", () => {
    const payload = `${"A".repeat(Math.ceil(CREATIVE_INPUT_LIMITS.imageBytes / 3) * 4 - 1)}=`;
    const large = { ...source, dataUrl: `data:image/png;base64,${payload}` };
    expect(() => assertCreativeReferenceTotal(Array.from({ length: 8 }, () => large))).not.toThrow();
    expect(() => assertCreativeReferenceTotal(Array.from({ length: 9 }, () => large))).toThrow("64MiB");
    expect(() => assertCreativeReferenceTotal([{ ...source, dataUrl: "data:image/png;base64,not valid" }])).toThrow("인코딩");
  });
});

describe("원본을 보존하는 정확한 크기 변경", () => {
  function canvasFixture() {
    const calls: { width: number; height: number; mime: string | undefined }[] = [];
    const context = { clearRect: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: "low" };
    // jsdom에는 픽셀 렌더러가 없어 이 테스트가 사용하는 메서드만 제공한다.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) => contextId === "2d" ? context as unknown as CanvasRenderingContext2D : null) as typeof HTMLCanvasElement.prototype.getContext,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, mime) {
      calls.push({ width: this.width, height: this.height, mime }); callback(new Blob([bytes()], { type: "image/png" }));
    });
    return { context, calls };
  }
  it("contain은 목표 크기의 투명 PNG 캔버스 중앙에 원본을 맞춘다", async () => {
    const { context, calls } = canvasFixture(); const before = { ...source };
    const result = await resizeCreativeImage(source, 100, 100, "contain");
    expect(calls).toEqual([{ width: 100, height: 100, mime: "image/png" }]);
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(context.drawImage).toHaveBeenCalledWith(images[0], 0, 25, 100, 50);
    expect(result).toMatchObject({ name: "original-resized.png", kind: "image" }); expect(result.blob.type).toBe("image/png");
    expect(source).toEqual(before); expect(images[0]?.getAttribute("src")).toBeNull();
  });
  it("cover는 비율을 보존해 중앙을 잘라 채우며 무제한·분수 해상도를 거절한다", async () => {
    const { context } = canvasFixture(); await resizeCreativeImage(source, 100, 100, "cover");
    expect(context.drawImage).toHaveBeenCalledWith(images[0], -50, 0, 200, 100);
    for (const [width, height] of [[0, 100], [100.5, 100], [8192, 8192], [Number.NaN, 100]]) {
      await expect(resizeCreativeImage(source, width ?? 0, height ?? 0, "contain")).rejects.toThrow("8192");
    }
    expect(images).toHaveLength(1);
  });
  it("PNG 인코딩 중 취소는 늦은 결과를 버린다", async () => {
    canvasFixture(); let finish: BlobCallback | undefined;
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => { finish = callback; });
    const controller = new AbortController(); const pending = resizeCreativeImage(source, 100, 100, "cover", controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => expect(finish).toBeTypeOf("function")); controller.abort(); await rejection;
    finish?.(new Blob([bytes()], { type: "image/png" })); expect(images[0]?.getAttribute("src")).toBeNull();
  });
});
