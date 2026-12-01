/**
 * `apps/web/src/app/RouteEnterMotion.tsx`와 무충돌 연결 가능한 View Transitions 어댑터 및
 * 실제 네비게이션 래퍼(`navigateWithContextAwareTransition`).
 *
 * - `navigateWithContextAwareTransition`: `startViewTransition` 콜백 안에서 `flushSync(() => navigate(toPath))`를
 *   동기 플러시해 브라우저가 구/신 DOM 스냅샷을 정확히 캡처하도록 보장한다(P1-2).
 * - `useContextAwareRouteEnterMotion`: 커밋 이후 빈 스냅샷 전환을 호출하지 않고 정책·마커·방향 추적에 집중하며,
 *   same-path 조기 반환·ref 기반 보조 옵션 읽기·`superseded` 통지·`.catch` 전수 방어를 보장한다(P1-2, P2-9).
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  createRapidClickBurstDetector,
  executeDocumentViewTransition,
  isContrastThemeActive,
  readReducedMotionPreference,
  resolveEffectiveReducedMotion,
  resolveRouteTransitionPlan,
  type NavigationDirection,
  type RapidClickBurstDetector,
  type RouteTransitionPlan,
  type ViewTransitionDocumentLike,
  type ViewTransitionExecutionResult,
} from "./view-transition-policy";

export interface EnvironmentMotionGuards {
  readonly reducedMotion: boolean;
  readonly contrastTheme: boolean;
  readonly forceInstant: boolean;
}

/**
 * 실제 OS `prefers-reduced-motion: reduce` 및 고대비 테마(`data-design-theme="contrast"`,
 * `prefers-contrast: more`, `forced-colors: active`) 변화를 구독해 fail-closed 가드를 제공한다.
 */
export function useEnvironmentMotionGuards(): EnvironmentMotionGuards {
  const [guards, setGuards] = useState<EnvironmentMotionGuards>(() => {
    const reducedMotion = readReducedMotionPreference();
    const contrastTheme = isContrastThemeActive();
    return {
      reducedMotion,
      contrastTheme,
      forceInstant: reducedMotion || contrastTheme,
    };
  });

  useEffect(() => {
    const sync = () => {
      const reducedMotion = readReducedMotionPreference();
      const contrastTheme = isContrastThemeActive();
      setGuards((prev) =>
        prev.reducedMotion === reducedMotion && prev.contrastTheme === contrastTheme
          ? prev
          : { reducedMotion, contrastTheme, forceInstant: reducedMotion || contrastTheme },
      );
    };
    sync();

    const cleanups: (() => void)[] = [];
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      for (const query of [
        "(prefers-reduced-motion: reduce)",
        "(prefers-contrast: more)",
        "(forced-colors: active)",
      ]) {
        try {
          const media = window.matchMedia(query);
          if (typeof media?.addEventListener === "function") {
            media.addEventListener("change", sync);
            cleanups.push(() => media.removeEventListener("change", sync));
          }
        } catch {
          // matchMedia 미구현/제약 환경에서는 초기 스냅샷으로 안전 폴백한다.
        }
      }
    }

    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.documentElement) {
      const observer = new MutationObserver(sync);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-design-theme"],
      });
      cleanups.push(() => observer.disconnect());
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, []);

  return guards;
}

export interface NavigateWithContextAwareTransitionOptions {
  readonly fromPath: string;
  readonly toPath: string;
  readonly navigate: (toPath: string) => void | Promise<void>;
  readonly navigationDirection?: NavigationDirection;
  readonly reducedMotion?: boolean;
  readonly estimatedNetworkMs?: number;
  readonly isRapidClickBurst?: boolean;
  readonly burstDetector?: RapidClickBurstDetector;
  readonly doc?: ViewTransitionDocumentLike | null;
  readonly win?: Pick<Window, "matchMedia"> | null;
}

/**
 * 실제 라우터 네비게이션을 View Transitions API로 감싸 구/신 DOM 스냅샷을 정확히 캡처한다.
 * 동기 React 상태 커밋은 `flushSync`로 즉시 플러시한다.
 */
