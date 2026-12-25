/**
 * 구인 광장 선택 상태(zustand v5, 전역 하나). 걷는 위치는 넣지 않는다(엔진 안 숫자).
 * 컴포넌트는 원시 값 하나씩 고르거나 `useShallow`로 묶어 고른다.
 */

import { create } from "zustand";

import type { PaneTab, PlazaSheet, PlazaZoneId, PostFilter, PostView, Provenance } from "./plaza-types";

export interface PlazaAssignConfirm {
  readonly personId: string;
  readonly postId: string;
  readonly slotId: string;
}

export interface PlazaTalkDraft {
  readonly text: string;
  /** 초안을 받는 사람. 대상이 없는 초안(예: 작업 지시서)은 null. */
  readonly targetId: string | null;
  readonly targetProvenance: Exclude<Provenance, "local"> | null;
  readonly nonce: number;
}

export interface PlazaTalkScopeRequest {
  readonly scope: "all" | "post";
  readonly nonce: number;
}

export type PlazaWalkTarget =
  | { readonly personId: string }
  | { readonly postId: string }
  | { readonly zoneId: PlazaZoneId };

export interface PlazaWalkRequest {
  readonly kind: "person" | "post" | "zone";
  readonly id: string;
  readonly nonce: number;
}

export interface PlazaStoreState {
  readonly paneTab: PaneTab;
  readonly postView: PostView;
  readonly postFilter: PostFilter;
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly expandedPersonId: string | null;
  readonly peopleZone: PlazaZoneId | null;
  readonly nearby: { readonly id: string; readonly invitable: boolean } | null;
  readonly assignConfirmFor: PlazaAssignConfirm | null;
  /** 칸 카드에서 고른 분야. 작성 폼·내 상태 시트가 읽고 `consumeComposeZone()`으로 비운다. */
  readonly composeZone: PlazaZoneId | null;
  readonly sheet: PlazaSheet | null;
  readonly talkDraft: PlazaTalkDraft | null;
  readonly talkScopeRequest: PlazaTalkScopeRequest | null;
  readonly talkHasText: boolean;
  readonly walkRequest: PlazaWalkRequest | null;
  readonly announcement: { readonly text: string; readonly nonce: number } | null;
  readonly exampleMode: boolean;
  /** 초안·걷기·알림 요청마다 1씩 오르는 수. */
  readonly nonce: number;
}

export interface PlazaStoreActions {
  readonly setPaneTab: (tab: PaneTab) => void;
  readonly openPostDetail: (postId: string) => void;
  readonly openComposer: (zone?: PlazaZoneId | null) => void;
  readonly backToPostList: () => void;
  /** slotId가 있으면 사람 탭으로 옮긴다. 내 모집에서만 부른다. */
  readonly selectSlot: (postId: string, slotId: string | null) => void;
  readonly setPostFilter: (filter: PostFilter) => void;
  readonly togglePerson: (personId: string) => void;
  /** zone이 있으면 사람 탭으로 옮겨 그 분야로 거른다. */
  readonly filterPeopleByZone: (zone: PlazaZoneId | null) => void;
  readonly setNearby: (id: string | null, invitable: boolean) => void;
  readonly openAssignConfirm: (target: PlazaAssignConfirm) => void;
  readonly closeAssignConfirm: () => void;
  readonly openSheet: (kind: PlazaSheet, zone?: PlazaZoneId | null) => void;
  readonly closeSheet: () => void;
  /** composeZone을 돌려주고 비운다. */
  readonly consumeComposeZone: () => PlazaZoneId | null;
  /** 대화 탭으로 옮기고 초안을 건넨다(보내지 않는다). */
  readonly setTalkDraft: (draft: Omit<PlazaTalkDraft, "nonce">) => void;
  readonly clearTalkDraft: () => void;
  readonly requestTalkScope: (scope: "all" | "post") => void;
  readonly clearTalkScopeRequest: () => void;
  readonly setTalkHasText: (hasText: boolean) => void;
  readonly requestWalkTo: (target: PlazaWalkTarget) => void;
  /** 셸의 aria-live 영역 하나가 읽는다. */
  readonly announce: (text: string) => void;
  readonly setExampleMode: (on: boolean) => void;
}

