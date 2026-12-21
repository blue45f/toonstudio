import type { CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";
import "./audio-spectrum-meter.css";

export type AudioSpectrumMode = "ost" | "sfx" | "speech";
export type AudioSpectrumSize = "compact" | "default" | "stage";

export interface AudioSpectrumMeterProps {
  readonly active?: boolean;
  readonly bpm?: number;
  readonly bars?: number;
  readonly mode?: AudioSpectrumMode;
  readonly size?: AudioSpectrumSize;
  readonly pulseKey?: number;
  readonly label?: string;
  readonly className?: string;
}

const BAR_PIGMENTS: Readonly<Record<AudioSpectrumMode, readonly string[]>> = {
  ost: [
    "var(--spectrum-pigment-draw, var(--color-accent))",
    "var(--spectrum-pigment-character, var(--color-accent))",
    "var(--color-accent)",
    "var(--spectrum-pigment-collab, var(--color-cool))",
    "var(--spectrum-pigment-3d, var(--color-cool))",
  ],
  sfx: [
    "var(--spectrum-pigment-character, var(--color-accent))",
    "var(--color-accent)",
    "var(--spectrum-pigment-draw, var(--color-accent))",
    "var(--spectrum-pigment-market, var(--color-good))",
  ],
  speech: [
    "var(--color-accent)",
    "var(--spectrum-pigment-character, var(--color-accent))",
    "var(--spectrum-pigment-collab, var(--color-cool))",
  ],
};

const ENVELOPE_PEAKS = [0.46, 0.78, 0.96, 0.64, 0.88, 0.52, 0.98, 0.72, 0.84, 0.58, 0.92, 0.68, 0.8, 0.48, 0.74, 0.4] as const;

export function AudioSpectrumMeter({
  active = false,
  bpm = 120,
  bars = 12,
  mode = "ost",
  size = "default",
  pulseKey = 0,
  label,
  className,
}: AudioSpectrumMeterProps) {
  const safeBars = Math.max(3, Math.min(24, Math.round(bars)));
  const safeBpm = Math.max(54, Math.min(196, Number.isFinite(bpm) ? bpm : 120));
  const beatSec = Number((60 / safeBpm).toFixed(3));
  const palette = BAR_PIGMENTS[mode];
  const isBurst = !active && pulseKey > 0;

  const rootStyle = {
    "--ts-audio-beat-sec": `${beatSec}s`,
  } as CSSProperties;

  return (
    <span
      key={isBurst ? `burst-${pulseKey}` : "steady"}
      data-testid="audio-spectrum-meter"
      data-mode={mode}
      data-size={size}
      data-active={active ? "true" : "false"}
      data-burst={isBurst ? "true" : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={rootStyle}
      className={cn("ts-audio-meter shrink-0", className)}
    >
      {Array.from({ length: safeBars }, (_, index) => {
        const peak = ENVELOPE_PEAKS[index % ENVELOPE_PEAKS.length] ?? 0.76;
        const mid = Number(Math.max(0.32, peak * 0.62).toFixed(2));
        const low = Number(Math.max(0.18, peak * 0.3).toFixed(2));
        const rest = Number(Math.max(0.2, peak * 0.34).toFixed(2));
        const staticLevel = active || isBurst ? Number(Math.max(0.4, peak * 0.82).toFixed(2)) : rest;
        const color = active || isBurst
          ? palette[index % palette.length]
          : "var(--color-fg-3)";
        const barStyle = {
          "--ts-bar-color": color,
          "--ts-bar-peak": peak,
          "--ts-bar-mid": mid,
          "--ts-bar-low": low,
          "--ts-bar-rest": rest,
          "--ts-bar-static": staticLevel,
          "--ts-bar-delay": `${(index * 47) % 280}ms`,
        } as CSSProperties;
        return <span key={index} className="ts-audio-meter__bar" style={barStyle} />;
      })}
    </span>
  );
}
