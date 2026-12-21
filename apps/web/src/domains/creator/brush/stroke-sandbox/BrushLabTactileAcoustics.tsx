import { Pause, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import type { FlagshipRecipeId, KernelModeId, StylusCurveId } from "./BrushLabVisualPreviews";

export function BrushKernelLiveOscilloscopeSvg({
  kernelMode,
  stylusCurve,
  isKo,
}: {
  readonly kernelMode: KernelModeId;
  readonly stylusCurve: StylusCurveId;
  readonly isKo: boolean;
}) {
  const curvePath =
    stylusCurve === "scurve-soft-ink"
      ? "M 14 48 C 44 48, 56 12, 92 10"
      : stylusCurve === "linear-precision"
        ? "M 14 48 L 92 10"
        : "M 14 48 Q 70 46 92 10";

  return (
    <div
      data-testid="brush-kernel-live-oscilloscope"
      aria-label={isKo ? "필압 응답 곡선 및 안료 확산 파형" : "Stylus pressure curve and pigment diffusion waveform"}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/75 px-3 py-2"
    >
      <svg viewBox="0 0 216 58" fill="none" aria-hidden="true" className="h-12 w-52 shrink-0 text-fg">
        <line x1="14" y1="48" x2="94" y2="48" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        <line x1="14" y1="10" x2="14" y2="48" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        <path d={curvePath} stroke="var(--color-accent)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="92" cy="10" r="3" fill="var(--color-accent)" />

        {kernelMode === "rebelle-wet-pigment" ? (
          <>
            <path
              d="M 118 32 Q 146 12 174 30 T 204 26"
              stroke="var(--color-accent)"
              strokeOpacity="0.32"
              strokeWidth="11"
              strokeLinecap="round"
            />
            <path
              d="M 118 32 Q 146 12 174 30 T 204 26"
              stroke="var(--color-accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </>
        ) : kernelMode === "gpen-velocity-taper" ? (
          <path
            d="M 116 36 C 142 14, 174 18, 206 28 C 174 23, 144 24, 116 36 Z"
            fill="var(--color-accent)"
          />
        ) : (
          <>
            <path
              d="M 118 34 Q 152 14 202 28"
              stroke="currentColor"
              strokeOpacity="0.38"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
            <path
              d="M 118 30 Q 152 18 202 24"
              stroke="var(--color-accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-fg-2">
        <span className="rounded-md bg-card px-2 py-0.5">
          {stylusCurve === "scurve-soft-ink"
            ? "S-Curve"
            : stylusCurve === "linear-precision"
              ? "1:1 Linear"
              : "Chisel Tilt"}
        </span>
        <span className="rounded-md bg-card px-2 py-0.5 text-accent">
          {kernelMode === "rebelle-wet-pigment"
            ? isKo ? "습식 확산" : "Wet Bleed"
            : kernelMode === "gpen-velocity-taper"
              ? isKo ? "칼끝 테이퍼" : "Razor Taper"
              : isKo ? "듀얼 곱셈" : "Dual Multiply"}
        </span>
      </div>
    </div>
  );
}

function playBrushTactilePreview(
  recipeId: FlagshipRecipeId,
  onEnded: () => void,
): (() => void) | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const duration = 0.55;
    const sampleRate = ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    const isWet = recipeId === "rebelle-capillary-wash";
    const isGraphite = recipeId === "procreate-6b-tilt-graphite" || recipeId === "csp-dual-chalk-ink-liner";

    let seed = 0x51f2a3;
    for (let i = 0; i < frameCount; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const t = i / frameCount;
      const env = Math.sin(Math.PI * t) * (isWet ? 0.22 : isGraphite ? 0.34 : 0.28);
      const grain = isGraphite ? Math.sin(i * 0.19) * 0.6 + 0.4 : 1;
      data[i] = white * env * grain;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = isWet ? "lowpass" : "bandpass";
    filter.frequency.setValueAtTime(isWet ? 520 : isGraphite ? 1480 : 2450, ctx.currentTime);
    filter.Q.setValueAtTime(isWet ? 0.9 : 2.1, ctx.currentTime);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.24, ctx.currentTime);

    noise.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);
    noise.start();

    const timer = window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
      onEnded();
    }, Math.round(duration * 1000) + 40);

    return () => {
      window.clearTimeout(timer);
      try {
        noise.stop();
      } catch {
        // ignore already-stopped buffer source
      }
      void ctx.close().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

export function BrushNibAcousticAuditionBar({
  recipeId,
  isKo,
}: {
  readonly recipeId: FlagshipRecipeId;
  readonly isKo: boolean;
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
    const cleanup = playBrushTactilePreview(recipeId, () => {
      stopRef.current = null;
      setPlaying(false);
    });
    if (!cleanup) {
      window.setTimeout(() => setPlaying(false), 450);
      return;
    }
    stopRef.current = cleanup;
  };

  return (
    <div
      data-testid="brush-nib-acoustic-audition-bar"
      className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-raised/60 px-3 py-2"
    >
      <button
        type="button"
        data-testid="brush-lab-acoustic-preview-btn"
        onClick={toggle}
        aria-pressed={playing}
        aria-label={
          isKo
            ? playing
              ? "펜촉 종이 마찰음 미리 듣기 정지"
              : "펜촉 종이 마찰음 미리 듣기"
            : playing
              ? "Stop brush nib paper sound preview"
              : "Preview brush nib paper sound"
        }
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent/60 hover:text-accent ${STUDIO_FOCUS_RING}`}
      >
        {playing ? <Pause size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
        <span>{isKo ? (playing ? "마찰음 정지" : "펜촉·종이 질감 사운드") : (playing ? "Stop sound" : "Nib & paper sound")}</span>
      </button>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-fg-3">
          {recipeId === "rebelle-capillary-wash"
            ? isKo ? "수채 번짐음" : "Wet wash"
            : recipeId === "procreate-6b-tilt-graphite" || recipeId === "csp-dual-chalk-ink-liner"
              ? isKo ? "흑연 종이결" : "Graphite tooth"
              : isKo ? "켄트지 칼선 마찰" : "Bristol nib scratch"}
        </span>
        <AudioSpectrumMeter active={playing} bpm={126} bars={8} mode="sfx" size="compact" />
      </div>
    </div>
  );
}
