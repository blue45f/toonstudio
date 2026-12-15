/**
 * 기술 자료 페이지용 4대 인터랙티브 SVG 인프라 구성도 타입, 레이아웃·경로 계산기 및 통합 레지스트리.
 */

import type { BillingSafetyTier } from "./commercial-free-infra-catalog";
import { INFRA_DIAGRAMS_TOPOLOGY_AND_LANES } from "./studio-infra-architecture-diagrams-part1";
import { INFRA_DIAGRAMS_AI_AND_TURN } from "./studio-infra-architecture-diagrams-part2";

import { fitSvgPillWidth, wrapSvgText } from "@/shared/lib/svg-text-wrap";

export type InfraDiagramTabId =
  | "edge-seoul-topology"
  | "six-lane-api-matrix"
  | "byok-ai-waterfall"
  | "turn-c2pa-fastcdc";

export type InfraNodeBadgeKind = BillingSafetyTier | "local-device" | "hard-stop-gate";

export interface InfraSvgPoint {
  readonly x: number;
  readonly y: number;
}

export interface InfraSvgRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface InfraSvgNode {
  readonly id: string;
  readonly labelKo: string;
  readonly subLabelKo: string;
  readonly metricPill: string;
  readonly badgeKind: InfraNodeBadgeKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly offloadPercent?: number;
  readonly inspector: {
    readonly roleTitleKo: string;
    readonly trafficOffloadKo: string;
    readonly latencyTargetKo: string;
    readonly quotaHardStopKo: string;
    readonly consistencyRuleKo: string;
    readonly fallbackPathKo: string;
    readonly notesKo: readonly string[];
  };
}

export interface InfraSvgEdge {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly labelKo: string;
  readonly dashed?: boolean;
  readonly accent?: "primary" | "guard" | "muted";
  readonly waypoints?: readonly InfraSvgPoint[];
  readonly labelAnchor?: InfraSvgPoint;
}

