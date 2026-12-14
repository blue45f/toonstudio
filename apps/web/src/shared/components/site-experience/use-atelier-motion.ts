import { useEffect, useMemo, useRef, useState } from "react";
import { useSiteExperience } from "./site-experience-context";
import { useSaveData } from "@/shared/lib/use-save-data";

export { prefersSaveData } from "@/shared/lib/use-save-data";

export interface AtelierMotionOptions {
  /**
   * false면 방문자가 고른 적 없는 기본 calm에서는 움직임을 허용한다. 직접 고른 calm과
   * 운영체제의 모션 감소 설정은 언제나 따른다. 화면의 주 내용인 연출에만 쓴다.
   */
  readonly honorDefaultCalm?: boolean;
  /** false면 가시성 관측만 끈다. 모션·데이터 절약 설정은 계속 따른다. */
  readonly observeVisibility?: boolean;
}

/**
 * No animation work offscreen, in a hidden tab, or against a motion preference.
 * `saveData`는 알려 주기만 한다. 저절로 시작하는 연출을 끌지는 부르는 쪽이 정한다(누른 재생은 막지 않는다).
 */
export function useAtelierMotion(options?: AtelierMotionOptions) {
  const hostRef = useRef<HTMLDivElement>(null);
  const settings = useSiteExperience();
  const observeVisibility = options?.observeVisibility !== false;
  // 재생을 다시 요청하면 이전 관측값 대신 새 알림을 기다린다.
  const observation = useMemo(() => ({ enabled: observeVisibility }), [observeVisibility]);
  const [visibility, setVisibility] = useState<{
    observation: typeof observation | null;
    visible: boolean;
    foreground: boolean;
  }>({ observation: null, visible: false, foreground: false });
  const [reduced, setReduced] = useState(() => typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [paused, setPaused] = useState(false);
  const saveData = useSaveData();
  useEffect(() => {
    if (!observation.enabled) return;
    let active = true;
    const updateVisibility = (visible?: boolean) => {
      if (!active) return;
      const foreground = document.visibilityState !== "hidden";
      setVisibility((current) => {
        if (!active) return current;
        const nextVisible = visible ?? (current.observation === observation && current.visible);
        if (current.observation === observation && current.visible === nextVisible && current.foreground === foreground) return current;
        return { observation, visible: nextVisible, foreground };
      });
    };
    const onVisibility = () => updateVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    const host = hostRef.current;
    let observer: IntersectionObserver | undefined;
    if (host && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(([entry]) => updateVisibility(entry?.isIntersecting ?? false), { threshold: 0.08 });
      observer.observe(host);
    }
    return () => {
      active = false;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [observation]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    // Older embedded WebKit exposes only the legacy MediaQueryList listener.
    if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
    else media.addListener?.(onChange);
    return () => {
      if (typeof media.removeEventListener === "function") media.removeEventListener("change", onChange);
      else media.removeListener?.(onChange);
    };
  }, []);
  const calm = settings?.mode === "calm"
    && (options?.honorDefaultCalm !== false || settings.modeChosen !== false);
  const motionAllowed = !reduced && !calm;
  const running = motionAllowed && observation.enabled && visibility.observation === observation
    && visibility.visible && visibility.foreground && !paused;
  return { hostRef, running, motionAllowed, paused, setPaused, saveData };
}
