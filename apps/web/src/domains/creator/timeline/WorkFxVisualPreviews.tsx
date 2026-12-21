import { Pause, Play, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import {
  createBgmPlayer,
  createSfxStingerPlayer,
  findBgmMood,
  type BgmPlayer,
  type SfxStingerPlayer,
} from "../workspace/bgm";
import {
  findSfxStingerPreset,
  SEQ_MAX_DELAY_MS,
  type WorkCutSeqMark,
} from "./motion-fx";

export function WorkFxBgmAuditionBar({
  bgmMood,
  bgmUrl,
  volume,
}: {
  readonly bgmMood: string;
  readonly bgmUrl: string;
  readonly volume: number;
}) {
  const [playing, setPlaying] = useState(false);
  const playerRef = useRef<BgmPlayer | null>(null);
  const mood = findBgmMood(bgmMood) ?? null;
  const hasAudio = Boolean(bgmUrl || mood);

  useEffect(() => {
    playerRef.current?.dispose();
    playerRef.current = null;
    setPlaying(false);
  }, [bgmMood, bgmUrl]);

  useEffect(() => {
    playerRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => () => {
    playerRef.current?.dispose();
    playerRef.current = null;
  }, []);

  if (!hasAudio) return null;

  const togglePlay = () => {
    if (playing) {
      playerRef.current?.pause();
      setPlaying(false);
      return;
    }
    if (!playerRef.current) {
      playerRef.current = createBgmPlayer({
        mood,
        url: bgmUrl || undefined,
        volume,
      });
    }
    playerRef.current.play();
    setPlaying(true);
  };

  return (
    <div
      data-testid="work-fx-bgm-audition-bar"
      className="flex items-center justify-between gap-2.5 rounded-xl bg-raised/65 px-3 py-2"
    >
      <button
        type="button"
        onClick={togglePlay}
        aria-pressed={playing}
        aria-label={playing ? "배경음악 미리 듣기 정지" : "배경음악 미리 듣기"}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
        <span>{playing ? "정지" : "미리 듣기"}</span>
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
        <span className="truncate font-mono text-xs text-fg-3 tabular-nums">
          {bgmUrl ? "URL" : `${mood?.label ?? ""} · ${mood?.tempo ?? 72} BPM`}
        </span>
        <AudioSpectrumMeter active={playing} bpm={mood?.tempo ?? 76} bars={10} size="compact" />
      </div>
    </div>
  );
}

export function WorkFxStingerAuditionButton({
  presetId,
  volume,
  cutNumber,
}: {
  readonly presetId: string;
  readonly volume: number;
  readonly cutNumber: number;
}) {
  const stingerRef = useRef<SfxStingerPlayer | null>(null);
  const [pulsing, setPulsing] = useState(false);
  const preset = findSfxStingerPreset(presetId);

  useEffect(() => () => {
    stingerRef.current?.dispose();
    stingerRef.current = null;
  }, []);

  if (!preset) return null;

  const playOnce = () => {
    if (!stingerRef.current) {
      stingerRef.current = createSfxStingerPlayer({ volume });
    } else {
      stingerRef.current.setVolume(volume);
    }
    stingerRef.current.play(preset);
    setPulsing(true);
    window.setTimeout(() => setPulsing(false), Math.round(preset.duration * 1000) + 120);
  };

  return (
    <button
      type="button"
      onClick={playOnce}
      aria-label={`${cutNumber}컷 효과음 ${preset.label} 미리 듣기`}
      title={`${preset.label} (${preset.duration}s)`}
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
        pulsing
          ? "border-accent bg-accent-soft text-accent"
          : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-accent"
      }`}
    >
      <Volume2 size={13} aria-hidden="true" />
      <AudioSpectrumMeter active={pulsing} bpm={132} bars={4} mode="sfx" size="compact" />
    </button>
  );
}

export function WorkFxMotionVisualGlyph({
  reveal,
  ambient,
}: {
  readonly reveal: string;
  readonly ambient: string;
}) {
  const hasReveal = reveal !== "none";
  const hasAmbient = ambient !== "none";
  return (
    <div
      aria-hidden="true"
      className="flex items-center gap-3 rounded-xl bg-raised/55 px-3 py-2 text-xs text-fg-2"
    >
      <svg viewBox="0 0 56 28" fill="none" className="h-7 w-14 shrink-0 text-fg">
        <rect
          x="14"
          y="4"
          width="28"
          height="20"
          rx="3"
          fill={hasReveal ? "var(--color-accent)" : "currentColor"}
          fillOpacity={hasReveal ? "0.16" : "0.06"}
          stroke={hasReveal ? "var(--color-accent)" : "currentColor"}
          strokeOpacity={hasReveal ? "0.9" : "0.3"}
          strokeWidth="1.2"
        />
        {reveal === "fade-up" || reveal === "fade" ? (
          <path d="M28 21v-9m0 0-3 3m3-3 3 3" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        ) : reveal === "drop" ? (
          <path d="M28 7v9m0 0-3-3m3 3 3-3" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        ) : reveal === "slide-in" ? (
          <path d="M19 14h13m0 0-3-3m3 3-3 3" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        ) : reveal === "slide-right" ? (
          <path d="M37 14H24m0 0 3-3m-3 3 3 3" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        ) : reveal === "zoom-in" || reveal === "zoom-out" ? (
          <circle cx="28" cy="14" r="5" stroke="var(--color-accent)" strokeWidth="1.3" strokeDasharray="2 2" />
        ) : null}
        {hasAmbient ? (
          <>
            <circle cx="7" cy="8" r="1.6" fill="var(--color-accent)" />
            <circle cx="49" cy="11" r="1.3" fill="var(--color-accent)" fillOpacity="0.75" />
            <circle cx="9" cy="21" r="1.2" fill="var(--color-accent)" fillOpacity="0.65" />
            <circle cx="47" cy="22" r="1.5" fill="var(--color-accent)" />
          </>
        ) : null}
      </svg>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-card px-2 py-0.5 font-medium text-fg">
          등장: {reveal === "none" ? "즉시" : reveal}
        </span>
        <span className="rounded-md bg-card px-2 py-0.5 font-medium text-fg">
          분위기: {ambient === "none" ? "없음" : ambient}
        </span>
      </div>
    </div>
  );
}

export function WorkFxMarkDelayTrack({
  marks,
}: {
  readonly marks: readonly WorkCutSeqMark[];
}) {
  if (marks.length === 0) return null;
  return (
    <div
      data-testid="work-fx-mark-delay-track"
      aria-hidden="true"
      className="mt-2 rounded-lg bg-raised/60 px-2.5 py-2"
    >
      <div className="relative h-5 w-full">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
        {marks.map((mark, idx) => {
          const pct = Math.min(96, Math.max(4, (mark.delayMs / SEQ_MAX_DELAY_MS) * 100));
          return (
            <span
              key={idx}
              style={{ left: `${pct}%` }}
              className="numeral absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold leading-none text-on-accent"
            >
              {idx + 1}
            </span>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-fg-3 tabular-nums">
        <span>0.0s</span>
        <span>{(SEQ_MAX_DELAY_MS / 1000).toFixed(1)}s</span>
      </div>
    </div>
  );
}
