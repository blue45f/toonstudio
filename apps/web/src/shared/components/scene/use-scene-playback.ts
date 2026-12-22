import { useCallback, useEffect, useId, useState } from "react";

import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useSaveData } from "@/shared/lib/use-save-data";

/** view: 보이면 움직인다. hover: 가리키거나 초점이 오면 움직인다. still: 언제나 정지 그림. */
export type ScenePlayback = "view" | "hover" | "still";

/*
 * 장면은 한 번(4.7초)만 움직이고 첫 그림에서 쉰다. 다시 보이거나 가리키면 또 움직인다.
 * 5초를 넘기지 않으므로 그림마다 멈춤 단추를 달지 않는다(WCAG 2.2.2).
 */
/** 한 화면에서 동시에 움직이는 장면 수. 넘치면 먼저 시작한 장면이 쉰다. */
const MAX_PLAYING = 2;
const playing = new Map<string, () => void>();

/**
 * `play()` returns undefined in jsdom and older browsers, and may throw
 * synchronously. Normalise it to a promise so a failure leaves the still frame.
 */
function safePlay(video: HTMLVideoElement): Promise<void> {
  try {
    return Promise.resolve(video.play());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function claim(id: string, stop: () => void): void {
  playing.delete(id);
  playing.set(id, stop);
  while (playing.size > MAX_PLAYING) {
    const oldest = playing.entries().next().value;
    if (!oldest) return;
    playing.delete(oldest[0]);
    oldest[1]();
  }
}

export interface ScenePlaybackState {
  /** 영상 파일을 붙여도 되는가. 아니면 정지 그림만 보인다. */
  readonly attached: boolean;
  readonly running: boolean;
  /** 영상을 받기 직전에 잰 자리 너비(CSS px). 아직 재지 못했으면 0. */
  readonly slotWidth: number;
  readonly hostRef: (node: HTMLElement | null) => void;
  readonly videoRef: (node: HTMLVideoElement | null) => void;
  readonly onEnded: () => void;
  readonly onFail: () => void;
}

export function useScenePlayback(hasClip: boolean, mode: ScenePlayback): ScenePlaybackState {
  const id = useId();
  const settings = useSiteExperienceMode();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const saveData = useSaveData();
  const [host, hostRef] = useState<HTMLElement | null>(null);
  const [video, videoRef] = useState<HTMLVideoElement | null>(null);
  const [near, setNear] = useState(false);
  const [slotWidth, setSlotWidth] = useState(0);
  const [wanted, setWanted] = useState(false);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [replay, setReplay] = useState(0);

  const calm = settings.mode === "calm" && settings.modeChosen !== false;
  const allowed = hasClip && !failed && mode !== "still" && !reduced && !saveData && !calm;

  useEffect(() => {
    if (!host || !allowed) return undefined;
    if (mode === "hover") {
      const owner = host.closest<HTMLElement>("a,button") ?? host;
      const enter = () => { setNear(true); setWanted(true); };
      // 손가락으로 넘기다 닿은 타일마다 영상을 받지 않는다. 초점은 그대로 움직인다.
      const point = (event: PointerEvent) => { if (event.pointerType !== "touch") enter(); };
      const leave = () => setWanted(false);
      owner.addEventListener("pointerenter", point);
      owner.addEventListener("pointerleave", leave);
      owner.addEventListener("focus", enter);
      owner.addEventListener("blur", leave);
      return () => {
        owner.removeEventListener("pointerenter", point);
        owner.removeEventListener("pointerleave", leave);
        owner.removeEventListener("focus", enter);
        owner.removeEventListener("blur", leave);
      };
    }
    if (typeof IntersectionObserver === "undefined") return undefined;
    const loader = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      // 처음 잰 값을 지킨다. 창 크기가 바뀌어도 영상을 다시 받지 않는다.
      setSlotWidth((width) => width || host.clientWidth);
      setNear(true);
    }, { rootMargin: "240px 0px" });
    const viewer = new IntersectionObserver(([entry]) => setWanted((entry?.intersectionRatio ?? 0) >= 0.4), { threshold: [0, 0.4, 0.8] });
    const again = () => setReplay((count) => count + 1);
    loader.observe(host);
    viewer.observe(host);
    host.addEventListener("pointerenter", again);
    return () => { loader.disconnect(); viewer.disconnect(); host.removeEventListener("pointerenter", again); };
  }, [allowed, host, mode]);

  const stop = useCallback(() => {
    video?.pause();
    setRunning(false);
  }, [video]);

  const start = useCallback(() => {
    if (!video) return;
    claim(id, stop);
    safePlay(video).then(() => setRunning(true), () => setRunning(false));
  }, [id, stop, video]);

  useEffect(() => {
    if (!video || !allowed) return undefined;
    const sync = () => {
      if (wanted && !document.hidden) {
        start();
      } else {
        playing.delete(id);
        stop();
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      playing.delete(id);
    };
  }, [allowed, id, replay, start, stop, video, wanted]);

  const onEnded = useCallback(() => {
    if (!video) return;
    video.currentTime = 0;
    playing.delete(id);
    setRunning(false);
  }, [id, video]);

  const onFail = useCallback(() => {
    playing.delete(id);
    setRunning(false);
    setFailed(true);
  }, [id]);

  return { attached: allowed && near, running, slotWidth, hostRef, videoRef, onEnded, onFail };
}
