/**
 * 모바일 스튜디오 도구 전환·시트 스냅 조작에 쓰는 미세 촉각 피드백 유틸.
 * `prefers-reduced-motion: reduce`가 켜져 있거나 `navigator.vibrate`가 없으면 조용히 건너뛴다.
 */

export const STUDIO_TACTILE_TICK_MS = 8;
const MAX_TACTILE_TICK_MS = 20;

function isReducedMotionPreferred(): boolean {
  const matchMedia =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia.bind(window)
      : typeof globalThis !== "undefined" && typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia.bind(globalThis)
        : null;
  if (!matchMedia) return false;
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/**
 * 모션 축소 설정을 존중하며 기본 8ms 미세 진동을 안전하게 1회 발생시킨다.
 * 브라우저 미지원·권한 제한·예외 상황에서도 절대 throw하지 않고 `false`를 반환한다.
 */
export function triggerTactileTick(durationMs: number = STUDIO_TACTILE_TICK_MS): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return false;
  }
  if (isReducedMotionPreferred()) {
    return false;
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return false;
  }
  const safeDuration = Math.min(MAX_TACTILE_TICK_MS, Math.max(1, Math.round(durationMs)));
  try {
    return Boolean(navigator.vibrate(safeDuration));
  } catch {
    return false;
  }
}
