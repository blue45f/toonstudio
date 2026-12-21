import { Headphones, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";

const bi = (ko: string, en: string): string =>
  translateBilingualValueForActiveLocale("TitleSynopsisAudioBar", ko, en);

export interface TitleSynopsisAudioBarProps {
  readonly titleName: string;
  readonly synopsis: string;
  readonly genres: readonly string[];
}

function genreChordFrequencies(primaryGenre: string): readonly number[] {
  const g = primaryGenre.toLowerCase();
  if (g.includes("미스터리") || g.includes("스릴러") || g.includes("공포") || g.includes("mystery") || g.includes("thriller")) {
    return [293.66, 349.23, 440.0, 554.37];
  }
  if (g.includes("로맨스") || g.includes("순정") || g.includes("romance")) {
    return [349.23, 440.0, 523.25, 659.25];
  }
  if (g.includes("액션") || g.includes("판타지") || g.includes("무협") || g.includes("action") || g.includes("fantasy")) {
    return [329.63, 493.88, 659.25];
  }
  return [392.0, 493.88, 587.33];
}

function playGenreMoodChord(primaryGenre: string): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = genreChordFrequencies(primaryGenre);
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.07 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 700);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

const WAVE_HEIGHTS = [10, 18, 24, 14, 26, 20, 12, 22, 28, 16, 21, 13, 19, 11] as const;

export function TitleSynopsisAudioBar({
  titleName,
  synopsis,
  genres,
}: TitleSynopsisAudioBarProps) {
  useBilingualI18nRevision();
  const lang = useI18n((s) => s.lang);
  const [playing, setPlaying] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const primaryGenre = genres[0] ?? "";

  const handleTogglePlay = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (playing) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setPlaying(false);
      return;
    }

    playGenreMoodChord(primaryGenre);
    setPulseKey((prev) => prev + 1);

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(`${titleName}. ${synopsis}`);
        utterance.lang = lang.startsWith("en") ? "en-US" : "ko-KR";
        utterance.rate = 1.02;
        utterance.onend = () => setPlaying(false);
        utterance.onerror = () => setPlaying(false);
        setPlaying(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setPlaying(false), 10000);
        return;
      } catch {
        // 폴백
      }
    }

    setPlaying(true);
    timerRef.current = window.setTimeout(() => setPlaying(false), 700);
  };

  return (
    <div
      data-testid="title-synopsis-audio-bar"
      className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <svg
          viewBox="0 0 88 32"
          aria-hidden="true"
          className="h-7 w-20 shrink-0 rounded-md border border-line bg-card px-1"
        >
          {WAVE_HEIGHTS.map((h, idx) => {
            const x = 4 + idx * 6;
            const y = 16 - h / 2;
            return (
              <rect
                key={idx}
                x={x}
                y={y}
                width="3.2"
                height={h}
                rx="1.6"
                fill={playing ? "var(--color-accent)" : "var(--color-fg-3)"}
                fillOpacity={playing ? 0.9 : 0.45}
              />
            );
          })}
        </svg>
        <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
          {bi("장르 화음 · 줄거리 음성 미리듣기", "Genre chord & synopsis narration")}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <AudioSpectrumMeter
          active={playing}
          pulseKey={pulseKey}
          bpm={102}
          bars={7}
          mode="ost"
          size="compact"
        />
        <button
          type="button"
          data-testid="title-synopsis-audio-btn"
          aria-pressed={playing}
          onClick={handleTogglePlay}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {playing ? <VolumeX size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
          {playing
            ? bi("듣기 정지", "Stop audio")
            : bi("줄거리·무드 듣기", "Listen to synopsis")}
        </button>
      </div>
    </div>
  );
}
