// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioBrushSnapshot } from "../../brush/studio-brush-library";
import type { DrawMode } from "../../workspace/editor-tool-model";
import {
  isBrushSnapshotCompatibleWithOperation,
  normalizeStudioToolOperationMemory,
  rememberStudioToolOperationSnapshot,
  type StudioToolOperationMemory,
} from "../../workspace/tool-operation-memory";
import {
  createStudioToolOperationMemoryController,
  parseStudioToolOperationMemory,
  serializeStudioToolOperationMemory,
  type StudioToolOperationMemoryController,
  type StudioToolOperationMemoryPersistencePort,
} from "../../workspace/tool-operation-memory-sqlite";
import {
  useStudioToolOperationMemoryPersistence,
  useStudioToolOperationMemoryState,
  type StudioToolOperationMemoryModule,
  type StudioToolOperationMemoryPersistenceErrorCode,
} from "./useStudioToolOperationMemoryPersistence";

/**
 * The host renders these hooks under <StrictMode> in development, so every case below runs inside
 * StrictMode: mount → simulated unmount → remount happens before any assertion.
 */

interface HarnessProps {
  readonly drawMode: DrawMode;
  readonly snapshot: StudioBrushSnapshot;
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function moduleFor(controller: StudioToolOperationMemoryController): StudioToolOperationMemoryModule {
  return { getProductStudioToolOperationMemoryController: () => controller };
}

const initialMemory = normalizeStudioToolOperationMemory(null);

function paintWith(patch: Partial<StudioBrushSnapshot>): StudioBrushSnapshot {
  return { ...initialMemory.paint, ...patch };
}

function kneadedEraser(): StudioBrushSnapshot {
  return {
    ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
    brushId: "kneaded-eraser",
    strokeWidth: 26,
    brushOpacity: 0.38,
  };
}

function storedRow(memory: StudioToolOperationMemory): string {
  return serializeStudioToolOperationMemory(memory);
}

function renderPersistence(options: {
  readonly loadModule: () => Promise<StudioToolOperationMemoryModule>;
  readonly initialProps?: HarnessProps;
}) {
  const applySnapshot = vi.fn<(snapshot: StudioBrushSnapshot) => void>();
  const announce = vi.fn<(code: StudioToolOperationMemoryPersistenceErrorCode) => void>();
  const loadModule = vi.fn(options.loadModule);
  const view = renderHook(
    (props: HarnessProps) => {
      const memoryState = useStudioToolOperationMemoryState();
      const drawModeRef = useRef<DrawMode>(props.drawMode);
      drawModeRef.current = props.drawMode;
      // Like the host's brush state: an applied snapshot replaces the brush until the next edit.
      const [applied, setApplied] = useState<{
        readonly base: StudioBrushSnapshot;
        readonly snapshot: StudioBrushSnapshot;
      } | null>(null);
      const snapshot = applied?.base === props.snapshot ? applied.snapshot : props.snapshot;
      const currentBrushSnapshotRef = useRef<StudioBrushSnapshot | null>(null);
      currentBrushSnapshotRef.current = snapshot;
      const applyToolOperationSnapshotRef = useRef<(next: StudioBrushSnapshot) => void>(() => undefined);
      applyToolOperationSnapshotRef.current = (next) => {
        applySnapshot(next);
        setApplied({ base: props.snapshot, snapshot: next });
      };
      // Mirrors the host render: the active slot of the live memory follows the current brush.
      const activeToolOperation = props.drawMode === "pen"
        ? "paint"
        : props.drawMode === "eraser"
          ? "erase"
          : null;
      if (activeToolOperation && isBrushSnapshotCompatibleWithOperation(activeToolOperation, snapshot)) {
        memoryState.replaceToolOperationMemory({
          ...memoryState.toolOperationMemoryRef.current,
          [activeToolOperation]: snapshot,
        });
      }
      const persistence = useStudioToolOperationMemoryPersistence({
        ...memoryState,
        activeToolOperation,
        currentBrushSnapshotPersistenceSignal: JSON.stringify(snapshot),
        drawModeRef,
        currentBrushSnapshotRef,
        applyToolOperationSnapshotRef,
        announcePersistenceError: announce,
        loadToolOperationMemoryModule: loadModule,
      });
      return { memoryState, persistence, snapshot };
    },
    {
      initialProps: options.initialProps ?? { drawMode: "pen", snapshot: initialMemory.paint },
      wrapper: StrictMode,
    },
  );
  return { ...view, applySnapshot, announce, loadModule };
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useStudioToolOperationMemoryPersistence (StrictMode)", () => {
  it("restores the saved pen color once even though StrictMode re-runs the load effect mid-load", async () => {
    const storedMemory = rememberStudioToolOperationSnapshot(
      initialMemory,
      "paint",
      paintWith({ color: "#e84a5f" }),
    );
    const load = vi.fn(async () => storedRow(storedMemory));
    const controller = createStudioToolOperationMemoryController({ load, save: async () => undefined });

    const { result, applySnapshot, loadModule } = renderPersistence({
      loadModule: () => Promise.resolve(moduleFor(controller)),
    });

    await waitFor(() => expect(applySnapshot).toHaveBeenCalledTimes(1));
    await settle();
    expect(applySnapshot).toHaveBeenCalledTimes(1);
    expect(applySnapshot.mock.calls[0]?.[0].color).toBe("#e84a5f");
    // The first (cancelled) run and the remount each start a load; SQLite is still read once.
    expect(loadModule).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.snapshot.color).toBe("#e84a5f");
    expect(result.current.memoryState.toolOperationMemoryRef.current.paint.color).toBe("#e84a5f");
    expect(result.current.memoryState.lastQueuedToolOperationMemoryRef.current.paint.color).toBe("#e84a5f");
  });

