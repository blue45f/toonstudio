/**
 * P2P 개인 GPU · 원격 렌더 3축 비교 SVG 다이어그램 컴포넌트.
 *
 * - 브라우저 로컬 실행(`/devices` 포함)은 현재 구현, WebRTC STUN + MLS/SFrame E2EE·
 *   64 KB FastCDC 타일 오프로드와 월 기본 크레딧 안전핀은 향후 목표(Target)로 구분한다.
 * - 키보드 포커스 가능한 스크롤 래퍼(`tabIndex={0} role="region"`)와 `<title>`/`<desc>` 제공.
 */

import { useId, type ReactElement } from "react";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  ECOSYSTEM_STATUS_LABELS,
  P2P_GPU_COMPARISON_ENTRIES,
  type EcosystemStatusKind,
} from "./ecosystem-benchmark-data";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";

const COPY = {
  ko: {
    title: "P2P 개인 GPU · 원격 렌더 3축 비교 (보안 · 전송 구조 · 비용 안전핀)",
    note: "브라우저 로컬 실행과 `/devices` 보조기기 허브는 현재 구현이며, WebRTC STUN + MLS/SFrame E2EE·64 KB FastCDC 타일 오프로드와 월 기본 크레딧 안전핀은 향후 목표 단계로 구분 표기합니다.",
    regionAria: "P2P 개인 GPU 3축 비교 차트 스크롤 영역",
    axisSecurity: "NDA·종단간 보안",
    axisTransport: "구조화 데이터 전송",
    axisCost: "비용 예측·안전핀",
  },
  en: {
    title: "P2P Personal GPU & Remote Render 3-Axis Comparison",
    note: "Local browser execution and `/devices` peripheral hub are Current; WebRTC STUN + MLS/SFrame E2EE, 64 KB FastCDC tile passes and monthly base-credit safety caps are clearly labeled as Target.",
    regionAria: "Scrollable 3-axis P2P home GPU comparison chart",
    axisSecurity: "NDA & E2EE Security",
    axisTransport: "Structured Transport",
    axisCost: "Cost Predictability",
  },
} as const;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}

function statusBadgeClass(status: EcosystemStatusKind): string {
  if (status === "current") return "eb-badge eb-badge-current";
  if (status === "in-progress") return "eb-badge eb-badge-in-progress";
  if (status === "competitor-strength") return "eb-badge eb-badge-competitor-strength";
  return "eb-badge eb-badge-target";
}

function statusSymbol(status: EcosystemStatusKind): string {
  if (status === "current") return "●";
  if (status === "in-progress") return "◐";
  if (status === "competitor-strength") return "★";
  return "◎";
}

export function P2pGpuComparisonChartView(props: { readonly locale: "ko" | "en" }): ReactElement {
  const { locale } = props;
  const copy = COPY[locale];
  const uid = useId();
  const rowHeight = 64;
  const topPad = 42;
  const labelWidth = 198;
  const barMax = 290;
  const svgWidth = labelWidth + barMax + 64;
  const svgHeight = topPad + P2P_GPU_COMPARISON_ENTRIES.length * rowHeight + 18;
  const p2pAria =
    locale === "en"
      ? "3-axis P2P home GPU and remote render comparison across NDA security, structured transport and cost predictability"
      : "P2P 개인 GPU 및 원격 렌더 3축 비교 SVG 다이어그램";

  return (
    <div data-testid="ecosystem-p2p-view" className="space-y-5">
      <div className="space-y-1.5">
        <h3 className="eb-ink text-lg font-bold tracking-tight sm:text-xl">{copy.title}</h3>
        <p className="eb-muted text-xs leading-6 sm:text-sm">{copy.note}</p>
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 P2P 비교 차트를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1). */}
      <div tabIndex={0} role="region" aria-label={copy.regionAria} className="eb-svg-frame eb-scroll-panel overflow-x-auto rounded-2xl p-4">
        <svg
          data-testid="ecosystem-p2p-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={p2pAria}
          aria-describedby={`${uid}-p2p-desc`}
          className="block h-auto min-w-[36rem] w-full"
        >
          <title>{p2pAria}</title>
          <desc id={`${uid}-p2p-desc`}>{copy.note}</desc>
          <g transform={`translate(${labelWidth}, 16)`}>
            <rect x={0} y={-5} width={10} height={10} rx={2} fill="var(--eb-forest)" />
            <text x={15} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.axisSecurity}</text>
            <rect x={122} y={-5} width={10} height={10} rx={2} fill="var(--eb-slate)" />
            <text x={137} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.axisTransport}</text>
            <rect x={246} y={-5} width={10} height={10} rx={2} fill="var(--eb-amber)" />
            <text x={261} y={0} fill="var(--eb-ink)" fontSize="10.5" fontWeight="700" dominantBaseline="middle">{copy.axisCost}</text>
          </g>

          {P2P_GPU_COMPARISON_ENTRIES.map((entry, idx) => {
            const y = topPad + idx * rowHeight;
            const isTs = entry.id === "toonstudio-p2p";
            const nameLines = wrapSvgText(pick(entry.name, locale), { maxWidth: labelWidth - 18, fontSize: 11, maxLines: 2, bold: true });
            const bars = [
              { score: entry.securityScore, fill: "var(--eb-forest)", offsetY: 4 },
              { score: entry.dataEfficiencyScore, fill: "var(--eb-slate)", offsetY: 20 },
              { score: entry.costPredictabilityScore, fill: "var(--eb-amber)", offsetY: 36 },
            ];
            return (
              <g key={entry.id} data-testid={`p2p-row-${entry.id}`}>
                <text
                  x={labelWidth - 12}
                  y={y + 24 - ((nameLines.length - 1) * 13) / 2}
                  fill={isTs ? "var(--eb-forest)" : "var(--eb-ink)"}
                  fontSize="11"
                  fontWeight="700"
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {nameLines.map((line, lIdx) => (
                    <tspan key={`${entry.id}-${lIdx}`} x={labelWidth - 12} dy={lIdx === 0 ? 0 : 13}>{line}</tspan>
                  ))}
                </text>
                {bars.map((bar, bIdx) => (
                  <g key={`${entry.id}-bar-${bIdx}`}>
                    <rect x={labelWidth} y={y + bar.offsetY} width={barMax} height={11} rx={3} fill="var(--eb-linen)" />
                    <rect x={labelWidth} y={y + bar.offsetY} width={Math.max(6, Math.round((barMax * bar.score) / 100))} height={11} rx={3} fill={bar.fill} />
                    <text x={labelWidth + barMax + 8} y={y + bar.offsetY + 5.5} fill="var(--eb-ink-muted)" fontSize="10" fontWeight="700" dominantBaseline="middle">{bar.score}</text>
                  </g>
                ))}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {P2P_GPU_COMPARISON_ENTRIES.map((entry) => (
          <article key={entry.id} className="eb-card rounded-2xl p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="eb-ink text-sm font-bold">{pick(entry.name, locale)}</h4>
              <span className={statusBadgeClass(entry.status)}>
                <span aria-hidden="true">{statusSymbol(entry.status)}</span>
                {pick(ECOSYSTEM_STATUS_LABELS[entry.status], locale)}
              </span>
            </div>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.axisSecurity}: </strong>{pick(entry.securityNote, locale)}</p>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.axisTransport}: </strong>{pick(entry.transportNote, locale)}</p>
            <p className="eb-muted leading-5"><strong className="eb-ink">{copy.axisCost}: </strong>{pick(entry.costNote, locale)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
