import { useEffect, useRef, useState } from "react";
import { useSiteExperience } from "./site-experience-context";

export interface AtelierMotionOptions {
  /**
   * false면 방문자가 고른 적 없는 기본 calm에서는 움직임을 허용한다. 직접 고른 calm과
   * 운영체제의 모션 감소 설정은 언제나 따른다. 화면의 주 내용인 연출에만 쓴다.
   */
  readonly honorDefaultCalm?: boolean;
}

/** 데이터 절약을 켠 방문자(Save-Data)인지. 지원하지 않는 브라우저는 false다. */
export function prefersSaveData() {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { readonly connection?: { readonly saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/**
 * No animation work offscreen, in a hidden tab, or against a motion preference.
 * `saveData`는 알려 주기만 한다. 저절로 시작하는 연출을 끌지는 부르는 쪽이 정한다(누른 재생은 막지 않는다).
 */
export function useAtelierMotion(options?: AtelierMotionOptions) {
  const hostRef = useRef<HTMLDivElement>(null);
  const settings = useSiteExperience();
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(() => typeof document !== "undefined" && document.visibilityState !== "hidden");
  const [reduced, setReduced] = useState(() => typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [paused, setPaused] = useState(false);
  const [saveData] = useState(prefersSaveData);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { threshold: 0.08 });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    const onVisibility = () => setForeground(document.visibilityState !== "hidden");
    // Older embedded WebKit exposes only the legacy MediaQueryList listener.
    if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
    else media.addListener?.(onChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (typeof media.removeEventListener === "function") media.removeEventListener("change", onChange);
      else media.removeListener?.(onChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  const calm = settings?.mode === "calm"
    && (options?.honorDefaultCalm !== false || settings.modeChosen !== false);
  const motionAllowed = !reduced && !calm;
  return { hostRef, running: motionAllowed && visible && foreground && !paused, motionAllowed, paused, setPaused, saveData };
}
