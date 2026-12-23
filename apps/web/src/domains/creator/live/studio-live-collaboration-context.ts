import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { StudioOfflineBranchConflictDetail, StudioOfflineBranchResolveInput } from "../offline/branch-merge/studio-offline-branch-runtime";

import {
  INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
  type StudioLiveSyncSnapshot,
} from "./studio-live-sync-safety";
import { studioLiveDisplaySyncSnapshotsEqual } from "./studio-live-display-sync-snapshot";

import type {
  StudioLiveChatMessage,
  StudioLiveLock,
  StudioLivePeer,
  StudioLiveRoom,
} from "./studio-live-collaboration-room";
import type { StudioLiveTransportMode } from "./studio-live-collaboration-transport";

export type StudioLiveAvailability = "idle" | "connecting" | "ready" | "unsupported" | "error";

export interface StudioLiveRecoveryState {
  vaultId: string | null;
  updateCount: number;
  exportAvailable: boolean;
  exported: boolean;
  message: string;
}

export interface StudioLiveOfflineBranchState {
  readonly workId: string;
  readonly generation: number;
  readonly pendingOperations: number;
  readonly conflicts: readonly StudioOfflineBranchConflictDetail[];
}

export interface StudioLiveCollaborationContextValue {
  room: StudioLiveRoom | null;
  availability: StudioLiveAvailability;
  mode: StudioLiveTransportMode | null;
  peers: StudioLivePeer[];
  locks: StudioLiveLock[];
  chatMessages: StudioLiveChatMessage[];
  /** UX gate only. The server rejects chat from roles without comment/edit capability anyway. */
  canChat: boolean;
  error: string | null;
  serverAvailable: boolean;
  localFallbackAllowed: boolean;
  usingLocalFallback: boolean;
  sendChatMessage: (text: string) => boolean;
  /** Structured, fail-closed durability state for always-visible editor chrome. */
  sync: StudioLiveSyncSnapshot;
  recovery: StudioLiveRecoveryState | null;
  offlineBranch: StudioLiveOfflineBranchState | null;
  resolveOfflineConflict: (input: StudioOfflineBranchResolveInput) => Promise<void>;
  exportRecovery: () => Promise<void>;
  reloadAuthoritative: () => void;
  retryServer: () => void;
  connectionRecovery?: "idle" | "waiting" | "retrying" | "paused";
  useLocalFallback: () => void;
}

export const EMPTY_STUDIO_LIVE_CONTEXT: StudioLiveCollaborationContextValue = {
  room: null,
  availability: "idle",
  mode: null,
  peers: [],
  locks: [],
  chatMessages: [],
  canChat: false,
  error: null,
  serverAvailable: false,
  localFallbackAllowed: false,
  usingLocalFallback: false,
  sendChatMessage: () => false,
  sync: INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
  recovery: null,
  offlineBranch: null,
  resolveOfflineConflict: async () => { throw new Error("현재 오프라인 변경 보관함이 없어요."); },
  exportRecovery: async () => undefined,
  reloadAuthoritative: () => undefined,
  retryServer: () => undefined,
  useLocalFallback: () => undefined,
};

export const StudioLiveCollaborationContext =
  createContext<StudioLiveCollaborationContextValue>(EMPTY_STUDIO_LIVE_CONTEXT);

/** 어느 context 값에 딸린 동기화 상태인지 함께 적는다. 다른 원고의 값에는 쓰지 않는다. */
export interface StudioLiveSyncUpdate {
  readonly value: StudioLiveCollaborationContextValue;
  readonly sync: StudioLiveSyncSnapshot;
}

export interface StudioLiveSyncChannel {
  readonly get: () => StudioLiveSyncUpdate | null;
  readonly set: (next: StudioLiveSyncUpdate) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * 동기화 상태만 따로 전하는 길.
 *
 * 그리는 동안에는 획 조각을 보내고 확인받을 때마다 이 상태가 바뀐다(혼자 그려도 1초에 열 번 넘게). context에 실으면
 * 그때마다 도구 막대·레이어 목록·캔버스까지 다시 그려지므로, context 값은 그대로 두고 읽는 곳에만 알린다.
 */
export function createStudioLiveSyncChannel(): StudioLiveSyncChannel {
  let latest: StudioLiveSyncUpdate | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => latest,
    set: (next) => {
      if (latest?.value === next.value && studioLiveDisplaySyncSnapshotsEqual(latest.sync, next.sync)) return;
      latest = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const StudioLiveSyncChannelContext = createContext<StudioLiveSyncChannel | null>(null);

const subscribeToNothing = () => () => undefined;

/** 동기화 상태까지 모두 읽는다. 그리는 동안 자주 다시 그려지므로 `sync`가 필요 없으면 {@link useStudioLivePresence}를 쓴다. */
export function useStudioLiveCollaboration(): StudioLiveCollaborationContextValue {
  const value = useContext(StudioLiveCollaborationContext);
  const channel = useContext(StudioLiveSyncChannelContext);
  const readSync = () => {
    const latest = channel?.get();
    return latest?.value === value ? latest.sync : value.sync;
  };
  const sync = useSyncExternalStore(channel?.subscribe ?? subscribeToNothing, readSync, readSync);
  return useMemo(() => (sync === value.sync ? value : { ...value, sync }), [sync, value]);
}

/** 방·동료·잠금처럼 동기화 상태 말고 필요한 것만 읽는다. 그리는 동안에도 다시 그려지지 않는다. */
export function useStudioLivePresence(): Omit<StudioLiveCollaborationContextValue, "sync"> {
  return useContext(StudioLiveCollaborationContext);
}
