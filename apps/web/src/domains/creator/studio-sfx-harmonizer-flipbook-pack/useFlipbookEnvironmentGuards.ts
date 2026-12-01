/**
 * 미니 플립북 환경 보호 훅:
 * - `useSyncExternalStore` 기반 실시간 `prefers-reduced-motion: reduce` 구독
 * - `{ passive: true }` 스크롤 속도 측정 및 정지 시점(`scrollStoppedAtMs`) 기록
 * - 저전력·저메모리 기기 휴리스틱 감지
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const mediaQueryList = window.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof mediaQueryList.addEventListener === "function") {
    mediaQueryList.addEventListener("change", onStoreChange);
    return () => {
      mediaQueryList.removeEventListener("change", onStoreChange);
    };
  }
  if (typeof mediaQueryList.addListener === "function") {
    mediaQueryList.addListener(onStoreChange);
    return () => {
      mediaQueryList.removeListener(onStoreChange);
    };
  }
  return () => undefined;
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export function useSystemPrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
}

interface NavigatorWithHardwareHints {
  readonly deviceMemory?: number;
  readonly hardwareConcurrency?: number;
  readonly connection?: { readonly saveData?: boolean };
}

export function detectLowPowerDeviceHint(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as unknown as NavigatorWithHardwareHints;
  if (nav.connection?.saveData === true) return true;
  if (typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) && nav.deviceMemory <= 2) {
    return true;
  }
  if (
    typeof nav.hardwareConcurrency === "number" &&
    Number.isFinite(nav.hardwareConcurrency) &&
    nav.hardwareConcurrency <= 2
  ) {
    return true;
  }
  return false;
}

export interface PassiveScrollVelocityState {
  readonly scrollVelocityPxPerSec: number;
  readonly scrollStoppedAtMs: number;
}

export function usePassiveScrollVelocity(
  enabled: boolean,
  thresholdPxPerSec: number,
): PassiveScrollVelocityState {
  const [state, setState] = useState<PassiveScrollVelocityState>(() => ({
    scrollVelocityPxPerSec: 0,
    scrollStoppedAtMs: 0,
  }));
  const lastScrollRef = useRef<{ y: number; ts: number } | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;

    const handleScroll = (): void => {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const y = window.scrollY;
      const prev = lastScrollRef.current;
      let velocity = 0;
      if (prev) {
        const dtSec = Math.max(0.004, (now - prev.ts) / 1000);
        velocity = Math.round(Math.abs(y - prev.y) / dtSec);
      }
      lastScrollRef.current = { y, ts: now };

      setState((current) => ({
        scrollVelocityPxPerSec: velocity,
        scrollStoppedAtMs:
          velocity <= thresholdPxPerSec ? current.scrollStoppedAtMs : now,
      }));

      if (idleTimerRef.current !== null) {
        globalThis.clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = globalThis.setTimeout(() => {
        const stoppedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
        setState({ scrollVelocityPxPerSec: 0, scrollStoppedAtMs: stoppedAt });
        idleTimerRef.current = null;
      }, 140);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (idleTimerRef.current !== null) {
        globalThis.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [enabled, thresholdPxPerSec]);

  return state;
}
