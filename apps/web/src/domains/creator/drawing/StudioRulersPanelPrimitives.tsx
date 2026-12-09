import type { ReactElement } from "react";

import type { StudioRulerKind } from "./studio-rulers";

export function RulerPreview({
  kind,
  color,
  label,
}: {
  readonly kind: StudioRulerKind;
  readonly color: string;
  readonly label: string;
}): ReactElement {
  return (
    <svg
      viewBox="0 0 96 64"
      role="img"
      aria-label={label}
      className="h-16 w-full rounded-lg bg-canvas text-fg-3"
    >
      {kind === "line" && (
        <>
          <line x1="12" y1="50" x2="84" y2="14" stroke={color} strokeWidth="5" strokeLinecap="round" />
          <path
            d="M18 38 Q48 42 78 22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            strokeLinecap="round"
            opacity="0.6"
          />
        </>
      )}
      {kind === "curve" && (
        <>
          <path
            d="M10 52 C30 10 66 56 86 14"
            fill="none"
            stroke={color}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M14 44 C34 30 60 46 80 30"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            strokeLinecap="round"
            opacity="0.6"
          />
        </>
      )}
      {kind === "concentric" && (
        <>
          <circle cx="48" cy="32" r="9" fill="none" stroke={color} strokeWidth="3" />
          <circle cx="48" cy="32" r="17" fill="none" stroke={color} strokeWidth="3" opacity="0.7" />
          <circle cx="48" cy="32" r="25" fill="none" stroke={color} strokeWidth="3" opacity="0.45" />
          <path
            d="M48 7 A25 25 0 0 1 70 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            strokeLinecap="round"
            opacity="0.6"
          />
        </>
      )}
      {kind === "perspective" && (
        <>
          <line x1="12" y1="12" x2="86" y2="10" stroke={color} strokeWidth="1.5" opacity="0.8" />
          <line x1="12" y1="12" x2="86" y2="32" stroke={color} strokeWidth="1.5" opacity="0.8" />
          <line x1="12" y1="12" x2="86" y2="54" stroke={color} strokeWidth="1.5" opacity="0.8" />
          <line x1="84" y1="52" x2="10" y2="26" stroke={color} strokeWidth="1.5" opacity="0.8" />
          <line x1="84" y1="52" x2="10" y2="46" stroke={color} strokeWidth="1.5" opacity="0.8" />
          <circle cx="12" cy="12" r="3.5" fill={color} />
          <circle cx="84" cy="52" r="3.5" fill={color} />
          <line
            x1="30" y1="18" x2="72" y2="26"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            strokeLinecap="round"
            opacity="0.6"
          />
        </>
      )}
    </svg>
  );
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly unit: string;
  readonly onChange: (value: number) => void;
}): ReactElement {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-xs text-fg-2">
        <span>{label}</span>
        <span className="font-semibold tabular-nums text-fg">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 w-full accent-[#4f9cf9]"
      />
    </label>
  );
}
