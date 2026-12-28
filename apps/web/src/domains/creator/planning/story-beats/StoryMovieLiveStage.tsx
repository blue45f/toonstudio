/**
 * 무비 타임라인 실시간 애니매틱 프리뷰 모니터 · 48바 스테레오 파형 스크럽 ·
 * ITU-R BS.1770 `-16 LUFS` 대사 자동 덕킹 마스터링 WAV ·
 * Woodworth 3D 바이노럴 공간음향(ITD/ILD) WAV · 순수 GIF89a 루프 애니매틱 릴 내보내기.
 */
import { Captions, ChevronDown, Film, Headphones, Music, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  encodeMovieTimelineAnimatedGifBytes,
  triggerStoryGifDownload,
} from "./story-animated-gif-reel-encoder";
import {
  masterMovieTimelineWavBroadcastLufs,
  measureWavLoudnessLufs,
} from "./story-audio-loudness-mastering";
import { synthesizeBinauralSpatialMovieWavBytes } from "./story-binaural-foley-spatializer";
import { resolveMovieVisemeAtTime } from "./story-korean-formant-lipsync";
import { buildMovieTimelineWebVtt } from "./story-localization-vtt-exporter";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { buildMovieTimelineOpenTimelineIoJson } from "./story-nle-opentimelineio-exporter";
import { buildMovieSubStationAlphaAss } from "./story-substation-alpha-karaoke";
import { StoryMovieEarFatigueToolbar } from "./StoryMovieEarFatigueToolbar";
import {
  StoryMovieLipSyncExportButtons,
  StoryMovieVisemeMonitorBadge,
} from "./StoryMovieVisemeMonitorBadge";
import {
  MAX_MOVIE_AUDIO_SECONDS,
  computeMovieWaveformBars,
  encodeWavBytesToDataUrl,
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
  readonly document?: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onStatus?: (messageKo: string) => void;
}

