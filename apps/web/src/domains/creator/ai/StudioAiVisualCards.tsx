import type { ReactElement } from "react";

import { STYLE_TRAITS, type DrawingStyleRecipe } from "./studio-drawing-style-library";

const PENTAGON_ANGLES = [-90, -18, 54, 126, 198] as const;

function pentagonPoint(index: number, ratio: number): readonly [number, number] {
  const rad = (PENTAGON_ANGLES[index]! * Math.PI) / 180;
  return [56 + Math.cos(rad) * 32 * ratio, 49 + Math.sin(rad) * 32 * ratio];
}

function polygonPoints(ratios: readonly number[]): string {
  return ratios.map((r, idx) => pentagonPoint(idx, r).map((n) => n.toFixed(1)).join(",")).join(" ");
}

export function DrawingStyleSpectrumCard({
  recipe,
  english,
  lookLabel,
}: {
  readonly recipe: DrawingStyleRecipe;
  readonly english: boolean;
  readonly lookLabel?: string;
}): ReactElement {
  const axes = english ? ["Line", "Form", "Color", "Tex", "BG"] : ["선", "비례", "채색", "질감", "배경"];
  const ratios = STYLE_TRAITS.map((key) => (recipe[key].trim().length > 0 ? 0.88 : 0.3));
  const filledCount = STYLE_TRAITS.filter((key) => recipe[key].trim().length > 0).length;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-panel/70 p-2.5 [word-break:keep-all]">
      <img src="/images/onboarding-taste-spectrum.webp" alt={english ? "Style spectrum preview" : "그림체 스펙트럼 미리보기"} width={56} height={56} loading="lazy" decoding="async" className="size-14 shrink-0 rounded-lg border border-line object-cover" />
      <svg width="112" height="96" viewBox="0 0 112 96" role="img" aria-label={english ? `5-axis style profile (${filledCount} of 5 set)` : `5축 그림체 프로필 (${filledCount}/5 입력)`} className="shrink-0">
        <polygon points={polygonPoints([0.92, 0.92, 0.92, 0.92, 0.92])} fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1" />
        <polygon points={polygonPoints([0.55, 0.55, 0.55, 0.55, 0.55])} fill="none" stroke="var(--color-line)" strokeDasharray="2 2" strokeWidth="1" />
        {PENTAGON_ANGLES.map((_, idx) => {
          const [px, py] = pentagonPoint(idx, 0.92);
          return <line key={axes[idx]} x1="56" y1="49" x2={px} y2={py} stroke="var(--color-line)" strokeWidth="0.9" />;
        })}
        <polygon points={polygonPoints(ratios)} fill="var(--color-accent)" fillOpacity={0.22} stroke="var(--color-accent)" strokeWidth="1.5" />
        {ratios.map((r, idx) => {
          const [px, py] = pentagonPoint(idx, r);
          const [lx, ly] = pentagonPoint(idx, 1.18);
          return (
            <g key={axes[idx]}>
              <circle cx={px} cy={py} r={r > 0.5 ? 2.6 : 1.8} fill={r > 0.5 ? "var(--color-good)" : "var(--color-fg-3)"} />
              <text x={lx} y={ly + 3} textAnchor="middle" fontSize="8" fontWeight="600" fill="var(--color-fg-2)">{axes[idx]}</text>
            </g>
          );
        })}
      </svg>
      <div className="min-w-0 flex-1 space-y-1 text-xs">
        <p className="font-semibold text-fg">{english ? "5-axis style guide" : "5축 그림체 밸런스"}</p>
        <p className="tabular-nums text-fg-2">{english ? `${filledCount}/5 traits defined` : `${filledCount}/5 항목 정의됨`}{lookLabel ? ` · ${lookLabel}` : ""}</p>
        <p className="text-[11px] leading-snug text-fg-3">{english ? "Empty axes stay neutral for composition prompts." : "비운 항목은 장면 구도 기본값을 유지해요."}</p>
      </div>
    </div>
  );
}

