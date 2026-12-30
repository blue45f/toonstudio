import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { StudioQuickAccessSaveStatus } from "../studio-quick-access-integration";
import type { StudioQuickAccessState } from "../studio-quick-access";
import type { StudioQuickAccessIntegrationModule } from "../project/page-editor-types";
import type { StudioServerPersonalKitSnapshot } from "../production-workflow/studio-production-server-client";

type PersonalKitModule = typeof import(
  "../production-workflow/studio-personal-kit-quick-access"
);

interface UseStudioQuickAccessPersonalKitOptions {
  readonly userId: string | null;
  readonly ownerScope: string;
  readonly state: StudioQuickAccessState | null;
  readonly localRevision: number;
  readonly onAdoptRemote: (state: StudioQuickAccessState) => void | Promise<void>;
  readonly onStatus?: (message: string) => void;
}

const SAVE_DEBOUNCE_MS = 700;

export function useStudioQuickAccessPersonalKit({
  userId,
  ownerScope,
  state,
  localRevision,
  onAdoptRemote,
  onStatus,
}: UseStudioQuickAccessPersonalKitOptions): boolean {
  const moduleRef = useRef<PersonalKitModule | null>(null);
  const snapshotRef = useRef<StudioServerPersonalKitSnapshot | null>(null);
  const stateRef = useRef(state);
  const localRevisionRef = useRef(localRevision);
  const adoptRef = useRef(onAdoptRemote);
  const statusRef = useRef(onStatus);
  const generationRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveTailRef = useRef<Promise<void>>(Promise.resolve());

  stateRef.current = state;
  localRevisionRef.current = localRevision;
  adoptRef.current = onAdoptRemote;
  statusRef.current = onStatus;

  const ready = userId !== null && state !== null;
  // 첫 고정은 다른 기기의 활성 세트까지 확인한 뒤 그 세트에 적용한다.
  const session = useMemo(() => ({ ownerScope, userId, ready }), [ownerScope, userId, ready]);
  const [syncedSession, setSyncedSession] = useState<typeof session | null>(null);

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    const controller = new AbortController();
    snapshotRef.current = null;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!ready) return () => controller.abort();
    const initialState = stateRef.current;
    if (!initialState) return () => controller.abort();
    const revisionAtStart = localRevisionRef.current;
    void (async () => {
      const module = await import(
        "../production-workflow/studio-personal-kit-quick-access"
      );
      const result = await module.bootstrapStudioQuickAccessPersonalKit(
        initialState,
        controller.signal,
      );
      if (controller.signal.aborted || generationRef.current !== generation) return;
      moduleRef.current = module;
      snapshotRef.current = result.snapshot;
      const latest = stateRef.current;
      if (!latest) return;

      if (localRevisionRef.current !== revisionAtStart) {
        const saved = await module.saveStudioQuickAccessPersonalKit(
          result.snapshot,
          latest,
          controller.signal,
        );
        if (!controller.signal.aborted && generationRef.current === generation) {
          snapshotRef.current = saved;
          statusRef.current?.("빠른 액세스 변경을 Personal Kit에 동기화했어요.");
        }
        return;
      }
      if (
        result.source === "server"
        && !module.studioQuickAccessStatesEqual(latest, result.state)
      ) {
        stateRef.current = result.state;
        await adoptRef.current(result.state);
        statusRef.current?.("다른 기기에서 바꾼 빠른 액세스 설정을 적용했어요.");
      }
    })().catch((error: unknown) => {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      console.warn("Studio Personal Kit Quick Access sync failed:", error);
      statusRef.current?.("Personal Kit에 연결하지 못해 이 기기의 설정을 계속 써요.");
    }).finally(() => {
      if (!controller.signal.aborted && generationRef.current === generation) setSyncedSession(session);
    });

    return () => controller.abort();
  }, [session, ready]);

  useEffect(() => {
    if (!ready || localRevision <= 0) return undefined;
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    const generation = generationRef.current;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveTailRef.current = saveTailRef.current
        .catch(() => undefined)
        .then(async () => {
          if (generationRef.current !== generation) return;
          const module = moduleRef.current;
          const snapshot = snapshotRef.current;
          const latest = stateRef.current;
          if (!module || !snapshot || !latest) return;
          try {
            const saved = await module.saveStudioQuickAccessPersonalKit(
              snapshot,
              latest,
            );
            if (generationRef.current === generation) snapshotRef.current = saved;
          } catch (error) {
            if (generationRef.current !== generation) return;
            console.warn("Studio Personal Kit Quick Access save failed:", error);
            statusRef.current?.("Personal Kit에 저장하지 못했어요. 이 기기의 설정은 그대로 남아 있어요.");
          }
        });
    }, SAVE_DEBOUNCE_MS);

    return () => {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [localRevision, ownerScope, ready, userId]);

  return ready && syncedSession !== session;
}
interface StudioMutableRef<T> {
  current: T;
}

