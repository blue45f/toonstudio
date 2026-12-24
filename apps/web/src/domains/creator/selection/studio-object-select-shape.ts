import { useSyncExternalStore } from "react";

/** 선택 도구로 끌 때 그리는 모양. 이 탭에서만 기억하고, 새로 열면 사각형이다. */
export type StudioObjectSelectShape = "rect" | "lasso";

let shape: StudioObjectSelectShape = "rect";
const listeners = new Set<() => void>();

export const getStudioObjectSelectShape = (): StudioObjectSelectShape => shape;

export function setStudioObjectSelectShape(next: StudioObjectSelectShape): void {
  if (next === shape) return;
  shape = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useStudioObjectSelectShape(): StudioObjectSelectShape {
  return useSyncExternalStore(subscribe, getStudioObjectSelectShape, () => "rect");
}

/** 올가미로 고르기를 켜고 끈다. 다른 도구를 쓰던 중이면 선택 도구로 바꾸며 켠다. */
export function toggleStudioObjectLasso(selecting: boolean, selectTool: () => unknown): void {
  const next = selecting && shape === "lasso" ? "rect" : "lasso";
  if (!selecting) selectTool();
  setStudioObjectSelectShape(next);
}

/**
 * 지금 요소를 누른 것이 올가미의 시작인지. 고르지 않은 요소 위에서 끌어도 그 요소를 옮기지 않고 올가미를 그린다.
 * 그래서 요소를 고르는 일은 끌지 않고 뗄 때까지 미룬다. 이미 고른 요소는 지금처럼 끌어서 옮긴다.
 */
export function pressStartsStudioLasso(
  press: { readonly button?: number; readonly shiftKey?: boolean }, elementId: string, selectedIds: readonly string[],
): boolean {
  return shape === "lasso" && (press.button ?? 0) === 0 && (press.shiftKey === true || !selectedIds.includes(elementId));
}
