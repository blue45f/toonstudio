/**
 * 실시간 협업 공급자의 지연 진입 경계.
 *
 * workId와 참여자 정보가 준비되면 본체를 지연 로드한다. 익명 원고도 instantWorkId와
 * 참여자가 있으므로 이 경계를 통과한다. 편집기 children은 안정적인 바깥 컨텍스트에
 * 남기고 런타임만 별도 형제로 마운트해 캔버스 DOM·입력 리스너를 교체하지 않는다.
 * 한 번 활성화한 런타임 인스턴스는 유지하여 기존 복구·철회 래치를 보존한다.
 */
import { memo, Suspense, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ContextType } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioScopedWriteAuthorityContext } from "../team-collab/studio-scoped-write-context";
import {
  createStudioLiveSyncChannel,
  EMPTY_STUDIO_LIVE_CONTEXT,
  StudioLiveCollaborationContext,
  StudioLiveSyncChannelContext,
  type StudioLiveCollaborationContextValue,
} from "./studio-live-collaboration-context";
import {
  clearPendingStudioP2pHuddleOpen,
  clearPendingStudioP2pHuddleOpenForOwner,
  hasMountedStudioP2pHuddleLauncher,
  normalizeStudioP2pHuddleOpenDetail,
  queuePendingStudioP2pHuddleOpen,
  STUDIO_P2P_HUDDLE_CLOSE_EVENT,
  STUDIO_P2P_HUDDLE_OPEN_EVENT,
  StudioP2pHuddleOwnerContext,
  type StudioP2pHuddleCloseDetail,
  type StudioP2pHuddleOpenDetail,
} from "./huddle/studio-p2p-huddle-events";
import { projectStudioLiveSyncSnapshot } from "./studio-live-sync-safety";

import type { StudioLiveCollaborationProviderProps } from "./StudioLiveCollaborationProvider";

const LazyStudioLiveCollaborationProvider = lazyRetry(
  () =>
    import("./StudioLiveCollaborationProvider").then((mod) => ({
      default: mod.StudioLiveCollaborationProvider,
    })),
  "StudioLiveCollaborationProvider",
);

type RuntimeProps = Omit<StudioLiveCollaborationProviderProps, "children">;

interface RuntimeScope {
  readonly workId: string | null;
  readonly outboxScope: string | null;
  readonly participantName: string | null;
  readonly participantRole: NonNullable<RuntimeProps["participant"]>["role"] | null;
  readonly transportFactory: RuntimeProps["transportFactory"];
  readonly serverRequired: boolean;
  readonly ephemeralOnly: boolean;
  readonly scopedWrite: ContextType<typeof StudioScopedWriteAuthorityContext>;
}

interface RuntimeSnapshot {
  readonly scope: RuntimeScope;
  readonly value: StudioLiveCollaborationContextValue;
}

type PublishRuntimeSnapshot = (snapshot: RuntimeSnapshot) => void;

function sameApartFromSync(left: StudioLiveCollaborationContextValue, right: StudioLiveCollaborationContextValue): boolean {
  const keys = Object.keys(right) as (keyof StudioLiveCollaborationContextValue)[];
  return keys.length === Object.keys(left).length && keys.every((key) => key === "sync" || Object.is(left[key], right[key]));
}

function IdleStudioLiveNotifications({
  value,
  onRoomChange,
  onCrdtDocumentChange,
  onEditSafetyChange,
  onAuthoritativeSaveBarrierChange,
}: RuntimeProps & { readonly value: StudioLiveCollaborationContextValue }) {
  useEffect(() => {
    onAuthoritativeSaveBarrierChange?.(null);
    onCrdtDocumentChange?.(null, null);
    onRoomChange?.(null);
  }, [onAuthoritativeSaveBarrierChange, onCrdtDocumentChange, onRoomChange]);

  useEffect(() => {
    onEditSafetyChange?.(value.sync.editsDurablyProtected);
  }, [onEditSafetyChange, value.sync.editsDurablyProtected]);
  return null;
}