export interface InfraSvgLaneZone {
  readonly id: string;
  readonly labelKo: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface InfraDiagramTabSpec {
  readonly id: InfraDiagramTabId;
  readonly shortTabLabelKo: string;
  readonly titleKo: string;
  readonly subtitleKo: string;
  readonly ariaSummaryKo: string;
  readonly viewBoxWidth: number;
  readonly viewBoxHeight: number;
  readonly zones: readonly InfraSvgLaneZone[];
  readonly nodes: readonly InfraSvgNode[];
  readonly edges: readonly InfraSvgEdge[];
}

export const BILLING_BADGE_LABELS_KO: Readonly<Record<InfraNodeBadgeKind, string>> = Object.freeze({
  "local-device": "로컬 기기 실행",
  "hard-cap-free": "무카드 · 하드캡",
  "card-guarded-free": "카드 연동 · 85% 차단",
  "credit-burst-only": "₩100만 크레딧 버스트 전용",
  "hard-stop-gate": "Fail-Closed 하드 차단",
});

export interface ResolvedInfraNodeLayout {
  readonly innerWidth: number;
  readonly badgeLabel: string;
  readonly badgeRect: InfraSvgRect;
  readonly badgeTextX: number;
  readonly badgeTextY: number;
  readonly titleLines: readonly string[];
  readonly titleStartY: number;
  readonly titleLineHeight: number;
  readonly subLines: readonly string[];
  readonly subStartY: number;
  readonly subLineHeight: number;
  readonly subEndBaseline: number;
  readonly hasBar: boolean;
  readonly barY: number;
  readonly metricY: number;
}

export interface ResolvedInfraEdgeGeometry {
  readonly points: readonly InfraSvgPoint[];
  readonly pathData: string;
  readonly labelAnchor: InfraSvgPoint;
  readonly pillRect: InfraSvgRect;
}

const EDGE_PILL_HEIGHT = 22;

/** 노드 카드 내부 배지·제목·부제·지표·진행 막대 좌표를 동적으로 계산한다. */
export function resolveInfraNodeLayout(node: InfraSvgNode): ResolvedInfraNodeLayout {
  const innerWidth = Math.max(40, node.width - 24);
  const badgeLabel = BILLING_BADGE_LABELS_KO[node.badgeKind];
  const badgePillWidth = fitSvgPillWidth(badgeLabel, 10, 10, 88, innerWidth, true);
  const badgeY = node.y + 12;
  const badgeRect: InfraSvgRect = {
    x: node.x + 12,
    y: badgeY,
    width: badgePillWidth,
    height: 20,
  };

  const titleLineHeight = 16;
  const subLineHeight = 14;
  const titleLines = wrapSvgText(node.labelKo, {
    maxWidth: innerWidth,
    fontSize: 12.5,
    maxLines: 2,
    bold: true,
  });
  const subLines = wrapSvgText(node.subLabelKo, {
    maxWidth: innerWidth,
    fontSize: 10.5,
    maxLines: 2,
    bold: false,
  });

  const titleStartY = badgeY + 20 + 18;
  const titleEndBaseline = titleStartY + (Math.max(1, titleLines.length) - 1) * titleLineHeight;
  const subStartY = titleEndBaseline + 18;
  const subEndBaseline = subStartY + (Math.max(1, subLines.length) - 1) * subLineHeight;

  const hasBar = typeof node.offloadPercent === "number";
  const barY = node.y + node.height - 16;
  const metricY = hasBar ? barY - 8 : node.y + node.height - 14;

  return {
    innerWidth,
    badgeLabel,
    badgeRect,
    badgeTextX: badgeRect.x + badgeRect.width / 2,
    badgeTextY: badgeRect.y + 13.5,
    titleLines,
    titleStartY,
    titleLineHeight,
    subLines,
    subStartY,
    subLineHeight,
    subEndBaseline,
    hasBar,
    barY,
    metricY,
  };
}

function isPointNearRectBorder(
  point: InfraSvgPoint,
  rect: InfraSvgRect,
  tolerance = 2,
): boolean {
  const inX = point.x >= rect.x - tolerance && point.x <= rect.x + rect.width + tolerance;
  const inY = point.y >= rect.y - tolerance && point.y <= rect.y + rect.height + tolerance;
  if (!inX || !inY) return false;
  const onLeft = Math.abs(point.x - rect.x) <= tolerance;
  const onRight = Math.abs(point.x - (rect.x + rect.width)) <= tolerance;
  const onTop = Math.abs(point.y - rect.y) <= tolerance;
  const onBottom = Math.abs(point.y - (rect.y + rect.height)) <= tolerance;
  return onLeft || onRight || onTop || onBottom;
}

function borderAnchorToward(rect: InfraSvgRect, target: InfraSvgPoint): InfraSvgPoint {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = target.x - cx;
  const dy = target.y - cy;
  if (Math.abs(dx) * rect.height >= Math.abs(dy) * rect.width) {
    return dx >= 0 ? { x: rect.x + rect.width, y: cy } : { x: rect.x, y: cy };
  }
  return dy >= 0 ? { x: cx, y: rect.y + rect.height } : { x: cx, y: rect.y };
}

function resolveDefaultEndpoints(
  from: InfraSvgNode,
  to: InfraSvgNode,
): readonly [InfraSvgPoint, InfraSvgPoint] {
  const fromCx = from.x + from.width / 2;
  const fromCy = from.y + from.height / 2;
  const toCx = to.x + to.width / 2;
  const toCy = to.y + to.height / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? [{ x: from.x + from.width, y: fromCy }, { x: to.x, y: toCy }]
      : [{ x: from.x, y: fromCy }, { x: to.x + to.width, y: toCy }];
  }
  return dy >= 0
    ? [{ x: fromCx, y: from.y + from.height }, { x: toCx, y: to.y }]
    : [{ x: fromCx, y: from.y }, { x: toCx, y: to.y + to.height }];
}

