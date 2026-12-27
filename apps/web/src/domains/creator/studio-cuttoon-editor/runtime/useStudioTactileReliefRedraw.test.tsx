// @vitest-environment jsdom

import { useRef } from "react";

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetStudioTactileReliefRuntimeForTests } from "../../brush/studio-tactile-physical-relief-runtime";
import { StudioLiveFoleyFeelControls } from "../StudioLiveFoleyFeelControls";
import { useStudioTactileReliefRedraw, type StudioReliefStageLike } from "./useStudioTactileReliefRedraw";

const mocks = vi.hoisted(() => ({
  clearCache: vi.fn(),
}));

vi.mock("../../studio-dynamic-brush-coverage-renderer", async (original) => {
  const actual = await original<typeof import("../../studio-dynamic-brush-coverage-renderer")>();
  return {
    ...actual,
    clearStudioDynamicCoverageCommittedCache: mocks.clearCache,
  };
});

describe("useStudioTactileReliefRedraw", () => {
  beforeEach(() => {
    resetStudioTactileReliefRuntimeForTests();
    mocks.clearCache.mockClear();
  });

  afterEach(() => {
    cleanup();
    resetStudioTactileReliefRuntimeForTests();
  });

  it("clears coverage + retained Konva node/layer caches and batchDraws when tactileReliefMode cycles", () => {
    const cachedNodeClearCache = vi.fn();
    const layerClearCache = vi.fn();
    const layerBatchDraw = vi.fn();
    const stageBatchDraw = vi.fn();
    const cachedLayer = {
      isCached: () => true,
      clearCache: layerClearCache,
      find: () => [{ isCached: () => true, clearCache: cachedNodeClearCache }],
      batchDraw: layerBatchDraw,
    };
    const stage: StudioReliefStageLike = {
      getLayers: () => [cachedLayer],
      batchDraw: stageBatchDraw,
    };

    renderHook(() => {
      const stageRef = useRef<StudioReliefStageLike | null>(stage);
      useStudioTactileReliefRedraw(stageRef);
    });

    render(
      <StudioLiveFoleyFeelControls
        blocked={false}
        blockedReasonId="blocked-reason"
      />,
    );

    // Clear calls triggered by initial interactive tactile-relief hydration so we isolate the user cycle action.
    mocks.clearCache.mockClear();
    cachedNodeClearCache.mockClear();
    layerClearCache.mockClear();
    layerBatchDraw.mockClear();
    stageBatchDraw.mockClear();

    const tactileBtn = screen.getByRole("button", { name: /실물 질감/u });
    act(() => {
      fireEvent.click(tactileBtn);
    });

    expect(mocks.clearCache).toHaveBeenCalled();
    expect(cachedNodeClearCache).toHaveBeenCalledTimes(1);
    expect(layerClearCache).toHaveBeenCalledTimes(1);
    expect(layerBatchDraw).toHaveBeenCalledTimes(1);
    expect(stageBatchDraw).toHaveBeenCalledTimes(1);
  });
});
