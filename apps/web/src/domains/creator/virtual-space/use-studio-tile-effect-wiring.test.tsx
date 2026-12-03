// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type StudioTileEffectDefinition } from "./studio-virtual-space-tile-effects";
import * as storage from "./studio-virtual-space-tile-effects-storage";
import { useStudioTileEffectWiring } from "./use-studio-tile-effect-wiring";
import type { StudioVirtualSpaceEngineBridge } from "./studio-virtual-space-engine-bridge";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOOP_ENGINE_BRIDGE = {
  requestTeleport: vi.fn(),
} as unknown as StudioVirtualSpaceEngineBridge;

describe("useStudioTileEffectWiring", () => {
  it("초기 로드나 미초기화 저장소에서 타일 읽기가 비거나 실패해도 상단 경고 토스트를 띄우지 않는다", async () => {
    vi.spyOn(storage, "readStudioTileEffects").mockRejectedValueOnce(new Error("OPFS unavailable"));
    const notify = vi.fn();

    const { result } = renderHook(() =>
      useStudioTileEffectWiring({
        decorationScope: "guest-room",
        engineBridge: NOOP_ENGINE_BRIDGE,
        owner: null,
        notify,
      }),
    );

    await waitFor(() => {
      expect(storage.readStudioTileEffects).toHaveBeenCalledWith("guest-room");
    });
    expect(result.current.tileEffects).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("명시적 타일 저장이 실패하면 저장 실패 경고를 그대로 알린다", async () => {
    vi.spyOn(storage, "readStudioTileEffects").mockResolvedValueOnce([]);
    vi.spyOn(storage, "writeStudioTileEffects").mockResolvedValueOnce(false);
    const notify = vi.fn();

    const { result } = renderHook(() =>
      useStudioTileEffectWiring({
        decorationScope: "room-1",
        engineBridge: NOOP_ENGINE_BRIDGE,
        owner: "owner-1",
        notify,
      }),
    );

    const tile: StudioTileEffectDefinition = {
      id: "silent-1",
      kind: "zone",
      name: "집중",
      tileX: 1,
      tileY: 1,
      width: 1,
      height: 1,
      zoneTag: "silent",
    };

    await act(async () => {
      await result.current.changeTileEffects([tile]);
    });

    expect(notify).toHaveBeenCalledWith("타일 변경을 이 기기에 저장하지 못했어요.", "warn");
  });
});
