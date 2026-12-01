/**
 * 도메인 서비스 2~4종 상호 비교 인라인 SVG 그룹 바 차트.
 *
 * - `viewBox`, `<title>`, `<desc>`, `aria-describedby` sr-only 요약 목록을 포함한다.
 * - 색상과 4가지 도형 기호(`● ■ ◆ ▲`)를 병행해 색각 이상·고대비 환경에서도 구분된다.
 */

import { useId, type ReactElement } from "react";

import {
  DOMAIN_SCORE_META,
  DOMAIN_SLOT_STYLES,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";

export interface DomainPeerGroupedBarSvgProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly titlePrefix: string;
  readonly descText: string;
}

function renderSlotShape(
  slotIndex: number,
  cx: number,
  cy: number,
  fill: string,
): ReactElement {
  const safeIdx = slotIndex % 4;
  if (safeIdx === 0) return <circle cx={cx} cy={cy} r={3.6} fill={fill} />;
  if (safeIdx === 1) {
    return <rect x={cx - 3.3} y={cy - 3.3} width={6.6} height={6.6} rx={1} fill={fill} />;
  }
  if (safeIdx === 2) {
    return (
      <polygon
        points={`${cx},${cy - 4.1} ${cx + 4.1},${cy} ${cx},${cy + 4.1} ${cx - 4.1},${cy}`}
        fill={fill}
      />
    );
  }
  return (
    <polygon
      points={`${cx},${cy - 4} ${cx + 4},${cy + 3.4} ${cx - 4},${cy + 3.4}`}
      fill={fill}
    />
  );
}

export function DomainPeerGroupedBarSvg(
  props: DomainPeerGroupedBarSvgProps,
): ReactElement {
  const { locale, testIdPrefix, axes, selectedServices, titlePrefix, descText } = props;
  const uid = useId();

  const width = 760;
  const labelWidth = 152;
  const plotLeft = labelWidth + 18;
  const plotRight = width - 48;
  const plotWidth = plotRight - plotLeft;
  const barHeight = 9;
  const barGap = 4;
  const slotCount = Math.max(selectedServices.length, 1);
  const groupHeight = slotCount * barHeight + Math.max(slotCount - 1, 0) * barGap;
  const rowHeight = Math.max(groupHeight + 16, 48);
  const topOffset = 58;
  const bottomOffset = 28;
  const height = topOffset + axes.length * rowHeight + bottomOffset;

  const serviceNames = selectedServices.map((s) => s.shortName).join(", ");
  const svgTitle = `${titlePrefix}${serviceNames}`;

  return (
    <>
      <svg
        data-testid={`${testIdPrefix}-peer-svg`}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={svgTitle}
        aria-describedby={`${uid}-svg-sr`}
        className="mx-auto block h-auto min-w-[38rem] w-full max-w-[49rem]"
      >
        <title>{svgTitle}</title>
        <desc>{descText}</desc>

        {selectedServices.map((service, slotIdx) => {
          const style = DOMAIN_SLOT_STYLES[slotIdx] ?? DOMAIN_SLOT_STYLES[0];
          const legendX = plotLeft + slotIdx * 138;
          return (
            <g key={`legend-${service.id}`} data-testid={`${testIdPrefix}-svg-legend-${service.id}`}>
              {renderSlotShape(slotIdx, legendX + 5, 18, style.colorVar)}
              <text
                x={legendX + 15}
                y={18}
                fill="var(--dpb-ink)"
                fontSize="11.5"
                fontWeight="700"
                dominantBaseline="middle"
              >
                {service.shortName}
              </text>
            </g>
          );
        })}

        {[0, 1, 2, 3, 4, 5].map((tick) => {
          const x = plotLeft + (tick / 5) * plotWidth;
          return (
            <g key={`tick-${tick}`}>
              <line
                x1={x}
                y1={topOffset - 12}
                x2={x}
                y2={height - bottomOffset}
                stroke="var(--dpb-border)"
                strokeWidth={tick === 0 ? 1.4 : 1}
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={x}
                y={topOffset - 22}
                fill="var(--dpb-ink-subtle)"
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {axes.map((axis, axisIdx) => {
          const rowTop = topOffset + axisIdx * rowHeight;
          const axisLabel = pickDomainText(axis.shortLabel, locale);
          const wrapped = wrapSvgText(axisLabel, {
            maxWidth: labelWidth - 10,
            fontSize: 11.5,
            maxLines: 2,
            bold: true,
          });
          const barsStartY = rowTop + (rowHeight - groupHeight) / 2;

          return (
            <g key={axis.id} data-testid={`${testIdPrefix}-svg-axis-${axis.id}`}>
              {axisIdx % 2 === 1 ? (
                <rect
                  x={10}
                  y={rowTop}
                  width={width - 20}
                  height={rowHeight}
                  rx={6}
                  fill="var(--dpb-linen)"
                  opacity={0.55}
                />
              ) : null}
              <text
                x={labelWidth}
                y={rowTop + rowHeight / 2 - (wrapped.length - 1) * 7}
                fill="var(--dpb-ink)"
                fontSize="11.5"
                fontWeight="700"
                textAnchor="end"
                dominantBaseline="middle"
              >
                {wrapped.map((line, idx) => (
                  <tspan key={`${axis.id}-l-${idx}`} x={labelWidth} dy={idx === 0 ? 0 : 14}>
                    {line}
                  </tspan>
                ))}
              </text>

              {selectedServices.map((service, slotIdx) => {
                const score = service.scores[axis.id] ?? 0;
                const style = DOMAIN_SLOT_STYLES[slotIdx] ?? DOMAIN_SLOT_STYLES[0];
                const barY = barsStartY + slotIdx * (barHeight + barGap);
                const barW = Math.max((score / 5) * plotWidth, score === 0 ? 3 : 8);

                return (
                  <g key={`${axis.id}-${service.id}`}>
                    <rect
                      x={plotLeft}
                      y={barY}
                      width={plotWidth}
                      height={barHeight}
                      rx={3}
                      fill="var(--dpb-linen)"
                    />
                    <rect
                      x={plotLeft}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={3}
                      fill={style.colorVar}
                      opacity={score === 0 ? 0.3 : 0.92}
                    />
                    {renderSlotShape(slotIdx, plotLeft + barW + 9, barY + barHeight / 2, style.colorVar)}
                    <text
                      x={plotLeft + barW + 18}
                      y={barY + barHeight / 2}
                      fill="var(--dpb-ink-muted)"
                      fontSize="9.5"
                      fontWeight="700"
                      dominantBaseline="middle"
                    >
                      {score}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>

      <ul id={`${uid}-svg-sr`} className="sr-only">
        {axes.map((axis) => (
          <li key={`sr-${axis.id}`}>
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
    </>
  );
}
