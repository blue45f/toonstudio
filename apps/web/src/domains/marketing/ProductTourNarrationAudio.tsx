import { useEffect, useRef } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";

import {
  PRODUCT_TOUR_NARRATION_RESYNC_TOLERANCE_SECONDS,
  productTourNarrationCueAt,
  productTourNarrationMediaTime,
} from "./product-tour-narration-timeline";

export interface ProductTourNarrationAudioProps {
  readonly src: string | null;
  readonly enabled: boolean;
  readonly volume: number;
  readonly onError: (error: Error) => void;
}

/** 프레임이 이 시간 안에 움직이지 않으면 재생기가 멈춘 것으로 본다. */
const PLAYING_STALL_MS = 250;

/**
 * Remotion 프레임 시계에 맞춰 내레이션 파일을 재생하는 오디오 요소.
 *
 * Remotion의 Html5Audio는 프레임 시각과 미디어 시각을 1:1로 맞추는데, 투어
 * 내레이션 파일(558초)과 페이지 타임라인(292초)이 달라 그대로 쓰면 음성이
 * 자막·화면보다 점점 뒤처진다. 그래서 시간 지도
 * (`product-tour-narration-timeline`)로 프레임 시각을 미디어 시각으로 바꿔
 * 재생한다. 큐 구간 안에서는 어긋남이 허용 오차를 넘을 때만 탐색하고, 큐
 * 사이 무음 구간에서는 탐색하지 않다가 다음 큐 시작에서 한 번에 맞춘다.
 * 재생·정지는 프레임 전진을 보고 판단한다(재생 중에는 매 프레임 렌더가
 * 일어나고, 멈추면 렌더가 멈춘다). 미디어를 292초로 다시 자르면 이 요소
 * 대신 Html5Audio로 되돌릴 수 있다.
 */
export function ProductTourNarrationAudio({ src, enabled, volume, onError }: ProductTourNarrationAudioProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frameRef = useRef(frame);
  const lastFrameRef = useRef(frame);
  const lastAdvanceRef = useRef(0);
  const errorRef = useRef(onError);
  errorRef.current = onError;

  useEffect(() => {
    frameRef.current = frame;
  });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = !enabled;
  }, [volume, enabled]);

  useEffect(() => {
    let disposed = false;
    let raf = 0;
    const tick = () => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      const audio = audioRef.current;
      if (!audio || !src) return;
      if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
      const currentFrame = frameRef.current;
      const now = performance.now();
      const jumped = Math.abs(currentFrame - lastFrameRef.current) > fps / 2;
      if (currentFrame !== lastFrameRef.current) {
        lastFrameRef.current = currentFrame;
        lastAdvanceRef.current = now;
      }
      const pageSeconds = currentFrame / fps;
      const desired = productTourNarrationMediaTime(pageSeconds);
      if (jumped) audio.currentTime = desired;
      const playing = now - lastAdvanceRef.current <= PLAYING_STALL_MS;
      if (!playing) {
        if (!audio.paused) audio.pause();
        return;
      }
      if (productTourNarrationCueAt(pageSeconds) !== null
        && Math.abs(audio.currentTime - desired) > PRODUCT_TOUR_NARRATION_RESYNC_TOLERANCE_SECONDS) {
        audio.currentTime = desired;
      }
      if (enabled && audio.paused) {
        void audio.play().catch(() => {
          // 자동 재생 거부는 다음 틱에서 다시 시도한다. 요소 오류는 onError로 간다.
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
    };
  }, [src, fps, enabled]);

  if (!src) return null;

  return (
    // eslint-disable-next-line jsx-a11y/media-has-caption -- 내레이션과 같은 큐 문안을 화면 자막으로 표시한다.
    <audio
      ref={audioRef}
      src={src}
      preload="auto"
      onError={() => errorRef.current(new Error("내레이션 오디오를 재생하지 못했습니다."))}
    />
  );
}
