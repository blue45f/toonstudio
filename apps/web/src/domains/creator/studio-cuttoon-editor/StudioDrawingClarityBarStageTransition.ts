/**
 * 제작 공정 단계 전환. 바뀌는 패널(`view-transition-name: studio-drawing-stage-pane`)만 교차하고
 * 캔버스를 포함한 화면 뿌리는 움직이지 않는다(`html[data-studio-stage-transition]` 동안 root 애니메이션 없음).
 * 키보드로 누른 경우·움직임 줄이기·미지원 브라우저에서는 바로 바꾼다.
 */
export const STUDIO_STAGE_TRANSITION_ATTRIBUTE = "data-studio-stage-transition";

interface ViewTransitionLike {
  readonly finished?: Promise<unknown>;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike | undefined;
};

/** 키보드(Enter·Space는 `detail === 0`) 또는 마지막 입력이 키보드였던 경우. */
export function isStudioKeyboardActivation(event?: { readonly detail?: number } | null, doc?: Document): boolean {
  if (event && typeof event.detail === "number") return event.detail === 0;
  const root = (doc ?? (typeof document === "undefined" ? undefined : document))?.documentElement;
  return root?.dataset.inputModality === "keyboard";
}

export function runStudioStageTransition(
  action: () => void,
  event?: { readonly detail?: number } | null,
  doc: ViewTransitionDocument | undefined = typeof document === "undefined" ? undefined : document,
): void {
  if (!doc || typeof window === "undefined") {
    action();
    return;
  }
  const prefersReduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced || isStudioKeyboardActivation(event, doc) || typeof doc.startViewTransition !== "function") {
    action();
    return;
  }
  const root = doc.documentElement;
  root.setAttribute(STUDIO_STAGE_TRANSITION_ATTRIBUTE, "true");
  const clear = () => root.removeAttribute(STUDIO_STAGE_TRANSITION_ATTRIBUTE);
  try {
    const transition = doc.startViewTransition(action);
    if (transition?.finished) void transition.finished.then(clear, clear);
    else clear();
  } catch {
    clear();
    action();
  }
}