export async function navigateWithContextAwareTransition(
  options: NavigateWithContextAwareTransitionOptions,
): Promise<ViewTransitionExecutionResult> {
  const {
    fromPath,
    toPath,
    navigate,
    navigationDirection = "push",
    reducedMotion,
    estimatedNetworkMs,
    isRapidClickBurst,
    burstDetector,
    doc,
    win,
  } = options;

  const effectiveReducedMotion = resolveEffectiveReducedMotion({
    explicitReducedMotion: reducedMotion,
    doc,
    win,
  });
  const burst =
    isRapidClickBurst !== undefined
      ? isRapidClickBurst
      : burstDetector
        ? burstDetector.recordNavigation()
        : false;

  const plan = resolveRouteTransitionPlan({
    fromPath,
    toPath,
    reducedMotion: effectiveReducedMotion,
    estimatedNetworkMs,
    isRapidClickBurst: burst,
    navigationDirection,
  });

  return executeDocumentViewTransition(
    plan,
    async () => {
      let pending: void | Promise<void> = undefined;
      flushSync(() => {
        pending = navigate(toPath);
      });
      await pending;
    },
    { doc },
  );
}

export interface RouteEnterMotionSettledEvent extends ViewTransitionExecutionResult {
  readonly superseded: boolean;
}

export interface RouteEnterMotionAdapterOptions {
  readonly enabled: boolean;
  readonly pathname: string;
  readonly search?: string;
  readonly navigationDirection?: NavigationDirection;
  readonly estimatedNetworkMs?: number;
  readonly onTransitionSettled?: (result: RouteEnterMotionSettledEvent) => void;
}

/**
 * 경로 변경 시 맥락 분리형 View Transitions 정책을 추적하고 완료/대체(`superseded`) 이벤트를 보고한다.
 *
 * - React 커밋 이후 빈 콜백으로 `startViewTransition`을 호출하지 않는다(동일 스냅샷 프리즈 방지).
 * - `previous === fullPath` 조기 반환과 ref 기반 옵션 읽기로 StrictMode 이중 실행·보조 옵션 변경 시
 *   유령 연타 카운트가 쌓이지 않도록 막는다.
 */
export function useContextAwareRouteEnterMotion(
  options: RouteEnterMotionAdapterOptions,
): RouteTransitionPlan | null {
  const {
    enabled,
    pathname,
    search = "",
    navigationDirection = "push",
    estimatedNetworkMs,
    onTransitionSettled,
  } = options;

  const fullPath = `${pathname}${search}`;
  const previousPathRef = useRef<string | null>(null);
  const detectorRef = useRef<RapidClickBurstDetector | null>(null);
  const enabledRef = useRef(enabled);
  const directionRef = useRef(navigationDirection);
  const networkMsRef = useRef(estimatedNetworkMs);
  const settledCallbackRef = useRef(onTransitionSettled);
  const [lastPlan, setLastPlan] = useState<RouteTransitionPlan | null>(null);

  useEffect(() => {
    enabledRef.current = enabled;
    directionRef.current = navigationDirection;
    networkMsRef.current = estimatedNetworkMs;
    settledCallbackRef.current = onTransitionSettled;
  }, [enabled, estimatedNetworkMs, navigationDirection, onTransitionSettled]);

  useEffect(() => {
    const previous = previousPathRef.current;
    if (previous === null) {
      previousPathRef.current = fullPath;
      return undefined;
    }
    if (previous === fullPath) {
      return undefined;
    }
    previousPathRef.current = fullPath;
    if (!enabledRef.current) {
      return undefined;
    }

    if (!detectorRef.current) {
      detectorRef.current = createRapidClickBurstDetector();
    }

    const reducedMotion = resolveEffectiveReducedMotion();
    const isRapidClickBurst = detectorRef.current.recordNavigation();

    const plan = resolveRouteTransitionPlan({
      fromPath: previous,
      toPath: fullPath,
      reducedMotion,
      estimatedNetworkMs: networkMsRef.current,
      isRapidClickBurst,
      navigationDirection: directionRef.current,
    });
    setLastPlan(plan);

    let settled = false;
    const emitSettled = (superseded: boolean) => {
      if (settled) return;
      settled = true;
      const result: RouteEnterMotionSettledEvent = {
        executedWithApi: false,
        status: plan.mode === "skeleton-priority" ? "skeleton-priority-bypass" : "instant-bypass",
        plan,
        superseded,
      };
      try {
        settledCallbackRef.current?.(result);
      } catch {
        // 호출자 콜백 오류로 라우트 전환 생명주기가 깨지지 않도록 방어한다.
      }
    };

    void Promise.resolve()
      .then(() => {
        emitSettled(false);
      })
      .catch(() => undefined);

    return () => {
      // 새 네비게이션이나 언마운트로 대체된 경우 superseded: true를 누락 없이 통지한다.
      emitSettled(true);
    };
  }, [fullPath]);

  return lastPlan;
}