function RuntimeContextRelay({ scope, publish }: {
  readonly scope: RuntimeScope;
  readonly publish: PublishRuntimeSnapshot;
}) {
  const value = useContext(StudioLiveCollaborationContext);
  const [observedScope, setObservedScope] = useState(scope);
  const [settledScope, setSettledScope] = useState(scope);
  // serverRequired 변경은 먼저 transportPreference를 바꾸고 다음 passive effect에서
  // room·outbox를 초기화한다. 관측과 확정을 두 단계로 나눠 그 사이 남은 이전 room을
  // 새 scope로 다시 발행하지 않는다. 본체 인스턴스와 복구·철회 래치는 계속 유지한다.
  useEffect(() => { setObservedScope(scope); }, [scope]);
  useEffect(() => {
    if (observedScope === scope) setSettledScope(scope);
  }, [observedScope, scope]);
  useLayoutEffect(() => {
    if (settledScope === scope) publish({ scope, value });
  }, [publish, scope, settledScope, value]);
  return null;
}

const StudioLiveRuntime = memo(function StudioLiveRuntime({
  scope, publish, idleValue, ...props
}: RuntimeProps & {
  readonly scope: RuntimeScope;
  readonly publish: PublishRuntimeSnapshot;
  readonly idleValue: StudioLiveCollaborationContextValue;
}) {
  return (
    <Suspense fallback={<IdleStudioLiveNotifications {...props} value={idleValue} />}>
      <LazyStudioLiveCollaborationProvider {...props}>
        <RuntimeContextRelay scope={scope} publish={publish} />
      </LazyStudioLiveCollaborationProvider>
    </Suspense>
  );
});

const STUDIO_LIVE_OWNER_ROOM_SESSION_KEY = "toonspectrum:studio-live-owner-room:v1";
const STUDIO_LIVE_INSTANT_PREFIX = "work-instant-";
const STUDIO_LIVE_EXPLICIT_ACTIVATE_EVENT = "toonstudio:studio-live-activate";

const locationSearchListeners = new Set<() => void>();
let originalHistoryPushState: History["pushState"] | null = null;
let originalHistoryReplaceState: History["replaceState"] | null = null;
let patchedHistoryPushState: History["pushState"] | null = null;
let patchedHistoryReplaceState: History["replaceState"] | null = null;

function notifyLocationSearchChange(): void {
  queueMicrotask(() => {
    for (const listener of locationSearchListeners) listener();
  });
}

function subscribeLocationSearch(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const shouldInstall = locationSearchListeners.size === 0;
  locationSearchListeners.add(listener);
  const onPopState = () => listener();
  window.addEventListener("popstate", onPopState);
  if (shouldInstall && window.history) {
    originalHistoryPushState = window.history.pushState.bind(window.history);
    originalHistoryReplaceState = window.history.replaceState.bind(window.history);
    const pushRaw = originalHistoryPushState;
    const replaceRaw = originalHistoryReplaceState;
    patchedHistoryPushState = function pushState(...args: Parameters<History["pushState"]>) {
      pushRaw(...args);
      notifyLocationSearchChange();
    };
    patchedHistoryReplaceState = function replaceState(...args: Parameters<History["replaceState"]>) {
      replaceRaw(...args);
      notifyLocationSearchChange();
    };
    window.history.pushState = patchedHistoryPushState;
    window.history.replaceState = patchedHistoryReplaceState;
  }
  return () => {
    window.removeEventListener("popstate", onPopState);
    locationSearchListeners.delete(listener);
    if (locationSearchListeners.size === 0 && window.history) {
      if (patchedHistoryPushState && window.history.pushState === patchedHistoryPushState && originalHistoryPushState) {
        window.history.pushState = originalHistoryPushState;
      }
      if (patchedHistoryReplaceState && window.history.replaceState === patchedHistoryReplaceState && originalHistoryReplaceState) {
        window.history.replaceState = originalHistoryReplaceState;
      }
      originalHistoryPushState = null;
      originalHistoryReplaceState = null;
      patchedHistoryPushState = null;
      patchedHistoryReplaceState = null;
    }
  };
}

function readLocationSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

function readServerLocationSearch(): string {
  return "";
}

