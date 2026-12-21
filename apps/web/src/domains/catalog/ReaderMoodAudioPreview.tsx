import { Pause, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import type { ReaderMoodId } from "./title-reader-rhythm";

const bi = (ko: string, en: string) =>
  translateBilingualValueForActiveLocale("TitleReaderFocusRhythmBar", ko, en);

export function ReaderMoodWaveformSvg({ moodId }: { readonly moodId: ReaderMoodId }) {
  const path =
    moodId === "heart"
      ? "M 2 11 Q 8 11 11 4 L 15 17 L 19 8 Q 23 11 34 11"
      : moodId === "tension"
        ? "M 2 15 L 8 4 L 14 16 L 20 3 L 26 15 L 34 5"
        : moodId === "afterglow"
          ? "M 2 14 C 10 4, 18 18, 26 9 S 31 12, 34 11"
          : "M 2 16 H 15 L 18 4 H 34";

  return (
    <svg
      data-testid={`reader-mood-wave-${moodId}`}
      viewBox="0 0 36 20"
      fill="none"
      aria-hidden="true"
      className="h-4 w-8 shrink-0 text-current opacity-85"
    >
      <path d={path} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function playMoodChord(moodId: ReaderMoodId, onEnded: () => void): (() => void) | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const freqs =
      moodId === "heart"
        ? [329.63, 415.3, 493.88]
        : moodId === "tension"
          ? [220, 233.08, 329.63]
          : moodId === "afterglow"
            ? [261.63, 329.63, 392]
            : [293.66, 440, 587.33];

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.04);
    master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.72);
    master.connect(ctx.destination);

    const oscs = freqs.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = moodId === "tension" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.05);
      osc.connect(master);
      osc.start(ctx.currentTime + idx * 0.05);
      osc.stop(ctx.currentTime + 0.74);
      return osc;
    });

    const timer = window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
      onEnded();
    }, 780);

    return () => {
      window.clearTimeout(timer);
      for (const osc of oscs) {
        try {
          osc.stop();
        } catch {
          // ignore stopped oscillator
        }
      }
      void ctx.close().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

export function ReaderMoodChimeButton({
  moodId,
  moodLabel,
}: {
  readonly moodId: ReaderMoodId;
  readonly moodLabel: string;
}) {
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    stopRef.current?.();
    stopRef.current = null;
  }, []);

  const toggle = () => {
    if (playing) {
      stopRef.current?.();
      stopRef.current = null;
      setPlaying(false);
      return;
    }
    setPlaying(true);
    const cleanup = playMoodChord(moodId, () => {
      stopRef.current = null;
      setPlaying(false);
    });
    if (!cleanup) {
      window.setTimeout(() => setPlaying(false), 500);
      return;
    }
    stopRef.current = cleanup;
  };

  const bpm = moodId === "tension" ? 136 : moodId === "twist" ? 124 : moodId === "heart" ? 96 : 74;

  return (
    <button
      type="button"
      data-testid="reader-mood-chime-btn"
      aria-pressed={playing}
      aria-label={`${moodLabel} ${bi("리듬 화음 미리 듣기", "rhythm chord preview")}`}
      onClick={toggle}
      className="reader-chip inline-flex min-h-12 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold [word-break:keep-all]"
    >
      {playing ? <Pause size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
      <span>{playing ? bi("정지", "Stop") : bi("리듬 미리듣기", "Preview rhythm")}</span>
      {playing ? <AudioSpectrumMeter active bpm={bpm} bars={4} mode="ost" size="compact" /> : null}
    </button>
  );
}
