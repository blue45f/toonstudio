import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { StudioLiveViewportState } from "./studio-live-collaboration-protocol";
import type { StudioLivePeer, StudioLiveRoom } from "./studio-live-collaboration-room";
import type { StudioLiveDirectPort } from "./studio-live-direct-port";
import { studioLiveViewportsEqual } from "./studio-live-room-values";

export const STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS = 120;
const SERVER_PRESENCE_VIEWPORT_MIN_INTERVAL_MS = 450;
export const STUDIO_LIVE_VIEWPORT_DIRECT_WIRE = "toonstudio-viewport-sync-v1";

export interface StudioLiveDirectViewportMessage {
  readonly wire: typeof STUDIO_LIVE_VIEWPORT_DIRECT_WIRE;
  readonly pageId: string | null;
  readonly viewport: StudioLiveViewportState;
  readonly sentAt: number;
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function sanitizeStudioLiveViewportState(
  raw: Partial<StudioLiveViewportState> | null | undefined,
): StudioLiveViewportState | null {
  if (!raw || typeof raw !== "object") return null;
  const zoom = raw.zoom;
  const scrollTop = raw.scrollTop ?? 0;
  const panX = raw.panX ?? 0;
  const panY = raw.panY ?? 0;
  if (
    !isFiniteInRange(zoom, 0.05, 16) ||
    !isFiniteInRange(scrollTop, -100_000, 1_000_000) ||
    !isFiniteInRange(panX, -1_000_000, 1_000_000) ||
    !isFiniteInRange(panY, -1_000_000, 1_000_000)
  ) {
    return null;
  }
  return {
    zoom: Math.round(zoom * 1000) / 1000,
    scrollTop: Math.round(scrollTop),
    panX: Math.round(panX),
    panY: Math.round(panY),
  };
}

export function serializeStudioLiveDirectViewportMessage(
  pageId: string | null,
  viewport: StudioLiveViewportState,
  sentAt = Date.now(),
): string {
  const payload: StudioLiveDirectViewportMessage = {
    wire: STUDIO_LIVE_VIEWPORT_DIRECT_WIRE,
    pageId,
    viewport,
    sentAt,
  };
  return JSON.stringify(payload);
}

export function parseStudioLiveDirectViewportMessage(
  raw: string,
): StudioLiveDirectViewportMessage | null {
  if (typeof raw !== "string" || !raw.includes(STUDIO_LIVE_VIEWPORT_DIRECT_WIRE)) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioLiveDirectViewportMessage> | null;
    if (!parsed || parsed.wire !== STUDIO_LIVE_VIEWPORT_DIRECT_WIRE) return null;
    const viewport = sanitizeStudioLiveViewportState(parsed.viewport);
    if (!viewport) return null;
    const pageId =
      parsed.pageId === null || (typeof parsed.pageId === "string" && parsed.pageId.trim().length > 0)
        ? parsed.pageId
        : null;
    const sentAt = typeof parsed.sentAt === "number" && Number.isFinite(parsed.sentAt)
      ? parsed.sentAt
      : Date.now();
    return { wire: STUDIO_LIVE_VIEWPORT_DIRECT_WIRE, pageId, viewport, sentAt };
  } catch {
    return null;
  }
}

export interface UseStudioLiveViewportFollowSyncOptions {
  readonly room: StudioLiveRoom | null;
  readonly peers: readonly StudioLivePeer[];
  readonly directPort?: StudioLiveDirectPort | null;
  readonly followingSessionId: string | null;
  readonly activePageId?: string;
  readonly zoom?: number;
  readonly viewportRef?: RefObject<HTMLElement | null>;
  readonly onFollowPage: (pageId: string) => void;
  readonly applyFollowViewport?: (viewport: StudioLiveViewportState) => void;
}

export interface UseStudioLiveViewportFollowSyncResult {
  readonly pausedByUser: boolean;
  readonly resumeFollow: () => void;
  readonly publishCurrentViewport: () => void;
}

