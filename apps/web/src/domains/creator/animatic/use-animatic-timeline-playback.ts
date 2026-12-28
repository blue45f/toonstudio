import { useEffect, useLayoutEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { StudioAnimaticPreviewSample } from "../timeline/animatic-timeline";

export interface AnimaticSeekRequest {
  readonly token: number;
  readonly timeMs: number;
}

interface UseAnimaticTimelinePlaybackOptions {
  readonly playbackDurationMs: number;
  readonly playbackFps: number;
  readonly playbackLoop: boolean;
  readonly playing: boolean;
  readonly effectiveReducedMotion: boolean;
  readonly playheadRef: MutableRefObject<number>;
  readonly setPlayheadMs: Dispatch<SetStateAction<number>>;
  readonly setPlaying: Dispatch<SetStateAction<boolean>>;
  readonly seekRequest?: AnimaticSeekRequest | null;
  readonly sample: StudioAnimaticPreviewSample | null;
  readonly selectedSegmentId?: string;
  readonly onSelectedSegmentChange?: (segmentId: string) => void;
  readonly onPlaybackChange?: (playing: boolean, playheadMs: number) => void;
  readonly onPreviewSample?: (sample: StudioAnimaticPreviewSample) => void;
}

/**
 * Synchronizes seek requests, reduced-motion playback pauses, and requestAnimationFrame
 * stepping for StudioAnimaticTimelinePanel.
 */
export function useAnimaticTimelinePlayback({
  playbackDurationMs,
  playbackFps,
  playbackLoop,
  playing,
  effectiveReducedMotion,
  playheadRef,
  setPlayheadMs,
  setPlaying,
  seekRequest,
  sample,
  selectedSegmentId,
  onSelectedSegmentChange,
  onPlaybackChange,
  onPreviewSample,
}: UseAnimaticTimelinePlaybackOptions): void {
  useEffect(() => {
    if (selectedSegmentId) onSelectedSegmentChange?.(selectedSegmentId);
  }, [onSelectedSegmentChange, selectedSegmentId]);

  useEffect(() => {
    onPlaybackChange?.(playing, playheadRef.current);
  }, [onPlaybackChange, playheadRef, playing]);

  const playbackDurationRef = useRef(playbackDurationMs);
  useLayoutEffect(() => {
    playbackDurationRef.current = playbackDurationMs;
  }, [playbackDurationMs]);

  const lastSeekTokenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!seekRequest || lastSeekTokenRef.current === seekRequest.token) return;
    lastSeekTokenRef.current = seekRequest.token;
    setPlaying(false);
    const targetMs = Number.isFinite(seekRequest.timeMs) ? seekRequest.timeMs : 0;
    setPlayheadMs(Math.max(0, Math.min(playbackDurationRef.current, targetMs)));
  }, [seekRequest, setPlayheadMs, setPlaying]);

  useEffect(() => {
    if (!effectiveReducedMotion) return;
    setPlaying(false);
  }, [effectiveReducedMotion, setPlaying]);

  useEffect(() => {
    if (!sample) return;
    onPreviewSample?.(sample);
  }, [onPreviewSample, sample]);

  useEffect(() => {
    if (
      !playing
      || playbackDurationMs <= 0
      || effectiveReducedMotion
      || typeof globalThis.requestAnimationFrame !== "function"
    ) {
      return;
    }
    const originWall =
      typeof performance === "undefined" ? 0 : performance.now();
    const originTimeline = playheadRef.current;
    let animationFrame = 0;
    const tick = (now: number) => {
      const elapsed = originTimeline + Math.max(0, now - originWall);
      if (elapsed >= playbackDurationMs) {
        if (playbackLoop) {
          setPlayheadMs(elapsed % playbackDurationMs);
        } else {
          setPlayheadMs(Math.max(0, playbackDurationMs - 1_000 / playbackFps));
          setPlaying(false);
          return;
        }
      } else {
        setPlayheadMs(elapsed);
      }
      animationFrame = globalThis.requestAnimationFrame(tick);
    };
    animationFrame = globalThis.requestAnimationFrame(tick);
    return () => globalThis.cancelAnimationFrame?.(animationFrame);
  }, [
    effectiveReducedMotion,
    playbackDurationMs,
    playbackFps,
    playbackLoop,
    playheadRef,
    playing,
    setPlayheadMs,
    setPlaying,
  ]);
}