export type PlazaStore = PlazaStoreState & PlazaStoreActions;

const INITIAL_STATE: PlazaStoreState = {
  paneTab: "posts",
  postView: "list",
  postFilter: "all",
  selectedPostId: null,
  selectedSlotId: null,
  expandedPersonId: null,
  peopleZone: null,
  nearby: null,
  assignConfirmFor: null,
  composeZone: null,
  sheet: null,
  talkDraft: null,
  talkScopeRequest: null,
  talkHasText: false,
  walkRequest: null,
  announcement: null,
  exampleMode: false,
  nonce: 0,
};

export const usePlazaStore = create<PlazaStore>()((set, get) => ({
  ...INITIAL_STATE,
  setPaneTab: (tab) => set({ paneTab: tab }),
  openPostDetail: (postId) =>
    set((state) => ({
      paneTab: "posts",
      postView: "detail",
      selectedPostId: postId,
      selectedSlotId: state.selectedPostId === postId ? state.selectedSlotId : null,
    })),
  openComposer: (zone) => set({ paneTab: "posts", postView: "compose", composeZone: zone ?? null }),
  backToPostList: () => set({ postView: "list" }),
  selectSlot: (postId, slotId) =>
    set(slotId ? { selectedPostId: postId, selectedSlotId: slotId, paneTab: "people" } : { selectedPostId: postId, selectedSlotId: null }),
  setPostFilter: (filter) => set({ postFilter: filter }),
  togglePerson: (personId) => set((state) => ({ expandedPersonId: state.expandedPersonId === personId ? null : personId })),
  filterPeopleByZone: (zone) => set(zone ? { peopleZone: zone, paneTab: "people" } : { peopleZone: null }),
  setNearby: (id, invitable) => set({ nearby: id ? { id, invitable } : null }),
  openAssignConfirm: (target) => set({ assignConfirmFor: target }),
  closeAssignConfirm: () => set({ assignConfirmFor: null }),
  openSheet: (kind, zone) => set({ sheet: kind, composeZone: zone ?? null }),
  closeSheet: () => set({ sheet: null }),
  consumeComposeZone: () => {
    const zone = get().composeZone;
    if (zone !== null) set({ composeZone: null });
    return zone;
  },
  setTalkDraft: (draft) =>
    set((state) => ({ paneTab: "talk", nonce: state.nonce + 1, talkDraft: { ...draft, nonce: state.nonce + 1 } })),
  clearTalkDraft: () => set({ talkDraft: null }),
  requestTalkScope: (scope) =>
    set((state) => ({ nonce: state.nonce + 1, talkScopeRequest: { scope, nonce: state.nonce + 1 } })),
  clearTalkScopeRequest: () => set({ talkScopeRequest: null }),
  setTalkHasText: (hasText) => set({ talkHasText: hasText }),
  requestWalkTo: (target) =>
    set((state) => ({
      nonce: state.nonce + 1,
      walkRequest:
        "personId" in target
          ? { kind: "person", id: target.personId, nonce: state.nonce + 1 }
          : "postId" in target
            ? { kind: "post", id: target.postId, nonce: state.nonce + 1 }
            : { kind: "zone", id: target.zoneId, nonce: state.nonce + 1 },
    })),
  announce: (text) => set((state) => ({ nonce: state.nonce + 1, announcement: { text, nonce: state.nonce + 1 } })),
  setExampleMode: (on) => set({ exampleMode: on }),
}));

/** 시험·패널 해제 때 처음 상태로 되돌린다(액션은 그대로). */
export function resetPlazaStore(): void {
  usePlazaStore.setState(INITIAL_STATE);
}
