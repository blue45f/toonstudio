/**
 * 무대 층이 여러 곳에서 함께 쓰는 작은 상태: 작업 요청 팁 카드 · 무대 알림 한 줄 · 손님 여부.
 * 명소는 바닥(포인터)과 상태 줄 [⋯] 메뉴(키보드) 두 곳에서 같은 일을 하므로 상태를 훅 밖에 둔다.
 * 명소 동작(모집 목록·광장 대화)은 광장 선택 상태(plaza-store)만 바꾼다. 서버를 부르지 않는다.
 */

import { create } from "zustand";

import { usePlazaStore } from "../plaza-store";
import type { PlazaLandmarkId } from "../plaza-types";

import { PLAZA_REQUEST_TIP_KEYS } from "./plaza-avatar-catalog";

/** 무대 알림 한 줄. 반응·간판 저장 실패처럼 그 자리에서 알려야 하는 것만. */
export interface PlazaStageNotice {
  readonly kind: "reaction" | "appearance";
  readonly text: string;
}

interface PlazaStageState {
  readonly tipOpen: boolean;
  readonly tipIndex: number;
  readonly guest: boolean;
  readonly notice: PlazaStageNotice | null;
  /** 간판·캐릭터 저장 다시 시도 요청 수(훅이 보고 다시 올린다). */
  readonly appearanceRetry: number;
}

interface PlazaStageActions {
  readonly openTip: () => void;
  readonly nextTip: () => void;
  readonly closeTip: () => void;
  readonly setGuest: (guest: boolean) => void;
  readonly showNotice: (notice: PlazaStageNotice) => void;
  /** kind를 주면 그 종류의 알림만 지운다. */
  readonly clearNotice: (kind?: PlazaStageNotice["kind"]) => void;
  readonly retryAppearance: () => void;
}

const INITIAL: PlazaStageState = { tipOpen: false, tipIndex: 0, guest: true, notice: null, appearanceRetry: 0 };

export const usePlazaStageStore = create<PlazaStageState & PlazaStageActions>()((set) => ({
  ...INITIAL,
  openTip: () => set((state) => ({ tipOpen: true, tipIndex: state.tipOpen ? state.tipIndex : (state.tipIndex + 1) % PLAZA_REQUEST_TIP_KEYS.length })),
  nextTip: () => set((state) => ({ tipIndex: (state.tipIndex + 1) % PLAZA_REQUEST_TIP_KEYS.length })),
  closeTip: () => set({ tipOpen: false }),
  setGuest: (guest) => set({ guest }),
  showNotice: (notice) => set({ notice }),
  clearNotice: (kind) => set((state) => (kind && state.notice?.kind !== kind ? state : { notice: null })),
  retryAppearance: () => set((state) => ({ appearanceRetry: state.appearanceRetry + 1, notice: state.notice?.kind === "appearance" ? null : state.notice })),
}));

export function resetPlazaStageStore(): void {
  usePlazaStageStore.setState(INITIAL);
}

/** 면접·회의실. 이동은 앱 라우터 링크로 한다(문서를 다시 불러오지 않는다). */
export const PLAZA_INTERVIEW_ROOM_HREF = "/team/recruiting?panel=rooms";

const NARROW = "(max-width: 1023px)";

function matchesMedia(query: string): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

/**
 * 맥락 칸을 보이게 한다. 좁은 화면이면 탭 줄을 화면에 올리고(셸의 규칙과 같다), focusTalk면 대화 입력창에 초점.
 * 탭이 바뀐 뒤 그려진 입력창을 찾도록 한 프레임 뒤에 움직인다.
 */
export function revealPlazaPane(origin: Element | null, focusTalk: boolean): void {
  if (typeof window === "undefined") return;
  const root: ParentNode = origin?.closest("[data-plaza-workbench]") ?? document;
  window.requestAnimationFrame(() => {
    if (matchesMedia(NARROW)) {
      const behavior: ScrollBehavior = matchesMedia("(prefers-reduced-motion: reduce)") ? "auto" : "smooth";
      root.querySelector<HTMLElement>("[data-plaza-tabs]")?.scrollIntoView({ block: "start", behavior });
    }
    if (focusTalk) {
      root
        .querySelector<HTMLElement>("[data-plaza-tabpanel='talk'] [data-plaza-talk-input], [data-plaza-tabpanel='talk'] textarea, [data-plaza-tabpanel='talk'] input[type='text']")
        ?.focus({ preventScroll: true });
    }
  });
}

/** 대화 탭을 열고 광장 전체 범위로 맞춘 뒤 입력창에 초점을 둔다(초안은 건드리지 않는다). */
export function openPlazaTalkInput(origin: Element | null): void {
  const plaza = usePlazaStore.getState();
  plaza.requestTalkScope("all");
  plaza.setPaneTab("talk");
  revealPlazaPane(origin, true);
}

/**
 * 명소 동작. 면접실은 링크로 그리므로 여기서는 하지 않는다.
 * - 분수대: 모집 목록 · 모닥불: 광장 대화 입력창 · 캡슐: 작업 요청 팁 카드.
 */
export function runPlazaLandmark(id: PlazaLandmarkId, origin: Element | null): void {
  if (id === "inspiration-fountain") {
    const plaza = usePlazaStore.getState();
    plaza.backToPostList();
    plaza.setPaneTab("posts");
    revealPlazaPane(origin, false);
    return;
  }
  if (id === "campfire-coffee") {
    openPlazaTalkInput(origin);
    return;
  }
  if (id === "fortune-capsule") {
    usePlazaStageStore.getState().openTip();
  }
}
