import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import type { StudioBrushSnapshot } from "../../brush/studio-brush-library";
import type { StudioToolOperation } from "../../brush/brush";
import { rememberedOperationForDrawMode } from "../../workspace/cuttoon-editor-host-helpers";
import type { DrawMode } from "../../workspace/editor-tool-model";
import type { StudioToolOperationMemoryController } from "../../project/page-editor-types";
import {
  areStudioToolOperationSnapshotsEqual,
  mergeHydratedStudioToolOperationMemory,
  normalizeStudioToolOperationMemory,
  type StudioToolOperationMemory,
} from "../../workspace/tool-operation-memory";

// Host 펜·지우개 기억 저장. 받은 ref는 replace…/mark… 콜백으로만 바꾼다.
export type StudioToolOperationMemoryModule = Pick<
  typeof import("../../workspace/tool-operation-memory-sqlite"), "getProductStudioToolOperationMemoryController"
>;
export type StudioToolOperationMemoryPersistenceErrorCode = "corrupt" | "unavailable";

const loadProductStudioToolOperationMemoryModule = (): Promise<StudioToolOperationMemoryModule> =>
  import("../../workspace/tool-operation-memory-sqlite");

export function useStudioToolOperationMemoryState() {
  const [initialToolOperationMemory] = useState<StudioToolOperationMemory>(() =>
    normalizeStudioToolOperationMemory(null)
  );
  const toolOperationMemoryRef = useRef(initialToolOperationMemory);
  const lastQueuedToolOperationMemoryRef = useRef(initialToolOperationMemory);
  const toolOperationMemoryTouchedRef = useRef(false);
  const replaceToolOperationMemory = useCallback((memory: StudioToolOperationMemory) => {
    toolOperationMemoryRef.current = memory;
  }, []);
  const markToolOperationMemoryQueued = useCallback((memory: StudioToolOperationMemory) => {
    lastQueuedToolOperationMemoryRef.current = memory;
  }, []);
  return {
    initialToolOperationMemory, toolOperationMemoryRef, lastQueuedToolOperationMemoryRef,
    toolOperationMemoryTouchedRef, replaceToolOperationMemory, markToolOperationMemoryQueued,
  };
}

export type StudioToolOperationMemoryState = ReturnType<typeof useStudioToolOperationMemoryState>;

export interface UseStudioToolOperationMemoryPersistenceOptions extends StudioToolOperationMemoryState {
  readonly activeToolOperation: StudioToolOperation | null;
  readonly currentBrushSnapshotPersistenceSignal: string;
  readonly drawModeRef: { readonly current: DrawMode };
  readonly currentBrushSnapshotRef: { readonly current: StudioBrushSnapshot | null };
  readonly applyToolOperationSnapshotRef: { readonly current: (snapshot: StudioBrushSnapshot) => void };
  readonly announcePersistenceError: (code: StudioToolOperationMemoryPersistenceErrorCode) => void;
  readonly loadToolOperationMemoryModule?: () => Promise<StudioToolOperationMemoryModule>;
}

