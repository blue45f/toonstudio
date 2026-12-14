import { useSyncExternalStore } from "react";

import { useTheme } from "@/shared/lib/theme";

import type { AmbientTone } from "./ambient-layers";
import {
  readAmbientPreferences,
  subscribeAmbientPreferences,
  type AmbientPreferences,
} from "./ambient-preferences";

// 꺼진 배경을 위해 엔진·렌더러·날씨 모듈을 읽지 않도록 설정·환경 구독을 분리한다.

/* ------------------------------------------------------------------ */
/* 설정 구독                                                           */
/* ------------------------------------------------------------------ */

let cachedPreferences: AmbientPreferences | null = null;

/** useSyncExternalStore용: 값이 같으면 같은 객체를 돌려준다. */
function preferencesSnapshot(): AmbientPreferences {
  const next = readAmbientPreferences();
  const previous = cachedPreferences;
  if (
    previous
    && previous.intensity === next.intensity
    && previous.effect === next.effect
    && previous.location === next.location
  ) {
    return previous;
  }
  cachedPreferences = next;
  return next;
}

/** 저장된 앰비언트 설정(강도·효과·위치)을 구독한다. */
export function useAmbientPreferences(): AmbientPreferences {
  return useSyncExternalStore(subscribeAmbientPreferences, preferencesSnapshot, preferencesSnapshot);
}

/* ------------------------------------------------------------------ */
/* 환경                                                                */
/* ------------------------------------------------------------------ */

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function reducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribeReducedMotion(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** prefers-reduced-motion을 구독한다(설정을 바꾸면 바로 반영). */
export function useReducedMotionPreference(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);
}

export interface AmbientAppearance {
  /** 바탕 밝기(테마의 dark/light). */
  readonly tone: AmbientTone;
  /** 고대비 테마·시스템 고대비·강제 색상 모드. 배경 효과를 그리지 않는다. */
  readonly highContrast: boolean;
}

export function useAmbientAppearance(): AmbientAppearance {
  const tone = useTheme((state) => state.theme);
  const highContrast = useTheme((state) => state.resolvedTheme === "contrast" || state.systemContrast);
  return { tone, highContrast };
}
