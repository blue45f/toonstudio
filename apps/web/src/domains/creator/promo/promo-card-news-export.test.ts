// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { Blob as NodeBlob } from "node:buffer";
import { zlibSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPromoCardNewsPack } from "./promo-card-news-bridge";
import { exportPromoCardNewsZip, renderPromoCardNewsPng } from "./promo-card-news-export";
import { emptyPromoProject } from "./promo-model";
import { promoCrc32, promoUnzip } from "./promo-zip";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("../canvas/studio-canvas-image-io", async (original) => ({
  ...await original<typeof import("../canvas/studio-canvas-image-io")>(), loadPixelEditImage: mocks.load,
}));

function concat(...values: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(values.reduce((sum, value) => sum + value.length, 0)); let offset = 0;
  for (const value of values) { output.set(value, offset); offset += value.length; } return output;
}
function chunk(name: string, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const data = concat(new TextEncoder().encode(name), bytes); const size = new Uint8Array(4); const crc = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.length); new DataView(crc.buffer).setUint32(0, promoCrc32(data));
  return concat(size, data, crc);
}
/** Valid encoded fixture; the Canvas boundary below is still mocked, not a browser render gate. */
function png(width: number, height: number): Blob {
  const header = new Uint8Array(13); const view = new DataView(header.buffer); view.setUint32(0, width); view.setUint32(4, height); header[8] = 8; header[9] = 2;
  const rows = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) rows.fill(120, y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1));
  return new Blob([concat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlibSync(rows)), chunk("IEND", new Uint8Array()))], { type: "image/png" });
}
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
const originalBlob = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "toBlob");
let canvases: HTMLCanvasElement[] = [];
const context = { globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "", textBaseline: "", textAlign: "", font: "",
  fillRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), measureText: (value: string) => ({ width: Array.from(value).length * 25 }) };
let loaded: HTMLImageElement[] = [];
beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("crypto", webcrypto); canvases = []; loaded = []; vi.clearAllMocks();
  mocks.load.mockImplementation(async () => {
    const image = document.createElement("img"); image.src = "data:image/png;base64,YQ==";
    Object.defineProperties(image, { naturalWidth: { value: 320 }, naturalHeight: { value: 192 } }); loaded.push(image); return image;
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function (this: HTMLCanvasElement) { canvases.push(this); return context; } });
  Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: function (this: HTMLCanvasElement, callback: BlobCallback, type: string) {
    expect(type).toBe("image/png"); callback(png(this.width, this.height));
  } });
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext);
  if (originalBlob) Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", originalBlob);
});

