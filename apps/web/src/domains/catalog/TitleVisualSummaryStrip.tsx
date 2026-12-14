import { ArrowRight, PenLine, Star } from "lucide-react";
import type { CSSProperties } from "react";

import { GenreSpectrum } from "@/shared/components/ui/spectrum-bar";
import { genreBorder, genreColor, genreTint } from "@/shared/lib/genre-color";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import type { ThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";
import type { Title } from "@/shared/lib/types";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const bi = (ko: string, en: string): string =>
  translateBilingualValueForActiveLocale("TitleVisualSummaryStrip", ko, en);

const TEMPLATE_EN_LABELS: Readonly<Record<ThreeCutRemixBlueprint["templateId"], string>> = {
  "action-climax": "Action Climax 3-Cut",
  "romance-beat": "Romance Beat 3-Cut",
  "mystery-reveal": "Mystery Reveal 3-Cut",
  "slice-of-life": "Slice-of-Life 3-Cut",
};

const PANEL_EN_ROLES: Readonly<Record<ThreeCutRemixBlueprint["templateId"], readonly [string, string, string]>> = {
  "action-climax": ["Tension buildup", "Impact beat", "Aftermath gaze"],
  "romance-beat": ["Crossing glances", "Silent breath", "Emotion close-up"],
  "mystery-reveal": ["Clue spotted", "Quiet shadow", "Reveal cut"],
  "slice-of-life": ["Scene intro", "Reaction beat", "Closing mood"],
};

const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface TitleVisualSummaryStripProps {
  readonly title: Title;
  readonly reviewAvg: number;
  readonly reviewCount: number;
  readonly estimated: boolean;
  readonly remixBlueprint: ThreeCutRemixBlueprint;
}

/**
 * 작품 상세 히어로 직하단 시각 요약 리본:
 * 1) 평점 분포 미니 바 2) 완독률 원형 SVG 링 3) 3컷 연출 브리지 미니 3-패널 SVG 다이어그램.
 */
export function TitleVisualSummaryStrip({
  title,
  reviewAvg,
  reviewCount,
  estimated,
  remixBlueprint,
}: TitleVisualSummaryStripProps) {
  useBilingualI18nRevision();
  const primaryGenre = title.genres[0] ?? "드라마";
  const pigment = genreColor(primaryGenre, 0.7);
  const pigmentSoft = genreTint(primaryGenre, 0.14);
  const pigmentBorder = genreBorder(primaryGenre, 0.42);
  const dist = title.stats.ratingDist.length === 5 ? title.stats.ratingDist : [0, 0, 0, 0, 0];
  const distTotal = Math.max(1, dist.reduce((acc, value) => acc + value, 0));
  const completionPct = Math.max(0, Math.min(100, Math.round(title.stats.completionRate)));
  const bingeScore = Math.max(0, Math.min(100, Math.round(title.stats.bingeIndex)));
  const ringOffset = RING_CIRCUMFERENCE * (1 - completionPct / 100);
  const templateLabel = bi(remixBlueprint.templateNameKo, TEMPLATE_EN_LABELS[remixBlueprint.templateId]);
  const enRoles = PANEL_EN_ROLES[remixBlueprint.templateId];
  const cardVars = {
    "--spectrum-domain-pigment": pigment,
    "--spectrum-domain-pigment-soft": pigmentSoft,
    "--spectrum-domain-pigment-border": pigmentBorder,
  } as CSSProperties;

  const panelHeights = remixBlueprint.panels.map((panel) => Math.max(16, Math.round(panel.heightRatio * 76)));
  const panelRects = remixBlueprint.panels.map((panel, index) => {
    const y = panelHeights.slice(0, index).reduce((acc, height) => acc + height + 4, 4);
    return { panel, index, y, height: panelHeights[index] ?? 20 };
  });

  return (
    <section
      aria-label={bi("작품 핵심 시각 요약", "Visual title summary")}
      data-testid="title-visual-summary-strip"
      className="mt-4 grid gap-3 md:grid-cols-3"
    >
      <div style={cardVars} data-testid="title-summary-rating-bars" className="atelier-chromatic-card flex flex-col justify-between gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            <Star size={14} strokeWidth={1.7} aria-hidden="true" style={{ color: pigment }} />
            {bi("평점 분포", "Rating spread")}
          </span>
          <span className="font-display text-sm font-bold tabular-nums text-fg">
            {reviewAvg.toFixed(1)}
            <span className="ml-1 text-xs font-normal text-fg-3">
              {estimated ? `≈${formatCount(reviewCount)}` : formatCount(reviewCount)}
            </span>
          </span>
        </div>
        <div className="space-y-1.5" role="list" aria-label={bi("별점별 비율", "Score breakdown by star")}>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = dist[star - 1] ?? 0;
            const pct = Math.round((count / distTotal) * 100);
            return (
              <div key={star} role="listitem" className="grid grid-cols-[1.5rem_minmax(0,1fr)_2.25rem] items-center gap-2 text-xs">
                <span className="font-display font-semibold tabular-nums text-fg-2">{star}★</span>
                <span className="h-2 overflow-hidden rounded-full bg-panel" aria-hidden="true">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.max(pct, count > 0 ? 6 : 0)}%`,
                      backgroundColor: star >= 4 ? pigment : "var(--color-line-strong)",
                    }}
                  />
                </span>
                <span className="text-right font-display tabular-nums text-fg-3">{pct}%</span>
              </div>
            );
          })}
        </div>
      </div>

      <div style={cardVars} data-testid="title-summary-completion-ring" className="atelier-chromatic-card flex flex-col justify-between gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-fg [word-break:keep-all]">{bi("완독률 · 몰입 리듬", "Completion & binge pace")}</span>
          <span
            className="rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums text-fg"
            style={{ borderColor: pigmentBorder, backgroundColor: pigmentSoft }}
          >
            {formatI18nTemplate(bi("몰입 {v0}", "Binge {v0}"), { v0: String(bingeScore) })}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <div className="relative grid size-[76px] shrink-0 place-items-center">
            <svg viewBox="0 0 76 76" className="size-[76px] -rotate-90" aria-hidden="true">
              <circle cx="38" cy="38" r={RING_RADIUS} fill="none" stroke="var(--color-line)" strokeWidth="6" />
              <circle
                cx="38"
                cy="38"
                r={RING_RADIUS}
                fill="none"
                stroke={pigment}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute font-display text-base font-bold tabular-nums text-fg">{completionPct}%</span>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bi("끝까지 읽은 독자 비율과 연속 정주행 흐름을 함께 봐요.", "Tracks reader finish rate alongside episode binge momentum.")}
            </p>
            <GenreSpectrum genres={title.genres} height={5} />
          </div>
        </div>
      </div>

      <div style={cardVars} data-testid="title-summary-three-cut-diagram" className="atelier-chromatic-card flex flex-col justify-between gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            <PenLine size={14} strokeWidth={1.7} aria-hidden="true" style={{ color: pigment }} />
            {bi("3컷 연출 브리지", "3-cut pacing bridge")}
          </span>
          <span className="text-xs font-medium text-fg-3 [word-break:keep-all]">{templateLabel}</span>
        </div>
        <div className="flex items-center gap-3">
          <svg
            viewBox="0 0 72 92"
            width={72}
            height={92}
            role="img"
            aria-label={bi("3컷 세로 패널 리듬 도식", "3-panel vertical pacing diagram")}
            className="h-[84px] w-[66px] shrink-0 rounded-lg border border-line bg-panel p-1"
          >
            {panelRects.map(({ panel, index, y, height }) => {
              const isMid = index === 1;
              return (
                <g key={panel.index}>
                  <rect
                    x={4}
                    y={y}
                    width={64}
                    height={height}
                    rx={3}
                    fill={isMid ? pigmentSoft : "var(--color-card)"}
                    stroke={isMid ? pigment : "var(--color-line-strong)"}
                    strokeWidth={isMid ? 1.5 : 1}
                  />
                  {remixBlueprint.templateId === "action-climax" && isMid ? (
                    <line x1={10} y1={y + height - 4} x2={62} y2={y + 4} stroke={pigment} strokeWidth={1.2} strokeDasharray="3 2" />
                  ) : null}
                  <text x={10} y={y + 12} fill="var(--color-fg-2)" fontSize="8" fontWeight="700">0{panel.index}</text>
                </g>
              );
            })}
          </svg>
          <ol className="min-w-0 flex-1 space-y-1 text-xs text-fg-2">
            {remixBlueprint.panels.map((panel, index) => (
              <li key={panel.index} className="flex items-baseline gap-1.5 [word-break:keep-all]">
                <span className="font-display font-bold tabular-nums" style={{ color: pigment }}>0{panel.index}</span>
                <span className="truncate text-fg">{bi(panel.roleKo, enRoles[index] ?? "Beat")}</span>
              </li>
            ))}
          </ol>
        </div>
        <Link
          href={remixBlueprint.studioLaunchHref}
          className="ink-arrow inline-flex min-h-11 items-center justify-between rounded-lg border px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised [word-break:keep-all]"
          style={{ borderColor: pigmentBorder, backgroundColor: pigmentSoft }}
        >
          <span>{bi("이 3컷 리듬으로 원고 열기", "Open 3-cut rhythm in Studio")}</span>
          <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
