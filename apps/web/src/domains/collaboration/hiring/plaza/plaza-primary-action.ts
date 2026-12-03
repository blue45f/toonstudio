/**
 * 광장 화면의 유일한 주황 채움 단추를 고른다.
 * 근접 카드·칸 카드·사람 줄의 단추는 후보가 아니다 — 걷는 동안 바닥 주 단추가 채움과 테두리 사이를 오가지 않게.
 */

import type { PaneTab, PlazaPrimaryId, PlazaSheet, PostView, ProgressStep } from "./plaza-types";

export interface PlazaPrimaryInput {
  /** 자리에 넣기 확인 줄이 열려 있다. */
  readonly assignConfirmOpen: boolean;
  readonly sheet: PlazaSheet | null;
  readonly paneTab: PaneTab;
  readonly postView: PostView;
  /** 대화 입력창에 글이 있다. */
  readonly talkHasText: boolean;
  /** 모집 상세에 진행 줄이 보일 때 지금 단계. 없으면 null. */
  readonly currentStep: ProgressStep | null;
}

export function pickPlazaPrimary(input: PlazaPrimaryInput): PlazaPrimaryId | null {
  if (input.assignConfirmOpen) return "assign-confirm";
  if (input.sheet === "presence") return "presence-submit";
  // 수업 시트는 자기 제출 단추를 채움으로 그리지 않는다(후보 목록 밖). 시트가 덮는 동안 아래 단추도 채우지 않는다.
  if (input.sheet === "class") return null;
  if (input.paneTab === "posts" && input.postView === "compose") return "post-submit";
  if (input.paneTab === "talk") return input.talkHasText ? "talk-send" : null;
  if (input.paneTab === "posts" && input.postView === "detail") {
    return input.currentStep === null ? null : `step-${input.currentStep}`;
  }
  if (input.paneTab === "posts" && input.postView === "list") return "post-open";
  return null;
}

/** 채움 단추의 클래스·표지. `primaryId === id`일 때만 채운다. */
export function plazaPrimaryProps(primaryId: PlazaPrimaryId | null, id: PlazaPrimaryId) {
  const on = primaryId === id;
  return {
    "data-plaza-primary": on ? "true" : undefined,
    className: on
      ? "border border-accent bg-accent text-on-accent hover:opacity-90"
      : "border border-line-strong bg-panel text-fg hover:bg-card",
  } as const;
}
