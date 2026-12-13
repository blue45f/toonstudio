import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  clearStudioBg3dCommandHistory,
  commitStudioBg3dDebouncedHistory,
  commitStudioBg3dHistoryTransition,
  resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";

function snapshot(x: number) {
  return createStudioBg3dHistorySnapshot({
    primitives: [{
      id: "box-1",
      kind: "box",
      position: [x, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: "#ffffff",
    }],
    customModels: [],
    document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  });
}

function refs(): StudioBg3dHistoryCommandRefs {
  return {
    historyRef: { current: [] },
    historyIndexRef: { current: -1 },
    historyCommandTimelineRef: { current: null },
  };
}

describe("Studio BG3D legacy history command adapter", () => {
  it("직전 구도를 소수점 오차와 함께 읽어도 구도별로 한 번만 취소하고 재실행한다", () => {
    const state = refs();
    const view = (y: number) => {
      const base = snapshot(0);
      const camera = { ...base.document.camera, target: [0, y, 0] as const };
      return { ...base, document: { ...base.document, camera } };
    };
    const timeline = resetStudioBg3dCommandHistory(state, view(1));
    for (const y of [2, 3, 4]) {
      const receipt = commitStudioBg3dHistoryTransition(state, { before: view(y - 1 + 1e-14), after: view(y) });
      expect(receipt.pendingCommit).toBeNull();
      commitStudioBg3dDebouncedHistory(state, { rebasedCurrent: view(y - 1e-14), next: view(y - 1e-14) });
    }
    expect(timeline.cursor).toBe(3);
    for (const y of [3, 2, 1]) {
      expect(stepStudioBg3dCommandHistory(state, "undo")?.state.document.camera.target[1]).toBe(y);
      const step = commitStudioBg3dDebouncedHistory(state, { rebasedCurrent: view(y + 1e-14), next: view(y + 1e-14) });
      expect(step.canRedo).toBe(true);
    }
    for (const y of [2, 3, 4]) expect(stepStudioBg3dCommandHistory(state, "redo")?.state.document.camera.target[1]).toBe(y);
  });

  it("mirrors reset, commit, undo and redo into existing refs", () => {
    const state = refs();
    resetStudioBg3dCommandHistory(state, snapshot(0));
    const receipt = commitStudioBg3dHistoryTransition(state, {
      before: snapshot(0),
      after: snapshot(2),
      commandId: "bg3d.object.move",
      label: "Move object",
      source: "canvas",
    });

    expect(receipt.canUndo).toBe(true);
    expect(state.historyRef.current).toHaveLength(2);
    expect(state.historyIndexRef.current).toBe(1);
    expect(stepStudioBg3dCommandHistory(state, "undo")?.state.primitives[0]?.position[0]).toBe(0);
    expect(state.historyIndexRef.current).toBe(0);
    expect(stepStudioBg3dCommandHistory(state, "redo")?.state.primitives[0]?.position[0]).toBe(2);
  });

  it("flushes a pending debounced edit before an immediate command", () => {
    const state = refs();
    resetStudioBg3dCommandHistory(state, snapshot(0));

    const receipt = commitStudioBg3dHistoryTransition(state, {
      before: snapshot(1),
      after: snapshot(2),
    });

    expect(receipt.pendingCommit?.status).toBe("applied");
    expect(state.historyRef.current).toHaveLength(3);
    expect(stepStudioBg3dCommandHistory(state, "undo")?.state.primitives[0]?.position[0]).toBe(1);
    expect(stepStudioBg3dCommandHistory(state, "undo")?.state.primitives[0]?.position[0]).toBe(0);
  });

  it("rebases camera/current anchor without adding a separate undo step", () => {
    const state = refs();
    resetStudioBg3dCommandHistory(state, snapshot(0));
    const rebased = {
      ...snapshot(0),
      document: {
        ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
        camera: {
          ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera,
          position: [7, 4, 3] as const,
        },
      },
    };

    commitStudioBg3dDebouncedHistory(state, {
      rebasedCurrent: rebased,
      next: { ...snapshot(3), document: rebased.document },
    });

    expect(state.historyRef.current).toHaveLength(2);
    const undo = stepStudioBg3dCommandHistory(state, "undo");
    expect(undo?.state.primitives[0]?.position[0]).toBe(0);
    expect(undo?.state.document.camera.position).toEqual([7, 4, 3]);
  });

  it("invalidates the timeline and legacy refs together on clear", () => {
    const state = refs();
    resetStudioBg3dCommandHistory(state, snapshot(0));
    clearStudioBg3dCommandHistory(state);

    expect(state.historyCommandTimelineRef.current).toBeNull();
    expect(state.historyRef.current).toEqual([]);
    expect(state.historyIndexRef.current).toBe(-1);
  });

  it("tolerates a partial refs bag without throwing", () => {
    expect(() => clearStudioBg3dCommandHistory({} as StudioBg3dHistoryCommandRefs)).not.toThrow();
    expect(() => clearStudioBg3dCommandHistory({
      historyRef: { current: [snapshot(0)] },
      historyIndexRef: { current: 0 },
    } as StudioBg3dHistoryCommandRefs)).not.toThrow();
  });
});
