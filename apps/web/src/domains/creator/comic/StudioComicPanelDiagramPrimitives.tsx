import {
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartVertical,
  Frame,
  Maximize2,
  Scissors,
  Wind,
  Zap,
} from "lucide-react";

import type { StudioWebtoonCutAlignMode } from "../canvas/studio-frame-cut-production";
import type { FocusLinesEl, FrameEl, SpeedLinesEl } from "../studio-element-model";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioComicEffectPreviewDiagramProps {
  readonly selected: FocusLinesEl | SpeedLinesEl | FrameEl;
  readonly panelGutter: number;
  readonly panelSplitRatio: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildFocusRays(centerX: number, centerY: number, innerRadius: number, count: number) {
  const rayTotal = clamp(Math.round(count / 8), 8, 22);
  const outerRadius = 56;
  const rays: Array<{ x1: number; y1: number; x2: number; y2: number; key: number }> = [];
  for (let i = 0; i < rayTotal; i += 1) {
    const angle = (i / rayTotal) * Math.PI * 2;
    const x1 = Math.max(2, centerX + Math.cos(angle) * innerRadius);
    const y1 = Math.max(2, centerY + Math.sin(angle) * innerRadius);
    const x2 = clamp(centerX + Math.cos(angle) * outerRadius, 2, 198);
    const y2 = clamp(centerY + Math.sin(angle) * outerRadius, 2, 62);
    rays.push({ x1, y1, x2, y2, key: i });
  }
  return rays;
}

/** 컷·집중선·속도선 인스펙터 상단의 실시간 효과 및 분할 여백 미리보기 다이어그램. */
export function StudioComicEffectPreviewDiagram({
  selected,
  panelGutter,
  panelSplitRatio,
}: StudioComicEffectPreviewDiagramProps) {
  const bt = useBilingual("studio.comicPreview");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  if (selected.type === "focusLines") {
    const lineCount = selected.lineCount ?? 80;
    const innerPx = selected.innerRadius ?? 100;
    const strokeW = clamp((selected.strokeWidth ?? 2.5) * 0.45, 0.8, 3.0);
    const cx = 42 + clamp(selected.centerXRatio ?? 0.5, 0.15, 0.85) * 116;
    const cy = 10 + clamp(selected.centerYRatio ?? 0.5, 0.2, 0.8) * 44;
    const innerR = clamp(innerPx / 14, 7, 20);
    const rays = buildFocusRays(cx, cy, innerR, lineCount);

    return (
      <figure data-studio-comic-preview="focusLines" className="rounded-lg border border-line/70 bg-card/65 p-2">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
            <Zap className="size-3.5 text-accent" aria-hidden="true" />
            <span>{bt("방사형 집중선 밀도", "Focus line density")}</span>
          </span>
          <span className="tabular-nums text-[11px] text-fg-2">
            {say("{count}선 · 반경 {radius}px", "{count} lines · radius {radius}px", { count: lineCount, radius: innerPx })}
          </span>
        </div>
        <svg
          viewBox="0 0 200 64"
          role="img"
          aria-label={say("집중선 {count}개, 내부 반경 {radius}픽셀 미리보기", "Preview of {count} focus lines, inner radius {radius} pixels", { count: lineCount, radius: innerPx })}
          className="h-14 w-full rounded border border-line/60 bg-panel"
        >
          {rays.map((ray) => (
            <line key={ray.key} x1={ray.x1} y1={ray.y1} x2={ray.x2} y2={ray.y2} stroke="var(--color-accent)" strokeWidth={strokeW} strokeLinecap="round" strokeOpacity={0.82} />
          ))}
          <circle cx={cx} cy={cy} r={innerR} fill="var(--color-card)" fillOpacity={0.92} stroke="var(--color-line-strong)" strokeWidth={1} strokeDasharray="3 2" />
          <circle cx={cx} cy={cy} r={2.2} fill="var(--color-accent)" />
        </svg>
      </figure>
    );
  }

  if (selected.type === "speedLines") {
    const direction = selected.direction ?? "horizontal";
    const lineCount = selected.lineCount ?? 50;
    const strokeW = clamp((selected.strokeWidth ?? 2.5) * 0.45, 0.8, 3.0);
    const streakTotal = clamp(Math.round(lineCount / 12), 4, 9);
    const indices = Array.from({ length: streakTotal }, (_, index) => index);

    return (
      <figure data-studio-comic-preview="speedLines" className="rounded-lg border border-line/70 bg-card/65 p-2">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
            <Wind className="size-3.5 text-cool" aria-hidden="true" />
            <span>{direction === "vertical" ? bt("세로 낙하 속도선", "Vertical speed lines") : bt("가로 질주 속도선", "Horizontal speed lines")}</span>
          </span>
          <span className="tabular-nums text-[11px] text-fg-2">
            {say("{count}선 · 두께 {width}", "{count} lines · width {width}", { count: lineCount, width: (selected.strokeWidth ?? 2.5).toFixed(1) })}
          </span>
        </div>
        <svg
          viewBox="0 0 200 64"
          role="img"
          aria-label={direction === "vertical"
            ? say("세로 방향 속도선 {count}개 미리보기", "Preview of {count} vertical speed lines", { count: lineCount })
            : say("가로 방향 속도선 {count}개 미리보기", "Preview of {count} horizontal speed lines", { count: lineCount })}
          className="h-14 w-full rounded border border-line/60 bg-panel"
        >
          {indices.map((i) => {
            if (direction === "vertical") {
              const x = 18 + (i / Math.max(1, streakTotal - 1)) * 164;
              const top = i % 2 === 0 ? 6 : 12;
              const bot = i % 2 === 0 ? 58 : 50;
              return <line key={i} x1={x} y1={top} x2={x} y2={bot} stroke="var(--color-cool)" strokeWidth={strokeW} strokeLinecap="round" strokeOpacity={0.82} />;
            }
            const y = 10 + (i / Math.max(1, streakTotal - 1)) * 44;
            const left = i % 2 === 0 ? 12 : 24;
            const right = i % 2 === 0 ? 188 : 172;
            return <line key={i} x1={left} y1={y} x2={right} y2={y} stroke="var(--color-cool)" strokeWidth={strokeW} strokeLinecap="round" strokeOpacity={0.82} />;
          })}
        </svg>
      </figure>
    );
  }

  const ratio = clamp(panelSplitRatio, 20, 80);
  const gapPx = clamp(Math.round(panelGutter / 10), 2, 12);
  const vBoxW = 84;
  const vInnerW = vBoxW - gapPx;
  const leftW = Math.max(8, Math.round((vInnerW * ratio) / 100));
  const rightW = Math.max(8, vInnerW - leftW);
  const hBoxH = 48;
  const hInnerH = hBoxH - gapPx;
  const topH = Math.max(6, Math.round((hInnerH * ratio) / 100));
  const botH = Math.max(6, hInnerH - topH);

  return (
    <figure data-studio-comic-preview="frame" className="rounded-lg border border-line/70 bg-card/65 p-2">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
          <Frame className="size-3.5 text-accent" aria-hidden="true" />
          <span>{bt("컷 분할·여백 비율", "Cut split · gutter")}</span>
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-fg-2">
          <Scissors className="size-3 text-cool" aria-hidden="true" />
          <span>{bt("여백", "Gutter")} {panelGutter}px · {ratio}:{100 - ratio}</span>
        </span>
      </div>
      <svg
        viewBox="0 0 200 64"
        role="img"
        aria-label={say("세로 및 가로 컷 분할 비율 {first} 대 {second}, 여백 {gutter}픽셀 미리보기", "Preview of a {first} to {second} cut split, both ways, with a {gutter} pixel gutter", { first: ratio, second: 100 - ratio, gutter: panelGutter })}
        className="h-14 w-full rounded border border-line/60 bg-panel"
      >
        <rect x={8} y={8} width={leftW} height={48} rx={3} fill="var(--color-accent)" fillOpacity={0.18} stroke="var(--color-accent)" strokeWidth={1.2} />
        <rect x={8 + leftW + gapPx} y={8} width={rightW} height={48} rx={3} fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth={1.2} />
        <line x1={100} y1={10} x2={100} y2={54} stroke="var(--color-line)" strokeWidth={1} strokeDasharray="2 2" />
        <rect x={108} y={8} width={84} height={topH} rx={3} fill="var(--color-cool)" fillOpacity={0.18} stroke="var(--color-cool)" strokeWidth={1.2} />
        <rect x={108} y={8 + topH + gapPx} width={84} height={botH} rx={3} fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth={1.2} />
      </svg>
    </figure>
  );
}

/** 컷 빠른 정렬 버튼용 아이콘 배지. */
export function StudioCutQuickAlignIcon({ mode }: { readonly mode: StudioWebtoonCutAlignMode }) {
  if (mode === "left") return <AlignStartVertical className="size-3.5 shrink-0 text-fg-2" aria-hidden="true" />;
  if (mode === "center") return <AlignCenterVertical className="size-3.5 shrink-0 text-fg-2" aria-hidden="true" />;
  if (mode === "right") return <AlignEndVertical className="size-3.5 shrink-0 text-fg-2" aria-hidden="true" />;
  return <Maximize2 className="size-3.5 shrink-0 text-accent" aria-hidden="true" />;
}
