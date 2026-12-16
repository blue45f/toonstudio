// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PathVerbIR } from "@toonstudio/studio-project-model";
import type { ImageEl } from "../studio-element-model";
import * as traceCore from "../studio-image-trace";
import { traceStudioRasterImageViaWorker } from "../workspace/image-trace-browser";

const cv = vi.hoisted(() => ({ path: vi.fn<() => Promise<{ path: { verbs: PathVerbIR[] }; contourCount: number; holeCount: number }>>() }));
vi.mock("../studio-opencv-selection", () => ({ maskToPathIR: cv.path }));
const image: ImageEl = { id: "tiny-budget-fixture", type: "image", src: "blob:fixture", x: 0, y: 0, width: 16, height: 16, rotation: 0 };
let pixels: Uint8ClampedArray;
function triangles(count: number): PathVerbIR[] {
  return Array.from({ length: count }, (_, index): PathVerbIR[] => [
    { v: "M", x: index * 3, y: 0 }, { v: "L", x: index * 3 + 2, y: 0 },
    { v: "L", x: index * 3 + 2, y: 2 }, { v: "Z" },
  ]).flat();
}
beforeEach(() => {
  pixels = new Uint8ClampedArray(16 * 16 * 4);
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
  cv.path.mockReset().mockResolvedValue({ path: { verbs: triangles(3) }, contourCount: 3, holeCount: 0 });
  vi.spyOn(traceCore, "tracePathVerbsToContours"); vi.spyOn(traceCore, "traceContoursToPieces");
  vi.stubGlobal("Image", function () {
    const element = document.createElement("img");
    Object.defineProperties(element, { naturalWidth: { value: 16 }, naturalHeight: { value: 16 }, src: {
      set: () => { queueMicrotask(() => element.dispatchEvent(new Event("load"))); },
    } }); return element;
  });
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: pixels }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    ((id: string) => id === "2d" ? context as unknown as CanvasRenderingContext2D : null) as typeof HTMLCanvasElement.prototype.getContext,
  );
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("윤곽 계층 조립 전에 적용하는 선택적 trace 입력 예산", () => {
  it.each([{ maxContours: 2, maxPoints: 30 }, { maxContours: 10, maxPoints: 8 }])(
    "%j 초과는 작은 PathIR 단계에서 좌표 변환·계층 조립 모두 실행하지 않는다", async (geometryBudget) => {
      await expect(traceStudioRasterImageViaWorker(image.src, image, "lineart", { executionMode: "direct", geometryBudget })).rejects.toThrow("복잡");
      expect(cv.path).toHaveBeenCalledOnce(); expect(traceCore.tracePathVerbsToContours).not.toHaveBeenCalled();
      expect(traceCore.traceContoursToPieces).not.toHaveBeenCalled();
    },
  );

  it("보고된 contour 수가 작아도 실제 verb의 개수를 검사한다", async () => {
    cv.path.mockResolvedValue({ path: { verbs: triangles(3) }, contourCount: 1, holeCount: 0 });
    await expect(traceStudioRasterImageViaWorker(image.src, image, "lineart", {
      executionMode: "direct", geometryBudget: { maxContours: 2, maxPoints: 30 },
    })).rejects.toThrow("복잡");
    expect(traceCore.traceContoursToPieces).not.toHaveBeenCalled();
  });

  it("예산 안의 실제 조각은 기존 엔진으로 조립하고 미지정 consumer는 기존 동작을 유지한다", async () => {
    const result = await traceStudioRasterImageViaWorker(image.src, image, "lineart", {
      executionMode: "direct", geometryBudget: { maxContours: 3, maxPoints: 9 },
    });
    expect(result.pieceCount).toBe(3); expect(result.svg).toContain("<path");
    expect(traceCore.traceContoursToPieces).toHaveBeenCalledOnce();
    await expect(traceStudioRasterImageViaWorker(image.src, image, "lineart", { executionMode: "direct" })).resolves.toMatchObject({ pieceCount: 3 });
    expect(traceCore.traceContoursToPieces).toHaveBeenCalledTimes(2);
  });

  it("색상 레이어별로 예산을 초기화하지 않고 합계를 제한한다", async () => {
    for (let pixel = 0; pixel < 256; pixel += 1) pixels[pixel * 4 + (pixel < 128 ? 0 : 2)] = 255;
    cv.path.mockResolvedValue({ path: { verbs: triangles(2) }, contourCount: 2, holeCount: 0 });
    await expect(traceStudioRasterImageViaWorker(image.src, image, "poster", {
      executionMode: "direct", geometryBudget: { maxContours: 3, maxPoints: 30 },
    })).rejects.toThrow("복잡");
    expect(cv.path).toHaveBeenCalledTimes(2); expect(traceCore.traceContoursToPieces).toHaveBeenCalledOnce();
  });

  it("대기 중 호출자가 옵션 객체를 바꾸어도 캡처한 요청 한도를 유지한다", async () => {
    const geometryBudget = { maxContours: 2, maxPoints: 30 };
    const pending = traceStudioRasterImageViaWorker(image.src, image, "lineart", { executionMode: "direct", geometryBudget });
    geometryBudget.maxContours = 100;
    await expect(pending).rejects.toThrow("복잡"); expect(traceCore.traceContoursToPieces).not.toHaveBeenCalled();
  });

  it.each([0, 1.5, Number.NaN])("잘못된 요청 한도 %s는 디코딩·OpenCV 전에 거절한다", async (maxContours) => {
    await expect(traceStudioRasterImageViaWorker(image.src, image, "lineart", {
      executionMode: "direct", geometryBudget: { maxContours, maxPoints: 30 },
    })).rejects.toThrow("한도");
    expect(cv.path).not.toHaveBeenCalled(); expect(traceCore.traceContoursToPieces).not.toHaveBeenCalled();
  });
});