export function CompositionCameraAngleCard({
  elevationDegrees,
  azimuthDegrees,
  locale,
}: {
  readonly elevationDegrees: number;
  readonly azimuthDegrees: number;
  readonly locale: "ko" | "en";
}): ReactElement {
  const en = locale === "en";
  const activeId = elevationDegrees >= 15 ? "high" : elevationDegrees <= -15 ? "low" : "eye";
  const items = [
    { id: "eye", label: en ? "Eye-level" : "아이레벨", tilt: 0, camY: 34 },
    { id: "high", label: en ? "High angle" : "하이앵글", tilt: 0, camY: 16 },
    { id: "low", label: en ? "Low angle" : "로우앵글", tilt: 0, camY: 52 },
    { id: "dutch", label: en ? "Dutch tilt" : "더치", tilt: -14, camY: 34 },
  ] as const;

  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-panel/60 p-2.5 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-fg">{en ? "Camera angle guide" : "카메라 앵글 가이드"}</span>
        <span className="tabular-nums text-fg-3">
          {en ? `El ${elevationDegrees}° · Az ${azimuthDegrees}°` : `고도 ${elevationDegrees}° · 방위 ${azimuthDegrees}°`}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {items.map((item) => {
          const active = activeId === item.id;
          return (
            <div key={item.id} className={`flex flex-col items-center gap-1 rounded-lg border px-1.5 py-1.5 text-[11px] ${active ? "border-accent bg-accent-soft/60 font-semibold text-accent" : "border-line bg-card text-fg-3"}`}>
              <svg width="46" height="34" viewBox="0 0 64 68" aria-hidden="true">
                <g transform={item.tilt ? `rotate(${item.tilt} 32 34)` : undefined}>
                  <line x1="6" y1="54" x2="58" y2="54" stroke="var(--color-line-strong)" strokeWidth="1.4" />
                  <circle cx="46" cy="30" r="5" fill="var(--color-fg-2)" />
                  <rect x="40" y="36" width="12" height="17" rx="3" fill="var(--color-fg-2)" fillOpacity={0.65} />
                  <line x1="16" y1={item.camY} x2="40" y2="38" stroke={active ? "var(--color-accent)" : "var(--color-cool)"} strokeWidth="1.6" strokeDasharray="3 2" />
                  <rect x="6" y={item.camY - 5} width="12" height="10" rx="2.5" fill={active ? "var(--color-accent)" : "var(--color-panel)"} stroke={active ? "var(--color-accent)" : "var(--color-line-strong)"} strokeWidth="1.2" />
                </g>
              </svg>
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MaskRegionGuideCard({
  mode,
  hasPrefilledMask = false,
  locale,
}: {
  readonly mode: "remove" | "fill" | "expand";
  readonly hasPrefilledMask?: boolean;
  readonly locale: "ko" | "en";
}): ReactElement {
  const en = locale === "en";
  const expandMode = mode === "expand";
  const preserveLabel = en ? "Preserve original" : "보존 영역(유지)";
  const repaintLabel = expandMode
    ? (en ? "Outpaint outside" : "바깥 확장 영역")
    : mode === "remove"
      ? (en ? "Erase & heal mask" : "지우기·메우기 영역")
      : (en ? "Repaint mask area" : "채우기 재생성 영역");

  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-card/70 p-2.5 [word-break:keep-all]">
      <svg width="108" height="64" viewBox="0 0 108 64" role="img" aria-label={`${preserveLabel} · ${repaintLabel}`} className="shrink-0 rounded-lg border border-line bg-panel">
        {expandMode ? (
          <>
            <rect x="8" y="6" width="92" height="52" rx="6" fill="var(--color-accent)" fillOpacity={0.14} stroke="var(--color-accent)" strokeDasharray="4 2" strokeWidth="1.3" />
            <rect x="24" y="14" width="60" height="36" rx="4" fill="var(--color-cool)" fillOpacity={0.22} stroke="var(--color-cool)" strokeWidth="1.4" />
            <path d="M12 32 H21 M87 32 H96 M54 8 V13 M54 51 V56" stroke="var(--color-accent)" strokeWidth="1.6" strokeLinecap="round" />
          </>
        ) : (
          <>
            <rect x="8" y="8" width="92" height="48" rx="6" fill="var(--color-cool)" fillOpacity={0.14} stroke="var(--color-cool)" strokeWidth="1.3" />
            <path d="M36 22 C46 14, 68 18, 72 31 C75 43, 56 50, 42 44 C31 39, 29 28, 36 22 Z" fill="var(--color-accent)" fillOpacity={0.28} stroke="var(--color-accent)" strokeDasharray="3 2" strokeWidth="1.5" />
            <circle cx="52" cy="31" r="4" fill="var(--color-accent)" />
          </>
        )}
      </svg>
      <div className="min-w-0 flex-1 space-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-cool"><span aria-hidden="true" className="size-2 rounded-full bg-cool" />{preserveLabel}</span>
          <span className="inline-flex items-center gap-1 font-semibold text-accent"><span aria-hidden="true" className="size-2 rounded-full bg-accent" />{repaintLabel}</span>
        </div>
        <p className="text-[11px] leading-snug text-fg-3">
          {expandMode
            ? (en ? "Original pixels stay locked inside; only expanded edges are synthesized." : "안쪽 원본 그림은 잠겨 유지되고 확장한 바깥만 이어 그려요.")
            : hasPrefilledMask
              ? (en ? "Selection mask is pre-highlighted. Unpainted areas stay untouched." : "선택 영역이 미리 칠해져 있어요. 칠하지 않은 곳은 손대지 않아요.")
              : (en ? "Only painted mask pixels change; everything outside remains intact." : "칠한 마스크 영역만 바뀌고 바깥 픽셀은 그대로 보존해요.")}
        </p>
      </div>
    </div>
  );
}
