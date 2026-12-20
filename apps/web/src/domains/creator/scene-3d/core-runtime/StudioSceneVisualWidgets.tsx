import type { ReactElement } from "react";

export function LensFovFrustumGuide({
  focalLengthMm,
  isOrthographic = false,
  english = false,
}: {
  readonly focalLengthMm?: number;
  readonly isOrthographic?: boolean;
  readonly english?: boolean;
}): ReactElement {
  const activeId = isOrthographic ? "ortho" : focalLengthMm === undefined ? "std" : focalLengthMm <= 24 ? "wide" : focalLengthMm <= 55 ? "std" : "tele";
  const lenses = [
    { id: "wide", label: english ? "18mm Wide" : "18mm 광각", spread: 24, tone: "var(--color-cool)" },
    { id: "std", label: english ? "35mm Std" : "35mm 표준", spread: 14, tone: "var(--color-accent)" },
    { id: "tele", label: english ? "85mm Tele" : "85mm 망원", spread: 6, tone: "var(--color-good)" },
  ] as const;

  return (
    <div className="space-y-1.5 rounded-lg border border-line bg-card/70 p-2 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-fg-2">
        <span>{english ? "Lens FOV frustum guide" : "렌즈 초점거리 화각(FOV) 가이드"}</span>
        <span className="tabular-nums text-fg-3">
          {isOrthographic ? (english ? "Orthographic" : "직교 투영") : focalLengthMm !== undefined ? `${Number(focalLengthMm.toFixed(1))}mm` : "18 · 35 · 85mm"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {lenses.map((lens) => {
          const active = activeId === lens.id;
          return (
            <div key={lens.id} className={`flex flex-col items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] ${active ? "border-accent bg-accent-soft/60 font-bold text-fg" : "border-line bg-panel/60 text-fg-3"}`}>
              <svg className="h-auto max-w-full" width="64" height="32" viewBox="0 0 64 32" aria-hidden="true">
                <polygon points={`8,16 58,${16 - lens.spread * 0.55} 58,${16 + lens.spread * 0.55}`} fill={lens.tone} fillOpacity={active ? 0.24 : 0.09} stroke={lens.tone} strokeWidth={active ? 1.4 : 1} />
                <circle cx="8" cy="16" r="2.5" fill={lens.tone} />
              </svg>
              <span>{lens.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MeshSelectionModeStrip({
  activeMode,
  selectedCount = 0,
}: {
  readonly activeMode?: "object" | "vertex" | "edge" | "face";
  readonly selectedCount?: number;
}): ReactElement {
  const modes = [
    { id: "vertex", label: "점 Vertex" },
    { id: "edge", label: "선 Edge" },
    { id: "face", label: "면 Face" },
  ] as const;
  return (
    <div className="grid grid-cols-3 gap-1.5 [word-break:keep-all]">
      {modes.map((m) => {
        const active = activeMode === m.id;
        const tone = active ? "var(--color-accent)" : "var(--color-fg-3)";
        return (
          <div key={m.id} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] ${active ? "border-accent bg-accent-soft/60 font-bold text-accent" : "border-line bg-card text-fg-3"}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
              <rect x="4" y="4" width="16" height="16" rx="2" fill={m.id === "face" ? tone : "none"} fillOpacity={m.id === "face" ? (active ? 0.28 : 0.14) : undefined} stroke={m.id === "edge" ? tone : "var(--color-line-strong)"} strokeWidth={m.id === "edge" ? 2.1 : 1.2} />
              {m.id === "vertex" ? (
                <>
                  <circle cx="4" cy="4" r="2.4" fill={tone} /><circle cx="20" cy="4" r="2.4" fill={tone} />
                  <circle cx="4" cy="20" r="2.4" fill={tone} /><circle cx="20" cy="20" r="2.4" fill={tone} />
                </>
              ) : null}
            </svg>
            <span className="truncate">{m.label}</span>
          </div>
        );
      })}
      <span className="sr-only">{selectedCount}</span>
    </div>
  );
}

export function MagicPoserIntensityMeter({ intensity }: { readonly intensity: number }): ReactElement {
  const clamped = Math.max(0, Math.min(100, intensity));
  const arcLen = Math.PI * 36;
  const dashOffset = arcLen * (1 - clamped / 100);
  const rad = ((180 - clamped * 1.8) * Math.PI) / 180;
  const nx = 54 + Math.cos(rad) * 36;
  const ny = 50 - Math.sin(rad) * 36;
  const tone = clamped >= 85 ? "var(--color-good)" : clamped >= 35 ? "var(--color-accent)" : "var(--color-warn)";

  return (
    <div className="mb-2 flex items-center gap-3 rounded-xl border border-line bg-panel/70 p-2.5 [word-break:keep-all]">
      <img
        src="/brand/luminous-atelier-20261114/icon-studio-3d-pose.webp"
        alt="3D 포즈 강도 단계 배지"
        width={40}
        height={40}
        loading="lazy"
        decoding="async"
        className="size-10 shrink-0 rounded-lg border border-line object-cover"
      />
      <svg width="108" height="58" viewBox="0 0 108 58" aria-hidden="true" className="shrink-0">
        <path d="M 18 50 A 36 36 0 0 1 90 50" fill="none" stroke="var(--color-line-strong)" strokeWidth="6" strokeLinecap="round" />
        <path d="M 18 50 A 36 36 0 0 1 90 50" fill="none" stroke={tone} strokeWidth="6" strokeLinecap="round" strokeDasharray={arcLen} strokeDashoffset={dashOffset} />
        <circle cx={nx} cy={ny} r="4" fill={tone} stroke="var(--color-card)" strokeWidth="1.4" />
        <text x="14" y="57" fontSize="8" fill="var(--color-fg-3)">중립</text>
        <text x="94" y="57" textAnchor="end" fontSize="8" fill="var(--color-fg-3)">원본</text>
        <text x="54" y="47" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--color-fg)">{`강도 ${clamped}%`}</text>
      </svg>
      <p className="min-w-0 flex-1 text-[11px] leading-snug text-fg-2">현재 자세와 차렷 중립 자세 사이를 연속으로 블렌딩해요.</p>
    </div>
  );
}

export function SceneAssemblyStageCard({
  hasBackground,
  characterCount,
  propCount,
  dialogueCount,
}: {
  readonly hasBackground: boolean;
  readonly characterCount: number;
  readonly propCount: number;
  readonly dialogueCount: number;
}): ReactElement {
  const slots = [
    { label: "배경", active: hasBackground, tone: "text-cool border-cool/40 bg-cool/10" },
    { label: `인물 ${characterCount}`, active: characterCount > 0, tone: "text-accent border-accent/40 bg-accent-soft/60" },
    { label: `소품 ${propCount}`, active: propCount > 0, tone: "text-good border-good/40 bg-good/10" },
    { label: `대사 ${dialogueCount}`, active: dialogueCount > 0, tone: "text-warn border-warn/40 bg-warn/10" },
  ] as const;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-panel/70 p-2.5 [word-break:keep-all]">
      <img
        src="/brand/luminous-atelier-20261114/scene-character-lab-shaper-showcase.webp"
        alt="장면 슬롯 조립 미리보기"
        width={64}
        height={44}
        loading="lazy"
        decoding="async"
        className="h-11 w-16 shrink-0 rounded-lg border border-line object-cover"
      />
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1 text-[11px] tabular-nums">
        {slots.map((slot) => (
          <span key={slot.label} className={`truncate rounded-md border px-2 py-0.5 font-semibold ${slot.active ? slot.tone : "border-line bg-card text-fg-3"}`}>
            {slot.label}
          </span>
        ))}
      </div>
    </div>
  );
}
