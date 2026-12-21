import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import type { SpatialFocus, SpatialSurface } from "./spatial-reader-surface";

export function SpatialCurvaturePreviewSvg({
  curvature,
  gaze,
}: {
  readonly curvature: SpatialSurface;
  readonly gaze: SpatialFocus;
}) {
  return (
    <svg
      data-testid="spatial-curvature-preview-svg"
      viewBox="0 0 84 36"
      fill="none"
      aria-hidden="true"
      className="h-9 w-[84px] shrink-0 text-fg"
    >
      {curvature === "cylinder-90deg-canopy" ? (
        <path
          d="M 10 24 Q 42 8 74 24"
          stroke="var(--color-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : curvature === "dome-120deg-cinema" ? (
        <>
          <path
            d="M 8 27 C 20 5, 64 5, 76 27"
            stroke="var(--color-accent)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <ellipse
            cx="42"
            cy="19"
            rx="24"
            ry="7"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeDasharray="2 2"
          />
        </>
      ) : (
        <>
          <rect x="16" y="7" width="22" height="16" rx="2.5" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.1" />
          <rect x="29" y="10" width="22" height="16" rx="2.5" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.2" />
          <rect x="42" y="13" width="22" height="16" rx="2.5" fill="var(--color-accent)" fillOpacity="0.16" stroke="var(--color-accent)" strokeWidth="1.4" />
        </>
      )}
      <circle cx="42" cy="31" r="2.6" fill="currentColor" />
      {gaze === "all-panels" ? (
        <>
          <line x1="42" y1="29" x2="22" y2="16" stroke="currentColor" strokeOpacity="0.4" strokeDasharray="2 2" />
          <line x1="42" y1="29" x2="42" y2="13" stroke="var(--color-accent)" strokeWidth="1.3" />
          <line x1="42" y1="29" x2="62" y2="16" stroke="currentColor" strokeOpacity="0.4" strokeDasharray="2 2" />
        </>
      ) : (
        <line
          x1="42"
          y1="29"
          x2={gaze === "pointed-panel" ? "50" : "42"}
          y2="14"
          stroke="var(--color-accent)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function SpatialAutoAudioPulseBar({
  panelIndex,
  panelCount,
  auto,
  hasAudio,
  isKo,
}: {
  readonly panelIndex: number;
  readonly panelCount: number;
  readonly auto: boolean;
  readonly hasAudio: boolean;
  readonly isKo: boolean;
}) {
  const pct = panelCount > 0 ? Math.round(((panelIndex + 1) / panelCount) * 100) : 0;
  return (
    <div
      data-testid="spatial-auto-audio-pulse-bar"
      aria-hidden="true"
      className="flex items-center gap-3 rounded-2xl border border-line bg-card/75 px-3.5 py-2"
    >
      <span className="numeral font-mono text-xs font-semibold text-fg-2">
        {panelIndex + 1}/{panelCount}
      </span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
        <div
          style={{ width: `${pct}%` }}
          className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
        />
      </div>
      {(auto || hasAudio) ? (
        <div className="flex items-center gap-1.5 text-xs font-medium text-accent">
          <span>{isKo ? (auto ? "자동 감상" : "오디오") : (auto ? "Auto" : "Audio")}</span>
          <AudioSpectrumMeter active={auto} bpm={84} bars={6} size="compact" />
        </div>
      ) : null}
    </div>
  );
}
