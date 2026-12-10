import { afterEach, describe, expect, it, vi } from "vitest";
import { encodePublishRasterPng } from "../wasm64-publish-continuity-resilience/publish-raster-png";
import { inspectStudioBg3dBackplateImage, normalizeStudioBg3dBackplateUpload } from "./studio-bg3d-backplate-image";
import { hashStudioBg3dBackplateBytes, readStudioBg3dBackplateBytes, storeStudioBg3dBackplateBytes } from "./studio-bg3d-backplate-storage";
import type { StudioBg3dLibrariesAuthority, StudioBg3dLibraryBlobReceipt } from "./studio-bg3d-libraries-sqlite-opfs-authority";

const png = () => encodePublishRasterPng(new Uint8ClampedArray([200, 30, 60, 128]), 1, 1);
function memory() {
  let raw: string | null = null, writes = 0;
  const blobs = new Map<string, Uint8Array>();
  const readBlob = async (receipt: StudioBg3dLibraryBlobReceipt) => {
    const bytes = blobs.get(receipt.hash); if (!bytes) throw Error("CAS 누락"); return Uint8Array.from(bytes);
  };
  const authority: StudioBg3dLibrariesAuthority = {
    readBlob, readManifest: async () => raw,
    async mutate(slot, currentRefs, operation) {
      expect(slot).toBe("backplates"); currentRefs(raw);
      const result = await operation({ now: 123, currentRaw: raw, getBlob: readBlob, async putBlob(bytes, mime) {
        const hash = await hashStudioBg3dBackplateBytes(bytes); blobs.set(hash, Uint8Array.from(bytes)); return { hash, bytes: bytes.byteLength, mime };
      } });
      result.assertCurrent?.(); raw = result.nextRaw; writes += 1; return result.result;
    },
  };
  return { authority, blobs, raw: () => raw, writes: () => writes, setRaw: (value: string) => { raw = value; } };
}
afterEach(() => vi.unstubAllGlobals());
describe("배경 이미지의 예산·저장 무결성", () => {
  it("실제 PNG 헤더를 확인하고 SVG·잘린 JPEG·화소 폭탄을 디코드 전에 거부한다", () => {
    expect(inspectStudioBg3dBackplateImage(png())).toEqual({ mime: "image/png", width: 1, height: 1 });
    expect(() => inspectStudioBg3dBackplateImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toThrow();
    expect(() => inspectStudioBg3dBackplateImage(new Uint8Array([255, 216, 255, 192, ...new Array<number>(30).fill(0)]))).toThrow();
    const large = Uint8Array.from(png()); new DataView(large.buffer).setUint32(16, 8192); new DataView(large.buffer).setUint32(20, 8192);
    expect(() => inspectStudioBg3dBackplateImage(large)).toThrow("화소");
  });
  it("JPEG SOF에서 크기를 찾고 세그먼트의 범위를 검증한다", () => {
    const jpeg = new Uint8Array([255, 216, 255, 224, 0, 8, 0, 0, 0, 0, 0, 0, 255, 192, 0, 11, 8, 0, 2, 0, 3, 1, 1, 17, 0, 255, 217]);
    expect(inspectStudioBg3dBackplateImage(jpeg)).toEqual({ mime: "image/jpeg", width: 3, height: 2 });
    jpeg[4] = 255; expect(() => inspectStudioBg3dBackplateImage(jpeg)).toThrow();
  });
  it("바이트를 소유해 입력 변경을 차단하고 같은 이미지 저장은 해시 하나로 합친다", async () => {
    const f = memory(), bytes = png(), original = Uint8Array.from(bytes);
    const pending = storeStudioBg3dBackplateBytes(bytes, { authority: f.authority }); bytes.fill(0);
    const first = await pending, second = await storeStudioBg3dBackplateBytes(original, { authority: f.authority });
    expect(first).toEqual(second); expect(f.blobs.size).toBe(1);
    expect(await readStudioBg3dBackplateBytes(first, { authority: f.authority })).toEqual(original);
    const raw = f.raw(); expect(raw).not.toContain("data:image"); expect(raw?.match(/sha256:/gu)).toHaveLength(1);
  });
  it("잘린 바이트·변조 해시·누락 CAS를 성공한 복원으로 취급하지 않는다", async () => {
    const f = memory(), asset = await storeStudioBg3dBackplateBytes(png(), { authority: f.authority });
    f.blobs.set(asset.hash, new Uint8Array()); await expect(readStudioBg3dBackplateBytes(asset, { authority: f.authority })).rejects.toThrow("크기");
    const changed = Uint8Array.from(png()); changed[changed.length - 1] = 0;
    f.blobs.set(asset.hash, changed); await expect(readStudioBg3dBackplateBytes(asset, { authority: f.authority })).rejects.toThrow("참조");
    f.blobs.clear(); await expect(readStudioBg3dBackplateBytes(asset, { authority: f.authority })).rejects.toThrow("누락");
  });
  it("잘못된 복원 메타데이터·취소는 manifest를 쓰지 않는다", async () => {
    const f = memory(), source = memory(), asset = await storeStudioBg3dBackplateBytes(png(), { authority: source.authority });
    await expect(storeStudioBg3dBackplateBytes(png(), { authority: f.authority, expected: { ...asset, width: 2 } })).rejects.toThrow(TypeError);
    const controller = new AbortController(); controller.abort();
    await expect(storeStudioBg3dBackplateBytes(png(), { authority: f.authority, signal: controller.signal })).rejects.toThrow();
    expect(f.writes()).toBe(0);
  });
  it("보관 한도를 넘으면 기존 컷과 undo의 이미지 참조를 버리지 않고 실패한다", async () => {
    const f = memory(), source = memory(), asset = await storeStudioBg3dBackplateBytes(png(), { authority: source.authority });
    const assets = Array.from({ length: 128 }, (_, index) => ({ ...asset, hash: `sha256:${index.toString(16).padStart(64, "0")}` }));
    const before = JSON.stringify({ version: 1, assets }); f.setRaw(before);
    await expect(storeStudioBg3dBackplateBytes(png(), { authority: f.authority })).rejects.toThrow("보관 한도");
    expect(f.raw()).toBe(before); expect(f.writes()).toBe(0);
  });
  it("디코드 후 취소된 이미지 비트맵은 닫고 캔버스를 만들지 않는다", async () => {
    const controller = new AbortController(), close = vi.fn(), createElement = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => { controller.abort(); return { width: 1, height: 1, close }; });
    vi.stubGlobal("document", { createElement });
    await expect(normalizeStudioBg3dBackplateUpload(new Blob([Uint8Array.from(png())]), controller.signal)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce(); expect(createElement).not.toHaveBeenCalled();
  });
});
