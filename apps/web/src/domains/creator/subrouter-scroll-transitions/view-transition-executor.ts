/**
 * 맥락 분리형 View Transitions API 안전 실행기, 환경 설정 감지 및 연타 감지기.
 *
 * - 문서별 WeakMap 세대 토큰으로 겹치는 전환의 `finally` 마커 제거 레이스를 차단한다(P1-1).
 * - OS `prefers-reduced-motion`과 고대비 테마(`data-design-theme="contrast"`, `prefers-contrast: more`, `forced-colors`)를
 *   단일 정본 함수로 판정한다(P1-8).
 */

import type {
  RouteTransitionPlan,
  ViewTransitionDirectionClass,
} from "./view-transition-policy";

const DIRECTION_CLASSES: readonly Exclude<ViewTransitionDirectionClass, null>[] = [
  "vt-direction-push",
  "vt-direction-pop",
  "vt-direction-replace",
];

export interface ViewTransitionHandleLike {
  readonly ready?: Promise<unknown>;
  readonly finished?: Promise<unknown>;
  readonly updateCallbackDone?: Promise<unknown>;
  readonly skipTransition?: () => void;
}

export interface ViewTransitionDocumentLike {
  readonly documentElement?: {
    readonly classList: {
      add: (...tokens: string[]) => void;
      remove: (...tokens: string[]) => void;
    };
    readonly dataset: Record<string, string | undefined>;
  } | null;
  readonly startViewTransition?: (
    callback: () => void | Promise<void>,
  ) => ViewTransitionHandleLike;
}

export interface ExecuteViewTransitionOptions {
  readonly doc?: ViewTransitionDocumentLike | null;
}

export type ViewTransitionExecutionStatus =
  | "view-transition-completed"
  | "view-transition-aborted"
  | "instant-bypass"
  | "skeleton-priority-bypass"
  | "unsupported-fallback"
  | "error-fallback";

export interface ViewTransitionExecutionResult {
  readonly executedWithApi: boolean;
  readonly status: ViewTransitionExecutionStatus;
  readonly plan: RouteTransitionPlan;
  readonly superseded: boolean;
}

/** 문서 인스턴스별 활성 View Transition 세대 토큰 (WeakMap으로 메모리 누수 방지). */
const documentTransitionGenerations = new WeakMap<object, number>();

function nextDocumentGeneration(doc: ViewTransitionDocumentLike): number {
  const next = (documentTransitionGenerations.get(doc) ?? 0) + 1;
  documentTransitionGenerations.set(doc, next);
  return next;
}

function isCurrentDocumentGeneration(doc: ViewTransitionDocumentLike, token: number): boolean {
  return documentTransitionGenerations.get(doc) === token;
}

function safeMatchesMedia(
  win: Pick<Window, "matchMedia"> | null | undefined,
  query: string,
): boolean {
  if (!win || typeof win.matchMedia !== "function") return false;
  try {
    return Boolean(win.matchMedia(query)?.matches);
  } catch {
    return false;
  }
}

/**
 * 실제 브라우저/OS의 `prefers-reduced-motion: reduce` 설정을 안전하게 읽는다.
 */
export function readReducedMotionPreference(
  win?: Pick<Window, "matchMedia"> | null,
): boolean {
  const targetWin =
    win !== undefined ? win : typeof window !== "undefined" ? window : null;
  return safeMatchesMedia(targetWin, "(prefers-reduced-motion: reduce)");
}

/**
 * ToonStudio 고대비 테마(`data-design-theme="contrast"`) 또는 OS 고대비/강제색상 모드를 판정한다.
 */
export function isContrastThemeActive(
  doc?: Pick<ViewTransitionDocumentLike, "documentElement"> | null,
  win?: Pick<Window, "matchMedia"> | null,
): boolean {
  const targetDoc =
    doc !== undefined
      ? doc
      : typeof document !== "undefined"
        ? (document as unknown as Pick<ViewTransitionDocumentLike, "documentElement">)
        : null;
  if (targetDoc?.documentElement?.dataset?.designTheme === "contrast") {
    return true;
  }
  const targetWin =
    win !== undefined ? win : typeof window !== "undefined" ? window : null;
  return (
    safeMatchesMedia(targetWin, "(prefers-contrast: more)")
    || safeMatchesMedia(targetWin, "(forced-colors: active)")
  );
}

/**
 * 호출자 명시값과 실제 환경(동작 줄이기 · 고대비 테마)을 OR 병합해 fail-closed로 판정한다.
 */
export function resolveEffectiveReducedMotion(options?: {
  readonly explicitReducedMotion?: boolean;
  readonly doc?: Pick<ViewTransitionDocumentLike, "documentElement"> | null;
  readonly win?: Pick<Window, "matchMedia"> | null;
}): boolean {
  return Boolean(
    options?.explicitReducedMotion
      || readReducedMotionPreference(options?.win)
      || isContrastThemeActive(options?.doc, options?.win),
  );
}

function clearTransitionMarkers(doc: ViewTransitionDocumentLike | null | undefined): void {
  const root = doc?.documentElement;
  if (!root) return;
  root.classList.remove(...DIRECTION_CLASSES);
  delete root.dataset.vtActive;
  delete root.dataset.vtMode;
  delete root.dataset.vtShell;
  delete root.dataset.vtDurationMs;
}

