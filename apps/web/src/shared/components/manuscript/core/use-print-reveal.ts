import { useCallback, useEffect, useRef, useState } from "react";

import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";

import { PRINT_MOTION_BUDGET_MS } from "./print-motion-tokens";
import { beginPrintPlayback, claimPrintBudget, endPrintPlayback } from "./print-page-budget";
import type { PrintBudget, PrintRevealState, PrintRevealTrigger } from "./print-types";

export interface PrintRevealOptions {
  readonly trigger: PrintRevealTrigger;
  /** trigger "session" 일 때 sessionStorage 키(원인별로 다르게). */
  readonly sessionKey?: string;
  /** 화면에 이만큼 들어오면 시작(0~1). 기본 0.35. */
  readonly threshold?: number;
  /** true 면 저장값 없는 기본 calm 에서도 끈다. 기본 false — 첫 방문자도 그림이 그려지는 것을 본다. */
  readonly honorDefaultCalm?: boolean;
  /** 쪽 예산. 기본 "auto". */
  readonly budget?: PrintBudget;
}

export interface PrintReveal {
  readonly ref: (node: HTMLElement | null) => void;
  readonly state: PrintRevealState;
  /** 판 맞춤(pm-register)을 해도 되는가 — 쪽의 주인공 그림이거나 사용자가 다시 그리기를 눌렀다. */
  readonly heroToken: boolean;
  /** 사용자가 다시 그리기를 누를 수 있는가(OS 모션 감소면 false). */
  readonly canReplay: boolean;
  /** 다시 그리기. 키보드로 눌렀으면 instant 로 끝 그림만 보인다(0ms). */
  readonly replay: (options?: { readonly instant?: boolean }) => void;
  /** 지금 움직임을 끝 그림으로. */
  readonly finish: () => void;
}

const SESSION_PREFIX = "toonstudio:print-reveal:";
const INTERRUPT_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

