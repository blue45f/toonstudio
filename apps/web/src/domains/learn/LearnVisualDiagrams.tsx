import { useId, useState } from "react";

const CUT_STEPS = [
  { id: "setup", step: "01", label: "상황", hint: "누가 어디에 있는지 한눈에 보이게 엽니다." },
  { id: "shift", step: "02", label: "변화", hint: "사건이나 대사가 시선 흐름을 바꿉니다." },
  { id: "reaction", step: "03", label: "반응", hint: "인물의 표정·행동으로 다음 컷 궁금증을 남깁니다." },
] as const;

const VISUAL_RUBRIC_AXES = [
  { key: "lineart-pressure", label: "선/형태" },
  { key: "finish-polish", label: "명암" },
  { key: "perspective-anatomy", label: "구도" },
  { key: "balloon-readability", label: "말풍선/식자" },
  { key: "direction-composition", label: "컷 흐름" },
] as const;

function radarCoords(idx: number, radius: number) {
  const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / VISUAL_RUBRIC_AXES.length;
  return { x: 84 + Math.cos(angle) * radius, y: 78 + Math.sin(angle) * radius };
}

export function ThreeCutStoryboardDiagram() {
  const [activeIndex, setActiveIndex] = useState(0);
  const titleId = useId();
  const active = CUT_STEPS[activeIndex] ?? CUT_STEPS[0];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="첫 세 컷 흐름 선택">
        {CUT_STEPS.map((item, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveIndex(idx)}
              className={`min-h-11 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors [word-break:keep-all] ${
                isActive ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:border-line-strong"
              }`}
            >
              <span className="tabular-nums opacity-75">{item.step}</span> {item.label}
            </button>
          );
        })}
      </div>
      <svg viewBox="0 0 360 116" className="w-full rounded-xl border border-line bg-card" role="img" aria-labelledby={titleId}>
        <title id={titleId}>{`3컷 콘티 도식 · ${active.step} ${active.label} 강조`}</title>
        <rect x="0" y="0" width="360" height="116" rx="10" fill="var(--color-panel)" />
        {CUT_STEPS.map((cut, idx) => {
          const isActive = idx === activeIndex;
          return (
            <g key={cut.id} transform={`translate(${14 + idx * 114} 14)`}>
              <rect x="0" y="0" width="104" height="88" rx="8" fill="var(--color-card)" stroke={isActive ? "var(--color-accent)" : "var(--color-line-strong)"} strokeWidth={isActive ? 2.2 : 1.2} />
              {idx === 0 && <>
                <circle cx="34" cy="40" r="12" fill="var(--color-cool)" fillOpacity={isActive ? 0.35 : 0.18} />
                <rect x="52" y="22" width="40" height="18" rx="9" fill="var(--color-accent)" fillOpacity={0.22} />
                <line x1="12" y1="68" x2="92" y2="68" stroke="var(--color-line-strong)" strokeWidth="1.5" />
              </>}
              {idx === 1 && <>
                <polygon points="18,64 54,22 88,64" fill="var(--color-warn)" fillOpacity={isActive ? 0.36 : 0.16} />
                <path d="M22 44 L82 28" stroke="var(--color-accent)" strokeWidth="2.2" strokeDasharray="4 3" />
              </>}
              {idx === 2 && <>
                <circle cx="52" cy="40" r="16" fill="var(--color-good)" fillOpacity={isActive ? 0.32 : 0.16} />
                <path d="M44 43 Q52 50 60 43" fill="none" stroke="var(--color-fg)" strokeWidth="2" strokeLinecap="round" />
                <rect x="64" y="14" width="28" height="14" rx="7" fill="var(--color-accent)" fillOpacity={0.25} />
              </>}
              <text x="10" y="79" fill={isActive ? "var(--color-accent)" : "var(--color-fg-2)"} fontSize="11" fontWeight="700">{`${cut.step} ${cut.label}`}</text>
            </g>
          );
        })}
      </svg>
      <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{active.hint}</p>
    </div>
  );
}

export function CourseProgressRing({ value, max = 100, label, caption, size = 56 }: {
  value: number; max?: number; label: string; caption?: string; size?: number;
}) {
  const ratio = Math.max(0, Math.min(1, value / (max > 0 ? max : 100)));
  const percent = Math.round(ratio * 100);
  const circumference = 2 * Math.PI * 20;

  return (
    <div className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={`${label} ${percent}%`} className="shrink-0">
        <circle cx="24" cy="24" r={20} fill="none" stroke="var(--color-line)" strokeWidth="4.5" />
        <circle
          cx="24" cy="24" r={20} fill="none"
          stroke={percent >= 100 ? "var(--color-good)" : "var(--color-accent)"}
          strokeWidth="4.5" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - ratio)}
          transform="rotate(-90 24 24)"
        />
        <text x="24" y="27.5" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">{percent}%</text>
      </svg>
      {caption && <span className="text-xs font-semibold text-fg-2 tabular-nums [word-break:keep-all]">{caption}</span>}
    </div>
  );
}

export function FiveAxisRubricVisualizer({ scores, title = "5축 실기 루브릭 균형" }: {
  scores?: Partial<Record<string, number>>; title?: string;
}) {
  const titleId = useId();
  const points = VISUAL_RUBRIC_AXES.map((axis, idx) => {
    const raw = scores?.[axis.key];
    const score = typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.min(5, raw)) : 0;
    const pt = radarCoords(idx, 12 + (score / 5) * 44);
    const labelPt = radarCoords(idx, 65);
    return { ...axis, score, x: pt.x, y: pt.y, lx: labelPt.x, ly: labelPt.y };
  });
  const totalScore = points.reduce((sum, item) => sum + item.score, 0);

  return (
    <div className="rounded-xl border border-line bg-panel p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <p className="text-xs font-bold text-fg [word-break:keep-all]">{title}</p>
        <span className="text-xs font-semibold text-fg-2 tabular-nums">합계 {totalScore} / 25</span>
      </div>
      <div className="grid items-center gap-3 sm:grid-cols-[168px_minmax(0,1fr)]">
        <svg viewBox="0 0 168 156" className="mx-auto w-40 shrink-0" role="img" aria-labelledby={titleId}>
          <title id={titleId}>{title}</title>
          {[1, 3, 5].map((ring) => (
            <polygon
              key={ring}
              points={VISUAL_RUBRIC_AXES.map((_, idx) => {
                const pt = radarCoords(idx, 12 + (ring / 5) * 44);
                return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
              }).join(" ")}
              fill="none" stroke="var(--color-line)" strokeWidth="1"
            />
          ))}
          <polygon
            points={points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
            fill="var(--color-accent)" fillOpacity={0.22} stroke="var(--color-accent)" strokeWidth="2"
          />
          {points.map((pt) => (
            <g key={pt.key}>
              <circle cx={pt.x} cy={pt.y} r="3" fill="var(--color-accent)" />
              <text x={pt.lx} y={pt.ly} textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="600">
                {pt.label}
              </text>
            </g>
          ))}
        </svg>
        <ul className="space-y-1.5">
          {points.map((pt) => (
            <li key={pt.key} className="grid grid-cols-[72px_1fr_28px] items-center gap-2 text-xs">
              <span className="truncate font-semibold text-fg-2">{pt.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((pt.score / 5) * 100)}%` }} />
              </span>
              <span className="text-right font-bold text-fg tabular-nums">{pt.score}/5</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