function applyTransitionMarkers(
  doc: ViewTransitionDocumentLike | null | undefined,
  plan: RouteTransitionPlan,
): void {
  const root = doc?.documentElement;
  if (!root) return;
  root.classList.remove(...DIRECTION_CLASSES);
  if (plan.directionClass) {
    root.classList.add(plan.directionClass);
  }
  root.dataset.vtActive = "true";
  root.dataset.vtMode = plan.mode;
  root.dataset.vtShell = plan.toShell;
  root.dataset.vtDurationMs = String(plan.durationMs);
}

/**
 * 정책 계획에 따라 `document.startViewTransition`을 안전하게 호출한다.
 *
 * - 문서별 세대 토큰(`WeakMap`)으로 겹치는 전환의 `finally`가 새 전환 마커를 지우지 못하게 막는다.
 * - `.ready`·`.finished`·`.updateCallbackDone`의 거부를 모두 소비해 미처리 거부를 원천 차단한다.
 * - 미지원·즉시 우회·동기 예외 시 DOM 업데이트를 정확히 1회 수행한다.
 */
export async function executeDocumentViewTransition(
  plan: RouteTransitionPlan,
  updateDom: () => void | Promise<void>,
  options?: ExecuteViewTransitionOptions,
): Promise<ViewTransitionExecutionResult> {
  const targetDoc =
    options?.doc !== undefined
      ? options.doc
      : typeof document !== "undefined"
        ? (document as unknown as ViewTransitionDocumentLike)
        : null;

  if (!plan.useViewTransition) {
    if (targetDoc) {
      nextDocumentGeneration(targetDoc);
      clearTransitionMarkers(targetDoc);
    }
    await updateDom();
    return {
      executedWithApi: false,
      status: plan.mode === "skeleton-priority" ? "skeleton-priority-bypass" : "instant-bypass",
      plan,
      superseded: false,
    };
  }

  if (!targetDoc || typeof targetDoc.startViewTransition !== "function") {
    await updateDom();
    return {
      executedWithApi: false,
      status: "unsupported-fallback",
      plan,
      superseded: false,
    };
  }

  let updated = false;
  const runUpdateOnce = async () => {
    if (updated) return;
    updated = true;
    await updateDom();
  };

  const token = nextDocumentGeneration(targetDoc);
  applyTransitionMarkers(targetDoc, plan);

  try {
    const handle = targetDoc.startViewTransition(runUpdateOnce);
    const readyPromise = handle?.ready ? Promise.resolve(handle.ready) : null;
    const finishedPromise = handle?.finished ? Promise.resolve(handle.finished) : null;
    const updateDonePromise = handle?.updateCallbackDone
      ? Promise.resolve(handle.updateCallbackDone)
      : null;

    let aborted = false;
    const absorbRejection = () => {
      aborted = true;
    };

    if (readyPromise) readyPromise.catch(absorbRejection);
    if (updateDonePromise) updateDonePromise.catch(absorbRejection);
    if (finishedPromise) {
      try {
        await finishedPromise;
      } catch {
        aborted = true;
      }
    }
    if (readyPromise) {
      try {
        await readyPromise;
      } catch {
        aborted = true;
      }
    }
    if (updateDonePromise) {
      try {
        await updateDonePromise;
      } catch {
        aborted = true;
      }
    }

    if (!updated) {
      await runUpdateOnce();
    }

    const superseded = !isCurrentDocumentGeneration(targetDoc, token);
    return {
      executedWithApi: true,
      status: aborted ? "view-transition-aborted" : "view-transition-completed",
      plan,
      superseded,
    };
  } catch {
    await runUpdateOnce();
    return {
      executedWithApi: false,
      status: "error-fallback",
      plan,
      superseded: !isCurrentDocumentGeneration(targetDoc, token),
    };
  } finally {
    if (isCurrentDocumentGeneration(targetDoc, token)) {
      clearTransitionMarkers(targetDoc);
    }
  }
}

export interface RapidClickBurstDetector {
  readonly recordNavigation: (nowMs?: number) => boolean;
  readonly reset: () => void;
  readonly recentCount: (nowMs?: number) => number;
}

/**
 * 짧은 시간 창 내 연속 내비게이션 연타를 감지한다.
 * 기본값: 450ms 창 내 3회 이상 클릭 시 `isRapidClickBurst = true`.
 */
export function createRapidClickBurstDetector(options?: {
  readonly windowMs?: number;
  readonly thresholdCount?: number;
}): RapidClickBurstDetector {
  const windowMs = Math.max(50, Math.min(2_000, options?.windowMs ?? 450));
  const thresholdCount = Math.max(2, Math.min(10, options?.thresholdCount ?? 3));
  const timestamps: number[] = [];

  const prune = (now: number) => {
    const cutoff = now - windowMs;
    while (timestamps.length > 0 && (timestamps[0] ?? 0) < cutoff) {
      timestamps.shift();
    }
  };

  return {
    recordNavigation(nowMs = Date.now()) {
      const safeNow = Number.isFinite(nowMs) ? nowMs : 0;
      prune(safeNow);
      timestamps.push(safeNow);
      return timestamps.length >= thresholdCount;
    },
    reset() {
      timestamps.length = 0;
    },
    recentCount(nowMs = Date.now()) {
      const safeNow = Number.isFinite(nowMs) ? nowMs : 0;
      prune(safeNow);
      return timestamps.length;
    },
  };
}
