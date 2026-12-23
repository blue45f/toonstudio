/**
 * 서비스 2~4종을 항목마다 나란히 세운 막대. 색과 모양을 함께 써서 구분한다.
 */

import { useId, type ReactElement } from "react";

import {
  DOMAIN_SLOT_STYLES,
  pickDomainText,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";
import { describeAxisScores } from "./domain-peer-score-summary";
import { DomainPeerSlotShape } from "./DomainPeerSlotShape";

export interface DomainPeerGroupedBarSvgProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly title: string;
  readonly description: string;
  readonly spotlightId: string | null;
}

const WIDTH = 360;
const PLOT_LEFT = 96;
const PLOT_WIDTH = WIDTH - PLOT_LEFT - 30;
const BAR = 7;
const GAP = 4;

export function DomainPeerGroupedBarSvg(props: DomainPeerGroupedBarSvgProps): ReactElement {
  const { locale, testIdPrefix, axes, selectedServices, title, description, spotlightId } = props;
  const listId = useId();
  const slots = Math.max(selectedServices.length, 1);
  const groupHeight = slots * BAR + (slots - 1) * GAP;
  const rowHeight = groupHeight + 18;

  return (
    <div className="mx-auto w-full max-w-[30rem]">
      <svg
        data-testid={`${testIdPrefix}-peer-svg`}
        viewBox={`0 0 ${WIDTH} ${axes.length * rowHeight}`}
        role="img"
        aria-label={title}
        aria-describedby={listId}
        className="block h-auto w-full"
      >
        <title>{title}</title>
        <desc>{description}</desc>
        {axes.map((axis, axisIndex) => {
          const top = axisIndex * rowHeight + 9;
          return (
            <g key={axis.id} data-testid={`${testIdPrefix}-svg-axis-${axis.id}`}>
              <text x={0} y={top + groupHeight / 2} fill="var(--dpb-ink)" fontSize="13" fontWeight="600" dominantBaseline="middle">
                {pickDomainText(axis.shortLabel, locale)}
              </text>
              {selectedServices.map((service, slot) => {
                const score = service.scores[axis.id] ?? 0;
                const color = (DOMAIN_SLOT_STYLES[slot] ?? DOMAIN_SLOT_STYLES[0])?.colorVar ?? "currentColor";
                const y = top + slot * (BAR + GAP);
                const width = (score / 5) * PLOT_WIDTH;
                return (
                  <g key={service.id} opacity={spotlightId !== null && spotlightId !== service.id ? 0.25 : 1}>
                    <rect x={PLOT_LEFT} y={y} width={PLOT_WIDTH} height={BAR} rx={3} fill="var(--dpb-linen)" />
                    <rect x={PLOT_LEFT} y={y} width={width} height={BAR} rx={3} fill={color} />
                    <DomainPeerSlotShape slot={slot} cx={PLOT_LEFT + width} cy={y + BAR / 2} fill={color} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <ul id={listId} className="sr-only">
        {axes.map((axis) => <li key={axis.id}>{describeAxisScores(axis, selectedServices, locale)}</li>)}
      </ul>
    </div>
  );
}