describe("카드뉴스 PNG·ZIP 실제 바이트 경계", () => {
  it("압축 바이트가 작아도 거대한 PNG 헤더는 디코더 호출 전에 거부한다", async () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const first = pack.slides[0]; if (!first) throw Error("fixture");
    const header = new Uint8Array(13); const view = new DataView(header.buffer);
    view.setUint32(0, 100_000); view.setUint32(4, 100_000); header[8] = 8; header[9] = 2;
    const tiny = concat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header));
    const previewImageSrc = `data:image/png;base64,${btoa(String.fromCharCode(...tiny))}`;
    await expect(renderPromoCardNewsPng({ ...pack, slides: [{ ...first, previewImageSrc }, ...pack.slides.slice(1)] }, 1)).rejects.toMatchObject({ code: "size" });
    expect(mocks.load).not.toHaveBeenCalled(); expect(context.drawImage).not.toHaveBeenCalled(); expect(canvases).toHaveLength(0);
  });

  it("실제 PNG의 헤더·MIME를 확인한 뒤 디코더를 열고 디코딩 결과도 다시 검사한다", async () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const first = pack.slides[0]; if (!first) throw Error("fixture");
    const bytes = new Uint8Array(await png(3, 2).arrayBuffer()); const encoded = btoa(String.fromCharCode(...bytes));
    const previewImageSrc = `data:image/png;base64,${encoded}`;
    await renderPromoCardNewsPng({ ...pack, slides: [{ ...first, previewImageSrc }, ...pack.slides.slice(1)] }, 1);
    expect(mocks.load).toHaveBeenCalledWith(previewImageSrc, undefined);
    mocks.load.mockClear();
    await expect(renderPromoCardNewsPng({ ...pack, slides: [{ ...first, previewImageSrc: `data:image/jpeg;base64,${encoded}` }, ...pack.slides.slice(1)] }, 1)).rejects.toMatchObject({ code: "source" });
    expect(mocks.load).not.toHaveBeenCalled();
    mocks.load.mockImplementationOnce(async () => {
      const image = document.createElement("img"); image.src = previewImageSrc;
      Object.defineProperties(image, { naturalWidth: { value: 100_000 }, naturalHeight: { value: 100_000 } }); loaded.push(image); return image;
    });
    await expect(renderPromoCardNewsPng({ ...pack, slides: [{ ...first, previewImageSrc }, ...pack.slides.slice(1)] }, 1)).rejects.toMatchObject({ code: "size" });
    expect(loaded.every((image) => !image.hasAttribute("src"))).toBe(true);
  });

  it.each(["ig-feed-4x5", "reels-shorts-9x16"] as const)("%s 출력의 PNG IHDR·해시·파일명과 선택 컷·문구를 연결한다", async (presetId) => {
    const pack = buildPromoCardNewsPack({ ...emptyPromoProject(), title: "내 원고", cta: "다음 화 보기" }, { presetId });
    const output = await renderPromoCardNewsPng(pack, 4);
    expect(output.width).toBe(1080); expect(output.height).toBe(pack.preset.height); expect(output.filename).toContain(`1080x${pack.preset.height}.png`);
    const bytes = await output.blob.arrayBuffer(); const view = new DataView(bytes);
    expect(view.getUint32(16)).toBe(1080); expect(view.getUint32(20)).toBe(pack.preset.height);
    const hash = Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(output.sha256).toBe(hash);
    expect(mocks.load).toHaveBeenCalledWith(pack.slides[3]?.previewImageSrc, undefined);
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(context.fillText.mock.calls.map((call) => call[0])).toContain("다음 화 보기");
    expect(canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
    expect(loaded.every((image) => !image.hasAttribute("src"))).toBe(true);
  });

  it("네 개의 PNG만 순서대로 완성한 뒤 manifest와 실제 ZIP을 만든다", async () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const before = JSON.stringify(pack); const progress = vi.fn();
    const output = await exportPromoCardNewsZip(pack, undefined, progress);
    const files = promoUnzip(new Uint8Array(await output.blob.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(["card-01-1080x1920.png", "card-02-1080x1920.png", "card-03-1080x1920.png", "card-04-1080x1920.png", "manifest.json"]);
    expect(progress.mock.calls.map((call) => call[0])).toEqual([1, 2, 3, 4]);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
    expect(manifest.cards).toEqual(output.cards); expect(manifest.sourceCards).toHaveLength(4);
    for (const card of output.cards) {
      const bytes = files[card.filename]; if (!bytes) throw Error("PNG missing");
      expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const hash = Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256", new Uint8Array(bytes))), (byte) => byte.toString(16).padStart(2, "0")).join("");
      expect(card.sha256).toBe(hash);
    }
    expect(JSON.stringify(pack)).toBe(before);
  });

  it("원격 URL·중복 번호·인코더 실패는 PNG나 부분 ZIP으로 성공하지 않는다", async () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const first = pack.slides[0]; if (!first) throw Error("fixture");
    await expect(renderPromoCardNewsPng({ ...pack, slides: [{ ...first, previewImageSrc: "https://untrusted.example/image.png" }, ...pack.slides.slice(1)] }, 1)).rejects.toMatchObject({ code: "source" });
    expect(mocks.load).not.toHaveBeenCalled();
    await expect(renderPromoCardNewsPng({ ...pack, slides: [first, first, ...pack.slides.slice(2)] }, 1)).rejects.toMatchObject({ code: "invalid" });
    Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: (callback: BlobCallback) => callback(new Blob(["not a PNG"], { type: "image/png" })) });
    const progress = vi.fn(); await expect(exportPromoCardNewsZip(pack, undefined, progress)).rejects.toMatchObject({ code: "encode" });
    expect(progress).not.toHaveBeenCalled(); expect(canvases.every((canvas) => canvas.width === 0)).toBe(true);
  });

  it("인코딩 중 취소하면 늦은 PNG를 버리고 캔버스와 디코딩 원본을 해제한다", async () => {
    const callbacks: BlobCallback[] = [];
    Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: (callback: BlobCallback) => { callbacks.push(callback); } });
    const controller = new AbortController(); const result = renderPromoCardNewsPng(buildPromoCardNewsPack(emptyPromoProject()), 1, controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(callbacks).toHaveLength(1)); controller.abort(); await rejected;
    expect(canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
    expect(loaded.every((image) => !image.hasAttribute("src"))).toBe(true);
    const callback = callbacks[0]; if (!callback) throw Error("encoder callback missing");
    callback(png(1080, 1920));
  });
});
