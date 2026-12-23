import type { AnchorAnglePresetId, AnchorDriftGuardId } from "./anchor-lab-csv";

export function AnchorTurnaroundRadarSvg({
  anglePreset,
  driftGuard,
  frameCount,
  shotCount,
  isKo,
}: {
  readonly anglePreset: AnchorAnglePresetId;
  readonly driftGuard: AnchorDriftGuardId;
  readonly frameCount: number;
  readonly shotCount: number;
  readonly isKo: boolean;
}) {
  const spokes =
    anglePreset === "front-side-back-4view"
      ? [0, 90, 180, 270]
      : anglePreset === "3quarter-expression-sheet"
        ? [-35, 0, 35, 65]
        : [-60, -20, 25, 75, 140];
  // 고리는 실제로 넣은 각도만 센다. 아직 아무것도 없으면 빈 고리와 0이 보인다.
  const covered = Math.min(frameCount, spokes.length);
  const circumference = 2 * Math.PI * 22;
  const dashOffset = circumference * (1 - covered / spokes.length);

  return (
    <div
      data-testid="anchor-turnaround-radar"
      aria-label={isKo ? `필요한 각도 ${spokes.length}개 가운데 ${covered}개를 넣었어요` : `${covered} of ${spokes.length} angles added`}
      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-card px-4 py-3"
    >
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 136 60" fill="none" aria-hidden="true" className="h-14 w-32 shrink-0 text-fg">
          <circle cx="32" cy="30" r="22" stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 2" />
          <circle cx="32" cy="30" r="6" fill="var(--color-accent)" fillOpacity="0.18" stroke="var(--color-accent)" strokeWidth="1.3" />
          {spokes.map((deg, idx) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            const x = 32 + Math.cos(rad) * 20;
            const y = 30 + Math.sin(rad) * 20;
            const filled = idx < frameCount;
            return (
              <g key={deg}>
                <line x1="32" y1="30" x2={x} y2={y} stroke="var(--color-accent)" strokeOpacity={filled ? "0.85" : "0.35"} strokeWidth="1.3" />
                <circle
                  cx={x}
                  cy={y}
                  r="3.2"
                  fill={filled ? "var(--color-good)" : "var(--color-panel)"}
                  stroke="var(--color-accent)"
                  strokeWidth="1.3"
                />
              </g>
            );
          })}

          <circle cx="102" cy="30" r="22" stroke="currentColor" strokeOpacity="0.16" strokeWidth="4" />
          <circle
            cx="102"
            cy="30"
            r="22"
            stroke="var(--color-accent)"
            strokeWidth="4"
            strokeLinecap={covered > 0 ? "round" : "butt"}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 102 30)"
          />
          <text x="102" y="33" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="currentColor">
            {covered}/{spokes.length}
          </text>
        </svg>

        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-fg">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-accent">
              {isKo ? `앵커 ${frameCount}컷` : `${frameCount} anchors`}
            </span>
            <span className="rounded-md bg-panel px-2 py-0.5 text-fg-2">
              {isKo ? `비교 샷 ${shotCount}컷` : `${shotCount} shots`}
            </span>
          </div>
          <p className="font-mono text-[11px] text-fg-3">
            {driftGuard === "cosine-094-strict"
              ? isKo ? "얼굴·이목구비 잠금" : "Face cosine lock"
              : driftGuard === "costume-palette-lock"
                ? isKo ? "의상 팔레트 잠금" : "Costume palette lock"
                : isKo ? "소품·실루엣 고정" : "Prop silhouette pin"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 font-mono text-xs text-fg-3">
        <span className="rounded-full border border-line bg-panel px-2.5 py-1">
          {isKo ? "기기 내 처리 · 서버 미전송" : "On-device · Zero upload"}
        </span>
      </div>
    </div>
  );
}
