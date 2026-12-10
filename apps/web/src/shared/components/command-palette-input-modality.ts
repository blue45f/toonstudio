import { useSyncExternalStore } from "react";

/**
 * 마지막 입력이 키보드였는지 포인터였는지를 `<html data-input-modality>`에 적는다.
 * 키보드로 연 창·패널·시트는 애니메이션 없이 바로 뜨고(0ms), 포인터로 연 것만
 * 출발점에서 짧게 들어온다. CSS 규칙(`:root[data-input-modality="keyboard"] …`)과
 * 프레이머 모션 패널이 이 값을 함께 읽는다.
 */
export type InputModality = "keyboard" | "pointer";

const ATTRIBUTE_KEY = "inputModality";
const listeners = new Set<() => void>();
let installCount = 0;

function root(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

export function readInputModality(): InputModality {
  return root()?.dataset[ATTRIBUTE_KEY] === "keyboard" ? "keyboard" : "pointer";
}

/** 키보드 규칙이 길이를 0으로 줄여 바로 끝낸 CSS 진입 애니메이션들. */
function collapsedEntryAnimations(): Animation[] {
  if (typeof document.getAnimations !== "function") return [];
  return document
    .getAnimations()
    .filter((animation) => "animationName" in animation && animation.effect?.getTiming().duration === 0);
}

function write(next: InputModality) {
  const element = root();
  if (!element || element.dataset[ATTRIBUTE_KEY] === next) return;
  // 키보드로 연 창은 길이 0으로 이미 끝나 있다. pointer로 바뀌어 길이가 돌아오면 연 지 얼마 안 된 창은
  // 남은 구간을 다시 그리므로, 바뀐 길이를 읽게 한 뒤 끝 상태로 붙잡아 둔다.
  const collapsed = next === "pointer" ? collapsedEntryAnimations() : [];
  element.dataset[ATTRIBUTE_KEY] = next;
  if (collapsed.length > 0) {
    void getComputedStyle(element).animationDuration;
    for (const animation of collapsed) {
      if ((animation.effect?.getComputedTiming().progress ?? 1) < 1) animation.finish();
    }
  }
  for (const listener of listeners) listener();
}

const markKeyboard = () => write("keyboard");
const markPointer = () => write("pointer");

/** 앱 셸에서 한 번 건다. 여러 번 걸어도 리스너는 하나이며, 반환 함수로 푼다. */
export function installInputModalityTracking(): () => void {
  if (typeof document === "undefined") return () => {};
  installCount += 1;
  if (installCount === 1) {
    document.addEventListener("keydown", markKeyboard, true);
    document.addEventListener("pointerdown", markPointer, true);
  }
  return () => {
    installCount = Math.max(0, installCount - 1);
    if (installCount > 0) return;
    document.removeEventListener("keydown", markKeyboard, true);
    document.removeEventListener("pointerdown", markPointer, true);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useInputModality(): InputModality {
  return useSyncExternalStore(subscribe, readInputModality, () => "pointer");
}
