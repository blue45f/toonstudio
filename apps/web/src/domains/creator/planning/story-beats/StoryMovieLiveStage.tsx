/**
 * 무비 타임라인 실시간 애니매틱 프리뷰 모니터 · 타임라인 스크럽 바 · 절차적 폴리 사운드트랙(.wav) 내보내기.
 */
import { Music, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeMovieWaveformBars,
  encodeWavBytesToDataUrl,
  MAX_MOVIE_AUDIO_SECONDS,
  synthesizeMovieTimelineWavBytes,
  triggerStoryWavDownload,
} from "./story-movie-audio-wav";
import {
  MOVIE_CAMERA_MOTION_LABELS,
  MOVIE_SFX_PRESET_LABELS,
  resolveMovieFrameAtTime,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface StoryMovieLiveStageProps {
  readonly projectTitle: string;
  readonly timeline: StoryMovieTimelineState;
  readonly disabled?: boolean;
  readonly onStatus?: (messageKo: string) => void;
}

const WAVE_BAR_COUNT = 48;

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMovieLiveStage({
  projectTitle,
  timeline,
  disabled = false,
  onStatus,
}: StoryMovieLiveStageProps) {
  const [playheadSec, setPlayheadSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const totalSec = useMemo(() => totalMovieTimelineDurationSec(timeline), [timeline]);
  const audioTooLong = totalSec > MAX_MOVIE_AUDIO_SECONDS;
  const audioUnavailable = "소리를 재생하지 못해 영상만 미리 보여드려요.";
  const clampedPlayhead = Math.min(playheadSec, totalSec);

  const frame = useMemo(
    () => resolveMovieFrameAtTime(timeline, clampedPlayhead),
    [timeline, clampedPlayhead],
  );
  const waveformBars = useMemo(() => {
    if (audioTooLong) return Array.from({ length: WAVE_BAR_COUNT }, () => 0.1);
    return Array.from(computeMovieWaveformBars(synthesizeMovieTimelineWavBytes(timeline, 8_000), WAVE_BAR_COUNT));
  }, [audioTooLong, timeline]);
  const progressRatio = totalSec > 0 ? clampedPlayhead / totalSec : 0;

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, (now - lastTs) / 1000);
      lastTs = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= totalSec) {
          setPlaying(false);
          audioRef.current?.pause();
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalSec]);

  useEffect(() => () => {
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);

  const handleTogglePlay = () => {
    if (disabled || totalSec <= 0) return;
    if (playing) {
      setPlaying(false);
      audioRef.current?.pause();
      return;
    }
    const startFrom = clampedPlayhead >= totalSec - 0.05 ? 0 : clampedPlayhead;
    setPlayheadSec(startFrom);
    setPlaying(true);
    if (audioTooLong) return;
    try {
      const wavBytes = synthesizeMovieTimelineWavBytes(timeline, 11_025);
      const url = encodeWavBytesToDataUrl(wavBytes);
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = url;
      audioRef.current.currentTime = startFrom;
      void audioRef.current.play().catch(() => onStatus?.(audioUnavailable));
    } catch {
      onStatus?.(audioUnavailable);
    }
  };

  const handleExportWav = () => {
    if (disabled || audioTooLong || totalSec <= 0) return;
    try {
      const wavBytes = synthesizeMovieTimelineWavBytes(timeline);
      const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
      if (triggerStoryWavDownload(`${safeName}-soundtrack.wav`, wavBytes)) {
        onStatus?.(`총 ${Math.max(0.5, totalSec)}초 분량 사운드트랙(.wav) 다운로드를 시작했어요.`);
        return;
      }
    } catch {
      // Export failure must not be reported as a successful download.
    }
    onStatus?.("사운드트랙(.wav)을 내려받지 못했어요.");
  };

  const aspectClass =
    timeline.aspectRatio === "9:16"
      ? "aspect-[9/16] max-w-[13rem]"
      : timeline.aspectRatio === "1:1"
        ? "aspect-square max-w-[16rem]"
        : "aspect-video max-w-[24rem]";

  return (
    <div
      data-testid="story-movie-live-stage"
      className="grid gap-3 rounded-xl border border-line bg-card p-3 md:grid-cols-[auto_minmax(0,1fr)]"
    >
      <div
        className={`relative mx-auto w-full overflow-hidden rounded-xl border border-line bg-panel ${aspectClass}`}
      >
        {frame.outgoingClip?.imageDataUrl && frame.dissolveOutgoingOpacity > 0 ? (
          <img
            src={frame.outgoingClip.imageDataUrl}
            alt=""
            aria-hidden="true"
            style={{ opacity: frame.dissolveOutgoingOpacity }}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          />
        ) : null}

        {frame.activeClip?.imageDataUrl ? (
          <img
            src={frame.activeClip.imageDataUrl}
            alt={`${frame.activeClip.labelKo} 프리뷰`}
            style={{
              opacity: frame.opacity,
              transform: `translate(${frame.translateXPct}%, ${frame.translateYPct}%) scale(${frame.scale})`,
            }}
            className="relative h-full w-full object-cover"
          />
        ) : (
          <div
            style={{ opacity: frame.opacity }}
            className="flex h-full min-h-32 flex-col items-center justify-center p-4 text-center text-fg-2"
          >
            <strong className="text-fg">{frame.activeClip?.labelKo ?? "클립 없음"}</strong>
            <span className="mt-1 text-fg-3">
              {frame.activeClip
                ? `${MOVIE_CAMERA_MOTION_LABELS[frame.activeClip.cameraMotion]} · ${MOVIE_SFX_PRESET_LABELS[frame.activeClip.sfxPresetId]}`
                : ""}
            </span>
          </div>
        )}

        {(frame.activeGlobalSubtitles.length > 0 || frame.cutSubtitleKo) ? (
          <div
            data-testid="story-movie-stage-subtitles"
            className="pointer-events-none absolute inset-x-2 bottom-2 space-y-1 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-center text-xs"
          >
            {frame.activeGlobalSubtitles.map((gsub, idx) => (
              <p key={idx} className="font-semibold text-accent">
                {gsub}
              </p>
            ))}
            {frame.cutSubtitleKo ? (
              <p className="font-medium text-fg">{frame.cutSubtitleKo}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col justify-between gap-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-fg">
              실시간 애니매틱 모니터 · {frame.activeClip?.labelKo ?? "대기 중"}
            </span>
            <span data-testid="story-movie-timecode" className="font-semibold text-accent tabular-nums">
              {frame.playheadSec.toFixed(1)}s / {totalSec.toFixed(1)}s
            </span>
          </div>
          {frame.activeClip ? (
            <p className="text-fg-2 tabular-nums">
              카메라: {MOVIE_CAMERA_MOTION_LABELS[frame.activeClip.cameraMotion]} (배율 {frame.scale.toFixed(2)}x) · 사운드:{" "}
              {MOVIE_SFX_PRESET_LABELS[frame.activeClip.sfxPresetId]}
              {" · 패닝 "}
              {(frame.activeClip.stereoPan ?? 0) >= 0
                ? `+${(frame.activeClip.stereoPan ?? 0).toFixed(2)}`
                : (frame.activeClip.stereoPan ?? 0).toFixed(2)}
            </p>
          ) : null}
        </div>

        <div className="space-y-1">
          <span className="text-fg-2">스테레오 오디오 파형</span>
          <svg
            role="img"
            aria-label="스테레오 사운드트랙 오디오 파형 트랙"
            data-testid="story-movie-waveform-scrubber"
            viewBox={`0 0 ${WAVE_BAR_COUNT * 6} 36`}
            className="block h-10 w-full rounded-lg border border-line bg-panel px-1"
          >
            {waveformBars.map((amp, idx) => {
              const barProgress = (idx + 0.5) / WAVE_BAR_COUNT;
              const passed = barProgress <= progressRatio;
              const h = Math.max(3, Math.round(amp * 30));
              const y = Math.round((36 - h) * 0.5);
              return (
                <rect
                  key={idx}
                  data-testid={`movie-waveform-bar-${idx}`}
                  x={idx * 6 + 1}
                  y={y}
                  width={4}
                  height={h}
                  rx={1.5}
                  fill={passed ? "var(--color-accent)" : "var(--color-fg-3)"}
                  opacity={passed ? 0.95 : 0.45}
                  onClick={() => {
                    if (disabled) return;
                    setPlaying(false);
                    audioRef.current?.pause();
                    setPlayheadSec(((idx + 0.5) / WAVE_BAR_COUNT) * totalSec);
                  }}
                  className="cursor-pointer"
                />
              );
            })}
          </svg>
        </div>

        <label className="block space-y-1 text-fg-2">
          <span>타임라인 재생 위치 탐색</span>
          <input
            type="range"
            min={0}
            max={Math.max(0.5, totalSec)}
            step={0.1}
            disabled={disabled}
            data-testid="story-movie-scrub-slider"
            aria-label="무비 타임라인 재생 위치"
            value={clampedPlayhead}
            onChange={(e) => {
              setPlaying(false);
              audioRef.current?.pause();
              setPlayheadSec(Number(e.target.value));
            }}
            className="min-h-11 w-full accent-accent"
          />
        </label>

        {audioTooLong ? (
          <p className="text-fg-2">
            사운드트랙은 {MAX_MOVIE_AUDIO_SECONDS}초 이하에서 지원해요. 이 타임라인은 영상만 미리 볼 수 있어요.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="story-movie-play-toggle-btn"
            disabled={disabled || totalSec <= 0}
            onClick={handleTogglePlay}
            className={`${BTN} border-accent bg-accent text-on-accent`}
          >
            {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
            <span>{playing ? "일시정지" : "미리보기 재생"}</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setPlaying(false);
              audioRef.current?.pause();
              setPlayheadSec(0);
            }}
            className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>처음으로</span>
          </button>
          <button
            type="button"
            data-testid="story-movie-export-wav-btn"
            disabled={disabled || audioTooLong || totalSec <= 0}
            onClick={handleExportWav}
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            <Music className="size-3.5 text-accent" aria-hidden="true" />
            <span>사운드트랙(.wav) 내려받기</span>
          </button>
        </div>
      </div>
    </div>
  );
}