export function useStudioToolOperationMemoryPersistence({
  initialToolOperationMemory, toolOperationMemoryRef, lastQueuedToolOperationMemoryRef, toolOperationMemoryTouchedRef,
  replaceToolOperationMemory, markToolOperationMemoryQueued, activeToolOperation, currentBrushSnapshotPersistenceSignal,
  drawModeRef, currentBrushSnapshotRef, applyToolOperationSnapshotRef, announcePersistenceError,
  loadToolOperationMemoryModule = loadProductStudioToolOperationMemoryModule,
}: UseStudioToolOperationMemoryPersistenceOptions) {
  const toolOperationMemoryErrorAnnouncedRef = useRef<string | null>(null);
  const [toolOperationMemoryPersistenceDirty, setToolOperationMemoryPersistenceDirty] =
    useState(false);
  const toolOperationMemoryPersistenceRef = useRef<StudioToolOperationMemoryController | null>(null);
  const toolOperationMemoryPersistenceLoadRef = useRef<Promise<StudioToolOperationMemoryController> | null>(null);
  const pendingToolOperationMemorySaveRef = useRef<StudioToolOperationMemory | null>(null);
  const retryToolOperationMemoryPersistenceRef = useRef<() => void>(() => undefined);
  const queueToolOperationMemorySaveRef = useRef<(memory: StudioToolOperationMemory) => void>(() => undefined);
  queueToolOperationMemorySaveRef.current = (memory) => {
    const persistence = toolOperationMemoryPersistenceRef.current;
    if (persistence) {
      persistence.scheduleSave(memory);
      return;
    }
    pendingToolOperationMemorySaveRef.current = memory;
    setToolOperationMemoryPersistenceDirty(true);
  };
  useEffect(() => {
    if (!activeToolOperation) return;
    const memory = toolOperationMemoryRef.current;
    if (areStudioToolOperationSnapshotsEqual(
      activeToolOperation,
      lastQueuedToolOperationMemoryRef.current[activeToolOperation],
      memory[activeToolOperation],
    )) return;
    markToolOperationMemoryQueued(memory);
    queueToolOperationMemorySaveRef.current(memory);
  }, [
    activeToolOperation, currentBrushSnapshotPersistenceSignal,
    lastQueuedToolOperationMemoryRef, markToolOperationMemoryQueued, toolOperationMemoryRef,
  ]);
  useEffect(() => () => {
    queueToolOperationMemorySaveRef.current(
      toolOperationMemoryRef.current,
    );
    void toolOperationMemoryPersistenceRef.current?.flush();
  }, [toolOperationMemoryRef]);
  const announceToolOperationMemoryPersistenceError = useEffectEvent(
    (code: StudioToolOperationMemoryPersistenceErrorCode) => {
      announcePersistenceError(code);
    },
  );
  const loadToolOperationMemoryModuleFromEffect = useEffectEvent(
    () => loadToolOperationMemoryModule(),
  );
  useEffect(() => {
    let active = true;
    let unsubscribe: () => void = () => undefined;
    const observePersistence = (
      persistence: StudioToolOperationMemoryController,
    ) => {
      if (!active) return;
      const persistenceSnapshot = persistence.getSnapshot();
      setToolOperationMemoryPersistenceDirty(
        persistenceSnapshot.dirty || pendingToolOperationMemorySaveRef.current !== null,
      );
      const persistenceError = persistenceSnapshot.lastError;
      if (!persistenceError) {
        toolOperationMemoryErrorAnnouncedRef.current = null;
        return;
      }
      const errorKey = `${persistenceError.code}:${persistenceError.message}`;
      if (toolOperationMemoryErrorAnnouncedRef.current === errorKey) return;
      toolOperationMemoryErrorAnnouncedRef.current = errorKey;
      announceToolOperationMemoryPersistenceError(persistenceError.code);
    };
    const startPersistence = () => {
      if (
        toolOperationMemoryPersistenceRef.current
        || toolOperationMemoryPersistenceLoadRef.current
      ) return;
      const loading = loadToolOperationMemoryModuleFromEffect()
        .then(({ getProductStudioToolOperationMemoryController }) => {
          const persistence = getProductStudioToolOperationMemoryController();
          toolOperationMemoryPersistenceRef.current = persistence;
          if (active) {
            unsubscribe();
            unsubscribe = persistence.subscribe(() => observePersistence(persistence));
          }
          const pendingMemory = pendingToolOperationMemorySaveRef.current;
          if (pendingMemory) persistence.scheduleSave(pendingMemory);
          pendingToolOperationMemorySaveRef.current = null;
          observePersistence(persistence);
          return persistence;
        });
      toolOperationMemoryPersistenceLoadRef.current = loading;
      void loading
      .then((persistence) => persistence.hydrate().then((hydratedMemory) => ({
        hydratedMemory,
        persistence,
      })))
      .then(({ hydratedMemory, persistence }) => {
        if (!active) return;
        const activeOperation = rememberedOperationForDrawMode(drawModeRef.current);
        const hydrationMerge = mergeHydratedStudioToolOperationMemory({
          hydratedMemory,
          initialMemory: initialToolOperationMemory,
          activeOperation,
          activeSnapshot: currentBrushSnapshotRef.current,
          operationTransitionTouched: toolOperationMemoryTouchedRef.current,
        });
        replaceToolOperationMemory(hydrationMerge.memory);
        markToolOperationMemoryQueued(hydrationMerge.memory);
        observePersistence(persistence);
        if (hydrationMerge.activeSnapshotDiverged) {
          queueToolOperationMemorySaveRef.current(hydrationMerge.memory);
        }
        if (
          hydrationMerge.shouldApplyHydratedActiveSnapshot
          && activeOperation !== null
        ) {
          applyToolOperationSnapshotRef.current(
            hydrationMerge.memory[activeOperation],
          );
        }
      })
      .catch((error: unknown) => {
        if (toolOperationMemoryPersistenceLoadRef.current === loading) {
          toolOperationMemoryPersistenceLoadRef.current = null;
        }
        if (!active) return;
        setToolOperationMemoryPersistenceDirty(
          pendingToolOperationMemorySaveRef.current !== null,
        );
        const errorKey = `unavailable:${
          error instanceof Error ? error.message : String(error)
        }`;
        if (toolOperationMemoryErrorAnnouncedRef.current !== errorKey) {
          toolOperationMemoryErrorAnnouncedRef.current = errorKey;
          announceToolOperationMemoryPersistenceError("unavailable");
        }
      });
    };
    retryToolOperationMemoryPersistenceRef.current = () => {
      const persistence = toolOperationMemoryPersistenceRef.current;
      if (persistence) void persistence.retry();
      else startPersistence();
    };
    const retryWhenOnline = () => retryToolOperationMemoryPersistenceRef.current();
    globalThis.addEventListener("online", retryWhenOnline);
    startPersistence();
    return () => {
      active = false;
      unsubscribe();
      // 불러오는 중에 effect가 다시 실행되면(StrictMode 이중 실행 등) 새 실행이 저장값 복원을 이어받게 한다.
      if (!toolOperationMemoryPersistenceRef.current) toolOperationMemoryPersistenceLoadRef.current = null;
      retryToolOperationMemoryPersistenceRef.current = () => undefined;
      globalThis.removeEventListener("online", retryWhenOnline);
    };
  }, [
    initialToolOperationMemory, applyToolOperationSnapshotRef, currentBrushSnapshotRef, drawModeRef,
    markToolOperationMemoryQueued, replaceToolOperationMemory, toolOperationMemoryTouchedRef,
  ]);
  return { toolOperationMemoryPersistenceDirty, queueToolOperationMemorySaveRef };
}
