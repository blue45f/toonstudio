import { applyStudioTaskWorkspace } from "../workspace/task-workspace";
import {
  useEffect,
  useEffectEvent,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import { STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../workspace/local-database-ownership";
import {
  createStudioWorkspaceDefaultState,
  normalizeStudioWorkspaceStateForOwner,
  updateStudioWorkspaceLiveLayout,
  type StudioDefaultWorkspaceId,
  type StudioWorkspaceId,
  type StudioWorkspaceLayout,
  type StudioWorkspaceLoadResult,
  type StudioWorkspaceSaveResult,
  type StudioWorkspaceState,
} from "../studio-workspaces";

import type { StudioWorkspaceLayoutSource } from "../studio-menu-session-model";
import type { StudioDrawingClarityBaseline } from "../studio-cuttoon-editor/StudioDrawingClarityPolicy";
import type { PendingStudioWorkspaceSync } from "./page-editor-ui-contracts";
import type {
  StudioWorkspacePersistenceRuntime,
  StudioWorkspaceRuntimeSaveResult,
} from "./workspace-sqlite-runtime";

export {
  persistStudioPrimaryTool,
  useStudioInitialPrimaryTool,
  useStudioUiBooleanPreferenceHydration,
  useStudioWorkspacePanelOpenOverrides,
} from "./page-workspace-panel-preferences";
export type {
  StudioUiBooleanPreferenceHydrationContext,
  StudioWorkspacePanelOpenOverrides,
  StudioWorkspacePanelOpenOverridesContext,
} from "./page-workspace-panel-preferences";

/** StudioPage에서 추출한 작업공간 SQLite/OPFS 지속성 클러스터 — owner-scoped hydration,
 * dirty revision fence와 상태·ref 소유권은 유지하며, 훅 인자에서 파생된 ref 별칭의 변이는
 * 컴파일 경계 밖(모듈 함수)에서 수행한다 — live/studio-collaboration-wiring.ts와 같은 패턴.
 */
export interface StudioPageWorkspacePersistenceContext {
  readonly taskWorkspaceId?: StudioDefaultWorkspaceId | null;
  readonly applyStudioWorkspaceLayout: (
    layout: StudioWorkspaceLayout,
    workspaceId?: StudioWorkspaceId,
    source?: StudioWorkspaceLayoutSource,
    clearSyncNotice?: boolean
  ) => void;
  readonly currentWorkspaceOwnerScope: string;
  readonly drawingPaletteDragging: boolean;
  readonly drawingPaletteDraggingRef: MutableRefObject<boolean>;
  readonly leftResize: { readonly dragging: boolean };
  readonly liveWorkspaceLayout: StudioWorkspaceLayout;
  readonly liveWorkspaceLayoutRef: MutableRefObject<StudioWorkspaceLayout>;
  readonly pendingExternalWorkspaceSync: PendingStudioWorkspaceSync | null;
  readonly pendingExternalWorkspaceSyncRef:
    MutableRefObject<PendingStudioWorkspaceSync | null>;
  readonly rightResize: { readonly dragging: boolean };
  readonly setPendingExternalWorkspaceSync:
    Dispatch<SetStateAction<PendingStudioWorkspaceSync | null>>;
  readonly setWorkspaceMenuEpoch: Dispatch<SetStateAction<number>>;
  readonly setWorkspacePersistence: Dispatch<SetStateAction<StudioWorkspaceLoadResult>>;
  readonly setStudioDrawingClarityBaseline: Dispatch<SetStateAction<StudioDrawingClarityBaseline | null>>;
  readonly setWorkspaceSyncNotice: Dispatch<SetStateAction<string | null>>;
  readonly setWorkspaceSyncRetryEpoch: Dispatch<SetStateAction<number>>;
  readonly studioAuthUserId: string | null;
  readonly workspaceDirtyRevisionRef: MutableRefObject<number>;
  readonly workspaceHydrationGenerationRef: MutableRefObject<number>;
  readonly workspacePersistenceRef: MutableRefObject<StudioWorkspaceLoadResult>;
  readonly workspaceRuntimeRef: MutableRefObject<StudioWorkspacePersistenceRuntime | null>;
  readonly workspaceSyncBaseStateRef: MutableRefObject<StudioWorkspaceState>;
  readonly workspaceSyncRetryEpoch: number;
  readonly workspaceSyncSequenceRef: MutableRefObject<number>;
}

export interface StudioPageWorkspacePersistenceResult {
  readonly persistStudioWorkspaceState: (
    nextState: StudioWorkspaceState
  ) => StudioWorkspaceSaveResult;
}

type StudioWorkspaceLayoutApplier = StudioPageWorkspacePersistenceContext[
  "applyStudioWorkspaceLayout"
];

/** 지속성 스냅샷 ref+state 동기 갱신 — 훅 인자 ref 변이라 컴파일 경계 밖에서 수행한다. */
function commitStudioWorkspacePersistenceSnapshot(
  context: StudioPageWorkspacePersistenceContext,
  next: StudioWorkspaceLoadResult
): void {
  context.workspacePersistenceRef.current = next;
  context.setWorkspacePersistence(next);
}

/** 보류된 외부 동기화 ref+state 동기 교체 — 훅 인자 ref 변이라 컴파일 경계 밖에서 수행한다. */
function replaceStudioPendingExternalWorkspaceSync(
  context: StudioPageWorkspacePersistenceContext,
  next: PendingStudioWorkspaceSync | null
): void {
  context.pendingExternalWorkspaceSyncRef.current = next;
  context.setPendingExternalWorkspaceSync(next);
}

function runtimeFailureNotice(
  result: Pick<StudioWorkspaceRuntimeSaveResult, "failure" | "authority">,
): string | null {
  if (result.failure === "owner-mismatch") {
    return "계정이 바뀌어 이전 작업공간 변경을 저장하지 않았어요.";
  }
  if (result.failure === "ownership-busy") {
    return STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT;
  }
  if (result.authority === "memory-only" || result.failure) {
    return "SQLite/OPFS 저장을 사용할 수 없어 작업공간 변경을 현재 세션에 유지하고 있어요.";
  }
  return null;
}

function persistStudioWorkspaceStateWithContext(
  context: StudioPageWorkspacePersistenceContext,
  nextState: StudioWorkspaceState,
): StudioWorkspaceSaveResult {
  const {
    currentWorkspaceOwnerScope,
    pendingExternalWorkspaceSyncRef,
    setWorkspaceSyncNotice,
    workspaceDirtyRevisionRef,
    workspacePersistenceRef,
    workspaceRuntimeRef,
    workspaceSyncBaseStateRef,
  } = context;
  const updateWorkspacePersistenceSnapshot = (next: StudioWorkspaceLoadResult): void =>
    commitStudioWorkspacePersistenceSnapshot(context, next);
  const ownerScope = currentWorkspaceOwnerScope;
  const current = workspacePersistenceRef.current;
  const scopedState = normalizeStudioWorkspaceStateForOwner(nextState, ownerScope);
  const guardRevision = workspaceDirtyRevisionRef.current + 1;
  workspaceDirtyRevisionRef.current = guardRevision;

  const blockedByOwner = current.ownerScope !== ownerScope;
  const blockedByExternalMerge = pendingExternalWorkspaceSyncRef.current !== null;
  const optimistic: StudioWorkspaceLoadResult = {
    ...current,
    state: blockedByOwner ? current.state : scopedState,
    ownerScope,
    status: "session-only",
    failure: blockedByOwner ? "owner-mismatch" : null,
  };
  if (!blockedByOwner) updateWorkspacePersistenceSnapshot(optimistic);

  if (blockedByOwner || blockedByExternalMerge) {
    setWorkspaceSyncNotice(
      blockedByOwner
        ? "계정 전환 중이라 이전 작업공간 변경을 저장하지 않았어요."
        : "다른 탭의 변경과 안전하게 합치는 동안 이 작업공간 변경은 현재 세션에 유지돼요.",
    );
    return Object.freeze({
      state: optimistic.state,
      ownerScope,
      status: "session-only" as const,
      failure: blockedByOwner ? "owner-mismatch" as const : null,
    });
  }

  const runtime = workspaceRuntimeRef.current;
  if (!runtime || runtime.ownerScope !== ownerScope) {
    setWorkspaceSyncNotice(
      "SQLite/OPFS 작업공간 저장소를 준비하는 동안 변경을 현재 세션에 유지하고 있어요.",
    );
    return Object.freeze({
      state: scopedState,
      ownerScope,
      status: "session-only" as const,
      failure: "storage-unavailable" as const,
    });
  }

  void runtime.save(scopedState, current.ownerScope, guardRevision).then((result) => {
    if (
      workspaceRuntimeRef.current !== runtime
      || result.ownerScope !== currentWorkspaceOwnerScope
      || result.guardRevision !== workspaceDirtyRevisionRef.current
    ) {
      return;
    }
    const nextPersistence: StudioWorkspaceLoadResult = {
      ...workspacePersistenceRef.current,
      state: result.state,
      ownerScope: result.ownerScope,
      source: result.status === "persisted" ? "current" : "default",
      status: result.status,
      failure: result.failure,
    };
    if (result.status === "persisted" && result.failure === null) {
      workspaceSyncBaseStateRef.current = result.state;
    }
    updateWorkspacePersistenceSnapshot(nextPersistence);
    setWorkspaceSyncNotice(runtimeFailureNotice(result));
  }).catch(() => {
    if (workspaceRuntimeRef.current !== runtime) return;
    setWorkspaceSyncNotice(
      "SQLite/OPFS 작업공간 저장을 확인하지 못해 변경을 현재 세션에 유지하고 있어요.",
    );
  });

  return Object.freeze({
    state: scopedState,
    ownerScope,
    status: "session-only" as const,
    failure: null,
  });
}

// owner가 바뀔 때마다 별도의 SQLite/OPFS runtime을 열고, 늦은 hydration은 dirty revision
// fence로 막는다. BroadcastChannel은 상태를 운반하지 않고 revision invalidation만 전달한다.
function runStudioWorkspaceOwnerHydration(
  context: StudioPageWorkspacePersistenceContext,
  applyStudioWorkspaceLayoutFromEffect: StudioWorkspaceLayoutApplier,
): () => void {
  const {
    currentWorkspaceOwnerScope,
    drawingPaletteDraggingRef,
    pendingExternalWorkspaceSyncRef,
    setWorkspaceSyncNotice,
    studioAuthUserId,
    workspaceDirtyRevisionRef,
    workspaceHydrationGenerationRef,
    workspacePersistenceRef,
    workspaceRuntimeRef,
    workspaceSyncBaseStateRef,
    workspaceSyncSequenceRef,
  } = context;
  const updateWorkspacePersistenceSnapshot = (next: StudioWorkspaceLoadResult): void =>
    commitStudioWorkspacePersistenceSnapshot(context, next);
  const replacePendingExternalWorkspaceSync = (
    next: PendingStudioWorkspaceSync | null,
  ): void => replaceStudioPendingExternalWorkspaceSync(context, next);
  const generation = workspaceHydrationGenerationRef.current + 1;
  context.setStudioDrawingClarityBaseline(null);
  workspaceHydrationGenerationRef.current = generation;
  workspaceDirtyRevisionRef.current = 0;
  const ownerScope = currentWorkspaceOwnerScope;
  workspaceRuntimeRef.current?.close();
  workspaceRuntimeRef.current = null;

  const defaultState = applyStudioTaskWorkspace(
    createStudioWorkspaceDefaultState(studioAuthUserId), context.taskWorkspaceId,
  );
  const initialPersistence: StudioWorkspaceLoadResult = {
    state: defaultState,
    ownerScope,
    source: "default",
    status: "session-only",
    failure: null,
  };
  workspaceSyncBaseStateRef.current = defaultState;
  replacePendingExternalWorkspaceSync(null);
  updateWorkspacePersistenceSnapshot(initialPersistence);
  applyStudioWorkspaceLayoutFromEffect(
    defaultState.liveLayout,
    defaultState.activeWorkspaceId,
    "owner-scope-change",
    false,
  );

  let active = true;
  let runtime: StudioWorkspacePersistenceRuntime | null = null;
  let unsubscribe: () => void = () => undefined;
  void import("./workspace-sqlite-runtime").then(async (module) => {
    if (!active || workspaceHydrationGenerationRef.current !== generation) return;
    runtime = module.createStudioWorkspacePersistenceRuntime({
      userId: studioAuthUserId,
    });
    workspaceRuntimeRef.current = runtime;
    unsubscribe = runtime.subscribeInvalidation((invalidation) => {
      if (
        workspaceRuntimeRef.current !== runtime
        || invalidation.ownerScope !== ownerScope
      ) {
        return;
      }
      const previous = pendingExternalWorkspaceSyncRef.current;
      const sequence = workspaceSyncSequenceRef.current + 1;
      workspaceSyncSequenceRef.current = sequence;
      replacePendingExternalWorkspaceSync({
        ownerScope,
        authorityRevision: Math.max(
          invalidation.revision,
          previous?.ownerScope === ownerScope ? previous.authorityRevision : 0,
        ),
        sequence,
        baseState:
          previous?.ownerScope === ownerScope
            ? previous.baseState
            : workspaceSyncBaseStateRef.current,
      });
      if (drawingPaletteDraggingRef.current) {
        setWorkspaceSyncNotice(
          "팔레트 크기 조절 중이라 다른 탭의 작업공간 변경을 보류했어요.",
        );
      }
    });

    const result = await runtime.hydrate({
      getCurrentState: () => {
        const current = workspacePersistenceRef.current;
        return current.ownerScope === ownerScope ? current.state : defaultState;
      },
      getDirtyRevision: () => workspaceDirtyRevisionRef.current,
    });
    if (
      !active
      || workspaceRuntimeRef.current !== runtime
      || workspaceHydrationGenerationRef.current !== generation
      || result.ownerScope !== ownerScope
      || result.guardRevision !== workspaceDirtyRevisionRef.current
    ) {
      return;
    }
    workspaceSyncBaseStateRef.current = result.state;
    const hydratedState = workspaceDirtyRevisionRef.current === 0
      ? applyStudioTaskWorkspace(result.state, context.taskWorkspaceId)
      : result.state;
    context.setStudioDrawingClarityBaseline(result.failure === null && result.authority === "sqlite-opfs"
      ? Object.freeze({ ownerScope, source: result.source, state: hydratedState }) : null);
    updateWorkspacePersistenceSnapshot({
      state: hydratedState,
      ownerScope: result.ownerScope,
      source: result.source,
      status: hydratedState === result.state ? result.status : "session-only",
      failure: result.failure,
    });
    applyStudioWorkspaceLayoutFromEffect(
      hydratedState.liveLayout,
      hydratedState.activeWorkspaceId,
      "owner-hydration",
      false,
    );
    setWorkspaceSyncNotice(
      result.failure === "ownership-busy"
        ? null
        : result.authority === "memory-only"
          ? "SQLite/OPFS 작업공간 저장소를 열지 못해 현재 세션에서 계속 작업할 수 있어요."
          : result.conflictPaths.length > 0
            ? "초기 작업공간을 현재 세션 변경과 안전하게 합쳤어요."
            : null,
    );
  }).catch(() => {
    if (!active || workspaceHydrationGenerationRef.current !== generation) return;
    setWorkspaceSyncNotice(
      "SQLite/OPFS 작업공간 모듈을 열지 못해 변경을 현재 세션에 유지하고 있어요.",
    );
  });

  return () => {
    active = false;
    unsubscribe();
    if (runtime && workspaceRuntimeRef.current === runtime) {
      workspaceRuntimeRef.current = null;
    }
    runtime?.close();
  };
}

// 드래그나 작업공간 메뉴 편집과 겹친 외부 revision은 상호작용 종료 뒤 SQLite에서 다시
// 읽고 base/local/external 3-way merge한다. 같은 경로 충돌만 현재 탭 우선으로 남긴다.
function replayStudioPendingExternalWorkspaceSync(
  context: StudioPageWorkspacePersistenceContext,
  applyStudioWorkspaceLayoutFromEffect: StudioWorkspaceLayoutApplier,
): (() => void) | undefined {
  const {
    currentWorkspaceOwnerScope,
    drawingPaletteDragging,
    leftResize,
    liveWorkspaceLayoutRef,
    pendingExternalWorkspaceSync,
    pendingExternalWorkspaceSyncRef,
    rightResize,
    setWorkspaceMenuEpoch,
    setWorkspaceSyncNotice,
    setWorkspaceSyncRetryEpoch,
    workspaceDirtyRevisionRef,
    workspacePersistenceRef,
    workspaceRuntimeRef,
    workspaceSyncBaseStateRef,
    workspaceSyncSequenceRef,
  } = context;
  const updateWorkspacePersistenceSnapshot = (next: StudioWorkspaceLoadResult): void =>
    commitStudioWorkspacePersistenceSnapshot(context, next);
  const replacePendingExternalWorkspaceSync = (
    next: PendingStudioWorkspaceSync | null,
  ): void => replaceStudioPendingExternalWorkspaceSync(context, next);
  if (
    leftResize.dragging
    || rightResize.dragging
    || drawingPaletteDragging
    || !pendingExternalWorkspaceSync
  ) {
    return;
  }

  const pendingSync = pendingExternalWorkspaceSync;
  const ownerScope = currentWorkspaceOwnerScope;
  const runtime = workspaceRuntimeRef.current;
  if (
    pendingSync.ownerScope !== ownerScope
    || !runtime
    || runtime.ownerScope !== ownerScope
    || workspacePersistenceRef.current.ownerScope !== ownerScope
  ) {
    replacePendingExternalWorkspaceSync(null);
    setWorkspaceSyncNotice(
      "계정이 바뀌어 이전 탭에서 보류한 작업공간 변경을 반영하지 않았어요.",
    );
    return;
  }

  let cancelled = false;
  let deferredWorkspaceMenu: HTMLElement | null = null;
  let retryFrame: number | null = null;
  const retryAfterWorkspaceMenu = () => {
    if (retryFrame !== null) return;
    retryFrame = globalThis.requestAnimationFrame(() => {
      retryFrame = null;
      setWorkspaceSyncRetryEpoch((current) => current + 1);
    });
  };
  const deferWhileWorkspaceMenuOpen = () => {
    const workspaceMenu = document.querySelector<HTMLElement>(
      '[data-testid="studio-workspace-dialog"]:not([hidden])',
    );
    if (!workspaceMenu) return false;
    setWorkspaceSyncNotice(
      "작업공간 편집을 마치면 다른 탭의 변경과 자동으로 합칠게요.",
    );
    if (deferredWorkspaceMenu !== workspaceMenu) {
      deferredWorkspaceMenu?.removeEventListener("focusout", retryAfterWorkspaceMenu);
      deferredWorkspaceMenu = workspaceMenu;
      workspaceMenu.addEventListener("focusout", retryAfterWorkspaceMenu, {
        once: true,
      });
    }
    return true;
  };
  const cancelPendingMerge = () => {
    cancelled = true;
    deferredWorkspaceMenu?.removeEventListener("focusout", retryAfterWorkspaceMenu);
    if (retryFrame !== null) globalThis.cancelAnimationFrame(retryFrame);
  };
  if (deferWhileWorkspaceMenuOpen()) return cancelPendingMerge;

  void runtime.reconcile({
    sourceOwnerScope: ownerScope,
    baseState: pendingSync.baseState,
    getLocalState: () => {
      const current = workspacePersistenceRef.current;
      return updateStudioWorkspaceLiveLayout(
        current.ownerScope === ownerScope ? current.state : pendingSync.baseState,
        liveWorkspaceLayoutRef.current,
      );
    },
    getDirtyRevision: () => workspaceDirtyRevisionRef.current,
  }).then((result) => {
    if (cancelled || workspaceRuntimeRef.current !== runtime) return;
    const latestPending = pendingExternalWorkspaceSyncRef.current;
    if (
      !latestPending
      || latestPending.sequence !== pendingSync.sequence
      || latestPending.authorityRevision !== pendingSync.authorityRevision
      || result.ownerScope !== ownerScope
    ) {
      return;
    }
    if (deferWhileWorkspaceMenuOpen()) return;
    if (result.guardRevision !== workspaceDirtyRevisionRef.current) {
      const sequence = workspaceSyncSequenceRef.current + 1;
      workspaceSyncSequenceRef.current = sequence;
      replacePendingExternalWorkspaceSync({ ...latestPending, sequence });
      return;
    }

    workspaceSyncBaseStateRef.current = result.state;
    replacePendingExternalWorkspaceSync(null);
    updateWorkspacePersistenceSnapshot({
      ...workspacePersistenceRef.current,
      state: result.state,
      ownerScope: result.ownerScope,
      source: result.status === "persisted" ? "current" : "default",
      status: result.status,
      failure: result.failure,
    });
    applyStudioWorkspaceLayoutFromEffect(
      result.state.liveLayout,
      result.state.activeWorkspaceId,
      "external-sync",
      false,
    );
    setWorkspaceMenuEpoch((current) => current + 1);
    setWorkspaceSyncNotice(
      result.conflictPaths.length > 0
        ? "다른 탭의 변경을 합쳤어요. 겹친 "
          + result.conflictPaths.length
          + "개 설정은 현재 탭 값을 유지했어요."
        : result.status === "persisted"
          ? "다른 탭의 변경과 현재 배치를 안전하게 합쳤어요."
          : runtimeFailureNotice(result),
    );
  }).catch(() => {
    if (cancelled || workspaceRuntimeRef.current !== runtime) return;
    const latestPending = pendingExternalWorkspaceSyncRef.current;
    if (!latestPending || latestPending.sequence !== pendingSync.sequence) return;
    const current = workspacePersistenceRef.current;
    const localState = updateStudioWorkspaceLiveLayout(
      current.state,
      liveWorkspaceLayoutRef.current,
    );
    replacePendingExternalWorkspaceSync(null);
    updateWorkspacePersistenceSnapshot({
      ...current,
      state: localState,
      status: "session-only",
      failure: "verification-failed",
    });
    setWorkspaceSyncNotice(
      "다른 탭의 변경을 합치지 못해 현재 배치를 이 세션에 유지했어요.",
    );
  });
  return cancelPendingMerge;
}

export function useStudioPageWorkspacePersistence(
  context: StudioPageWorkspacePersistenceContext
): StudioPageWorkspacePersistenceResult {
  const {
    applyStudioWorkspaceLayout,
    currentWorkspaceOwnerScope,
    drawingPaletteDragging,
    leftResize,
    liveWorkspaceLayout,
    pendingExternalWorkspaceSync,
    rightResize,
    studioAuthUserId,
    taskWorkspaceId,
    workspaceSyncRetryEpoch,
  } = context;
  const applyStudioWorkspaceLayoutFromEffect = useEffectEvent(applyStudioWorkspaceLayout);
  // useEffectEvent: 본문은 항상 커밋 시점의 최신 컨텍스트를 읽고, 재실행 트리거는 아래 의존성
  // 배열이 단독으로 소유한다 — 추출 전 StudioPage 클로저 캡처와 동일한 계약.
  const runStudioWorkspaceOwnerHydrationFromEffect = useEffectEvent(
    () => runStudioWorkspaceOwnerHydration(context, applyStudioWorkspaceLayoutFromEffect),
  );
  const replayStudioPendingExternalWorkspaceSyncFromEffect = useEffectEvent(
    () => replayStudioPendingExternalWorkspaceSync(
      context,
      applyStudioWorkspaceLayoutFromEffect,
    ),
  );
  useEffect(
    () => runStudioWorkspaceOwnerHydrationFromEffect(),
    [currentWorkspaceOwnerScope, studioAuthUserId, taskWorkspaceId],
  );
  useEffect(
    () => replayStudioPendingExternalWorkspaceSyncFromEffect(),
    [
      currentWorkspaceOwnerScope,
      drawingPaletteDragging,
      leftResize.dragging,
      liveWorkspaceLayout,
      pendingExternalWorkspaceSync,
      rightResize.dragging,
      studioAuthUserId,
      workspaceSyncRetryEpoch,
    ],
  );
  return {
    persistStudioWorkspaceState: (nextState: StudioWorkspaceState) =>
      persistStudioWorkspaceStateWithContext(context, nextState),
  };
}
