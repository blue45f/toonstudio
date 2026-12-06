import { useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import type {
  BlueprintCutScrollDiagnostic,
  BlueprintScrollContiAudit,
  ShotSilhouetteKind,
} from "./ai-quick-blueprint-diagnostics";
import type { AiBlueprintCut } from "./ai-quick-blueprint-engine";

export type ContiFramingPreset = "close-up" | "bust-shot" | "full-shot" | "high-angle" | "low-angle";

export interface ContiScrollDensitySummary {
  readonly averageGapPx: number;
  readonly averageCutHeightPx: number;
  readonly whitespaceRatioPercent: number;
  readonly densityTier: "compressed" | "balanced" | "airy";
  readonly overflowCutCount: number;
}

export interface ProContiRhythmVisualizerProps {
  readonly cuts: readonly Pick<AiBlueprintCut, "id" | "index" | "beatLabel" | "shotAngle" | "dialogue">[];
  readonly audit: BlueprintScrollContiAudit;
  readonly locale: "ko" | "en";
  readonly selectedCutId?: string | null;
  readonly onSelectCut?: (cutId: string) => void;
  readonly compact?: boolean;
  readonly className?: string;
}

const FRAMING_LABELS: Readonly<Record<ContiFramingPreset, readonly [string, string]>> = Object.freeze({
  "close-up": ["클로즈업", "Close-Up"],
  "bust-shot": ["바스트 샷", "Bust Shot"],
  "full-shot": ["풀샷", "Full Shot"],
  "high-angle": ["하이 앵글", "High Angle"],
  "low-angle": ["로우 앵글", "Low Angle"],
});

const FRAMING_SVG_SHAPES: Readonly<Record<ContiFramingPreset, ReactNode>> = {
  "close-up": (
    <>
      <path d="M12 10h8M12 10v8M52 10h-8M52 10v8M12 34h8M12 34v-8M52 34h-8M52 34v-8" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.3" />
      <ellipse cx="32" cy="23" rx="11" ry="13" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
      <path d="M25 21h4M35 21h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  "bust-shot": (
    <>
      <circle cx="32" cy="15" r="6" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M19 41c0-9 5.8-15 13-15s13 6 13 15" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
      <line x1="6" y1="26" x2="58" y2="26" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="2.5 2.5" />
    </>
  ),
  "full-shot": (
    <>
      <line x1="8" y1="36" x2="56" y2="36" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
      <circle cx="32" cy="11" r="3.5" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.4" />
      <path d="M27 17h10l-1.5 11h-7L27 17ZM29.5 28v8M34.5 28v8" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  "high-angle": (
    <>
      <path d="M10 9l22 8 22-8" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.3" />
      <path d="M15 36l8-11h18l8 11" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.2" strokeDasharray="2 2" />
      <circle cx="32" cy="24" r="4" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
      <path d="M26 35c1-4 3-6 6-6s5 2 6 6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
  "low-angle": (
    <>
      <path d="M8 38l16-14M56 38L40 24" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
      <circle cx="32" cy="10" r="3.8" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.4" />
      <path d="M24 39l4-24h8l4 24" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
};

function resolveContiFramingPreset(
  shotAngle: string,
  silhouette: ShotSilhouetteKind,
): ContiFramingPreset {
  const lower = shotAngle.toLowerCase();
  if (/하이\s*앵글|부감|탑뷰|top[- ]?down|high[- ]?angle|overhead/u.test(lower)) return "high-angle";
  if (/로우\s*앵글|앙각|low[- ]?angle/u.test(lower) || silhouette === "low-angle-hero") return "low-angle";
  if (/클로즈업|접사|close[- ]?up|macro|extreme/u.test(lower) || silhouette === "closeup-emotion") return "close-up";
  if (/풀샷|전신|전경|와이드|full[- ]?shot|wide|establishing/u.test(lower) || silhouette === "wide-establishing" || silhouette === "full-bleed-reveal") {
    return "full-shot";
  }
  return "bust-shot";
}

function summarizeContiScrollDensity(audit: BlueprintScrollContiAudit): ContiScrollDensitySummary {
  if (audit.cuts.length === 0) {
    return { averageGapPx: 0, averageCutHeightPx: 0, whitespaceRatioPercent: 0, densityTier: "balanced", overflowCutCount: 0 };
  }
  const totalGapPx = audit.cuts.reduce((sum, item) => sum + item.scrollGapAfterPx, 0);
  const totalCutHeightPx = audit.cuts.reduce((sum, item) => sum + item.estimatedHeightPx, 0);
  const whitespaceRatioPercent = Math.round((totalGapPx / Math.max(1, totalGapPx + totalCutHeightPx)) * 100);
  const densityTier = whitespaceRatioPercent < 16 ? "compressed" : whitespaceRatioPercent > 28 ? "airy" : "balanced";
  return {
    averageGapPx: Math.round(totalGapPx / audit.cuts.length),
    averageCutHeightPx: Math.round(totalCutHeightPx / audit.cuts.length),
    whitespaceRatioPercent,
    densityTier,
    overflowCutCount: audit.overlongCutIds.length,
  };
}

function buildSmoothCurvePath(points: readonly { readonly x: number; readonly y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  return points.reduce((acc, curr, idx) => {
    if (idx === 0) return `M ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    const prev = points[idx - 1];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    return `${acc} C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }, "");
}

export function ProContiRhythmVisualizer({
  cuts,
  audit,
  locale,
  selectedCutId,
  onSelectCut,
  compact = false,
  className,
}: ProContiRhythmVisualizerProps) {
  const [internalCutId, setInternalCutId] = useState<string | null>(cuts[0]?.id ?? null);
  const ko = locale === "ko";
  const activeCutId = selectedCutId ?? internalCutId ?? cuts[0]?.id ?? null;
  const density = summarizeContiScrollDensity(audit);
  const diagById = new Map<string, BlueprintCutScrollDiagnostic>(audit.cuts.map((item) => [item.cutId, item]));
  const width = 360;
  const height = 92;
  const padX = 24;
  const padY = 14;
  const chartPoints = audit.cuts.map((item, index) => {
    const x = audit.cuts.length <= 1 ? width / 2 : padX + (index / (audit.cuts.length - 1)) * (width - padX * 2);
    const clamped = Math.max(10, Math.min(100, item.tensionScore));
    const y = height - padY - ((clamped - 10) / 90) * (height - padY * 2);
    return { x, y, cutId: item.cutId, index: item.index };
  });
  const linePath = buildSmoothCurvePath(chartPoints);
  const areaPath = chartPoints.length > 0
    ? `${linePath} L ${chartPoints[chartPoints.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${chartPoints[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
    : "";
  const activeCut = cuts.find((item) => item.id === activeCutId) ?? cuts[0];
  const activeDiag = activeCut ? diagById.get(activeCut.id) ?? audit.cuts[0] : undefined;
  const densityLabel =
    density.densityTier === "compressed" ? (ko ? "밀집 스크롤" : "Tight Scroll")
      : density.densityTier === "airy" ? (ko ? "여운 확장" : "Airy Scroll") : ko ? "균형 호흡" : "Balanced Flow";
  const densityAdvice =
    density.densityTier === "compressed"
      ? ko ? "컷 사이 여백을 150px 이상 확보하면 모바일 스크롤 호흡이 편안해집니다." : "Increase panel gutters above 150px for smoother vertical reading cadence."
      : density.densityTier === "airy"
        ? ko ? "여백 비중이 넓습니다. 절정 컷 직전에 좁은 리액션 컷을 두면 몰입이 유지됩니다." : "Wide whitespace ratio detected; add a tight reaction cut before climax panels."
        : ko ? "모바일 375px 기준 세로 스크롤 여백과 감정 곡선 완급이 균형을 이룹니다." : "Vertical scroll gutter ratio and emotional pacing are well balanced at 375px.";

  return (
    <section data-conti-rhythm-visualizer="true" className={cn("rounded-2xl border border-line bg-panel/90 p-3.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-fg [word-break:keep-all]">
            {ko ? "컷 구도 · 감정 곡선 · 스크롤 호흡 진단" : "Panel Framing, Emotion Curve & Scroll Breathing"}
          </p>
          <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
            {ko ? "5종 구도 실루엣과 긴장도 곡선, 여백 밀도를 한 화면에서 점검합니다." : "Inspect 5 camera silhouettes, tension spline, and vertical scroll spacing."}
          </p>
        </div>
        <span
          data-conti-density-tier={density.densityTier}
          className={cn(
            "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums",
            density.densityTier === "balanced" ? "border-line bg-raised text-fg" : "border-warn/40 bg-warn/10 text-warn",
          )}
        >
          {densityLabel} · {density.whitespaceRatioPercent}%
        </span>
      </div>
      <div className={cn("mt-3 grid gap-3", compact ? "grid-cols-1" : "lg:grid-cols-[1.2fr_0.9fr]")}>
        <div className="rounded-xl border border-line bg-canvas/80 p-2.5">
          <div className="flex items-center justify-between text-xs text-fg-2">
            <span>{ko ? "감정 · 긴장도 곡선" : "Emotion & Tension Curve"}</span>
            <span className="tabular-nums">
              {ko ? `총 ${audit.cuts.length}컷 · 약 ${audit.estimatedReadSeconds}초` : `${audit.cuts.length} cuts · ~${audit.estimatedReadSeconds}s`}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={ko ? "회차 컷별 감정 및 긴장도 SVG 곡선 차트" : "Per-cut emotion and tension SVG curve chart"}
            className="mt-2 h-24 w-full text-accent"
          >
            <line x1={padX} y1={24} x2={width - padX} y2={24} stroke="currentColor" strokeOpacity="0.14" strokeDasharray="3 3" />
            <line x1={padX} y1={50} x2={width - padX} y2={50} stroke="currentColor" strokeOpacity="0.14" strokeDasharray="3 3" />
            <line x1={padX} y1={76} x2={width - padX} y2={76} stroke="currentColor" strokeOpacity="0.14" />
            {areaPath ? <path d={areaPath} fill="currentColor" fillOpacity="0.12" /> : null}
            {linePath ? <path d={linePath} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /> : null}
            {chartPoints.map((pt) => {
              const isSelected = pt.cutId === activeCutId;
              return (
                <g key={pt.cutId}>
                  <circle cx={pt.x} cy={pt.y} r={isSelected ? 5 : 3.4} fill="currentColor" fillOpacity={isSelected ? 1 : 0.72} />
                  <text x={pt.x} y={height - 2} textAnchor="middle" fontSize="10" fill="currentColor" opacity={isSelected ? 0.95 : 0.65}>#{pt.index}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <div data-conti-density-panel="true" className="rounded-xl border border-line bg-canvas/80 p-2.5">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              [ko ? "평균 여백" : "Avg Gutter", `${density.averageGapPx}px`],
              [ko ? "여백 비율" : "Air Ratio", `${density.whitespaceRatioPercent}%`],
              [ko ? "대사 과밀" : "Tight Text", `${density.overflowCutCount}${ko ? "컷" : " cuts"}`],
            ].map(([label, val]) => (
              <div key={label} className="rounded-lg bg-panel px-2 py-1.5">
                <div className="text-xs text-fg-2">{label}</div>
                <div className="mt-0.5 text-sm font-semibold text-fg tabular-nums">{val}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{densityAdvice}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {cuts.map((cut) => {
          const diag = diagById.get(cut.id);
          const preset = resolveContiFramingPreset(cut.shotAngle, diag?.silhouette ?? "medium-two-shot");
          const [presetKo, presetEn] = FRAMING_LABELS[preset];
          const isSelected = cut.id === activeCutId;
          return (
            <button
              key={cut.id}
              type="button"
              data-conti-cut-card={cut.id}
              data-conti-framing={preset}
              aria-pressed={isSelected}
              onClick={() => { setInternalCutId(cut.id); onSelectCut?.(cut.id); }}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors [word-break:keep-all]",
                isSelected ? "border-accent bg-accent/10 text-fg" : "border-line bg-canvas/80 text-fg-2 hover:bg-raised",
              )}
            >
              <svg viewBox="0 0 64 44" className="h-9 w-12 shrink-0 text-fg-2" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="60" height="40" rx="5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.4" />
                {FRAMING_SVG_SHAPES[preset]}
              </svg>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1 text-xs font-semibold tabular-nums text-fg">
                  <span>#{cut.index}</span>
                  <span>T{diag?.tensionScore ?? 50}</span>
                </div>
                <div className="truncate text-xs text-fg-2">{ko ? presetKo : presetEn}</div>
                <div className="text-xs text-fg-3 tabular-nums">+{diag?.scrollGapAfterPx ?? 120}px</div>
              </div>
            </button>
          );
        })}
      </div>
      {activeCut && activeDiag ? (
        <div data-conti-selected-cut-detail={activeCut.id} className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-raised/70 px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">
          <span><strong className="text-fg">#{activeCut.index}</strong> · {activeCut.shotAngle}</span>
          <span className="tabular-nums text-fg-2">
            {ko ? `권장 말풍선 ${activeDiag.recommendedBubbleCount}개 (${activeDiag.dialogueCharCount}/${activeDiag.balloonBudgetLimit}자)` : `${activeDiag.recommendedBubbleCount} bubbles (${activeDiag.dialogueCharCount}/${activeDiag.balloonBudgetLimit} chars)`}
          </span>
        </div>
      ) : null}
    </section>
  );
}