function midpointOfLongestSegment(points: readonly InfraSvgPoint[]): InfraSvgPoint {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  let bestLen = -1;
  let bestMid: InfraSvgPoint = points[0]!;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      bestMid = { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
    }
  }
  return bestMid;
}

/** 웨이포인트 목록으로 둥근 직교(또는 직선·곡선) SVG 경로를 생성한다. */
export function buildInfraEdgePath(points: readonly InfraSvgPoint[], cornerRadius = 10): string {
  if (points.length < 2) return "";
  if (points.length === 2) {
    const [start, end] = points as readonly [InfraSvgPoint, InfraSvgPoint];
    if (start.x === end.x || start.y === end.y) {
      return `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      const cx = Math.round(start.x + dx * 0.5);
      return `M ${start.x} ${start.y} C ${cx} ${start.y}, ${cx} ${end.y}, ${end.x} ${end.y}`;
    }
    const cy = Math.round(start.y + dy * 0.5);
    return `M ${start.x} ${start.y} C ${start.x} ${cy}, ${end.x} ${cy}, ${end.x} ${end.y}`;
  }

  const start = points[0]!;
  const commands: string[] = [`M ${start.x} ${start.y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const r = Math.min(cornerRadius, d1 / 2, d2 / 2);
    if (r < 1 || d1 === 0 || d2 === 0) {
      commands.push(`L ${curr.x} ${curr.y}`);
      continue;
    }
    const ax = Number((curr.x - ((curr.x - prev.x) / d1) * r).toFixed(2));
    const ay = Number((curr.y - ((curr.y - prev.y) / d1) * r).toFixed(2));
    const bx = Number((curr.x + ((next.x - curr.x) / d2) * r).toFixed(2));
    const by = Number((curr.y + ((next.y - curr.y) / d2) * r).toFixed(2));
    commands.push(`L ${ax} ${ay} Q ${curr.x} ${curr.y} ${bx} ${by}`);
  }
  const end = points[points.length - 1]!;
  commands.push(`L ${end.x} ${end.y}`);
  return commands.join(" ");
}

/** 엣지의 경로·라벨 중심·라벨 필 사각형을 계산한다. */
export function resolveInfraEdgeGeometry(
  edge: InfraSvgEdge,
  from: InfraSvgNode,
  to: InfraSvgNode,
): ResolvedInfraEdgeGeometry {
  let points: readonly InfraSvgPoint[];
  if (edge.waypoints && edge.waypoints.length >= 2) {
    const first = edge.waypoints[0]!;
    const last = edge.waypoints[edge.waypoints.length - 1]!;
    if (isPointNearRectBorder(first, from) && isPointNearRectBorder(last, to)) {
      points = edge.waypoints;
    } else {
      points = [
        borderAnchorToward(from, first),
        ...edge.waypoints,
        borderAnchorToward(to, last),
      ];
    }
  } else if (edge.waypoints && edge.waypoints.length === 1) {
    const wp = edge.waypoints[0]!;
    points = [borderAnchorToward(from, wp), wp, borderAnchorToward(to, wp)];
  } else {
    points = resolveDefaultEndpoints(from, to);
  }

  const labelAnchor = edge.labelAnchor ?? midpointOfLongestSegment(points);
  const pillWidth = fitSvgPillWidth(edge.labelKo, 10, 10, 68, 220, true);
  const pillRect: InfraSvgRect = {
    x: labelAnchor.x - pillWidth / 2,
    y: labelAnchor.y - EDGE_PILL_HEIGHT / 2,
    width: pillWidth,
    height: EDGE_PILL_HEIGHT,
  };

  return {
    points,
    pathData: buildInfraEdgePath(points),
    labelAnchor,
    pillRect,
  };
}

export const INFRA_ARCHITECTURE_DIAGRAMS: readonly InfraDiagramTabSpec[] = Object.freeze([
  ...INFRA_DIAGRAMS_TOPOLOGY_AND_LANES,
  ...INFRA_DIAGRAMS_AI_AND_TURN,
]);
