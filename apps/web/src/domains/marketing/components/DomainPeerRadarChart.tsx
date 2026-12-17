/**
 * 도메인 서비스 2~4종 다축 SVG 레이더(극좌표) 상호 비교 차트.
 *
 * - 외부 차트 라이브러리 없이 순수 SVG와 OKLCH 시맨틱 토큰(--dpb-*)만으로 렌더링한다.
 * - 피어 포커스(호버·클릭·키보드) 시 해당 폴리곤과 꼭짓점 수치를 강조하고, 축 포커스 시 하단 정밀 수치를 실시간 표시한다.
 * - 색상·선 패턴(dasharray)·꼭짓점 도형(● ■ ◆ ▲)과 sr-only 목록을 함께 제공해 접근성과 고대비를 보장한다.
 */

import { useId, useState, type ReactElement } from "react";

import {
  DOMAIN_SCORE_META,
  DOMAIN_SLOT_STYLES,
  computeDomainServiceAverage,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import "./domain-peer-radar.css";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";
import { cn } from "@/shared/lib/utils";

export interface DomainPeerRadarChartProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly titlePrefix: string;
  readonly descText: string;
}

const SLOT_DASH_PATTERNS = [undefined, "6 3", "2 3", "9 3 2 3"] as const;
const RING_LEVELS = [1, 2, 3, 4, 5] as const;

const COPY = {
  ko: {
    highlightGroupAria: "레이더 차트 강조 서비스 선택",
    showAll: "전체 겹쳐 보기",
    axisReadoutDefault: "축이나 서비스를 선택하면 0~5 상대 지수 상세를 강조해 봅니다.",
    focusedServiceHint: (name: string, avg: string) => `${name} 강조 중 · 평균 ${avg} / 5.0`,
    axisFocusPrefix: "선택 축",
  },
  en: {
    highlightGroupAria: "Spotlight a peer on the radar chart",
    showAll: "Show all peers",
    axisReadoutDefault: "Select or focus a peer or axis to spotlight exact 0–5 relative scores.",
    focusedServiceHint: (name: string, avg: string) => `Spotlighting ${name} · Avg ${avg} / 5.0`,
    axisFocusPrefix: "Focused axis",
  },
} as const;

function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  axisIdx: number,
  axisCount: number,
): { readonly x: number; readonly y: number } {
  const angle = -Math.PI / 2 + (axisIdx / Math.max(axisCount, 1)) * Math.PI * 2;
  return {
    x: Math.round((cx + Math.cos(angle) * radius) * 10) / 10,
    y: Math.round((cy + Math.sin(angle) * radius) * 10) / 10,
  };
}