function hasJoinedOrInvitedCollaborationRoom(workId: string, locationSearch: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const search = new URLSearchParams(locationSearch);
    const inviteRole = search.get("role")?.trim() ?? "";
    if (inviteRole === "viewer" || inviteRole === "commenter" || inviteRole === "editor") return true;
    const roomParam = search.get("room")?.trim() ?? "";
    if (!roomParam) return false;
    let ownerRoom: string | null = null;
    try {
      ownerRoom = window.sessionStorage?.getItem(STUDIO_LIVE_OWNER_ROOM_SESSION_KEY)?.trim() || null;
    } catch {
      ownerRoom = null;
    }
    return roomParam !== workId || ownerRoom !== workId;
  } catch {
    return false;
  }
}

function shouldActivateStudioLiveRuntime(
  props: RuntimeProps,
  explicitActivation: boolean,
  locationSearch: string,
): boolean {
  if (!props.workId || !props.participant?.displayName || !props.participant?.role) {
    return false;
  }
  if (explicitActivation) return true;
  if (props.outboxScope && props.outboxScope.trim().length > 0) return true;
  if (props.ephemeralOnly === true) return true;
  if (props.participant.role !== "editor") return true;
  if (!props.workId.startsWith(STUDIO_LIVE_INSTANT_PREFIX)) return true;
  return hasJoinedOrInvitedCollaborationRoom(props.workId, locationSearch);
}

// scope 객체 정체성마다 고유한 소유자 토큰을 부여한다(render 중 ref 변경 없이 순수/StrictMode 안전).
let nextRuntimeScopeOwnerSeq = 0;
const runtimeScopeOwnerIds = new WeakMap<object, string>();
function resolveRuntimeScopeOwnerId(baseOwnerId: string, scope: object): string {
  let id = runtimeScopeOwnerIds.get(scope);
  if (!id) {
    nextRuntimeScopeOwnerSeq += 1;
    id = `${baseOwnerId}:${nextRuntimeScopeOwnerSeq}`;
    runtimeScopeOwnerIds.set(scope, id);
  }
  return id;
}

