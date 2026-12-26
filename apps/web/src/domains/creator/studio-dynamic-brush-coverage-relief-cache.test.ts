import { createHash } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { mark, RecordingDestination } from "./__fixtures__/studio-brush-coverage.test-fixture";
import { cycleStudioTactileReliefMode, resetStudioTactileReliefRuntimeForTests, setStudioTactileReliefMode } from "./brush/studio-tactile-physical-relief-runtime";
import {
  disposeStudioDynamicCoverageCommittedCache,
  renderStudioDynamicBrushCoverage,
  studioDynamicCoverageCommittedCacheStats,
  type StudioCoverageSurface,
} from "./studio-dynamic-brush-coverage-renderer";

interface RasterCanvas {
  getContext(kind: "2d"): CanvasRenderingContext2D;
  dispose(): void;
}
interface RasterRuntime { MakeCanvas(width: number, height: number): RasterCanvas }
let skia: RasterRuntime;
const disposals: (() => void)[] = [];
beforeAll(async () => {
  const specifier = "@toonstudio/studio-engine-skia/node";
  const loader = await import(/* @vite-ignore */ specifier) as { loadCanvasKitNode(): Promise<RasterRuntime> };
  skia = await loader.loadCanvasKitNode();
});
afterEach(() => {
  disposeStudioDynamicCoverageCommittedCache();
  resetStudioTactileReliefRuntimeForTests();
  for (const dispose of disposals.splice(0)) dispose();
});

function fixture(brushId: string) {
  const marks = [
    mark({ x: 35, y: 35, radiusX: 15, radiusY: 11, alpha: 0.88, color: "#b26b49" }),
    mark({ x: 45, y: 41, radiusX: 12, radiusY: 9, alpha: 0.78, color: "#b26b49" }),
  ];
  let allocations = 0;
  const factory = (width: number, height: number): StudioCoverageSurface => {
    const canvas = skia.MakeCanvas(width, height);
    disposals.push(() => canvas.dispose());
    allocations += 1;
    return { width, height, getContext: () => canvas.getContext("2d") } as unknown as StudioCoverageSurface;
  };
  return {
    allocations: () => allocations,
    draw(cache = true) {
      const destination = new RecordingDestination();
      const tiles: string[] = [];
      destination.drawImage = (source) => {
        const surface = source as StudioCoverageSurface;
        const context = surface.getContext("2d");
        if (!context) throw new Error("Coverage surface unavailable");
        const pixels = context.getImageData(0, 0, surface.width, surface.height);
        tiles.push(createHash("sha256").update(pixels.data).digest("hex"));
      };
      const result = renderStudioDynamicBrushCoverage(destination, marks, {
        activeDraft: false, opacity: 1, brushId, surfaceFactory: factory,
        ...(cache ? { committedCacheKey: brushId } : {}),
      });
      expect(result).toMatchObject({ status: "rendered", tileCount: 1 });
      expect(tiles).toHaveLength(1);
      return tiles[0];
    },
  };
}

describe("커밋 브러시의 실물 질감 캐시", () => {
  it("유화는 모드마다 실제 새 Skia 타일과 같고 원래 모드로 돌아오면 원래 픽셀을 복원한다", () => {
    const oil = fixture("oil");
    const original = oil.draw();
    expect(oil.allocations()).toBe(1);
    expect(oil.draw()).toBe(original);
    expect(oil.allocations()).toBe(1);

    expect(cycleStudioTactileReliefMode()).toBe("sculpted");
    const sculpted = oil.draw();
    expect(sculpted).not.toBe(original);
    expect(sculpted).toBe(oil.draw(false));
    expect(oil.allocations()).toBe(3);
    expect(oil.draw()).toBe(sculpted);
    expect(oil.allocations()).toBe(3);

    expect(cycleStudioTactileReliefMode()).toBe("vivid");
    const vivid = oil.draw();
    expect(vivid).not.toBe(sculpted);
    expect(vivid).toBe(oil.draw(false));
    expect(oil.draw()).toBe(vivid);
    expect(oil.allocations()).toBe(5);
    expect(cycleStudioTactileReliefMode()).toBe("off");
    expect(oil.draw()).toBe(original);
    expect(studioDynamicCoverageCommittedCacheStats().entries).toBe(1);
  });

  it("질감 적용 대상이 아닌 선화 펜은 모드를 바꾸어도 기존 타일을 그대로 재사용한다", () => {
    const pen = fixture("gpen");
    const original = pen.draw();
    setStudioTactileReliefMode("vivid");
    expect(pen.draw()).toBe(original);
    setStudioTactileReliefMode("sculpted");
    expect(pen.draw()).toBe(original);
    expect(pen.allocations()).toBe(1);
  });
});