  it("coalesces save requests made before the controller loads into one scheduled save", async () => {
    const controller = createStudioToolOperationMemoryController(
      { load: async () => null, save: async () => undefined },
      { coalesceMs: 0 },
    );
    const scheduleSaveOriginal = controller.scheduleSave;
    const phaseAtSchedule: string[] = [];
    const scheduleSave = vi.spyOn(controller, "scheduleSave").mockImplementation((memory) => {
      phaseAtSchedule.push(controller.getSnapshot().phase);
      scheduleSaveOriginal(memory);
    });
    const moduleLoad = deferred<StudioToolOperationMemoryModule>();
    const { result, rerender, applySnapshot } = renderPersistence({ loadModule: () => moduleLoad.promise });

    rerender({ drawMode: "pen", snapshot: paintWith({ strokeWidth: 12 }) });
    rerender({ drawMode: "pen", snapshot: paintWith({ strokeWidth: 14 }) });
    expect(result.current.persistence.toolOperationMemoryPersistenceDirty).toBe(true);
    expect(scheduleSave).not.toHaveBeenCalled();

    await act(async () => {
      moduleLoad.resolve(moduleFor(controller));
      await moduleLoad.promise;
    });
    await waitFor(() => expect(controller.getSnapshot().phase).toBe("ready"));
    await settle();

    // Two edits arrived before the controller existed; only the latest one is handed over, once.
    expect(phaseAtSchedule.filter((phase) => phase === "idle")).toHaveLength(1);
    expect(scheduleSave.mock.calls[0]?.[0].paint.strokeWidth).toBe(14);
    // Hydration then re-queues the edit once because it differs from the defaults
    // (`activeSnapshotDiverged`); nothing ever schedules the superseded width.
    expect(scheduleSave).toHaveBeenCalledTimes(2);
    expect(phaseAtSchedule[1]).toBe("ready");
    expect(scheduleSave.mock.calls.map(([memory]) => memory.paint.strokeWidth)).toEqual([14, 14]);
    // The user's width edit is newer than the stored defaults, so hydration must not overwrite it.
    expect(applySnapshot).not.toHaveBeenCalled();
  });

  it("keeps a pre-hydration edit of the active tool and the stored eraser slot, and saves both", async () => {
    const storedMemory = rememberStudioToolOperationSnapshot(
      rememberStudioToolOperationSnapshot(initialMemory, "paint", paintWith({ color: "#e84a5f" })),
      "erase",
      kneadedEraser(),
    );
    const save = vi.fn<StudioToolOperationMemoryPersistencePort["save"]>(async () => undefined);
    const controller = createStudioToolOperationMemoryController(
      { load: async () => storedRow(storedMemory), save },
      { coalesceMs: 0 },
    );
    const moduleLoad = deferred<StudioToolOperationMemoryModule>();
    const edited = paintWith({ color: "#123456", strokeWidth: 17 });
    const { result, applySnapshot } = renderPersistence({
      loadModule: () => moduleLoad.promise,
      initialProps: { drawMode: "pen", snapshot: edited },
    });

    await act(async () => {
      moduleLoad.resolve(moduleFor(controller));
      await moduleLoad.promise;
    });
    await waitFor(() => expect(save).toHaveBeenCalled());
    await settle();

    expect(applySnapshot).not.toHaveBeenCalled();
    const memory = result.current.memoryState.toolOperationMemoryRef.current;
    expect(memory.paint).toMatchObject({ color: "#123456", strokeWidth: 17 });
    expect(memory.erase).toMatchObject({ brushId: "kneaded-eraser", strokeWidth: 26 });
    const lastRow = save.mock.calls.at(-1)?.[0];
    expect(lastRow).toBeDefined();
    const saved = parseStudioToolOperationMemory(lastRow ?? "").memory;
    expect(saved.paint).toMatchObject({ color: "#123456", strokeWidth: 17 });
    expect(saved.erase).toMatchObject({ brushId: "kneaded-eraser", strokeWidth: 26 });
  });

