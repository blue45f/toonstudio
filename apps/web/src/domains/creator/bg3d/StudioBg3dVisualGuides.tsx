import type { ReactElement } from "react";

import type { AxisHalfPlaneSide } from "./studio-bg3d-180-axis-constraint";

export function ActionLine180CameraArcGuide({
  locked,
  side,
  activeShotId,
}: {
  readonly locked: boolean;
  readonly side: AxisHalfPlaneSide;
  readonly activeShotId: string;
}): ReactElement {
  const topAllowed = side > 0;
  const camY = topAllowed ? 16 : 64;
  const camX = activeShotId.includes("a-to-b") ? 80 : activeShotId.includes("b-to-a") ? 136 : 108;
  return (
    <div className="rounded-lg border border-line bg-panel/60 p-2 [word-break:keep-all]">
      <svg
        viewBox="0 0 216 80"
        role="img"
        aria-label={`180도 액션 라인 다이어그램: ${topAllowed ? "위쪽" : "아래쪽"} 반평면 허용`}
        className="h-auto w-full"
      >
        <path
          d={topAllowed ? "M 48 40 A 60 28 0 0 1 168 40 Z" : "M 48 40 A 60 28 0 0 0 168 40 Z"}
          fill="var(--color-good)"
          fillOpacity={0.14}
          stroke="var(--color-good)"
          strokeWidth="1.2"
        />
        <path
          d={topAllowed ? "M 48 40 A 60 28 0 0 0 168 40 Z" : "M 48 40 A 60 28 0 0 1 168 40 Z"}
          fill="var(--color-bad)"
          fillOpacity={locked ? 0.12 : 0.04}
          stroke={locked ? "var(--color-bad)" : "var(--color-line)"}
          strokeDasharray="3 2"
          strokeWidth="1.1"
        />
        <line x1="20" y1="40" x2="196" y2="40" stroke="var(--color-line-strong)" strokeDasharray="4 2" strokeWidth="1.2" />
        <circle cx="72" cy="40" r="8" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.5" />
        <text x="72" y="43" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--color-fg)">A</text>
        <circle cx="144" cy="40" r="8" fill="var(--color-card)" stroke="var(--color-cool)" strokeWidth="1.5" />
        <text x="144" y="43" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--color-fg)">B</text>
        <circle cx={camX} cy={camY} r="4.5" fill="var(--color-accent)" stroke="var(--color-card)" strokeWidth="1.2" />
        <text x="16" y={topAllowed ? 16 : 71} fontSize="8" fontWeight="600" fill="var(--color-good)">허용 반원</text>
        <text x="150" y={topAllowed ? 71 : 16} fontSize="8" fontWeight="600" fill={locked ? "var(--color-bad)" : "var(--color-fg-3)"}>
          {locked ? "축 교차 잠금" : "교차 경고"}
        </text>
      </svg>
    </div>
  );
}

export function LtLineWeightEdgeDiagram({
  baseWidthPx,
  overshootPx,
  jitterAmplitudePx,
}: {
  readonly baseWidthPx: number;
  readonly overshootPx: number;
  readonly jitterAmplitudePx: number;
}): ReactElement {
  const outerW = Math.max(1.6, Math.min(4.8, baseWidthPx * 1.15));
  const innerW = Math.max(0.8, Math.min(2.2, baseWidthPx * 0.48));
  const ext = Math.min(10, Math.max(0, overshootPx));
  return (
    <div className="rounded-lg border border-line bg-panel/60 p-2 [word-break:keep-all]">
      <svg
        viewBox="0 0 216 58"
        role="img"
        aria-label={`LT 선 두께 다이어그램: 외곽 ${baseWidthPx}px, 뻗침 ${overshootPx}px, 떨림 ${jitterAmplitudePx}px`}
        className="h-auto w-full"
      >
        <text x="4" y="14" fontSize="8.5" fontWeight="600" fill="var(--color-fg)">외곽 굵게</text>
        <line x1={72 - ext * 0.6} y1="11" x2={200 + ext * 0.6} y2="11" stroke="var(--color-fg)" strokeWidth={outerW} strokeLinecap="round" />
        <text x="4" y="32" fontSize="8.5" fontWeight="600" fill="var(--color-fg-2)">내부 세선</text>
        <line x1="72" y1="29" x2="200" y2="29" stroke="var(--color-fg-2)" strokeWidth={innerW} strokeLinecap="round" />
        <text x="4" y="50" fontSize="8.5" fontWeight="600" fill="var(--color-cool)">재질 경계</text>
        <rect x="72" y="42" width="62" height="10" rx="2" fill="var(--color-cool)" fillOpacity={0.14} />
        <rect x="138" y="42" width="62" height="10" rx="2" fill="var(--color-accent)" fillOpacity={0.14} />
        <line x1="72" y1="47" x2="200" y2="47" stroke="var(--color-cool)" strokeWidth="1.2" strokeDasharray="4 2" />
      </svg>
    </div>
  );
}