export function StudioLiveCollaborationProviderLazy({
  children, ...props
}: StudioLiveCollaborationProviderProps) {
  const scopedWrite = useContext(StudioScopedWriteAuthorityContext);
  const scope = useMemo<RuntimeScope>(() => ({
    workId: props.workId,
    outboxScope: props.outboxScope ?? null,
    participantName: props.participant?.displayName ?? null,
    participantRole: props.participant?.role ?? null,
    transportFactory: props.transportFactory,
    serverRequired: props.serverRequired === true,
    ephemeralOnly: props.ephemeralOnly === true,
    scopedWrite,
  }), [props.workId, props.outboxScope, props.participant?.displayName, props.participant?.role,
    props.transportFactory, props.serverRequired, props.ephemeralOnly, scopedWrite]);
  const scopedWriteActive = Boolean(scopedWrite?.snapshot?.scopedWrite);
  const idleValue = useMemo<StudioLiveCollaborationContextValue>(() => ({
    ...EMPTY_STUDIO_LIVE_CONTEXT,
    serverAvailable: props.transportFactory !== undefined,
    localFallbackAllowed: true,
    usingLocalFallback: props.transportFactory !== undefined && !props.serverRequired,
    sync: projectStudioLiveSyncSnapshot({
      availability: "idle", mode: null, canEdit: false, scopedWrite: scopedWriteActive,
      telemetry: null, operationSyncReady: false, terminalTransportState: null,
      transportMessage: null,
    }),
    connectionRecovery: "idle",
  }), [props.transportFactory, props.serverRequired, scopedWriteActive]);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
  const [syncChannel] = useState(createStudioLiveSyncChannel);
  const publishedRef = useRef<RuntimeSnapshot | null>(null);
  const publish = useCallback<PublishRuntimeSnapshot>((next) => {
    // 동기화 상태만 바뀌었으면 context는 그대로 두고, 그 상태를 읽는 곳에만 알린다.
    const published = publishedRef.current;
    const shown = published?.scope === next.scope && sameApartFromSync(published.value, next.value) ? published : next;
    syncChannel.set({ value: shown.value, sync: next.value.sync });
    if (shown === published) return;
    publishedRef.current = next;
    setSnapshot(next);
  }, [syncChannel]);
  const [explicitActivation, setExplicitActivation] = useState(false);
  const locationSearch = useSyncExternalStore(
    subscribeLocationSearch,
    readLocationSearch,
    readServerLocationSearch,
  );
  const hasParticipantSession = Boolean(
    props.workId && props.participant?.displayName && props.participant?.role,
  );
  const shouldActivate = shouldActivateStudioLiveRuntime(props, explicitActivation, locationSearch);
  const [activated, setActivated] = useState(shouldActivate);
  const ownerId = useId();
  const sessionOwnerId = resolveRuntimeScopeOwnerId(ownerId, scope);

  useEffect(() => {
    if (shouldActivate && !activated) {
      setActivated(true);
    }
  }, [activated, shouldActivate]);

  useEffect(() => {
    if (activated || !hasParticipantSession || typeof window === "undefined") return;
    const handleExplicitActivate = () => {
      setExplicitActivation(true);
    };
    window.addEventListener(STUDIO_LIVE_EXPLICIT_ACTIVATE_EVENT, handleExplicitActivate);
    return () => window.removeEventListener(STUDIO_LIVE_EXPLICIT_ACTIVATE_EVENT, handleExplicitActivate);
  }, [activated, hasParticipantSession]);

  // 대화 open 요청은 런처 청크가 뜨기 전에 사라지지 않도록 대기열에 넣고 런타임을 깨운다.
  // 활성화 이후에도 이 공급자의 런처가 마운트되기 전까지는 계속 듣는다(마운트 후엔 런처가 직접 처리).
  // 언마운트·workId/세션 변경 시 이 공급자가 쌓은 미소비 요청은 폐기한다.
  useEffect(() => {
    if (!hasParticipantSession || typeof window === "undefined") return;
    const handleHuddleOpen = (event: Event) => {
      if (hasMountedStudioP2pHuddleLauncher(sessionOwnerId)) return;
      const detail = normalizeStudioP2pHuddleOpenDetail(
        (event as CustomEvent<StudioP2pHuddleOpenDetail>).detail ?? {},
      );
      if (!detail) return;
      queuePendingStudioP2pHuddleOpen(detail, sessionOwnerId);
      setExplicitActivation(true);
    };
    window.addEventListener(STUDIO_P2P_HUDDLE_OPEN_EVENT, handleHuddleOpen);
    return () => {
      window.removeEventListener(STUDIO_P2P_HUDDLE_OPEN_EVENT, handleHuddleOpen);
      clearPendingStudioP2pHuddleOpenForOwner(sessionOwnerId);
    };
  }, [hasParticipantSession, sessionOwnerId]);

  // 런처가 마운트되기 전 close가 오면 대기 중인 open 요청을 폐기한다.
  useEffect(() => {
    if (!hasParticipantSession || typeof window === "undefined") return;
    const handleHuddleClose = (event: Event) => {
      clearPendingStudioP2pHuddleOpen((event as CustomEvent<StudioP2pHuddleCloseDetail>).detail?.conversationId, sessionOwnerId);
    };
    window.addEventListener(STUDIO_P2P_HUDDLE_CLOSE_EVENT, handleHuddleClose);
    return () => window.removeEventListener(STUDIO_P2P_HUDDLE_CLOSE_EVENT, handleHuddleClose);
  }, [hasParticipantSession, sessionOwnerId]);

  // 단독 소유자 즉석 방(work-instant-*)은 사용자가 공유·초대·허들·명시적 협업 시작을 누르거나
  // 초대 링크(?room= 불일치·?role=viewer|commenter|editor)로 진입했을 때만 협업/CRDT 본체를 연다.
  // runtime의 props에서 editor children을 제외한다. context 전달로 바깥이 렌더되어도
  // memo 형제는 다시 실행되지 않아 매 render 새 value를 만드는 본체와 피드백 루프가 없다.
  return (
    <StudioLiveSyncChannelContext.Provider value={syncChannel}>
      <StudioLiveCollaborationContext.Provider value={snapshot?.scope === scope ? snapshot.value : idleValue}>
        {children}
        {activated || shouldActivate ? (
          <StudioP2pHuddleOwnerContext.Provider value={sessionOwnerId}>
            <StudioLiveRuntime {...props} scope={scope} publish={publish} idleValue={idleValue} />
          </StudioP2pHuddleOwnerContext.Provider>
        ) : <IdleStudioLiveNotifications {...props} value={idleValue} />}
      </StudioLiveCollaborationContext.Provider>
    </StudioLiveSyncChannelContext.Provider>
  );
}
