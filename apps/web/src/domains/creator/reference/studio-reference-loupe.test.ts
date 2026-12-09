import { describe, expect, it } from "vitest";
import { DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW, type StudioReferenceBoardItem } from "../studio-reference-board";
import { createStudioReferenceLoupeFrame, studioReferenceColorSampleGeometry } from "./studio-reference-loupe";

function raster() {
  const data = new Uint8ClampedArray(20 * 20 * 4);
  for (let y = 0; y < 20; y += 1) for (let x = 0; x < 20; x += 1) data.set([x, y, 200, 255], (y * 20 + x) * 4);
  return { width: 20, height: 20, data };
}
const geometry = { boardWidth: 100, boardHeight: 100, centerX: 0.5, centerY: 0.5, frameWidth: 100, frameHeight: 100, zoom: 1, rotationDeg: 0, flipX: false, flipY: false };
const pointer = { clientX: 50, clientY: 50, pointerType: "mouse" };

describe("참고 원본 픽셀 확대경", () => {
  it("원본을 바꾸지 않고 정확한 중심색과 최대 11×11 픽셀만 복사한다", () => {
    const source = raster(); const before = source.data.slice();
    const frame = createStudioReferenceLoupeFrame(source, { x: 52.5, y: 52.5 }, geometry, pointer);
    expect(frame?.sample).toMatchObject({ hex: "#0a0ac8", rgba: [10, 10, 200, 255], averageRadius: 0 });
    expect(frame?.capture.imageData).toMatchObject({ width: 11, height: 11 });
    expect(frame?.capture.imageData.data).toHaveLength(121 * 4);
    expect(frame?.referenceLabel).toBe("X 10 · Y 10");
    expect(source.data).toEqual(before);
    expect(frame?.capture.imageData.data.buffer).not.toBe(source.data.buffer);
  });
  it("회전·반전·확대된 표시 위치를 같은 원본 정수 픽셀로 역변환한다", () => {
    const frame = createStudioReferenceLoupeFrame(raster(), { x: 53.75, y: 66.25 },
      { ...geometry, rotationDeg: 90, flipX: true, zoom: 0.5 }, pointer);
    expect(frame?.sample?.hex).toBe("#0308c8");
    expect(frame?.referenceLabel).toBe("X 3 · Y 8");
  });
  it("가장자리 확대는 원본 범위를 지키고 투명 픽셀도 빈 색으로 보여준다", () => {
    const source = raster(); source.data[3] = 0;
    const frame = createStudioReferenceLoupeFrame(source, { x: 0.1, y: 0.1 }, geometry, pointer);
    expect(frame?.sample).toBeNull();
    expect(frame?.capture.plan).toMatchObject({ x: 0, y: 0, width: 6, height: 6, sampleX: 0, sampleY: 0 });
    expect(frame?.referenceLabel).toBe("X 0 · Y 0");
  });
  it("object-contain 여백·잘못된 버퍼·포인터는 확대 이미지로 위장하지 않는다", () => {
    expect(createStudioReferenceLoupeFrame({ ...raster(), height: 10 }, { x: 50, y: 10 }, geometry, pointer)).toBeNull();
    expect(createStudioReferenceLoupeFrame({ ...raster(), data: new Uint8ClampedArray(4) }, { x: 50, y: 50 }, geometry, pointer)).toBeNull();
    expect(createStudioReferenceLoupeFrame(raster(), { x: 50, y: 50 }, geometry, { ...pointer, clientX: NaN })).toBeNull();
  });
  it("정수가 아닌 크기와 음수 크기를 유효한 RGBA 버퍼로 오인하지 않는다", () => {
    for (const dimensions of [{ width: 0.5, height: 20 }, { width: 20, height: 0.5 }, { width: -20, height: -20 }, { width: 0, height: 20 }]) {
      expect(createStudioReferenceLoupeFrame({ ...raster(), ...dimensions }, { x: 50, y: 50 }, geometry, pointer)).toBeNull();
    }
  });
  it("클릭과 확대경의 공통 기하가 표시용 불투명도·흑백을 샘플에 굽지 않는다", () => {
    const item: StudioReferenceBoardItem = { id: "ref", asset: { sha256: "sha256:" + "a".repeat(64) as `sha256:${string}`, width: 20, height: 20 },
      view: { ...DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW, opacity: 0.2, grayscale: true } };
    const sampleGeometry = studioReferenceColorSampleGeometry(item, item.view, { width: 100, height: 100 }, { width: 20, height: 20 }, raster());
    expect(sampleGeometry).toMatchObject({ frameWidth: 54, frameHeight: 54, centerX: 0.5, centerY: 0.5 });
    expect(createStudioReferenceLoupeFrame(raster(), { x: 50, y: 50 }, sampleGeometry, pointer)?.sample?.hex).toBe("#0a0ac8");
  });
});
