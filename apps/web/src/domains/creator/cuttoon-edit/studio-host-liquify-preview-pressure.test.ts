import { expect, it, vi } from "vitest";

import { holdLiquifyPressure } from "../liquify/studio-liquify-pressure";
import { runStudioLiquifyLivePreviewPump, type RunStudioLiquifyLivePreviewPumpInput } from "./studio-host-liquify-and-selection-pointer-helpers";

const bake = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => null));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({ createStudioPixelEditCanvas: vi.fn() }));
vi.mock("../project/page-editor-runtime-loaders", () => ({
  loadStudioLiquifyBrowserRuntime: async () => ({ bakeLiquifyStrokeToCanvas: bake, bakeLiquifyStrokeRoiPreview: bake }),
  loadStudioPixelEditBrushRuntime: async () => ({
    loadStudioRetouchSourceImage: async () => ({}), studioRetouchSourceDimensions: () => ({ width: 100, height: 80 }),
  }),
}));

it("리퀴파이 미리보기도 저장할 때와 같은 필압 규칙으로 그린다", async () => {
  const input = {
    liquifyPreviewBusyRef: { current: false }, liquifyPreviewPendingRef: { current: true }, liquifyPreviewTokenRef: { current: 0 },
    liquifyPreviewSourceRef: { current: null }, liquifyPreviewImageRef: { current: {} },
    activeElementsRef: { current: [{ id: "img", type: "image", src: "그림", width: 100, height: 80 }] },
    liquifyDragRef: {
      current: {
        elId: "img", mode: "push", pointerId: 1, pointerType: "pen", frame: { x: 0, y: 0, width: 100, height: 80 },
        points: [{ x: 0.1, y: 0.5, pressure: 0 }, { x: 0.9, y: 0.5, pressure: 1 }],
      },
    },
    liquifyRadius: 20, liquifyStrength: 50, liquifyPressure: holdLiquifyPressure(),
  } as unknown as RunStudioLiquifyLivePreviewPumpInput;
  await runStudioLiquifyLivePreviewPump(input);
  const [, , , points, , , , options] = bake.mock.calls[0]!;
  expect((points as { pressure?: number }[]).map(({ pressure }) => pressure)).toEqual([0.3, 1]);
  expect(options).toMatchObject({ pressureAffectsStrength: true });
});
