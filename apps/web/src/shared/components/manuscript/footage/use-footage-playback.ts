import { useCallback, useEffect, useId, useRef, useState } from "react";

import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";

import {
  claimFootagePlayback,
  endFootagePlayback,
  releaseFootageMount,
  requestFootageMount,
} from "./footage-coordinator";
import type { FootageHoldReason, FootageMountPolicy } from "./footage-types";

export interface FootagePlayback {
  /** `<video>` 가 붙어 있나. false 면 포스터만 보인다. */
  readonly mounted: boolean;
  readonly playing: boolean;
  /** 한 번 끝까지 돌았다(끝 프레임에 멈춰 있다). */
  readonly ended: boolean;
  /** 0~1, 박자 띠를 채운다. */
  readonly progress: number;
  /** 스스로 붙이지 않는 까닭(누르면 언제든 볼 수 있다). */
  readonly reason: FootageHoldReason;
  readonly play: () => void;
  readonly pause: () => void;
  readonly replay: () => void;
  /** `<video>` 에 달 것들. */
  readonly videoRef: (node: HTMLVideoElement | null) => void;
  readonly onTimeUpdate: () => void;
  readonly onEnded: () => void;
  readonly onError: () => void;
}

const FIRST_INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

function reducedMotionNow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function saveDataNow(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as Navigator & { readonly connection?: { readonly saveData?: boolean } }).connection?.saveData === true;
}

/**
 * 녹화 한 편의 재생 상태. 포스터가 먼저고, 정책이 허락할 때만 `<video>` 를 붙여 `play()` 를 한 번 부른다.
 * 끝나면 끝 프레임에 멈춘다(반복 없음). 화면 밖·숨은 탭이면 멈췄다가 돌아오면 이어 간다.
 */
export function useFootagePlayback(host: HTMLElement | null, policy: FootageMountPolicy): FootagePlayback {
  const slotId = useId();
  const settings = useSiteExperienceMode();
  const [reduced, setReduced] = useState(reducedMotionNow);
  const [saveData] = useState(saveDataNow);
  const [failed, setFailed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [inputSeen, setInputSeen] = useState(policy !== "after-input");
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const videoNodeRef = useRef<HTMLVideoElement | null>(null);
  const wantPlayRef = useRef(false);
  const autoDoneRef = useRef(false);
  const heldRef = useRef<"view" | "tab" | null>(null);
  const attemptRef = useRef(0);
  const playingRef = useRef(false);
  useEffect(() => { playingRef.current = playing; }, [playing]);

  const calm = settings.mode === "calm" && settings.modeChosen !== false;
  const reason: FootageHoldReason = failed ? "failed" : reduced ? "reduced-motion" : saveData ? "save-data" : calm ? "calm" : null;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const unmount = useCallback(() => {
    wantPlayRef.current = false;
    setPlaying(false);
    setMounted(false);
  }, []);

  const pauseVideo = useCallback((node: HTMLVideoElement | null) => {
    try { node?.pause(); } catch { /* 멈추지 못해도 상태는 멈춤으로 둔다. */ }
    setPlaying(false);
  }, []);

  const attach = useCallback((force: boolean) => {
    const ok = requestFootageMount({ id: slotId, unmount, pause: () => pauseVideo(videoNodeRef.current) }, force);
    if (ok) setMounted(true);
    return ok;
  }, [pauseVideo, slotId, unmount]);

  const startPlayback = useCallback((node: HTMLVideoElement) => {
    wantPlayRef.current = false;
    claimFootagePlayback(slotId);
    attemptRef.current += 1;
    const attempt = attemptRef.current;
    let result: Promise<void> | undefined;
    try { result = node.play(); } catch { setPlaying(false); return; }
    setPlaying(true);
    void result?.catch((cause: unknown) => {
      // 사용자가 그 사이 다시 눌렀으면 지난 시도의 거절은 무시한다.
      if (attempt !== attemptRef.current) return;
      const name = cause && typeof cause === "object" && "name" in cause ? String((cause as { name?: unknown }).name) : "";
      if (name === "NotSupportedError") setFailed(true);
      setPlaying(false);
      endFootagePlayback(slotId);
    });
  }, [slotId]);

  // 붙자마자 재생을 원했으면 지금 부른다.
  useEffect(() => {
    if (video && wantPlayRef.current) startPlayback(video);
  }, [startPlayback, video]);

  // 첫 화면 칸: 사용자의 첫 입력 뒤에만 스스로 붙는다.
  useEffect(() => {
    if (inputSeen) return undefined;
    const onInput = () => setInputSeen(true);
    for (const type of FIRST_INPUT_EVENTS) window.addEventListener(type, onInput, { once: true, passive: true, capture: true });
    return () => { for (const type of FIRST_INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true }); };
  }, [inputSeen]);

  // 화면에 반쯤 들어오면 한 번 스스로 재생, 나가면 멈춘다.
  useEffect(() => {
    if (!host || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      const visible = (entry?.isIntersecting ?? false) && (entry?.intersectionRatio ?? 0) >= 0.5;
      if (visible) {
        if (heldRef.current === "view" && video) { heldRef.current = null; startPlayback(video); return; }
        if (policy === "press" || reason !== null || !inputSeen || autoDoneRef.current) return;
        if (document.visibilityState === "hidden") return;
        autoDoneRef.current = true;
        wantPlayRef.current = true;
        if (!attach(false)) wantPlayRef.current = false;
      } else if (!(entry?.isIntersecting ?? false) && video && playingRef.current) {
        heldRef.current = "view";
        pauseVideo(video);
      }
    }, { threshold: [0, 0.5] });
    observer.observe(host);
    return () => observer.disconnect();
  }, [attach, host, inputSeen, pauseVideo, policy, reason, startPlayback, video]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && video && playingRef.current) { heldRef.current = "tab"; pauseVideo(video); }
      else if (document.visibilityState !== "hidden" && heldRef.current === "tab" && video) { heldRef.current = null; startPlayback(video); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [pauseVideo, startPlayback, video]);

  useEffect(() => () => { releaseFootageMount(slotId); }, [slotId]);

  const play = useCallback(() => {
    heldRef.current = null;
    setFailed(false);
    if (video) { startPlayback(video); return; }
    wantPlayRef.current = true;
    attach(true);
  }, [attach, startPlayback, video]);

  const pause = useCallback(() => {
    heldRef.current = null;
    wantPlayRef.current = false;
    attemptRef.current += 1;
    pauseVideo(video);
    endFootagePlayback(slotId);
  }, [pauseVideo, slotId, video]);

  const replay = useCallback(() => {
    setEnded(false);
    setProgress(0);
    const node = videoNodeRef.current;
    if (node) { try { node.currentTime = 0; } catch { /* 처음으로 못 돌려도 다시 재생은 한다. */ } }
    play();
  }, [play]);

  const videoRef = useCallback((node: HTMLVideoElement | null) => {
    videoNodeRef.current = node;
    setVideo(node);
  }, []);

  const onTimeUpdate = useCallback(() => {
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    setProgress(Math.min(1, video.currentTime / video.duration));
  }, [video]);

  const onEnded = useCallback(() => {
    setPlaying(false);
    setEnded(true);
    setProgress(1);
    endFootagePlayback(slotId);
  }, [slotId]);

  const onError = useCallback(() => {
    setFailed(true);
    releaseFootageMount(slotId);
    unmount();
  }, [slotId, unmount]);

  return {
    mounted: mounted && !failed,
    playing,
    ended,
    progress,
    reason,
    play,
    pause,
    replay,
    videoRef,
    onTimeUpdate,
    onEnded,
    onError,
  };
}