function prefersReducedMotion(): boolean {
  return typeof window === "undefined" || typeof window.matchMedia !== "function"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function prefersSaveData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { readonly connection?: { readonly saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

function sessionSeen(key: string | undefined): boolean {
  if (!key || typeof sessionStorage === "undefined") return false;
  try { return sessionStorage.getItem(`${SESSION_PREFIX}${key}`) === "1"; } catch { return false; }
}

function markSessionSeen(key: string | undefined): void {
  if (!key || typeof sessionStorage === "undefined") return;
  try { sessionStorage.setItem(`${SESSION_PREFIX}${key}`, "1"); } catch { /* 저장 못 해도 그림은 그대로다. */ }
}

function finishAnimations(node: HTMLElement | null): void {
  node?.getAnimations?.({ subtree: true }).forEach((animation) => animation.finish());
}

/**
 * 원고 그림의 재생 상태 기계. 기본은 끝 그림이고, 조건이 모두 맞을 때 한 번만 그린다.
 * 끝 그림 조건: OS 모션 감소 · 직접 고른 차분히 · 데이터 절약 · 화면 밖 · 숨은 탭 · 쪽 예산 초과 · 동시 재생 셋째.
 */
export function usePrintReveal(options: PrintRevealOptions): PrintReveal {
  const { trigger, sessionKey, threshold = 0.35, honorDefaultCalm = false, budget = "auto" } = options;
  // 사이트 틀(SiteExperienceFrame) 밖 화면(404 등)에서도 저장된 선택을 읽는다.
  const settings = useSiteExperienceMode();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [saveData] = useState(prefersSaveData);
  const [state, setState] = useState<PrintRevealState>("static");
  const [userHero, setUserHero] = useState(false);
  const [claimHero, setClaimHero] = useState(false);
  const claimRef = useRef<{ hero: boolean } | null | undefined>(undefined);
  const slotRef = useRef(false);
  const visibleRef = useRef(false);

  const calm = settings.mode === "calm" && (honorDefaultCalm || settings.modeChosen !== false);
  const autoAllowed = !reduced && !calm && !saveData;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const releaseSlot = useCallback(() => {
    if (!slotRef.current) return;
    slotRef.current = false;
    endPrintPlayback();
  }, []);

  const finish = useCallback(() => {
    finishAnimations(node);
    releaseSlot();
    if (trigger === "session") markSessionSeen(sessionKey);
    setState((current) => (current === "playing" || current === "armed" ? "done" : current));
  }, [node, releaseSlot, sessionKey, trigger]);

  // 시작 자리 정하기: 끝 그림(static)으로 둘지, 들어오면 그릴 준비(armed)를 할지.
  useEffect(() => {
    if (!autoAllowed) {
      setState((current) => (current === "playing" ? "done" : current === "armed" ? "static" : current));
      return;
    }
    if (trigger === "action" || budget === "none") return;
    if (trigger === "session" && sessionSeen(sessionKey)) { setState("done"); return; }
    if (claimRef.current === undefined) claimRef.current = claimPrintBudget(budget === "hero");
    if (!claimRef.current) return;
    setClaimHero(claimRef.current.hero);
    setState((current) => (current === "static" ? "armed" : current));
  }, [autoAllowed, budget, sessionKey, trigger]);

  // 화면 안·탭 보임이면 시작, 재생 중 화면 밖·숨은 탭이면 끝 그림.
  useEffect(() => {
    if (!node || typeof IntersectionObserver === "undefined") return;
    const tryStart = () => {
      if (!visibleRef.current || document.visibilityState === "hidden") return;
      setState((current) => {
        if (current !== "armed") return current;
        if (!beginPrintPlayback()) return "done";
        slotRef.current = true;
        return "playing";
      });
    };
    const finishIfPlaying = () => setState((current) => {
      if (current !== "playing") return current;
      finishAnimations(node);
      return "done";
    });
    const observer = new IntersectionObserver(([entry]) => {
      // 화면보다 큰 그림은 비율이 차지 않으므로, 화면 높이의 threshold 만큼 들어와도 본 것으로 친다.
      const ratio = entry?.intersectionRatio ?? 0;
      const seenHeight = entry?.intersectionRect.height ?? 0;
      visibleRef.current = (entry?.isIntersecting ?? false)
        && (ratio >= Math.min(threshold, 0.99) || seenHeight >= window.innerHeight * threshold);
      if (visibleRef.current) tryStart();
      else if (!(entry?.isIntersecting ?? false)) finishIfPlaying();
    }, { threshold: [0, 0.1, 0.2, threshold, 0.5, 0.75] });
    const onVisibility = () => (document.visibilityState === "hidden" ? finishIfPlaying() : tryStart());
    observer.observe(node);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [node, threshold]);

  // 재생 중: 손대면 끝 그림, 움직임이 다 끝나면 done.
  useEffect(() => {
    if (state !== "playing" || !node) return;
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      releaseSlot();
      if (trigger === "session") markSessionSeen(sessionKey);
      setState((current) => (current === "playing" ? "done" : current));
    };
    const interrupt = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("[data-pm-replay]")) return;
      finishAnimations(node);
      settle();
    };
    for (const type of INTERRUPT_EVENTS) node.addEventListener(type, interrupt, { capture: true, passive: true });
    const timer = window.setTimeout(settle, PRINT_MOTION_BUDGET_MS + 800);
    const frame = window.requestAnimationFrame(() => {
      const running = node.getAnimations?.({ subtree: true }) ?? [];
      if (running.length > 0) void Promise.allSettled(running.map((animation) => animation.finished)).then(settle);
    });
    return () => {
      for (const type of INTERRUPT_EVENTS) node.removeEventListener(type, interrupt, { capture: true });
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  }, [node, releaseSlot, sessionKey, state, trigger]);

  useEffect(() => releaseSlot, [releaseSlot]);

  const replay = useCallback((replayOptions?: { readonly instant?: boolean }) => {
    if (reduced || replayOptions?.instant) {
      finishAnimations(node);
      setState("done");
      return;
    }
    if (budget === "hero") setUserHero(true);
    setState("done");
    window.requestAnimationFrame(() => setState("playing"));
  }, [budget, node, reduced]);

  return {
    ref: setNode,
    state,
    heroToken: claimHero || userHero,
    canReplay: !reduced,
    replay,
    finish,
  };
}
