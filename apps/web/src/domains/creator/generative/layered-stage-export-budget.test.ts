import { describe, expect, it } from "vitest";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";
import { exportWorkbenchToLayeredPsd } from "./layered-stage-storage-and-psd";

describe("편집 전에 합성 미리보기까지 계산하는 레이어 파일 예산", () => {
  it("4096 정방형에 작은 래스터는 내보낼 수 있지만 전체 크기 레이어를 추가하면 할당 전에 거절한다", () => {
    const document = { ...createInitialWorkbenchState(1, 1), canvasWidth: 4096, canvasHeight: 4096 };
    expect(assertWorkbenchLayeredExportFits(document)).toBeLessThan(128 * 1024 * 1024);
    expect(() => assertWorkbenchLayeredExportFits(document, [
      { kind: "raster", name: "새 레이어", width: 4096, height: 4096 },
    ])).toThrow(/128|크기|한도/u);
    expect(document.layers.every((layer) => layer.kind !== "raster" || layer.rgba.byteLength === 4)).toBe(true);
  });

  it("작은 원고의 사전 예산은 실제 PSB 바이트 수와 같고 PSD도 계속 내보낸다", () => {
    const document = createInitialWorkbenchState(2, 2);
    expect(assertWorkbenchLayeredExportFits(document)).toBe(exportWorkbenchToLayeredPsd(document, "psb").byteLength);
    expect(exportWorkbenchToLayeredPsd(document, "psd").byteLength).toBeLessThanOrEqual(assertWorkbenchLayeredExportFits(document));
  });
});
