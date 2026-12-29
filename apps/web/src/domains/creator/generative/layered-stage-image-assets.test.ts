// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { assertGeneratedAssetDecodes, exportWorkbenchPng, generatedAssetBlob, inspectLayeredImageBytes, layerFromGeneratedAsset } from "./layered-stage-image-assets";
import { LAYERED_TEST_PNG, LAYERED_TEST_RIGHTS, layeredTestAsset } from "../../../../../../tests/fixtures/layered-stage";

const originalContext = HTMLCanvasElement.prototype.getContext;
const originalToBlob = HTMLCanvasElement.prototype.toBlob;
const close = vi.fn();
const decode = vi.fn();
const drawImage = vi.fn();
const bitmap = { width: 2, height: 2, close };
beforeEach(() => {
  vi.resetAllMocks();
  decode.mockResolvedValue(bitmap);
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({
    drawImage, putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
  }) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: originalContext });
  Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: originalToBlob });
});
const region = { kind: "rect", x: 10, y: 20, width: 8, height: 4 } as const;
const input = () => ({ asset: layeredTestAsset(), region, rights: LAYERED_TEST_RIGHTS, characterId: null });

describe("생성·가져온 이미지의 바이트와 캔버스 경계", () => {
  it("실제 PNG만 PNG Blob으로 저장하며 잘못 붙인 MIME은 거절한다", () => {
    const blob = generatedAssetBlob(layeredTestAsset());
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(atob(LAYERED_TEST_PNG).length);
    expect(() => generatedAssetBlob(layeredTestAsset({ contentType: "image/jpeg" }))).toThrow();
    expect(() => generatedAssetBlob(layeredTestAsset({ base64: "PGlmcmFtZT4=" }))).toThrow();
  });

  it("압축 이미지의 큰 캔버스와 손상된 PNG를 브라우저 디코딩 전에 거절한다", async () => {
    const bytes = Uint8Array.from(atob(LAYERED_TEST_PNG), (letter) => letter.charCodeAt(0));
    const huge = bytes.slice();
    new DataView(huge.buffer).setUint32(16, 16_385, false);
    expect(() => inspectLayeredImageBytes(huge, "image/png")).toThrow(/16,384/u);
    const broken = bytes.slice(); broken[broken.length - 1] ^= 1;
    const base64 = btoa(String.fromCharCode(...broken));
    await expect(layerFromGeneratedAsset({ ...input(), asset: layeredTestAsset({ base64 }) })).rejects.toThrow(/CRC/u);
    expect(decode).not.toHaveBeenCalled();
  });

  it("실제 디코딩 크기가 영수증과 다르면 비트맵을 해제하고 적용하지 않는다", async () => {
    decode.mockResolvedValue({ ...bitmap, width: 1 });
    await expect(layerFromGeneratedAsset(input())).rejects.toThrow(/실제 크기/u);
    expect(close).toHaveBeenCalledTimes(1);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it("선택 영역 안에 비율을 유지해 배치하며 실제 asset ID와 권한만 복사한다", async () => {
    const result = await layerFromGeneratedAsset(input());
    expect(drawImage).toHaveBeenCalledWith(bitmap, 2, 0, 4, 4);
    expect(result).toMatchObject({ x: 10, y: 20, width: 8, height: 4, sourceAssetId: "asset-lineart",
      commercialRights: LAYERED_TEST_RIGHTS });
    expect(result.rgba).toHaveLength(8 * 4 * 4);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("스케치 결과는 multiply 혼합으로, 군중 결과는 배경 단계의 군중 · <id> 이름으로 배치한다", async () => {
    const sketchLayer = await layerFromGeneratedAsset({
      ...input(),
      asset: layeredTestAsset({ id: "asset_sketch_12345678", stage: "sketch" }),
    });
    expect(sketchLayer).toMatchObject({
      stage: "sketch",
      blendMode: "multiply",
      name: "스케치 · 12345678",
    });

    const crowdLayer = await layerFromGeneratedAsset({
      ...input(),
      asset: layeredTestAsset({ id: "asset_crowd_abcdef12", stage: "crowd" }),
    });
    expect(crowdLayer).toMatchObject({
      stage: "background",
      blendMode: "normal",
      name: "군중 · abcdef12",
    });
  });

  it("그리기 실패도 거부하고 비트맵을 해제한다", async () => {
    drawImage.mockImplementation(() => { throw new Error("draw failed"); });
    await expect(layerFromGeneratedAsset(input())).rejects.toThrow("draw failed");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it.each([null, new Blob(["wrong"], { type: "image/jpeg" })])("PNG 인코딩 실패나 다른 형식을 성공으로 반환하지 않는다", async (blob) => {
    Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true,
      value: (callback: BlobCallback) => callback(blob) });
    await expect(exportWorkbenchPng(createInitialWorkbenchState(1, 1))).rejects.toThrow(/PNG/u);
  });
});


it("캐릭터 이미지도 실제 브라우저 디코딩 실패를 숨기지 않는다", async () => {
  decode.mockRejectedValueOnce(new Error("native decode failed"));
  await expect(assertGeneratedAssetDecodes(layeredTestAsset())).rejects.toThrow("native decode failed");
  expect(close).not.toHaveBeenCalled();
  await expect(assertGeneratedAssetDecodes(layeredTestAsset())).resolves.toBeUndefined();
  expect(close).toHaveBeenCalledTimes(1);
});

it("캐릭터 이미지 디코딩 중 취소하면 비트맵을 해제하고 등록을 거부한다", async () => {
  const controller = new AbortController();
  decode.mockImplementationOnce(async () => { controller.abort(); return bitmap; });
  await expect(assertGeneratedAssetDecodes(layeredTestAsset(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(close).toHaveBeenCalledTimes(1);
});
