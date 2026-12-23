import { afterEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/shared/lib/toast-store";

import { applyImageFilters, buildImageFilters, registerStudioKonvaFilters, type ImageFilterFields, type KonvaLike } from "../render/studio-konva-filters";
import { createStudioFilterPackValues, studioFilterPackValuesToPatch } from "./studio-filter-pack";
import { announceStudioFilterSkipped, studioFilterTimeoutText } from "./studio-filter-skipped-notice";
import { studioFilterSkippedDuring } from "./studio-filter-skipped";
import { StudioImageFilterWorkerError } from "../workspace/image-filter-worker-error";

vi.mock("@/shared/lib/toast-store", () => ({ toast: vi.fn() }));

const registry = { Filters: {} } as KonvaLike;
registerStudioKonvaFilters(registry);

/** 모든 계열의 픽셀 한도(16,777,216)를 넘는 그림. */
const huge = { width: 4_100, height: 4_100, data: new Uint8ClampedArray(4_100 * 4_100 * 4) };

function skips(el: ImageFilterFields, execution: "direct" | "worker"): boolean {
  const { filters, attrs } = buildImageFilters(el, registry, execution);
  expect(filters.length).toBeGreaterThan(0);
  return studioFilterSkippedDuring(() => { applyImageFilters(huge, filters, attrs); });
}

describe("그림이 커서 건너뛴 필터", () => {
  afterEach(() => { vi.clearAllMocks(); });

  it.each([
    "lens-blur", "field-iris-blur", "tilt-shift-blur", "selective-gaussian-blur", "tileable-blur", "dust-scratches",
    "jpeg-artifact-reduction", "edge-aware-denoise", "stained-glass", "normal-map", "film-grain-pro",
  ] as const)("%s는 건너뛰었다고 적는다", (kind) => {
    const patch = studioFilterPackValuesToPatch(kind, createStudioFilterPackValues(kind, {}));
    expect(skips(patch, "worker")).toBe(true);
    expect(skips(patch, "direct")).toBe(true);
  });

  it("시간이 다 되어 멈췄을 때만 반경을 줄이라고 한다", () => {
    expect(studioFilterTimeoutText(new StudioImageFilterWorkerError("computeTimeout"))).toContain("줄여 보세요");
    expect(studioFilterTimeoutText(new StudioImageFilterWorkerError("workerExecutionFailed"))).toBeNull();
    expect(studioFilterTimeoutText(new Error("모듈을 불러오지 못했어요"))).toBeNull();
  });

  it("같은 말을 떠 있는 동안 한 번만 알린다", () => {
    announceStudioFilterSkipped(1_000);
    announceStudioFilterSkipped(3_000);
    expect(toast).toHaveBeenCalledOnce();
    announceStudioFilterSkipped(8_000);
    expect(toast).toHaveBeenCalledTimes(2);
  });
});
