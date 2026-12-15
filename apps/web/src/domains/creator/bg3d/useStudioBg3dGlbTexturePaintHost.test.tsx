// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStudioBg3dGlbTexturePaintHost } from "./useStudioBg3dGlbTexturePaintHost";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dModelTexturePaint } from "./studio-bg3d-glb-texture-paint";

vi.mock("./bg3d-model-library", () => ({ getStoredBg3dModel: vi.fn(async () => null) }));
afterEach(cleanup);
const paint: StudioBg3dModelTexturePaint = { version: 1, targets: [{ targetKey: "mesh-0", paint: { version: 1,
  strokes: [{ color: "#111827", size: 0.04, opacity: 1, points: [[0.1, 0.1]] }] } }] };

describe("GLB 페인트 호스트의 동기 장면 잠금", () => {
  it("렌더 전에 돌리 줌이 시작되면 모드 진입과 패널 덮어쓰기를 차단하고 종료는 허용한다", async () => {
    let blocked = false;
    const hook = renderHook(() => {
      const [models, setCustomModels] = useState<BgCustomModelInstance[]>([{ id: "instance", modelId: "stored", position: [0, 0, 0],
        rotation: [0, 0, 0], scale: [1, 1, 1], modelTexturePaint: paint }]);
      const bag = useStudioBg3dGlbTexturePaintHost({ instance: models[0] ?? null, setCustomModels, cachedRoot: null, isBlocked: () => blocked });
      return { models, bag };
    });
    await act(async () => { await Promise.resolve(); });
    blocked = true;
    act(() => { hook.result.current.bag.onPaintActiveChange(true); hook.result.current.bag.onPaintChange("instance", null); });
    expect(hook.result.current.bag.paintActive).toBe(false); expect(hook.result.current.models[0]?.modelTexturePaint).toBe(paint);
    blocked = false; act(() => hook.result.current.bag.onPaintActiveChange(true)); expect(hook.result.current.bag.paintActive).toBe(true);
    blocked = true; act(() => hook.result.current.bag.onPaintActiveChange(false)); expect(hook.result.current.bag.paintActive).toBe(false);
    blocked = false; act(() => hook.result.current.bag.onPaintChange("instance", null)); expect(hook.result.current.models[0]?.modelTexturePaint).toBeUndefined();
  });
});
