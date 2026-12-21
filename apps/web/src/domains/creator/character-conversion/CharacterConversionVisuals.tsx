import type { RenderPass } from "./conversion-contract";

export function CharacterCameraOrbitCompass({
  yaw,
  pitch,
  fourViews,
}: {
  readonly yaw: number;
  readonly pitch: number;
  readonly fourViews: boolean;
}) {
  const rad = ((yaw - 90) * Math.PI) / 180;
  const cx = 36 + Math.cos(rad) * 20;
  const cy = 36 + Math.sin(rad) * 20;
  const pitchNorm = Math.max(-1, Math.min(1, pitch / 60));
  const pitchY = 36 - pitchNorm * 18;

  return (
    <div
      data-testid="character-camera-orbit-compass"
      aria-hidden="true"
      className="flex items-center justify-between gap-3 rounded-xl bg-bg/75 px-3 py-2 ring-1 ring-fg/10"
    >
      <svg viewBox="0 0 116 72" fill="none" className="h-14 w-28 shrink-0 text-fg">
        <circle cx="36" cy="36" r="20" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="3 2" />
        <circle cx="36" cy="36" r="6" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.2" />
        {fourViews ? (
          <>
            <circle cx="36" cy="16" r="2.2" fill="currentColor" fillOpacity="0.45" />
            <circle cx="56" cy="36" r="2.2" fill="currentColor" fillOpacity="0.45" />
            <circle cx="36" cy="56" r="2.2" fill="currentColor" fillOpacity="0.45" />
            <circle cx="16" cy="36" r="2.2" fill="currentColor" fillOpacity="0.45" />
          </>
        ) : null}
        <line x1="36" y1="36" x2={cx} y2={cy} stroke="var(--color-accent)" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r="3.6" fill="var(--color-accent)" />
        <line x1="94" y1="14" x2="94" y2="58" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" strokeLinecap="round" />
        <line x1="88" y1="36" x2="100" y2="36" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        <circle cx="94" cy={pitchY} r="3.6" fill="var(--color-accent)" />
      </svg>
      <div className="text-right font-mono text-xs text-fg-3 tabular-nums">
        <div>YAW {yaw}°</div>
        <div>PITCH {pitch}°</div>
        <div>{fourViews ? "4-VIEW" : "1-VIEW"}</div>
      </div>
    </div>
  );
}

export function CharacterPassVisualDot({
  pass,
}: {
  readonly pass: RenderPass;
}) {
  const cls =
    pass === "beauty"
      ? "bg-accent"
      : pass === "cel"
        ? "bg-pigment-draw"
        : pass === "depth"
          ? "bg-fg-2"
          : pass === "normal"
            ? "bg-pigment-3d"
            : pass === "lineart"
              ? "border border-fg bg-transparent"
              : "bg-fg";
  return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${cls}`} />;
}