  it("queues the last memory and flushes on a real unmount, then stops reacting", async () => {
    let rejectSaves = false;
    const save = vi.fn<StudioToolOperationMemoryPersistencePort["save"]>(async () => {
      if (rejectSaves) throw new Error("OPFS quota temporarily unavailable");
    });
    const controller = createStudioToolOperationMemoryController(
      { load: async () => null, save },
      { coalesceMs: 60_000 },
    );
    const { rerender, unmount, announce, applySnapshot } = renderPersistence({
      loadModule: () => Promise.resolve(moduleFor(controller)),
    });
    await waitFor(() => expect(controller.getSnapshot().phase).toBe("ready"));
    await settle();
    applySnapshot.mockClear();

    const lastEdit = paintWith({ strokeWidth: 31 });
    rerender({ drawMode: "pen", snapshot: lastEdit });
    const scheduleSave = vi.spyOn(controller, "scheduleSave");
    const flush = vi.spyOn(controller, "flush");
    rejectSaves = true;

    unmount();
    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(scheduleSave.mock.calls[0]?.[0].paint.strokeWidth).toBe(31);
    expect(flush).toHaveBeenCalledTimes(1);

    // The flush fails after the unmount: the controller reports it, the unmounted host does not.
    await act(async () => {
      await flush.mock.results[0]?.value;
    });
    expect(controller.getSnapshot().lastError?.code).toBe("unavailable");
    expect(announce).not.toHaveBeenCalled();
    expect(applySnapshot).not.toHaveBeenCalled();
  });

  it("still saves the last memory but applies nothing when unmounted before the controller loads", async () => {
    const storedMemory = rememberStudioToolOperationSnapshot(initialMemory, "paint", paintWith({ color: "#e84a5f" }));
    const controller = createStudioToolOperationMemoryController(
      { load: async () => storedRow(storedMemory), save: async () => undefined },
      { coalesceMs: 60_000 },
    );
    const scheduleSave = vi.spyOn(controller, "scheduleSave");
    const moduleLoad = deferred<StudioToolOperationMemoryModule>();
    const { rerender, unmount, applySnapshot, announce } = renderPersistence({
      loadModule: () => moduleLoad.promise,
    });
    rerender({ drawMode: "pen", snapshot: paintWith({ strokeWidth: 23 }) });
    unmount();

    await act(async () => {
      moduleLoad.resolve(moduleFor(controller));
      await moduleLoad.promise;
    });
    await settle();

    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(scheduleSave.mock.calls[0]?.[0].paint.strokeWidth).toBe(23);
    expect(applySnapshot).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it("restarts a failed load on `online`, and retries the loaded controller on a later `online`", async () => {
    const storedMemory = rememberStudioToolOperationSnapshot(initialMemory, "paint", paintWith({ color: "#e84a5f" }));
    const controller = createStudioToolOperationMemoryController(
      { load: async () => storedRow(storedMemory), save: async () => undefined },
      { coalesceMs: 60_000 },
    );
    const retry = vi.spyOn(controller, "retry");
    let attempts = 0;
    const { announce, applySnapshot, loadModule } = renderPersistence({
      loadModule: () => {
        attempts += 1;
        // Both StrictMode runs fail to load the chunk; the next attempt succeeds.
        return attempts <= 2
          ? Promise.reject(new Error("chunk unavailable"))
          : Promise.resolve(moduleFor(controller));
      },
    });

    await waitFor(() => expect(announce).toHaveBeenCalledTimes(1));
    expect(announce).toHaveBeenCalledWith("unavailable");
    expect(loadModule).toHaveBeenCalledTimes(2);
    expect(applySnapshot).not.toHaveBeenCalled();

    act(() => {
      globalThis.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(applySnapshot).toHaveBeenCalledTimes(1));
    expect(loadModule).toHaveBeenCalledTimes(3);
    expect(applySnapshot.mock.calls[0]?.[0].color).toBe("#e84a5f");
    expect(retry).not.toHaveBeenCalled();

    act(() => {
      globalThis.dispatchEvent(new Event("online"));
    });
    expect(retry).toHaveBeenCalledTimes(1);
    expect(loadModule).toHaveBeenCalledTimes(3);
  });

  it("announces each distinct persistence error once and tells a damaged row from a failed save", async () => {
    const save = vi.fn<StudioToolOperationMemoryPersistencePort["save"]>(async () => {
      throw new Error("OPFS quota temporarily unavailable");
    });
    const controller = createStudioToolOperationMemoryController(
      { load: async () => "{", save },
      { coalesceMs: 0 },
    );
    const { rerender, announce } = renderPersistence({
      loadModule: () => Promise.resolve(moduleFor(controller)),
    });

    await waitFor(() => expect(announce).toHaveBeenCalledTimes(1));
    expect(announce).toHaveBeenLastCalledWith("corrupt");
    await settle();
    expect(announce).toHaveBeenCalledTimes(1);

    rerender({ drawMode: "pen", snapshot: paintWith({ strokeWidth: 15 }) });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(announce).toHaveBeenCalledTimes(2));
    expect(announce).toHaveBeenLastCalledWith("unavailable");

    // The same failure again (new edit, same error) stays silent.
    rerender({ drawMode: "pen", snapshot: paintWith({ strokeWidth: 16 }) });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await settle();
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce.mock.calls.map(([code]) => code)).toEqual(["corrupt", "unavailable"]);
  });
});
