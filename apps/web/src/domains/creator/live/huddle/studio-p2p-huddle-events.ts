import { createContext } from "react";

export const STUDIO_P2P_HUDDLE_OPEN_EVENT = "toonspectrum:studio-p2p-huddle:open";
export const STUDIO_P2P_HUDDLE_CLOSE_EVENT = "toonspectrum:studio-p2p-huddle:close";
export const STUDIO_P2P_HUDDLE_CLOSED_EVENT = "toonspectrum:studio-p2p-huddle:closed";

export interface StudioP2pHuddleOpenDetail {
  readonly peerIds?: readonly string[];
  readonly source?: "virtual-space" | "toolbar" | "unknown";
  readonly conversationId?: string;
  /** Opaque local capability; never accepted from a network packet. */
  readonly authorityToken?: string;
}

export interface StudioP2pHuddleCloseDetail { readonly conversationId?: string }
export interface StudioP2pHuddleClosedDetail { readonly conversationId: string }

const validConversationId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9._:-]{1,200}$/u.test(value);

function normalizePeerIds(peerIds: readonly string[] | undefined): readonly string[] | undefined {
  if (!Array.isArray(peerIds)) return undefined;
  const normalized = [...new Set(
    peerIds
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((value) => /^[A-Za-z0-9._:-]{1,200}$/u.test(value)),
  )].slice(0, 3);
  return Object.freeze(normalized);
}

export function normalizeStudioP2pHuddleOpenDetail(detail: StudioP2pHuddleOpenDetail): StudioP2pHuddleOpenDetail | null {
  if (!detail || typeof detail !== "object") return null;
  const peerIds = normalizePeerIds(detail.peerIds);
  if (detail.conversationId !== undefined && (
    !validConversationId(detail.conversationId) || !peerIds?.length
    || peerIds.length !== detail.peerIds?.length
  )) return null;
  if (detail.authorityToken !== undefined && (!validConversationId(detail.authorityToken) || !detail.conversationId)) return null;
  return { peerIds, conversationId: detail.conversationId, source: detail.source ?? "unknown", ...(detail.authorityToken ? {authorityToken:detail.authorityToken} : {}) };
}

export function openStudioP2pHuddle(detail: StudioP2pHuddleOpenDetail = {}): void {
  if (typeof globalThis.dispatchEvent !== "function") return;
  const normalized = normalizeStudioP2pHuddleOpenDetail(detail);
  if (!normalized) return;
  globalThis.dispatchEvent(new CustomEvent<StudioP2pHuddleOpenDetail>(
    STUDIO_P2P_HUDDLE_OPEN_EVENT,
    {
      detail: normalized,
    },
  ));
}

/**
 * 런처가 마운트되기 전에 도착한 open 요청을 한 건만 보관한다. 지연 로드되는 협업 런타임이
 * 뜨는 사이 이벤트가 유실되지 않게 하며, authorityToken 해석은 여전히 런처 안에서만 한다.
 * 요청은 선택적 ownerId에 묶이며, 같은 ownerId(미지정 포함)의 소비자만 가져갈 수 있다.
 */
let pendingOpen: { readonly detail: StudioP2pHuddleOpenDetail; readonly ownerId: string | undefined } | null = null;

/** 지연 공급자가 자기 런타임 아래 런처에 소유자를 알리는 컨텍스트. */
export const StudioP2pHuddleOwnerContext = createContext<string | undefined>(undefined);

const mountedLaunchers = new Map<string | undefined, number>();

/** 런처 마운트를 등록한다. 반환 함수로 해제한다. */
export function registerStudioP2pHuddleLauncherMount(ownerId?: string): () => void {
  mountedLaunchers.set(ownerId, (mountedLaunchers.get(ownerId) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (mountedLaunchers.get(ownerId) ?? 1) - 1;
    if (next > 0) mountedLaunchers.set(ownerId, next); else mountedLaunchers.delete(ownerId);
  };
}

export function hasMountedStudioP2pHuddleLauncher(ownerId?: string): boolean {
  return (mountedLaunchers.get(ownerId) ?? 0) > 0;
}

export function queuePendingStudioP2pHuddleOpen(detail: StudioP2pHuddleOpenDetail, ownerId?: string): void {
  const normalized = normalizeStudioP2pHuddleOpenDetail(detail);
  pendingOpen = normalized ? { detail: normalized, ownerId } : null;
}

export function consumePendingStudioP2pHuddleOpen(ownerId?: string): StudioP2pHuddleOpenDetail | null {
  if (!pendingOpen || pendingOpen.ownerId !== ownerId) return null;
  const { detail } = pendingOpen;
  pendingOpen = null;
  return detail;
}

/** conversationId가 없거나 보관 중인 대화와 같을 때만 비운다. ownerId를 주면 같은 소유자 요청만 비운다. */
export function clearPendingStudioP2pHuddleOpen(conversationId?: string, ownerId?: string): void {
  if (!pendingOpen) return;
  if (ownerId !== undefined && pendingOpen.ownerId !== ownerId) return;
  if (conversationId === undefined || pendingOpen.detail.conversationId === conversationId) pendingOpen = null;
}

export function hasPendingStudioP2pHuddleOpen(): boolean {
  return pendingOpen !== null;
}

export function clearPendingStudioP2pHuddleOpenForOwner(ownerId: string): void {
  if (pendingOpen?.ownerId === ownerId) pendingOpen = null;
}

/** Only the matching conversation is closed; a stale virtual-space cleanup cannot end another call. */
export function closeStudioP2pHuddle(detail: StudioP2pHuddleCloseDetail = {}): void {
  if (typeof globalThis.dispatchEvent !== "function") return;
  if (detail.conversationId !== undefined && !validConversationId(detail.conversationId)) return;
  clearPendingStudioP2pHuddleOpen(detail.conversationId);
  globalThis.dispatchEvent(new CustomEvent<StudioP2pHuddleCloseDetail>(STUDIO_P2P_HUDDLE_CLOSE_EVENT, { detail }));
}


/** Lifecycle notification after the launcher has cleared its scope and released media. */
export function notifyStudioP2pHuddleClosed(detail: StudioP2pHuddleClosedDetail): void {
  if (typeof globalThis.dispatchEvent !== "function" || !validConversationId(detail.conversationId)) return;
  globalThis.dispatchEvent(new CustomEvent<StudioP2pHuddleClosedDetail>(STUDIO_P2P_HUDDLE_CLOSED_EVENT, { detail }));
}