function renderVertexMarker(
  slotIdx: number,
  cx: number,
  cy: number,
  fill: string,
  emphasize: boolean,
): ReactElement {
  const safe = slotIdx % 4;
  const r = emphasize ? 4.8 : 3.4;
  if (safe === 0) return <circle cx={cx} cy={cy} r={r} fill={fill} stroke="var(--dpb-card)" strokeWidth={1.4} />;
  if (safe === 1) {
    return (
      <rect
        x={cx - r}
        y={cy - r}
        width={r * 2}
        height={r * 2}
        rx={1.2}
        fill={fill}
        stroke="var(--dpb-card)"
        strokeWidth={1.4}
      />
    );
  }
  if (safe === 2) {
    const d = r + 0.9;
    return (
      <polygon
        points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`}
        fill={fill}
        stroke="var(--dpb-card)"
        strokeWidth={1.4}
      />
    );
  }
  const t = r + 0.7;
  return (
    <polygon
      points={`${cx},${cy - t} ${cx + t},${cy + t * 0.82} ${cx - t},${cy + t * 0.82}`}
      fill={fill}
      stroke="var(--dpb-card)"
      strokeWidth={1.4}
    />
  );
}

export function DomainPeerRadarChart(props: DomainPeerRadarChartProps): ReactElement {
  const { locale, testIdPrefix, axes, selectedServices, titlePrefix, descText } = props;
  const copy = COPY[locale];
  const uid = useId();

  const [pinnedServiceId, setPinnedServiceId] = useState<string | null>(null);
  const [hoveredServiceId, setHoveredServiceId] = useState<string | null>(null);
  const [focusedAxisId, setFocusedAxisId] = useState<string | null>(null);

  const validSelectedIds = new Set(selectedServices.map((s) => s.id));
  const activePinnedId = pinnedServiceId && validSelectedIds.has(pinnedServiceId) ? pinnedServiceId : null;
  const activeHoveredId = hoveredServiceId && validSelectedIds.has(hoveredServiceId) ? hoveredServiceId : null;
  const spotlightServiceId = activeHoveredId ?? activePinnedId;

  const width = 560;
  const height = 436;
  const cx = 280;
  const cy = 216;
  const maxRadius = 136;
  const axisCount = Math.max(axes.length, 3);

  const serviceNames = selectedServices.map((s) => s.shortName).join(", ");
  const svgTitle = `${titlePrefix}${serviceNames}`;
  const focusedAxis = axes.find((a) => a.id === focusedAxisId) ?? null;
  const spotlightService = selectedServices.find((s) => s.id === spotlightServiceId) ?? null;

  return (
    <div data-testid={`${testIdPrefix}-radar-wrapper`} className="space-y-3">
      <div
        role="group"
        aria-label={copy.highlightGroupAria}
        className="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          data-testid={`${testIdPrefix}-radar-peer-all`}
          aria-pressed={activePinnedId === null}
          onClick={() => setPinnedServiceId(null)}
          className={cn(
            "dpb-interactive min-h-11 rounded-xl px-3 py-1.5 text-xs font-bold",
            activePinnedId === null ? "dpb-chip-active" : "dpb-chip",
          )}
        >
          {copy.showAll}
        </button>
        {selectedServices.map((service, slotIdx) => {
          const style = DOMAIN_SLOT_STYLES[slotIdx] ?? DOMAIN_SLOT_STYLES[0];
          const isPinned = activePinnedId === service.id;
          return (
            <button
              key={`radar-btn-${service.id}`}
              type="button"
              data-testid={`${testIdPrefix}-radar-peer-${service.id}`}
              aria-pressed={isPinned}
              onClick={() => setPinnedServiceId((curr) => (curr === service.id ? null : service.id))}
              onMouseEnter={() => setHoveredServiceId(service.id)}
              onMouseLeave={() => setHoveredServiceId(null)}
              onFocus={() => setHoveredServiceId(service.id)}
              onBlur={() => setHoveredServiceId(null)}
              className={cn(
                "dpb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold",
                isPinned ? style.slotClass : "dpb-chip",
              )}
            >
              <span style={{ color: style.colorVar }} aria-hidden="true">
                {style.marker}
              </span>
              <span>{service.shortName}</span>
            </button>
          );
        })}
      </div>

      <div
        role="group"
        aria-label={locale === "en" ? "Highlight an axis" : "축 강조 선택"}
        className="flex flex-wrap items-center gap-2"
      >
        {axes.map((axis) => (
          <button
            key={`radar-axis-btn-${axis.id}`}
            type="button"
            data-testid={`${testIdPrefix}-radar-axis-btn-${axis.id}`}
            aria-pressed={focusedAxisId === axis.id}
            onClick={() => setFocusedAxisId((curr) => (curr === axis.id ? null : axis.id))}
            onFocus={() => setFocusedAxisId(axis.id)}
            className={cn(
              "dpb-interactive min-h-11 rounded-xl px-3 py-1.5 text-xs font-bold",
              focusedAxisId === axis.id ? "dpb-chip-active" : "dpb-chip",
            )}
          >
            {pickDomainText(axis.shortLabel, locale)}
          </button>
        ))}
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
      <div tabIndex={0} role="region" aria-label={svgTitle} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <svg
        data-testid={`${testIdPrefix}-peer-radar-svg`}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={svgTitle}
        aria-describedby={`${uid}-radar-sr`}
        className="mx-auto block h-auto w-full min-w-[35rem] max-w-[34rem]"
      >
        <title>{svgTitle}</title>
        <desc>{descText}</desc>

        {/* 동심 다각형 1~5 눈금선 */}
        {RING_LEVELS.map((level) => {
          const r = (level / 5) * maxRadius;
          const ringPoints = axes
            .map((_, idx) => {
              const pt = polarPoint(cx, cy, r, idx, axisCount);
              return `${pt.x},${pt.y}`;
            })
            .join(" ");
          return (
            <g key={`ring-${level}`}>
              <polygon
                points={ringPoints}
                fill={level % 2 === 1 ? "var(--dpb-linen)" : "none"}
                fillOpacity={level % 2 === 1 ? 0.35 : 0}
                stroke="var(--dpb-border)"
                strokeWidth={level === 5 ? 1.4 : 0.95}
                strokeDasharray={level === 5 ? undefined : "3 3"}
              />
              <text
                x={cx + 5}
                y={cy - r + 3}
                fill="var(--dpb-ink-subtle)"
                fontSize="9.5"
                fontWeight="700"
              >
                {level}
              </text>
            </g>
          );
        })}

        {/* 방사형 축 선 & 외곽 라벨 */}
        {axes.map((axis, idx) => {
          const edge = polarPoint(cx, cy, maxRadius, idx, axisCount);
          const labelPt = polarPoint(cx, cy, maxRadius + 24, idx, axisCount);
          const labelText = pickDomainText(axis.shortLabel, locale);
          const lines = wrapSvgText(labelText, { maxWidth: 96, fontSize: 11, maxLines: 2, bold: true });
          const dx = labelPt.x - cx;
          const anchor = Math.abs(dx) < 16 ? "middle" : dx > 0 ? "start" : "end";
          const isAxisFocused = focusedAxisId === axis.id;

          return (
            <g
              key={`spoke-${axis.id}`}
              data-testid={`${testIdPrefix}-radar-axis-${axis.id}`}
              className="dpb-radar-axis-trigger"
              onMouseEnter={() => setFocusedAxisId(axis.id)}
              onMouseLeave={() => setFocusedAxisId(null)}
              onClick={() => setFocusedAxisId((curr) => (curr === axis.id ? null : axis.id))}
            >
              <line
                x1={cx}
                y1={cy}
                x2={edge.x}
                y2={edge.y}
                stroke={isAxisFocused ? "var(--dpb-forest)" : "var(--dpb-border)"}
                strokeWidth={isAxisFocused ? 1.8 : 1}
              />
              <text
                x={labelPt.x}
                y={labelPt.y - (lines.length - 1) * 6}
                fill={isAxisFocused ? "var(--dpb-forest)" : "var(--dpb-ink)"}
                fontSize="11"
                fontWeight="700"
                textAnchor={anchor}
                dominantBaseline="middle"
              >
                {lines.map((line, lineIdx) => (
                  <tspan key={`${axis.id}-rl-${lineIdx}`} x={labelPt.x} dy={lineIdx === 0 ? 0 : 13}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}

        {/* 선택 서비스 폴리곤 레이어 */}
        {selectedServices.map((service, slotIdx) => {
          const style = DOMAIN_SLOT_STYLES[slotIdx] ?? DOMAIN_SLOT_STYLES[0];
          const isSpotlight = spotlightServiceId === service.id;
          const isDimmed = spotlightServiceId !== null && !isSpotlight;
          const points = axes.map((axis, idx) => {
            const score = service.scores[axis.id] ?? 0;
            const radius = Math.max((score / 5) * maxRadius, 6);
            return { ...polarPoint(cx, cy, radius, idx, axisCount), axis, score };
          });
          const polygonPoints = points.map((pt) => `${pt.x},${pt.y}`).join(" ");

          return (
            <g
              key={`poly-${service.id}`}
              data-testid={`${testIdPrefix}-radar-polygon-${service.id}`}
              data-spotlight={isSpotlight ? "true" : "false"}
              className="dpb-radar-poly"
              style={{ opacity: isDimmed ? 0.2 : 1 }}
            >
              <polygon
                points={polygonPoints}
                fill={style.colorVar}
                fillOpacity={isSpotlight ? 0.24 : 0.11}
                stroke={style.colorVar}
                strokeWidth={isSpotlight ? 2.6 : 1.9}
                strokeDasharray={SLOT_DASH_PATTERNS[slotIdx % 4]}
                strokeLinejoin="round"
              />
              {points.map((pt) => (
                <g key={`vtx-${service.id}-${pt.axis.id}`}>
                  <title>{`${service.shortName} · ${pickDomainText(pt.axis.label, locale)}: ${pt.score}/5`}</title>
                  {renderVertexMarker(slotIdx, pt.x, pt.y, style.colorVar, isSpotlight)}
                  {isSpotlight ? (
                    <text
                      x={pt.x}
                      y={pt.y - 9}
                      fill="var(--dpb-ink)"
                      fontSize="9.5"
                      fontWeight="800"
                      textAnchor="middle"
                    >
                      {pt.score}
                    </text>
                  ) : null}
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      </div>

      <div
        role="status"
        aria-live="polite"
        data-testid={`${testIdPrefix}-radar-readout`}
        className="dpb-radar-readout rounded-xl px-3.5 py-2.5 text-xs tabular-nums"
      >
        {focusedAxis ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="dpb-eyebrow font-bold">
              {copy.axisFocusPrefix}: {pickDomainText(focusedAxis.label, locale)}
            </span>
            {selectedServices.map((service, slotIdx) => {
              const style = DOMAIN_SLOT_STYLES[slotIdx] ?? DOMAIN_SLOT_STYLES[0];
              const score = service.scores[focusedAxis.id] ?? 0;
              return (
                <span key={`rd-${service.id}`} className="dpb-ink font-semibold">
                  <span style={{ color: style.colorVar }} aria-hidden="true">
                    {style.marker}{" "}
                  </span>
                  {service.shortName} {score}/5
                </span>
              );
            })}
          </div>
        ) : spotlightService ? (
          <p className="dpb-ink font-semibold">
            {copy.focusedServiceHint(
              spotlightService.shortName,
              computeDomainServiceAverage(spotlightService, axes).toFixed(1),
            )}
          </p>
        ) : (
          <p className="dpb-muted font-medium">{copy.axisReadoutDefault}</p>
        )}
      </div>

      <ul id={`${uid}-radar-sr`} className="sr-only">
        {axes.map((axis) => (
          <li key={`radar-sr-${axis.id}`}>
            {pickDomainText(axis.label, locale)}:{" "}
            {selectedServices
              .map((service) => {
                const score = service.scores[axis.id] ?? 0;
                return `${service.shortName} ${score}/5 (${pickDomainText(DOMAIN_SCORE_META[score], locale)})`;
              })
              .join(", ")}
          </li>
        ))}
      </ul>
    </div>
  );
}
