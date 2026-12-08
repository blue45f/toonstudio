import { CornerDownRight, Layers, ScanLine, Spline } from "lucide-react";

export interface StudioVectorDrawingVisualDiagramsProps {
  readonly focusPanel?: "brush" | "core";
  readonly dabCount?: number;
  readonly widenedEndWidth?: number;
  readonly filledPixels?: number;
  readonly symmetryAxes?: number;
  readonly gutterPx?: number;
}

/** 벡터 곡선 보정(모서리 보존)과 참조 레이어 빈틈 닫기 채움을 시각화하는 다이어그램 묶음. */
export function StudioVectorDrawingVisualDiagrams({
  focusPanel = "brush",
  dabCount = 12,
  widenedEndWidth = 6.5,
  filledPixels = 256,
  symmetryAxes = 6,
  gutterPx = 12,
}: StudioVectorDrawingVisualDiagramsProps) {
  const strokeEndPx = widenedEndWidth.toFixed(1);
  const gapSpan = Math.min(18, Math.max(8, 6 + Math.round(gutterPx / 2)));

  return (
    <div
      data-testid="studio-vector-drawing-diagrams"
      data-diagram-focus={focusPanel}
      className="grid grid-cols-1 gap-2.5 md:grid-cols-2"
    >
      <figure className="rounded-lg border border-line/70 bg-card p-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
            <Spline className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>벡터 선 보정 · 모서리 보존</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-fg-2 tabular-nums">
            <CornerDownRight className="size-3 shrink-0 text-good" aria-hidden="true" />
            <span>5.0px → {strokeEndPx}px · 찍힘 {dabCount}회</span>
          </span>
        </div>
        <svg
          viewBox="0 0 220 74"
          role="img"
          aria-label={`벡터 곡선 보정 및 모서리 보존 미리보기: 선 끝 굵기 ${strokeEndPx}픽셀, 찍힘 ${dabCount}회`}
          className="h-16 w-full rounded border border-line/60 bg-panel"
        >
          <path
            d="M 14 54 L 38 40 L 66 20 L 96 14 L 116 32 L 138 56 L 172 34 L 204 20"
            fill="none"
            stroke="var(--color-line-strong)"
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          <path
            d="M 14 54 C 44 46, 68 16, 110 22 L 136 52 C 154 50, 178 30, 204 20"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line x1={92} y1={22} x2={126} y2={22} stroke="var(--color-good)" strokeWidth={1} />
          <circle cx={110} cy={22} r={3.2} fill="var(--color-card)" stroke="var(--color-good)" strokeWidth={1.6} />
          <polygon points="136,47 141,52 136,57 131,52" fill="var(--color-good)" />
          <text x={14} y={14} fill="var(--color-fg-2)" fontSize={8.5}>
            곡선 스무딩
          </text>
          <text x={142} y={66} fill="var(--color-good)" fontSize={8.5}>
            모서리 꺾임 유지
          </text>
        </svg>
      </figure>

      <figure className="rounded-lg border border-line/70 bg-card p-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
            <Layers className="size-3.5 shrink-0 text-cool" aria-hidden="true" />
            <span>참조 레이어 · 빈틈 닫기 채움</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-fg-2 tabular-nums">
            <ScanLine className="size-3 shrink-0 text-warn" aria-hidden="true" />
            <span>채움 {filledPixels}px · 대칭 {symmetryAxes}축</span>
          </span>
        </div>
        <svg
          viewBox="0 0 220 74"
          role="img"
          aria-label={`참조 레이어 및 빈틈 닫기 채움 미리보기: 채움 ${filledPixels}픽셀, 대칭 ${symmetryAxes}축, 컷 간격 ${gutterPx}픽셀`}
          className="h-16 w-full rounded border border-line/60 bg-panel"
        >
          <rect
            x={16}
            y={12}
            width={76}
            height={50}
            rx={6}
            fill="var(--color-cool)"
            fillOpacity={0.18}
            stroke="var(--color-fg-2)"
            strokeWidth={1.5}
          />
          <path
            d={`M 92 20 L 92 14 C 92 12, 90 12, 86 12 L 22 12 M 92 ${20 + gapSpan} L 92 56`}
            fill="none"
            stroke="var(--color-fg)"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <line
            x1={92}
            y1={20}
            x2={92}
            y2={20 + gapSpan}
            stroke="var(--color-warn)"
            strokeWidth={2}
            strokeDasharray="2.5 2"
          />
          <circle cx={54} cy={37} r={7} fill="var(--color-cool)" fillOpacity={0.4} stroke="var(--color-cool)" strokeWidth={1.4} />
          <rect x={116} y={14} width={90} height={20} rx={4} fill="var(--color-accent)" fillOpacity={0.14} stroke="var(--color-accent)" strokeWidth={1.2} />
          <rect x={116} y={40} width={90} height={20} rx={4} fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth={1.2} />
          <text x={123} y={27} fill="var(--color-fg)" fontSize={8.5}>
            선화 참조 레이어
          </text>
          <text x={123} y={53} fill="var(--color-fg-2)" fontSize={8.5}>
            채움 확장 · 간격 {gutterPx}px
          </text>
        </svg>
      </figure>
    </div>
  );
}