interface UseStudioQuickAccessPersonalKitBridgeOptions {
  readonly userId: string | null;
  readonly ownerScope: string;
  readonly state: StudioQuickAccessState | null;
  readonly runtimeRef: StudioMutableRef<StudioQuickAccessIntegrationModule | null>;
  readonly loadedOwnerScopeRef: StudioMutableRef<string | null>;
  readonly ownerScopeRef: StudioMutableRef<string>;
  readonly persistenceWarningRef: StudioMutableRef<boolean>;
  readonly setPersistenceWarning: (next: boolean) => void;
  readonly setState: (
    next:
      | StudioQuickAccessState
      | null
      | ((current: StudioQuickAccessState | null) => StudioQuickAccessState | null),
  ) => void;
  readonly onStatus: (message: string) => void;
}

export function useStudioQuickAccessPersonalKitBridge({
  userId,
  ownerScope,
  state,
  runtimeRef,
  loadedOwnerScopeRef,
  ownerScopeRef,
  persistenceWarningRef,
  setPersistenceWarning,
  setState,
  onStatus,
}: UseStudioQuickAccessPersonalKitBridgeOptions): {
  readonly changeStudioQuickAccessState: (next: StudioQuickAccessState) => void;
  readonly resetStudioQuickAccessPersonalKit: () => void;
  readonly quickAccessSyncPending: boolean;
  readonly persistStudioQuickAccessState: (next: StudioQuickAccessState) => Promise<StudioQuickAccessSaveStatus>;
} {
  const [localRevision, setLocalRevision] = useState(0);
  const persistStudioQuickAccessState = useCallback(async (next: StudioQuickAccessState): Promise<StudioQuickAccessSaveStatus> => {
    const runtime = runtimeRef.current;
    if (!runtime || ownerScopeRef.current !== ownerScope || loadedOwnerScopeRef.current !== ownerScope) {
      return "invalid-owner";
    }
    setState(next);
    setLocalRevision((current) => current + 1);
    const status = await runtime.saveStudioQuickAccessState(ownerScope, next);
    if (ownerScopeRef.current !== ownerScope) return "invalid-owner";
    if (status === "persisted") {
      setPersistenceWarning(false);
    } else if (!persistenceWarningRef.current) {
      setPersistenceWarning(true);
      onStatus("SQLite/OPFS 저장에 실패해 빠른 액세스 변경은 현재 세션에만 유지돼요");
    }
    return status;
  }, [
    loadedOwnerScopeRef,
    onStatus,
    ownerScope,
    ownerScopeRef,
    persistenceWarningRef,
    runtimeRef,
    setPersistenceWarning,
    setState,
  ]);

  const changeStudioQuickAccessState = useCallback((next: StudioQuickAccessState) => {
    void persistStudioQuickAccessState(next);
  }, [persistStudioQuickAccessState]);

  const adoptRemote = useCallback(async (next: StudioQuickAccessState): Promise<void> => {
    const runtime = runtimeRef.current;
    const currentOwnerScope = ownerScopeRef.current;
    if (!runtime || loadedOwnerScopeRef.current !== currentOwnerScope) return;
    setState(next);
    const status = await runtime.saveStudioQuickAccessState(currentOwnerScope, next);
    if (ownerScopeRef.current !== currentOwnerScope) return;
    if (status !== "persisted" && !persistenceWarningRef.current) {
      setPersistenceWarning(true);
      onStatus("Personal Kit 설정은 적용했지만 SQLite/OPFS에 저장하지 못했어요");
    }
  }, [
    loadedOwnerScopeRef,
    onStatus,
    ownerScopeRef,
    persistenceWarningRef,
    runtimeRef,
    setPersistenceWarning,
    setState,
  ]);

  const quickAccessSyncPending = useStudioQuickAccessPersonalKit({
    userId,
    ownerScope,
    state: loadedOwnerScopeRef.current === ownerScope ? state : null,
    localRevision,
    onAdoptRemote: adoptRemote,
    onStatus,
  });

  const resetStudioQuickAccessPersonalKit = useCallback(() => setLocalRevision(0), []);
  return { changeStudioQuickAccessState, resetStudioQuickAccessPersonalKit, quickAccessSyncPending, persistStudioQuickAccessState };
}
