// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CanvasInsertionSliceDeps } from "./useCanvasInsertionSlice";

interface DeferredModule<T> {
  readonly promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): DeferredModule<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeDeps(selectedId: string | null = null): CanvasInsertionSliceDeps {
  const slice = (known: Record<string, unknown> = {}): unknown =>
    new Proxy(known, {
      get: (target, key) =>
        key in target
          ? target[key as string]
          : (target[key as string] = Object.assign(vi.fn(), { current: null })),
    });

  return Object.fromEntries(
    [
      "editorNavigationCrdtSlice",
      "artboardMacroSlice",
      "workspacePanelsSlice",
      "workspacePersistenceSlice",
      "filterBrushStateSlice",
      "brushSymmetrySlice",
      "brushMenuAndSceneAdmissionSlice",
      "sceneRecoveryTimelineSlice",
      "quickStartViewportSlice",
      "gpuStrokeFallbackSlice",
      "viewportGesturesSlice",
      "fillSelectionStateSlice",
      "rasterRetouchGestureSlice",
      "canvasToolsAndExportSlice",
      "companionLayerSelectionSlice",
      "commentAndPixelTargetSlice",
      "sourceHydrationSlice",
      "pageCommitAndSharingSlice",
      "elementMutationSlice",
      "layerAndSceneInsertionSlice",
      "authoringHistorySlice",
      "forwardSlots",
    ].map((name) => [
      name,
      slice(
        (
          {
            editorNavigationCrdtSlice: {
              activePage: { id: "page-1" },
              pages: [],
              pagesHistory: [],
              pagesHi: 0,
              t: (_key: string, fallback: string) => fallback,
            },
            artboardMacroSlice: { elements: [], canvasW: 720, canvasH: 1200, groups: [] },
            workspacePanelsSlice: { setMenu: vi.fn(), menu: null, mobileSheet: null },
            workspacePersistenceSlice: { selectedId, marqueeIds: [] },
            filterBrushStateSlice: {
              setPendingLetteringEdit: vi.fn(),
              canvasRotation: 0,
              layerSoloState: { soloId: null },
              editing: null,
            },
            sceneRecoveryTimelineSlice: {
              timelapseCapturing: false,
            },
            companionLayerSelectionSlice: {
              selected: null,
              currentCanvasInsertionTarget: () => ({ center: { x: 360, y: 300 } }),
            },
            layerAndSceneInsertionSlice: { addEl: vi.fn(() => true) },
          } as Record<string, Record<string, unknown>>
        )[name],
      ),
    ]),
  ) as unknown as CanvasInsertionSliceDeps;
}

async function setupLazySlice(selectedId: string | null = null) {
  vi.resetModules();
  const deferred = createDeferred<{
    buildStudioShortcutHandler: () => (e: KeyboardEvent) => void;
  }>();
  const dispatched: KeyboardEvent[] = [];
  let importCount = 0;
  vi.doMock("../../canvas/studio-page-view-controller", () => ({
    useStudioPageViewControls: () => ({}),
  }));
  vi.doMock("../../device-input/useStudioDeviceInput", () => ({
    useStudioDeviceInput: () => {},
  }));
  vi.doMock("../../hardware-command-bus/studio-editor-hardware-bridge-entry", () => ({
    bindStudioEditorHardwareCommandBus: () => () => {},
  }));
  vi.doMock("../../studio-page-shortcut-dispatcher", () => {
    importCount += 1;
    return deferred.promise.then((mod) => mod);
  });

  const { useCanvasInsertionSlice } = await import("./useCanvasInsertionSlice");
  const rendered = renderHook(() => useCanvasInsertionSlice(makeDeps(selectedId)));
  const resolveDispatcher = async () => {
    await act(async () => {
      deferred.resolve({
        buildStudioShortcutHandler: () => (event: KeyboardEvent) => {
          dispatched.push(event);
        },
      });
      await deferred.promise;
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  return {
    ...rendered,
    getImportCount: () => importCount,
    dispatched,
    resolveDispatcher,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.doUnmock("../../studio-page-shortcut-dispatcher");
  vi.doUnmock("../../canvas/studio-page-view-controller");
  vi.doUnmock("../../device-input/useStudioDeviceInput");
  vi.doUnmock("../../hardware-command-bus/studio-editor-hardware-bridge-entry");
});

describe("useCanvasInsertionSlice lazy shortcut dispatcher", () => {
  it("preloads eagerly on mount without waiting for idle timers", async () => {
    vi.useFakeTimers();
    const harness = await setupLazySlice();
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.getImportCount()).toBe(1);
    await harness.resolveDispatcher();
  });

  it("does not replay queued shortcuts after unmount when lazy import resolves", async () => {
    const harness = await setupLazySlice("el-1");
    const event = new KeyboardEvent("keydown", {
      code: "KeyZ",
      key: "z",
      metaKey: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    harness.unmount();
    await harness.resolveDispatcher();
    expect(harness.dispatched).toHaveLength(0);
  });

  it("synchronously prevents known editor shortcuts while allowing native input editing", async () => {
    const harness = await setupLazySlice("el-1");

    const input = document.createElement("input");
    input.type = "text";
    document.body.appendChild(input);

    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);

    try {
      const saveInInput = new KeyboardEvent("keydown", {
        code: "KeyS",
        key: "s",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(saveInInput);
      expect(saveInInput.defaultPrevented).toBe(true);

      const undoInInput = new KeyboardEvent("keydown", {
        code: "KeyZ",
        key: "z",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(undoInInput);
      expect(undoInInput.defaultPrevented).toBe(false);

      const selectAllInTextarea = new KeyboardEvent("keydown", {
        code: "KeyA",
        key: "a",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      textarea.dispatchEvent(selectAllInTextarea);
      expect(selectAllInTextarea.defaultPrevented).toBe(false);

      const plainLetterInInput = new KeyboardEvent("keydown", {
        code: "KeyB",
        key: "b",
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(plainLetterInInput);
      expect(plainLetterInInput.defaultPrevented).toBe(false);

      const undoOnBody = new KeyboardEvent("keydown", {
        code: "KeyZ",
        key: "z",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(undoOnBody);
      expect(undoOnBody.defaultPrevented).toBe(true);

      const groupOnBody = new KeyboardEvent("keydown", {
        code: "KeyG",
        key: "g",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(groupOnBody);
      expect(groupOnBody.defaultPrevented).toBe(true);

      const arrowOnBody = new KeyboardEvent("keydown", {
        code: "ArrowLeft",
        key: "ArrowLeft",
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(arrowOnBody);
      expect(arrowOnBody.defaultPrevented).toBe(true);

      await harness.resolveDispatcher();

      const replayedKeys = harness.dispatched.map((e) => ({
        code: e.code,
        defaultPrevented: e.defaultPrevented,
      }));
      expect(replayedKeys).toEqual(
        expect.arrayContaining([
          { code: "KeyS", defaultPrevented: false },
          { code: "KeyZ", defaultPrevented: false },
          { code: "KeyG", defaultPrevented: false },
          { code: "ArrowLeft", defaultPrevented: false },
        ]),
      );
    } finally {
      input.remove();
      textarea.remove();
    }
  });
});