const WAVE_BAR_COUNT = 48;

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMovieLiveStage({
  projectTitle,
  timeline,
  document: storyDoc,
  disabled = false,
  onStatus,
}: StoryMovieLiveStageProps) {
  const [playheadSec, setPlayheadSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [broadcastMastering, setBroadcastMastering] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const totalSec = useMemo(() => totalMovieTimelineDurationSec(timeline), [timeline]);
  const audioTooLong = totalSec > MAX_MOVIE_AUDIO_SECONDS;
  const audioUnavailable = "소리를 재생하지 못해 영상만 미리 보여드려요.";
  const clampedPlayhead = Math.min(playheadSec, totalSec);

  const frame = useMemo(
    () => resolveMovieFrameAtTime(timeline, clampedPlayhead),
    [timeline, clampedPlayhead],
  );
  const viseme = useMemo(
    () => resolveMovieVisemeAtTime(timeline, clampedPlayhead, storyDoc),
    [timeline, clampedPlayhead, storyDoc],
  );
  const previewAnalysis = useMemo(() => {
    if (audioTooLong || totalSec <= 0) {
      return { bars: Array.from({ length: WAVE_BAR_COUNT }, () => 0.1), lufs: -70 };
    }
    const previewWav = synthesizeMovieTimelineWavBytes(timeline, 8_000);
    return {
      bars: Array.from(computeMovieWaveformBars(previewWav, WAVE_BAR_COUNT)),
      lufs: measureWavLoudnessLufs(previewWav).integratedLufs,
    };
  }, [audioTooLong, timeline, totalSec]);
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
      const wavBytes = broadcastMastering
        ? masterMovieTimelineWavBroadcastLufs(timeline, { sampleRate: 11_025 }).wavBytes
        : synthesizeMovieTimelineWavBytes(timeline, 11_025);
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
      const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
      if (broadcastMastering) {
        const mastered = masterMovieTimelineWavBroadcastLufs(timeline);
        if (triggerStoryWavDownload(`${safeName}-mastered-16lufs.wav`, mastered.wavBytes)) {
          onStatus?.(
            `대사 ${mastered.duckedWindowCount}구간 자동 덕킹 · ${mastered.afterReport.integratedLufs} LUFS 방송 마스터링 사운드트랙(.wav) 다운로드를 시작했어요.`,
          );
          return;
        }
      } else {
        const wavBytes = synthesizeMovieTimelineWavBytes(timeline);
        if (triggerStoryWavDownload(`${safeName}-soundtrack.wav`, wavBytes)) {
          onStatus?.(`총 ${Math.max(0.5, totalSec)}초 분량 사운드트랙(.wav) 다운로드를 시작했어요.`);
          return;
        }
      }
    } catch {
      // Export failure must not be reported as a successful download.
    }
    onStatus?.("사운드트랙(.wav)을 내려받지 못했어요.");
  };

  const handleExportBinauralWav = () => {
    if (disabled || audioTooLong || totalSec <= 0) return;
    try {
      const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
      const spatial = synthesizeBinauralSpatialMovieWavBytes(timeline, storyDoc);
      if (triggerStoryWavDownload(`${safeName}-3d-binaural.wav`, spatial.wavBytes)) {
        onStatus?.(
          `3D 무대 방위각·거리 기반 Woodworth 바이노럴 공간음향 사운드트랙(.wav · 클립 ${spatial.clipCues.length}개)을 내려받았어요.`,
        );
        return;
      }
    } catch {
      // Fall through to honest failure notice.
    }
    onStatus?.("바이노럴 공간음향(.wav)을 내려받지 못했어요.");
  };

  const handleExportAnimatedGif = () => {
    if (disabled || !storyDoc || timeline.clips.length === 0) return;
    const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    const encoded = encodeMovieTimelineAnimatedGifBytes(storyDoc, timeline);
    if (triggerStoryGifDownload(`${safeName}-animatic.gif`, encoded.gifBytes)) {
      onStatus?.(
        `${encoded.frameCount}프레임(${encoded.width}×${encoded.height}px) 무한 루프 GIF89a 애니매틱(.gif)을 내려받았어요.`,
      );
      return;
    }
    onStatus?.("애니매틱 GIF(.gif)를 내려받지 못했어요.");
  };

  const handleExportWebVtt = () => {
    if (disabled || timeline.clips.length === 0) return;
    const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    const vtt = buildMovieTimelineWebVtt(projectTitle, timeline, storyDoc);
    if (triggerStoryTextDownload(`${safeName}-subtitles.vtt`, vtt, "text/vtt;charset=utf-8")) {
      onStatus?.("화자 태그와 카메라 방향 큐 위치가 포함된 표준 WebVTT(.vtt) 자막을 내려받았어요.");
    }
  };

  const handleExportAssKaraoke = () => {
    if (disabled || timeline.clips.length === 0) return;
    const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    const ass = buildMovieSubStationAlphaAss(projectTitle, timeline, storyDoc);
    if (triggerStoryTextDownload(`${safeName}-karaoke.ass`, ass, "text/x-ssa;charset=utf-8")) {
      onStatus?.("화자별 OKLCH 컬러 스타일과 한글 센티초 노래방 타이밍(\\k)이 적용된 ASS 자막(.ass)을 내려받았어요.");
    }
  };

  const handleExportOtio = () => {
    if (disabled || timeline.clips.length === 0) return;
    const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    const otio = buildMovieTimelineOpenTimelineIoJson(projectTitle, timeline, storyDoc);
    if (triggerStoryTextDownload(`${safeName}-24fps.otio`, otio, "application/json;charset=utf-8")) {
      onStatus?.("DaVinci Resolve · Unreal Sequencer 호환 OpenTimelineIO(.otio) 타임라인을 내려받았어요.");
    }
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
      <div className={`relative mx-auto w-full overflow-hidden rounded-xl border border-line bg-panel ${aspectClass}`}>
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
          <div style={{ opacity: frame.opacity }} className="flex h-full min-h-32 flex-col items-center justify-center p-4 text-center text-fg-2">
            <strong className="text-fg">{frame.activeClip?.labelKo ?? "클립 없음"}</strong>
            <span className="mt-1 text-fg-3">
              {frame.activeClip ? `${MOVIE_CAMERA_MOTION_LABELS[frame.activeClip.cameraMotion]} · ${MOVIE_SFX_PRESET_LABELS[frame.activeClip.sfxPresetId]}` : ""}
            </span>
          </div>
        )}

        {(frame.activeGlobalSubtitles.length > 0 || frame.cutSubtitleKo) ? (
          <div
            data-testid="story-movie-stage-subtitles"
            className="pointer-events-none absolute inset-x-2 bottom-2 space-y-1 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-center text-xs"
          >
            {frame.activeGlobalSubtitles.map((gsub, idx) => (
              <p key={idx} className="font-semibold text-accent">{gsub}</p>
            ))}
            {frame.cutSubtitleKo ? <p className="font-medium text-fg">{frame.cutSubtitleKo}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col justify-between gap-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-fg">
              애니매틱 모니터 · {frame.activeClip?.labelKo ?? "대기 중"}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <StoryMovieVisemeMonitorBadge viseme={viseme} />
              <span data-testid="story-movie-loudness-badge" className="rounded border border-line bg-panel px-2 py-0.5 text-fg-2">
                {broadcastMastering ? "마스터링 -16.0 LUFS" : `원본 ${previewAnalysis.lufs <= -69 ? "무음" : `${previewAnalysis.lufs} LUFS`}`}
              </span>
              <span data-testid="story-movie-timecode" className="font-semibold text-accent">
                {frame.playheadSec.toFixed(1)}s / {totalSec.toFixed(1)}s
              </span>
            </div>
          </div>
          {frame.activeClip ? (
            <p className="text-fg-2 tabular-nums">
              {MOVIE_CAMERA_MOTION_LABELS[frame.activeClip.cameraMotion]} ({frame.scale.toFixed(2)}x) ·{" "}
              {MOVIE_SFX_PRESET_LABELS[frame.activeClip.sfxPresetId]} · 패닝{" "}
              {(frame.activeClip.stereoPan ?? 0) >= 0 ? `+${(frame.activeClip.stereoPan ?? 0).toFixed(2)}` : (frame.activeClip.stereoPan ?? 0).toFixed(2)}
            </p>
          ) : null}
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-fg-2">스테레오 오디오 파형</span>
            <label className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
              <input
                type="checkbox"
                className="plotr-atelier-check"
                data-testid="story-movie-lufs-master-toggle"
                disabled={disabled || audioTooLong}
                checked={broadcastMastering}
                onChange={(e) => setBroadcastMastering(e.target.checked)}
              />
              <span>대사 자동 덕킹 · -16 LUFS 마스터링</span>
            </label>
          </div>
          <svg
            role="img"
            aria-label="스테레오 사운드트랙 오디오 파형 트랙"
            data-testid="story-movie-waveform-scrubber"
            viewBox={`0 0 ${WAVE_BAR_COUNT * 6} 36`}
            className="block h-10 w-full rounded-lg border border-line bg-panel px-1"
          >
            {previewAnalysis.bars.map((amp, idx) => {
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
          <span className="sr-only">타임라인 재생 위치 탐색</span>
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
          <p className="text-fg-2">사운드트랙은 {MAX_MOVIE_AUDIO_SECONDS}초 이하에서 지원해요. 이 타임라인은 영상만 미리 볼 수 있어요.</p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" data-testid="story-movie-play-toggle-btn" disabled={disabled || totalSec <= 0} onClick={handleTogglePlay} className={`${BTN} border-accent bg-accent text-on-accent`}>
              {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
              <span>{playing ? "일시정지" : "미리보기 재생"}</span>
            </button>
            <button type="button" disabled={disabled} onClick={() => { setPlaying(false); audioRef.current?.pause(); setPlayheadSec(0); }} className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>처음으로</span>
            </button>
            <button type="button" data-testid="story-movie-export-wav-btn" disabled={disabled || audioTooLong || totalSec <= 0} onClick={handleExportWav} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Music className="size-3.5 text-accent" aria-hidden="true" />
              <span>사운드트랙(.wav)</span>
            </button>
            {storyDoc ? (
              <button type="button" data-testid="story-movie-export-gif-btn" disabled={disabled || timeline.clips.length === 0} onClick={handleExportAnimatedGif} className={`${BTN} border-accent/50 bg-accent-soft text-accent`}>
                <Film className="size-3.5" aria-hidden="true" />
                <span>애니매틱 GIF(.gif)</span>
              </button>
            ) : null}
          </div>

          <details className="rounded-lg border border-line bg-panel">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
              <Headphones className="size-3.5 text-accent" aria-hidden="true" />
              <span>공간음향 · 자막 · 립싱크</span>
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </summary>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
              <button type="button" data-testid="story-movie-export-binaural-wav-btn" disabled={disabled || audioTooLong || totalSec <= 0} onClick={handleExportBinauralWav} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
                <Headphones className="size-3.5 text-accent" aria-hidden="true" />
                <span>3D 바이노럴(.wav)</span>
              </button>
              <button type="button" data-testid="story-movie-export-vtt-btn" disabled={disabled || timeline.clips.length === 0} onClick={handleExportWebVtt} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
                <Captions className="size-3.5 text-accent" aria-hidden="true" />
                <span>WebVTT(.vtt)</span>
              </button>
              <button type="button" data-testid="story-movie-export-ass-btn" disabled={disabled || timeline.clips.length === 0} onClick={handleExportAssKaraoke} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
                <Captions className="size-3.5 text-accent" aria-hidden="true" />
                <span>ASS 노래방(.ass)</span>
              </button>
              <button type="button" data-testid="story-movie-export-otio-btn" disabled={disabled || timeline.clips.length === 0} onClick={handleExportOtio} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
                <Film className="size-3.5 text-accent" aria-hidden="true" />
                <span>OTIO(.otio)</span>
              </button>
              <StoryMovieLipSyncExportButtons projectTitle={projectTitle} timeline={timeline} document={storyDoc} totalSec={totalSec} disabled={disabled} onStatus={onStatus} />
              <StoryMovieEarFatigueToolbar projectTitle={projectTitle} timeline={timeline} totalSec={totalSec} disabled={disabled} onStatus={onStatus} />
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
