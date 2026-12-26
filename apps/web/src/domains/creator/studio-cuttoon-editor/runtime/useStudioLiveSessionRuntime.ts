import { useRef, useState } from "react";

import type { StudioLiveGesturePreviewRoomAdapter } from "../../live/studio-live-gesture-preview-room-adapter";
import type { StudioLiveRoom } from "../../live/studio-live-collaboration-room";
import type { StudioTeamCommentLiveEvent } from "../../contracts/studio-team-comment-live-event";

const EMPTY_PREVIEW_SNAPSHOT = Object.freeze([]);
const EMPTY_PREVIEW_KEYS: readonly string[] = Object.freeze([]);

type PendingPostRoomAction =
  | { readonly type: "mark-projection"; readonly pageId: string; readonly gestureId: string }
  | { readonly type: "reconcile-visibility" };

function createLazyGesturePreviewRoomAdapter(): StudioLiveGesturePreviewRoomAdapter {
  const listeners = new Set<() => void>();
  let real: StudioLiveGesturePreviewRoomAdapter | null = null;
  let realUnsubscribe: (() => void) | null = null;
  let loading = false;
  let disposed = false;
  let pendingRoom: StudioLiveRoom | null = null;
  let activePageId: string | null = null;
  let authoritativePageId: string | null = null;
  let authoritativeElementIds: Set<string> | null = null;
  let coalesce: boolean | null = null;
  const pendingPostRoomActions: PendingPostRoomAction[] = [];

  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };

  const ensureLoaded = (): void => {
    if (real || loading || disposed) return;
    loading = true;
    void import("../../live/studio-live-gesture-preview-room-adapter").then(
      ({ StudioLiveGesturePreviewRoomAdapter: Adapter }) => {
        loading = false;
        if (disposed || !pendingRoom) return;
        const created = new Adapter({ pageId: activePageId });
        if (coalesce !== null) created.setCoalesceListenerNotifications(coalesce);
        created.setActivePage(activePageId);
        if (authoritativeElementIds && authoritativePageId === activePageId) {
          created.setAuthoritativeElementIds(authoritativePageId, authoritativeElementIds);
        }
        real = created;
        realUnsubscribe = created.subscribe(notify);
        created.setRoom(pendingRoom);
        const queued = pendingPostRoomActions.splice(0, pendingPostRoomActions.length);
        for (const action of queued) {
          if (action.type === "mark-projection") {
            created.markAuthoritativeProjection(action.pageId, action.gestureId);
          } else {
            created.reconcileAfterVisibilityResume();
          }
        }
        notify();
      },
      () => {
        loading = false;
      },
    );
  };

  const proxy = {
    getSnapshot: () => (real ? real.getSnapshot() : EMPTY_PREVIEW_SNAPSHOT),
    getEligiblePreviewKeys: () => (real ? real.getEligiblePreviewKeys() : EMPTY_PREVIEW_KEYS),
    subscribe: (listener: () => void): (() => void) => {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setRoom: (room: StudioLiveRoom | null): void => {
      if (disposed) return;
      pendingRoom = room;
      if (!room) {
        pendingPostRoomActions.length = 0;
        real?.setRoom(null);
        return;
      }
      if (real) real.setRoom(room);
      else ensureLoaded();
    },
    setActivePage: (pageId: string | null): void => {
      if (disposed) return;
      if (real) {
        real.setActivePage(pageId);
        if (activePageId !== pageId) {
          activePageId = pageId;
          authoritativePageId = null;
          authoritativeElementIds = null;
        }
        return;
      }
      if (activePageId !== pageId) {
        activePageId = pageId;
        authoritativePageId = null;
        authoritativeElementIds = null;
      }
    },
    setAuthoritativeElementIds: (pageId: string | null, elementIds: Iterable<string>): boolean => {
      if (disposed || pageId !== activePageId) return false;
      authoritativePageId = pageId;
      authoritativeElementIds = pageId === null ? new Set() : new Set(elementIds);
      return real ? real.setAuthoritativeElementIds(pageId, authoritativeElementIds) : false;
    },
    markAuthoritativeProjection: (pageId: string, gestureId: string): boolean => {
      if (disposed) return false;
      if (real) return real.markAuthoritativeProjection(pageId, gestureId);
      if (loading || pendingRoom) {
        pendingPostRoomActions.push({ type: "mark-projection", pageId, gestureId });
      }
      return false;
    },
    setCoalesceListenerNotifications: (enabled: boolean): void => {
      coalesce = enabled;
      real?.setCoalesceListenerNotifications(enabled);
    },
    flushPendingNotifications: (): void => {
      real?.flushPendingNotifications();
    },
    reconcileAfterVisibilityResume: (): void => {
      if (disposed) return;
      if (real) {
        real.reconcileAfterVisibilityResume();
        return;
      }
      if (loading || pendingRoom) {
        pendingPostRoomActions.push({ type: "reconcile-visibility" });
      }
    },
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      pendingRoom = null;
      pendingPostRoomActions.length = 0;
      realUnsubscribe?.();
      realUnsubscribe = null;
      real?.dispose();
      real = null;
      listeners.clear();
    },
  };

  return proxy as unknown as StudioLiveGesturePreviewRoomAdapter;
}

/**
 * Mutable transport-side state for one mounted Studio live session.
 *
 * React components consume commands and stable refs; high-frequency presence/gesture traffic does
 * not become component state and therefore cannot invalidate the editor tree on every packet.
 */
export function useStudioLiveSessionRuntime() {
  const studioLiveRoomRef = useRef<StudioLiveRoom | null>(null);
  const [studioLiveGesturePreviewAdapter] = useState(
    () => createLazyGesturePreviewRoomAdapter(),
  );
  const studioLiveGesturePreviewLifecycleGenerationRef = useRef({ generation: 0 });
  const cancelStudioLiveGesturePreviewRef = useRef<() => void>(() => undefined);
  const studioLiveCommentEventHandlerRef = useRef<(
    change: StudioTeamCommentLiveEvent,
  ) => void>(() => undefined);
  const studioLiveCommentRoomUnsubscribeRef = useRef<(() => void) | null>(null);
  const studioLiveHeldResourcesRef = useRef<string[]>([]);
  const studioLiveMutationGenerationRef = useRef(0);
  const studioLivePendingMutationRef = useRef<{
    room: StudioLiveRoom;
    key: string;
    promise: Promise<boolean>;
  } | null>(null);

  return {
    cancelStudioLiveGesturePreviewRef,
    studioLiveCommentEventHandlerRef,
    studioLiveCommentRoomUnsubscribeRef,
    studioLiveGesturePreviewAdapter,
    studioLiveGesturePreviewLifecycleGenerationRef,
    studioLiveHeldResourcesRef,
    studioLiveMutationGenerationRef,
    studioLivePendingMutationRef,
    studioLiveRoomRef,
  } as const;
}
