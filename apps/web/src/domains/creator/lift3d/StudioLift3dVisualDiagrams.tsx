import type { StudioLift3dSubject } from "./studio-lift3d-contract";

export function Lift3dSubjectGeometryGlyph({
  subject,
}: {
  readonly subject: StudioLift3dSubject;
}) {
  return (
    <svg
      viewBox="0 0 44 26"
      fill="none"
      aria-hidden="true"
      className="h-6 w-11 shrink-0 text-pigment-3d"
    >
      {subject === "character" ? (
        <>
          <ellipse
            cx="22"
            cy="13"
            rx="14"
            ry="8"
            fill="currentColor"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          <path
            d="M8 13c4-3 24-3 28 0"
            stroke="currentColor"
            strokeOpacity="0.65"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        </>
      ) : subject === "prop" ? (
        <>
          <rect
            x="9"
            y="6"
            width="20"
            height="14"
            rx="4"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M29 8l6-3v14l-6 3"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <rect x="6" y="4" width="18" height="14" rx="2" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
          <rect x="13" y="7" width="18" height="14" rx="2" stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.1" />
          <rect
            x="20"
            y="10"
            width="18"
            height="14"
            rx="2"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.3"
          />
        </>
      )}
    </svg>
  );
}

export function Lift3dCrossSectionGauge({
  mode,
  depthScale,
  frontRatio,
  layerBands,
  invertRelief,
}: {
  readonly mode: "inflate" | "parallax" | "relief";
  readonly depthScale: number;
  readonly frontRatio: number;
  readonly layerBands: number;
  readonly invertRelief: boolean;
}) {
  const halfSpan = Math.max(4, Math.round(depthScale * 26));
  const frontSpan = Math.max(2, Math.round(halfSpan * frontRatio * 1.4));
  const backSpan = Math.max(2, Math.round(halfSpan * (1 - frontRatio) * 1.4));
  const bands = Math.min(6, Math.max(1, layerBands));

  return (
    <div
      data-testid="lift3d-cross-section-gauge"
      aria-hidden="true"
      className="flex items-center justify-between gap-2.5 rounded-lg bg-raised/55 px-3 py-2"
    >
      <svg viewBox="0 0 120 28" fill="none" className="h-7 w-28 shrink-0 text-pigment-3d">
        <line x1="60" y1="3" x2="60" y2="25" stroke="currentColor" strokeOpacity="0.35" strokeDasharray="2 2" />
        {mode === "inflate" ? (
          <path
            d={`M ${60 - backSpan} 14 C ${60 - backSpan} 5, ${60 + frontSpan} 5, ${60 + frontSpan} 14 C ${60 + frontSpan} 23, ${60 - backSpan} 23, ${60 - backSpan} 14 Z`}
            fill="currentColor"
            fillOpacity="0.18"
            stroke="currentColor"
            strokeWidth="1.3"
          />
        ) : (
          Array.from({ length: bands }, (_, idx) => {
            const ratio = (idx + 1) / bands;
            const offset = Math.round((invertRelief ? -1 : 1) * ratio * halfSpan);
            return (
              <line
                key={idx}
                x1={60 + offset}
                y1={5 + idx * 1.2}
                x2={60 + offset}
                y2={23 - idx * 1.2}
                stroke="currentColor"
                strokeOpacity={0.35 + ratio * 0.65}
                strokeWidth="2"
                strokeLinecap="round"
              />
            );
          })
        )}
      </svg>
      <span className="font-mono text-xs text-fg-3 tabular-nums">
        {mode === "inflate"
          ? `앞 ${Math.round(frontRatio * 100)}% / 뒤 ${100 - Math.round(frontRatio * 100)}%`
          : layerBands < 2
            ? `부조 ${Math.round(depthScale * 100)}%`
            : `${layerBands}층 시차`}
      </span>
    </div>
  );
}
