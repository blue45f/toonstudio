/**
 * 기술 자료 페이지용 4대 인터랙티브 SVG 인프라 구성도 타입 및 통합 레지스트리.
 */

import type { BillingSafetyTier } from "./commercial-free-infra-catalog";
import { INFRA_DIAGRAMS_TOPOLOGY_AND_LANES } from "./studio-infra-architecture-diagrams-part1";
import { INFRA_DIAGRAMS_AI_AND_TURN } from "./studio-infra-architecture-diagrams-part2";

export type InfraDiagramTabId =
  | "edge-seoul-topology"
  | "six-lane-api-matrix"
  | "byok-ai-waterfall"
  | "turn-c2pa-fastcdc";

export type InfraNodeBadgeKind = BillingSafetyTier | "local-device" | "hard-stop-gate";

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

export const INFRA_ARCHITECTURE_DIAGRAMS: readonly InfraDiagramTabSpec[] = Object.freeze([
  ...INFRA_DIAGRAMS_TOPOLOGY_AND_LANES,
  ...INFRA_DIAGRAMS_AI_AND_TURN,
]);
