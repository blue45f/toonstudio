import { useSyncExternalStore } from "react";

export type StudioEmptyCutGuideKind = "closeup" | "twoshot" | "longshot";

export interface StudioEmptyCutGuideState {
  readonly kind: StudioEmptyCutGuideKind;
  readonly snapped: boolean;
}

let currentGuide: StudioEmptyCutGuideState | null = null;
let overlayOwnerId: string | null = null;
const mountedIds = new Set<string>();
const listeners = new Set<() => void>();

function notifyGuideListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeGuide(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readGuideSnapshot(): StudioEmptyCutGuideState | null {
  return currentGuide;
}

function readOverlayOwnerSnapshot(): string | null {
  return overlayOwnerId;
}

function readNullSnapshot(): null {
  return null;
}

/** 빈 컷 3구도 가이드 상태와 스냅 여부를 갱신한다. */
export function setEmptyCutGuideState(next: StudioEmptyCutGuideState | null): void {
  if (
    currentGuide?.kind === next?.kind
    && currentGuide?.snapped === next?.snapped
  ) {
    return;
  }
  currentGuide = next;
  notifyGuideListeners();
}

/** 뷰포트 오버레이 단일 소유권을 등록하고 모두 언마운트되면 상태를 초기화한다. */
export function registerEmptyCutGuideOwner(id: string): () => void {
  mountedIds.add(id);
  if (overlayOwnerId === null) {
    overlayOwnerId = id;
    notifyGuideListeners();
  }
  return () => {
    mountedIds.delete(id);
    if (overlayOwnerId === id) {
      overlayOwnerId = mountedIds.values().next().value ?? null;
    }
    if (mountedIds.size === 0) {
      currentGuide = null;
      overlayOwnerId = null;
    }
    notifyGuideListeners();
  };
}

/** 현재 활성 빈 컷 3구도 가이드 상태를 구독한다(없으면 null). */
export function useActiveEmptyCutGuide(): StudioEmptyCutGuideState | null {
  return useSyncExternalStore(subscribeGuide, readGuideSnapshot, readNullSnapshot);
}

/** 뷰포트 오버레이를 그릴 단일 소유 인스턴스 ID를 구독한다. */
export function useEmptyCutGuideOverlayOwner(): string | null {
  return useSyncExternalStore(subscribeGuide, readOverlayOwnerSnapshot, readNullSnapshot);
}
