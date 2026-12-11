import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function RebelleLightAnglePreviewSvg({
  azimuthDeg,
  elevationDeg,
}: {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
}): ReactElement {
  const bt = useBilingual("studio.rebelleVisual");
  const rad = (azimuthDeg * Math.PI) / 180;
  const distNorm = Math.max(0.15, Math.cos((elevationDeg * Math.PI) / 180));
  const hx = 18 + Math.cos(rad) * 8 * distNorm;
  const hy = 18 + Math.sin(rad) * 8 * distNorm;
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 36 36"
      role="img"
      aria-label={bt(`실물 광원 방향 ${Math.round(azimuthDeg)}도 · 고도 ${Math.round(elevationDeg)}도`, `Light direction ${Math.round(azimuthDeg)}° · elevation ${Math.round(elevationDeg)}°`)}
      className="shrink-0 rounded-lg border border-line bg-card p-0.5 text-accent"
      data-testid="rebelle-light-angle-preview-svg"
    >
      <circle cx="18" cy="18" r="13" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
      <circle cx="18" cy="18" r="10.5" fill="var(--color-raised)" opacity="0.85" />
      <line x1="18" y1="18" x2={hx} y2={hy} stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="2 2" />
      <circle cx={hx} cy={hy} r="3.6" fill="currentColor" opacity="0.92" />
      <circle cx={hx} cy={hy} r="1.4" fill="var(--color-on-accent)" />
    </svg>
  );
}

export function RebelleGravityCompassSvg({
  tiltXDeg,
  tiltYDeg,
}: {
  readonly tiltXDeg: number;
  readonly tiltYDeg: number;
}): ReactElement {
  const bt = useBilingual("studio.rebelleVisual");
  const clampedX = Math.max(-60, Math.min(60, tiltXDeg));
  const clampedY = Math.max(-60, Math.min(60, tiltYDeg));
  const dx = (clampedX / 60) * 11;
  const dy = (clampedY / 60) * 11;
  const level = Math.abs(tiltXDeg) < 1 && Math.abs(tiltYDeg) < 1;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line/70 bg-card px-2.5 py-1.5">
      <svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        role="img"
        aria-label={bt(`습윤지 중력 기울기 좌우 ${tiltXDeg}도, 상하 ${tiltYDeg}도`, `Wet paper tilt: ${tiltXDeg}° sideways, ${tiltYDeg}° up-down`)}
        className="shrink-0 text-accent"
        data-testid="rebelle-gravity-compass-svg"
      >
        <circle cx="18" cy="18" r="14" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
        <line x1="6" y1="18" x2="30" y2="18" stroke="var(--color-line)" strokeWidth="1" />
        <line x1="18" y1="6" x2="18" y2="30" stroke="var(--color-line)" strokeWidth="1" />
        {level ? (
          <circle cx="18" cy="18" r="3.5" fill="var(--color-fg-3)" />
        ) : (
          <>
            <line x1="18" y1="18" x2={18 + dx} y2={18 + dy} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx={18 + dx} cy={18 + dy} r="3" fill="currentColor" />
          </>
        )}
      </svg>
      <div className="min-w-0 text-[11px] leading-snug text-fg-2 [word-break:keep-all]">
        <p className="font-semibold text-fg">{bt("물방울 흐름 방향", "Drip direction")}</p>
        <p className="tabular-nums text-fg-3">
          {level ? bt("수평 · 제자리 스밈", "Level · soaks in place") : `X ${tiltXDeg > 0 ? "+" : ""}${tiltXDeg}° · Y ${tiltYDeg > 0 ? "+" : ""}${tiltYDeg}° ${bt("흐름", "flow")}`}
        </p>
      </div>
    </div>
  );
}
