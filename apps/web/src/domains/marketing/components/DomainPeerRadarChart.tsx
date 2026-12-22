/**
 * 서비스 2~4종을 겹쳐 그리는 레이더. 색·선 모양·꼭짓점 모양이 서비스마다 다르다.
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
import "./domain-peer-radar.css";

import { wrapSvgText } from "@/shared/lib/svg-text-wrap";

export interface DomainPeerRadarChartProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly selectedServices: readonly DomainServiceProfile[];
  readonly title: string;
  readonly description: string;
  readonly spotlightId: string | null;
  readonly focusedAxisId: string | null;
  readonly onFocusAxis: (axisId: string | null) => void;
}

const DASHES = [undefined, "6 3", "2 3", "9 3 2 3"] as const;
const RINGS = [1, 2, 3, 4, 5] as const;
const WIDTH = 360;
const HEIGHT = 304;
const CENTER = { x: 180, y: 152 };
const RADIUS = 108;

function polar(radius: number, index: number, count: number): { readonly x: number; readonly y: number } {
  const angle = -Math.PI / 2 + (index / Math.max(count, 1)) * Math.PI * 2;
  return {
    x: Math.round((CENTER.x + Math.cos(angle) * radius) * 10) / 10,
    y: Math.round((CENTER.y + Math.sin(angle) * radius) * 10) / 10,
  };
}

const toPoints = (points: readonly { readonly x: number; readonly y: number }[]): string =>
  points.map((point) => `${point.x},${point.y}`).join(" ");

export function DomainPeerRadarChart(props: DomainPeerRadarChartProps): ReactElement {
  const { locale, testIdPrefix, axes, selectedServices, title, description, spotlightId, focusedAxisId, onFocusAxis } = props;
  const listId = useId();
  const count = Math.max(axes.length, 3);

  return (
    <div className="mx-auto w-full max-w-[30rem]">
      <svg
        data-testid={`${testIdPrefix}-peer-radar-svg`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={title}
        aria-describedby={listId}
        className="block h-auto w-full"
      >
        <title>{title}</title>
        <desc>{description}</desc>

        {RINGS.map((level) => (
          <polygon
            key={level}
            points={toPoints(axes.map((_, index) => polar((level / 5) * RADIUS, index, count)))}
            fill={level === 5 ? "var(--dpb-linen)" : "none"}
            fillOpacity={0.4}
            stroke="var(--dpb-border)"
            strokeWidth={level === 5 ? 1.4 : 0.9}
          />
        ))}

        {axes.map((axis, index) => {
          const edge = polar(RADIUS, index, count);
          const label = polar(RADIUS + 14, index, count);
          const lines = wrapSvgText(pickDomainText(axis.shortLabel, locale), { maxWidth: 64, fontSize: 13, maxLines: 2, bold: true });
          const dx = label.x - CENTER.x;
          const focused = focusedAxisId === axis.id;
          return (
            <g
              key={axis.id}
              data-testid={`${testIdPrefix}-radar-axis-${axis.id}`}
              className="dpb-radar-axis-trigger"
              onClick={() => onFocusAxis(focused ? null : axis.id)}
            >
              <line x1={CENTER.x} y1={CENTER.y} x2={edge.x} y2={edge.y} stroke={focused ? "var(--dpb-ink)" : "var(--dpb-border)"} strokeWidth={focused ? 2 : 1} />
              <text
                x={label.x}
                y={label.y - (lines.length - 1) * 7}
                fill="var(--dpb-ink)"
                fontSize="13"
                fontWeight={focused ? 900 : 600}
                textDecoration={focused ? "underline" : undefined}
                textAnchor={Math.abs(dx) < 16 ? "middle" : dx > 0 ? "start" : "end"}
                dominantBaseline="middle"
              >
                {lines.map((line, lineIndex) => (
                  <tspan key={line} x={label.x} dy={lineIndex === 0 ? 0 : 14}>{line}</tspan>
                ))}
              </text>
            </g>
          );
        })}

        {selectedServices.map((service, slot) => {
          const color = (DOMAIN_SLOT_STYLES[slot] ?? DOMAIN_SLOT_STYLES[0])?.colorVar ?? "currentColor";
          const spotlight = spotlightId === service.id;
          const points = axes.map((axis, index) => polar(Math.max(((service.scores[axis.id] ?? 0) / 5) * RADIUS, 5), index, count));
          return (
            <g
              key={service.id}
              data-testid={`${testIdPrefix}-radar-polygon-${service.id}`}
              data-spotlight={spotlight ? "true" : "false"}
              className="dpb-radar-poly"
              style={{ opacity: spotlightId !== null && !spotlight ? 0.18 : 1 }}
            >
              <polygon
                points={toPoints(points)}
                fill={color}
                fillOpacity={spotlight ? 0.26 : 0.1}
                stroke={color}
                strokeWidth={spotlight ? 3 : 2.2}
                strokeDasharray={DASHES[slot % 4]}
                strokeLinejoin="round"
              />
              {points.map((point, index) => (
                <DomainPeerSlotShape key={axes[index]?.id ?? index} slot={slot} cx={point.x} cy={point.y} fill={color} size={spotlight ? 5.4 : 4} />
              ))}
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