export function useStudioLiveViewportFollowSync({
  room,
  peers,
  directPort = null,
  followingSessionId,
  activePageId,
  zoom,
  viewportRef,
  onFollowPage,
  applyFollowViewport,
}: UseStudioLiveViewportFollowSyncOptions): UseStudioLiveViewportFollowSyncResult {
  const [pausedByUser, setPausedByUser] = useState(false);
  const [directPeerState, setDirectPeerState] = useState<
    Record<string, { pageId: string | null; viewport: StudioLiveViewportState }>
  >({});

  const programmaticGuardRef = useRef(false);
  const guardTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const lastDirectSentAtRef = useRef(0);
  const lastPresenceSentAtRef = useRef(0);
  const publishTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const lastPublishedViewportRef = useRef<StudioLiveViewportState | undefined>(undefined);
  const onFollowPageRef = useRef(onFollowPage);
  const applyFollowViewportRef = useRef(applyFollowViewport);
  const activePageIdRef = useRef(activePageId);
  const publishNowRef = useRef<() => void>(() => undefined);

  onFollowPageRef.current = onFollowPage;
  applyFollowViewportRef.current = applyFollowViewport;
  activePageIdRef.current = activePageId;

  const armProgrammaticGuard = useCallback(() => {
    programmaticGuardRef.current = true;
    if (guardTimerRef.current) clearTimeout(guardTimerRef.current);
    guardTimerRef.current = setTimeout(() => {
      programmaticGuardRef.current = false;
    }, 90);
  }, []);

  useEffect(() => () => {
    if (guardTimerRef.current) clearTimeout(guardTimerRef.current);
    if (publishTimerRef.current) clearTimeout(publishTimerRef.current);
  }, []);

  // Reset pause state whenever the user selects a new peer or exits follow mode.
  useEffect(() => {
    setPausedByUser(false);
  }, [followingSessionId]);

  // Listen to optional high-frequency directPort viewport updates (used alongside presence).
  useEffect(() => {
    if (!directPort) return;
    return directPort.subscribe((sender, raw) => {
      const msg = parseStudioLiveDirectViewportMessage(raw);
      if (!msg) return;
      setDirectPeerState((prev) => {
        const existing = prev[sender.sessionId];
        if (
          existing &&
          existing.pageId === msg.pageId &&
          studioLiveViewportsEqual(existing.viewport, msg.viewport)
        ) {
          return prev;
        }
        return {
          ...prev,
          [sender.sessionId]: { pageId: msg.pageId, viewport: msg.viewport },
        };
      });
    });
  }, [directPort]);

  const readCurrentViewport = useCallback((): StudioLiveViewportState | null => {
    if (typeof zoom !== "number" || !Number.isFinite(zoom)) return null;
    const el = viewportRef?.current ?? null;
    return sanitizeStudioLiveViewportState({
      zoom,
      scrollTop: el?.scrollTop ?? 0,
      panX: el?.scrollLeft ?? 0,
      panY: el?.scrollTop ?? 0,
    });
  }, [viewportRef, zoom]);

  const publishNow = useCallback(() => {
    if (!room || !room.ready) return;
    const nextViewport = readCurrentViewport();
    if (!nextViewport) return;
    const now = Date.now();
    const isServer = room.mode === "server";
    const presenceInterval = isServer
      ? SERVER_PRESENCE_VIEWPORT_MIN_INTERVAL_MS
      : STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS;

    if (
      !studioLiveViewportsEqual(lastPublishedViewportRef.current, nextViewport) ||
      now - lastDirectSentAtRef.current >= STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS
    ) {
      if (directPort && now - lastDirectSentAtRef.current >= STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS) {
        lastDirectSentAtRef.current = now;
        const encoded = serializeStudioLiveDirectViewportMessage(
          activePageId ?? null,
          nextViewport,
          now,
        );
        for (const peer of directPort.getPeers()) {
          directPort.send(peer.sessionId, encoded);
        }
      }
      if (now - lastPresenceSentAtRef.current >= presenceInterval) {
        lastPresenceSentAtRef.current = now;
        lastPublishedViewportRef.current = nextViewport;
        room.updatePresence({
          ...(activePageId !== undefined ? { pageId: activePageId } : {}),
          viewport: nextViewport,
        });
      }
    }
  }, [activePageId, directPort, readCurrentViewport, room]);
  publishNowRef.current = publishNow;

  const schedulePublishViewport = useCallback(() => {
    if (!room || !room.ready || typeof zoom !== "number") return;
    const now = Date.now();
    const mostRecentSentAt = Math.max(lastDirectSentAtRef.current, lastPresenceSentAtRef.current);
    const earliestElapsed = now - mostRecentSentAt;
    if (earliestElapsed >= STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS) {
      if (publishTimerRef.current) {
        clearTimeout(publishTimerRef.current);
        publishTimerRef.current = null;
      }
      publishNow();
      return;
    }
    if (publishTimerRef.current) return;
    const delay = Math.max(16, STUDIO_LIVE_VIEWPORT_SYNC_THROTTLE_MS - earliestElapsed);
    publishTimerRef.current = setTimeout(() => {
      publishTimerRef.current = null;
      publishNowRef.current();
    }, delay);
  }, [publishNow, room, zoom]);

  // Publish when active page, zoom, or viewport scroll changes.
  useEffect(() => {
    if (typeof zoom !== "number") return;
    schedulePublishViewport();
  }, [activePageId, schedulePublishViewport, zoom]);

  useEffect(() => {
    const el = viewportRef?.current;
    if (!el) return;
    const handleScrollOrInteraction = () => {
      if (followingSessionId && !programmaticGuardRef.current) {
        setPausedByUser(true);
      }
      schedulePublishViewport();
    };
    const handleManualGesture = () => {
      if (followingSessionId && !programmaticGuardRef.current) {
        setPausedByUser(true);
      }
    };
    el.addEventListener("scroll", handleScrollOrInteraction, { passive: true });
    el.addEventListener("wheel", handleManualGesture, { passive: true });
    el.addEventListener("touchmove", handleManualGesture, { passive: true });
    return () => {
      el.removeEventListener("scroll", handleScrollOrInteraction);
      el.removeEventListener("wheel", handleManualGesture);
      el.removeEventListener("touchmove", handleManualGesture);
    };
  }, [followingSessionId, schedulePublishViewport, viewportRef]);

  const followedPeer = useMemo(
    () => (followingSessionId ? peers.find((peer) => peer.sessionId === followingSessionId) ?? null : null),
    [followingSessionId, peers],
  );
  const directTarget = followingSessionId ? directPeerState[followingSessionId] : undefined;
  const targetPageId = directTarget?.pageId ?? followedPeer?.pageId ?? null;
  const targetViewport = directTarget?.viewport ?? followedPeer?.viewport;

  const applyTargetSync = useCallback(() => {
    if (targetPageId && targetPageId !== activePageIdRef.current) {
      onFollowPageRef.current(targetPageId);
    }
    if (targetViewport && applyFollowViewportRef.current) {
      armProgrammaticGuard();
      applyFollowViewportRef.current(targetViewport);
    }
  }, [armProgrammaticGuard, targetPageId, targetViewport]);

  useEffect(() => {
    if (!followingSessionId || !followedPeer || pausedByUser) return;
    applyTargetSync();
  }, [applyTargetSync, followedPeer, followingSessionId, pausedByUser]);

  const resumeFollow = useCallback(() => {
    setPausedByUser(false);
    if (!followingSessionId || !followedPeer) return;
    applyTargetSync();
  }, [applyTargetSync, followedPeer, followingSessionId]);

  return {
    pausedByUser,
    resumeFollow,
    publishCurrentViewport: publishNow,
  };
}
