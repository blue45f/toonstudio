/**
 * `apps/web/src/app/RouteEnterMotion.tsx`와 무충돌 연결 가능한 View Transitions 어댑터 훅.
 *
 * 기존 AppShell 진입 그래프(check:studio-eager-graph)를 늘리지 않으면서,
 * 추후 라우트 전환기에서 4대 셸 정책·연타 감지·동작 줄이기·고대비 가드를
 * 그대로 재사용할 수 있도록 설계했다.
 */

import { useEffect, useRef, useState } from "react";

import {
  createRapidClickBurstDetector,
  executeDocumentViewTransition,
  resolveRouteTransitionPlan,
  type NavigationDirection,
  type RouteTransitionPlan,
  type ViewTransitionExecutionResult,
} from "./view-transition-policy";

export interface RouteEnterMotionAdapterOptions {
  readonly enabled: boolean;
  readonly pathname: string;
  readonly search?: string;
  readonly navigationDirection?: NavigationDirection;
  readonly estimatedNetworkMs?: number;
  readonly onTransitionSettled?: (result: ViewTransitionExecutionResult) => void;
}

function readReducedMotionPreference(): boolean {
  return (
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isContrastThemeActive(): boolean {
  return (
    typeof document !== "undefined"
    && document.documentElement?.dataset?.designTheme === "contrast"
  );
}

/**
 * 경로 변경 시 맥락 분리형 View Transitions 정책을 계산하고 안전하게 실행하는 훅.
 * 첫 마운트(LCP 보호)·고대비 테마·동작 줄이기·스튜디오 작업실에서는 애니메이션을 생략한다.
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
  const detectorRef = useRef<ReturnType<typeof createRapidClickBurstDetector> | null>(null);
  const settledCallbackRef = useRef(onTransitionSettled);
  const [lastPlan, setLastPlan] = useState<RouteTransitionPlan | null>(null);

  useEffect(() => {
    settledCallbackRef.current = onTransitionSettled;
  }, [onTransitionSettled]);

  useEffect(() => {
    const previous = previousPathRef.current;
    previousPathRef.current = fullPath;
    if (previous === null || !enabled) return undefined;

    if (!detectorRef.current) {
      detectorRef.current = createRapidClickBurstDetector();
    }

    const reducedMotion = readReducedMotionPreference() || isContrastThemeActive();
    const isRapidClickBurst = detectorRef.current.recordNavigation();

    const plan = resolveRouteTransitionPlan({
      fromPath: previous,
      toPath: fullPath,
      reducedMotion,
      estimatedNetworkMs,
      isRapidClickBurst,
      navigationDirection,
    });
    setLastPlan(plan);

    let cancelled = false;
    void executeDocumentViewTransition(plan, () => {
      // 실제 DOM 반영은 React Router 커밋이 소유하므로 여기서는 스냅샷 경계만 완료한다.
    }).then((result) => {
      if (!cancelled) {
        settledCallbackRef.current?.(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, estimatedNetworkMs, fullPath, navigationDirection]);

  return lastPlan;
}
