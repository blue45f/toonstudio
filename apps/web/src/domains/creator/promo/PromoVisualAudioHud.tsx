import { Pause, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import type { PromoProject } from "./promo-model";
import { createPromoSoundtrack, type PromoSoundtrack } from "./promo-soundtrack";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export function PromoHookVisualDiagram({
  ratio,
  seconds,
  panelCount,
  maxPanels,
  hookArchetype,
  isKo,
}: {
  readonly ratio: PromoProject["ratio"];
  readonly seconds: number;
  readonly panelCount: number;
  readonly maxPanels: number;
  readonly hookArchetype: PromoHookArchetypeId;
  readonly isKo: boolean;
}) {
  const curvePath =
    hookArchetype === "cliffhanger-0to3s"
      ? "M 4 28 L 16 7 L 34 15 Q 60 20 92 12"
      : hookArchetype === "action-beat-drop"
        ? "M 4 26 L 18 9 L 28 24 L 42 8 L 56 23 L 72 9 L 92 14"
        : hookArchetype === "character-voice-tease"
          ? "M 4 24 Q 16 24 24 12 T 54 14 T 92 11"
          : "M 4 27 C 24 26, 38 10, 92 10";

  const frameBox =
    ratio === "9:16"
      ? { x: 10, y: 4, w: 18, h: 28 }
      : ratio === "1:1"
        ? { x: 7, y: 7, w: 22, h: 22 }
        : { x: 3, y: 9, w: 30, h: 18 };

  return (
    <div
      data-testid="promo-hook-visual-diagram"
      aria-hidden="true"
      className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/75 px-3 py-2"
    >
      <div className="flex items-center gap-3">
        <svg viewBox="0 0 36 36" fill="none" className="size-9 shrink-0 text-fg">
          <rect
            x={frameBox.x}
            y={frameBox.y}
            width={frameBox.w}
            height={frameBox.h}
            rx="2.5"
            fill="var(--color-accent)"
            fillOpacity="0.14"
            stroke="var(--color-accent)"
            strokeWidth="1.5"
          />
          <rect
            x={frameBox.x + 3}
            y={frameBox.y + 3}
            width={Math.max(4, frameBox.w - 6)}
            height={Math.max(4, frameBox.h - 6)}
            rx="1"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeDasharray="2 2"
          />
        </svg>
        <svg viewBox="0 0 96 34" fill="none" className="h-8 w-24 shrink-0 text-fg">
          <rect x="4" y="4" width="24" height="26" rx="3" fill="var(--color-accent)" fillOpacity="0.1" />
          <path d={curvePath} stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <text x="8" y="31" fontSize="7.5" fill="currentColor" fillOpacity="0.65">0–3s</text>
        </svg>
      </div>

      <div className="flex min-w-[11rem] flex-1 items-center gap-1.5">
        <div className="flex flex-1 items-center gap-1">
          {Array.from({ length: Math.min(12, maxPanels) }, (_, idx) => (
            <span
              key={idx}
              className={`h-2.5 flex-1 rounded-sm ${
                idx < panelCount ? "bg-accent" : "bg-line/70"
              }`}
            />
          ))}
          <span
            title={isKo ? "엔딩 2초 CTA" : "2s CTA"}
            className="h-2.5 w-4 shrink-0 rounded-sm border border-accent/60 bg-accent-soft"
          />
        </div>
        <span className="font-mono text-[11px] text-fg-3 tabular-nums">
          {seconds}s
        </span>
      </div>
    </div>
  );
}

export function PromoSoundtrackQuickAudition({
  disabled,
  isKo,
}: {
  readonly disabled: boolean;
  readonly isKo: boolean;
}) {
  const [playingStyle, setPlayingStyle] = useState<PromoSoundtrack | null>(null);
  const audioRef = useRef<{ el: HTMLAudioElement; url: string } | null>(null);

  const stopCurrent = () => {
    if (audioRef.current) {
      audioRef.current.el.pause();
      URL.revokeObjectURL(audioRef.current.url);
      audioRef.current = null;
    }
    setPlayingStyle(null);
  };

  useEffect(() => () => {
    if (audioRef.current) {
      audioRef.current.el.pause();
      URL.revokeObjectURL(audioRef.current.url);
      audioRef.current = null;
    }
  }, []);

  const toggleAudition = (style: PromoSoundtrack) => {
    if (playingStyle === style) {
      stopCurrent();
      return;
    }
    stopCurrent();
    try {
      const wav = createPromoSoundtrack(4, style);
      const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
      const el = new Audio(url);
      el.volume = 0.45;
      el.onended = () => stopCurrent();
      el.onerror = () => stopCurrent();
      audioRef.current = { el, url };
      setPlayingStyle(style);
      const playPromise = el.play();
      if (playPromise) {
        void playPromise.catch(() => {
          // jsdom / autoplay fallback keeps visual meter active briefly
          window.setTimeout(() => setPlayingStyle((cur) => (cur === style ? null : cur)), 700);
        });
      }
    } catch {
      setPlayingStyle(null);
    }
  };

  const styles: readonly { readonly id: PromoSoundtrack; readonly ko: string; readonly en: string; readonly bpm: number }[] = [
    { id: "ambient", ko: "앰비언트 미리듣기", en: "Preview Ambient", bpm: 72 },
    { id: "pulse", ko: "펄스 미리듣기", en: "Preview Pulse", bpm: 128 },
    { id: "suspense", ko: "서스펜스 미리듣기", en: "Preview Suspense", bpm: 96 },
  ];

  return (
    <div
      data-testid="promo-soundtrack-quick-audition"
      role="group"
      aria-label={isKo ? "합성 BGM 미리듣기" : "Preview synthesized BGM"}
      className="my-2 flex flex-wrap items-center gap-2 rounded-xl bg-panel/70 p-2"
    >
      {styles.map((item) => {
        const active = playingStyle === item.id;
        return (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => toggleAudition(item.id)}
            className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
            }`}
          >
            {active ? <Pause size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            <span>{isKo ? item.ko : item.en}</span>
            {active ? <AudioSpectrumMeter active bpm={item.bpm} bars={5} mode="ost" size="compact" /> : null}
          </button>
        );
      })}
    </div>
  );
}
