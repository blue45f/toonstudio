import { useEffect, useState, useSyncExternalStore } from "react";

import { resetGlobalNoticeBudgetForTest } from "./site-experience/global-notice-budget";

/**
 * 베타 안내 말풍선의 열림 상태. 메뉴 판의 '베타 안내' 칸·첫 방문 안내(도메인 게이트)가
 * 같은 말풍선 하나를 연다. 말풍선을 그리는 곳은 셸마다 하나(공개 머리 또는 작업공간 탐색)라
 * 둘 이상 마운트되면 먼저 자리를 잡은 쪽만 그린다.
 */
export type SiteBetaNoticeReason = "first-visit" | "requested";

export interface SiteBetaNoticeRequest {
  readonly id: number;
  readonly reason: SiteBetaNoticeReason;
  /** 닫을 때 초점을 돌려줄 곳(메뉴를 연 단추). 첫 방문 안내는 초점을 가져가지 않는다. */
  readonly returnFocus: HTMLElement | null;
  /** '알겠어요'를 저장하는 함수. 첫 방문 정책을 가진 도메인 게이트가 건넨다. */
  readonly acknowledge?: () => void;
  /** 키보드로 연 안내는 움직임 없이 바로 나타난다. */
  readonly instant?: boolean;
}

let current: SiteBetaNoticeRequest | null = null;
let createSlot: HTMLElement | null = null;
/** 쪽 맨 위 한 줄 자리. 작업공간 본문 칸이 있으면 그쪽, 없으면 공개 셸 본문 맨 위. */
const topSlots: { workspace: HTMLElement | null; shell: HTMLElement | null } = { workspace: null, shell: null };
let sequence = 0;
const listeners = new Set<() => void>();
const hosts: symbol[] = [];
const hostListeners = new Set<() => void>();

function emit(next: SiteBetaNoticeRequest | null): void {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): SiteBetaNoticeRequest | null {
  return current;
}

/** 새 작품의 첫 안내만 본문에 둔다. 화면이 늦게 열려도 같은 안내가 한 곳에만 보인다. */
export function setCreateNoticeSlot(element: HTMLElement | null): void {
  if (createSlot === element) return;
  createSlot = element;
  for (const listener of listeners) listener();
}

export function setTopNoticeSlot(kind: keyof typeof topSlots, element: HTMLElement | null): void {
  if (topSlots[kind] === element) return;
  topSlots[kind] = element;
  for (const listener of listeners) listener();
}

function firstVisitSlot(): HTMLElement | null {
  if (current?.reason !== "first-visit") return null;
  return createSlot ?? topSlots.workspace ?? topSlots.shell;
}

/**
 * 첫 방문 안내는 쪽 맨 위에 밀려 들어오는 한 줄이다(내용을 가리지 않는다).
 * 머리도 본문 자리도 없는 몰입 화면에서만 머리 아래에 떠서 같은 한 줄로 보인다.
 */
export function useFirstVisitNoticeSlot(): HTMLElement | null {
  return useSyncExternalStore(subscribe, firstVisitSlot, () => null);
}

/** 메뉴 판에서 연다. 이미 첫 방문 안내가 떠 있으면 저장 함수를 그대로 이어받는다. */
export function requestSiteBetaNotice(
  returnFocus: HTMLElement | null = null,
  options: { readonly instant?: boolean } = {},
): void {
  sequence += 1;
  emit({ id: sequence, reason: "requested", returnFocus, acknowledge: current?.acknowledge, instant: options.instant });
}

/**
 * 첫 방문 안내를 띄운다. 반환한 함수로 거둔다(대상 경로를 벗어났거나 웜업이 시작됐을 때).
 * 사용자가 그 사이 메뉴에서 다시 열었다면 그 말풍선은 거두지 않는다.
 */
export function offerFirstVisitSiteBetaNotice(acknowledge: () => void): () => void {
  if (current?.reason === "requested") {
    emit({ ...current, acknowledge });
    return () => undefined;
  }
  sequence += 1;
  const id = sequence;
  emit({ id, reason: "first-visit", returnFocus: null, acknowledge });
  return () => {
    if (current?.id === id && current.reason === "first-visit") emit(null);
  };
}

export function closeSiteBetaNotice(): void {
  if (current !== null) emit(null);
}

export function useSiteBetaNoticeRequest(): SiteBetaNoticeRequest | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** 같은 화면에 그리는 곳이 둘이면 먼저 마운트된 하나만 참을 돌려받는다. */
export function useSiteBetaNoticeHostClaim(): boolean {
  const [token] = useState(() => Symbol("site-beta-notice-host"));
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    const sync = () => setOwner(hosts[0] === token);
    hosts.push(token);
    hostListeners.add(sync);
    for (const listener of hostListeners) listener();
    return () => {
      const index = hosts.indexOf(token);
      if (index >= 0) hosts.splice(index, 1);
      hostListeners.delete(sync);
      for (const listener of hostListeners) listener();
    };
  }, [token]);
  return owner;
}

/** 시험 전용: 모듈 상태를 비운다. */
export function resetSiteBetaNoticeForTest(): void {
  current = null;
  createSlot = null;
  topSlots.workspace = null;
  topSlots.shell = null;
  sequence = 0;
  hosts.length = 0;
  hostListeners.clear();
  resetGlobalNoticeBudgetForTest();
}