export function LightSwitchboardZoneMap({
  groups,
  masterDimmer01,
}: {
  readonly groups: ReadonlyArray<{ readonly id: string; readonly label: string; readonly enabled: boolean }>;
  readonly masterDimmer01: number;
}): ReactElement {
  const on = (id: string) => groups.some((g) => g.id === id && g.enabled);
  const glow = 0.16 + Math.max(0, Math.min(1, masterDimmer01)) * 0.45;
  const zones = [
    { id: "grp-chandelier", label: "샹들리에", x: 10, tone: "var(--color-warn)" },
    { id: "grp-lamp", label: "스탠드", x: 60, tone: "var(--color-warn)" },
    { id: "grp-neon", label: "네온", x: 110, tone: "var(--color-cool)" },
    { id: "grp-window", label: "대창", x: 160, tone: "var(--color-accent)" },
  ] as const;
  return (
    <div className="rounded-lg border border-line bg-panel/60 p-2">
      <svg viewBox="0 0 216 44" role="img" aria-label="실내 광원 구역 배전 맵" className="h-auto w-full">
        {zones.map((z) => {
          const active = on(z.id);
          return (
            <g key={z.id}>
              <rect
                x={z.x}
                y="4"
                width="46"
                height="36"
                rx="6"
                fill={active ? z.tone : "var(--color-card)"}
                fillOpacity={active ? glow : undefined}
                stroke={active ? z.tone : "var(--color-line)"}
                strokeDasharray={active ? undefined : "2 2"}
                strokeWidth="1.2"
              />
              <circle cx={z.x + 23} cy="16" r="4" fill={active ? z.tone : "var(--color-line-strong)"} />
              <text x={z.x + 23} y="32" textAnchor="middle" fontSize="8" fontWeight="600" fill={active ? "var(--color-fg)" : "var(--color-fg-3)"}>
                {z.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SharedStageCompositionBanner({
  characterCount,
  includeCharacters,
}: {
  readonly characterCount: number;
  readonly includeCharacters: boolean;
}): ReactElement {
  return (
    <div className="mb-3 flex items-center gap-3 rounded-xl border border-line bg-panel/70 p-2.5 [word-break:keep-all]">
      <img
        src="/images/onboarding-character-stage.webp"
        alt="공유 3D 배경과 캐릭터 합성 스테이지 미리보기"
        width={68}
        height={48}
        loading="lazy"
        decoding="async"
        className="h-12 w-16 shrink-0 rounded-lg border border-line object-cover"
      />
      <div className="min-w-0 flex-1 space-y-1 text-xs">
        <p className="font-bold text-fg">배경 · 인물 단일 조명 스테이지</p>
        <p className="tabular-nums text-fg-2">
          {includeCharacters
            ? `3D 배경 1 · 합류 인물 ${characterCount}명`
            : "3D 배경 단독 구성"}
        </p>
      </div>
    </div>
  );
}
