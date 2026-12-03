/**
 * 진행 단계 화면이 함께 쓰는 조각: 겉모습 클래스와 단계 공통 props.
 * 평평한 면 + 가는 경계선, 반경 8px(조작), 채움은 지금 단계 주 단추 하나뿐.
 */

import type { PlazaProgressApi } from "../plaza-progress-store";
import type { PlazaActor, PlazaPerson, PlazaPost, PlazaPrimaryId, PlazaSlot } from "../plaza-types";

export interface PlazaStepProps {
  readonly post: PlazaPost;
  readonly slot: PlazaSlot;
  readonly assignee: PlazaPerson | undefined;
  readonly actor: PlazaActor;
  readonly primaryId: PlazaPrimaryId | null;
  readonly progress: PlazaProgressApi;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

export const STEP_FIELD = `min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 ${FOCUS}`;
export const STEP_LABEL = "flex min-w-0 flex-col gap-1 text-xs text-fg-2 [word-break:keep-all]";
export const STEP_BUTTON = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
export const STEP_QUIET_BUTTON = `${STEP_BUTTON} border border-line bg-panel text-fg hover:bg-card`;
export const STEP_TEXT_BUTTON = `inline-flex min-h-11 min-w-11 items-center rounded-lg px-2 text-sm text-fg-2 underline-offset-4 hover:text-fg hover:underline ${FOCUS}`;
export const STEP_NOTE = "text-xs text-fg-3 [word-break:keep-all]";

/** 클립보드에 쓴다. 성공하면 true(실패를 삼키지 않고 호출한 곳이 문구로 알린다). */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
