/**
 * 도형 종류별 고정 추론 특징 표 — `makeGeometry`(studio-background-3d-primitives.ts)의 실제 좌표 기준.
 * three.js·React·DOM에 의존하지 않는 순수 모듈이다.
 */

import { vec3 } from "./studio-bg3d-inference-math";

import type { BgPrimitiveKind } from "../workspace/background-3d-metadata";
import type { StudioBg3dInferenceVec3 } from "./studio-bg3d-inference-math";

type V3 = StudioBg3dInferenceVec3;

export type StudioBg3dInferencePointKind = "endpoint" | "midpoint" | "center";

export interface TemplatePoint {
  readonly kind: StudioBg3dInferencePointKind;
  readonly local: V3;
  readonly tag: string;
}

export interface TemplateEdge {
  readonly a: V3;
  readonly b: V3;
  readonly tag: string;
}

export interface StudioBg3dInferenceShapeTemplate {
  readonly min: V3;
  readonly max: V3;
  readonly points: readonly TemplatePoint[];
  readonly edges: readonly TemplateEdge[];
  /** 상자·평면만 면을 해석적으로 판정한다. */
  readonly volume: "box" | "quad" | null;
}

function pt(kind: StudioBg3dInferencePointKind, x: number, y: number, z: number, tag: string): TemplatePoint {
  return { kind, local: vec3(x, y, z), tag };
}

function edge(a: V3, b: V3, tag: string): TemplateEdge {
  return { a, b, tag };
}

function boxCorners(min: V3, max: V3): V3[] {
  const corners: V3[] = [];
  for (const x of [min[0], max[0]]) {
    for (const y of [min[1], max[1]]) {
      for (const z of [min[2], max[2]]) corners.push(vec3(x, y, z));
    }
  }
  return corners;
}

/** boxCorners 순서(x→y→z 비트)에서 서로 한 비트만 다른 쌍이 모서리다. */
function boxEdges(corners: readonly V3[], tag: string): TemplateEdge[] {
  const edges: TemplateEdge[] = [];
  for (let i = 0; i < 8; i += 1) {
    for (const bit of [1, 2, 4]) {
      const j = i ^ bit;
      const from = corners[i];
      const to = corners[j];
      if (j > i && from && to) edges.push(edge(from, to, tag));
    }
  }
  return edges;
}

export function boxTemplate(
  min: V3,
  max: V3,
  options: { readonly faces: boolean },
): StudioBg3dInferenceShapeTemplate {
  const corners = boxCorners(min, max);
  const points: TemplatePoint[] = corners.map((corner) => ({ kind: "endpoint" as const, local: corner, tag: "꼭짓점" }));
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  points.push(pt("center", cx, cy, cz, "중심"));
  if (options.faces) {
    points.push(
      pt("center", min[0], cy, cz, "면 중심"),
      pt("center", max[0], cy, cz, "면 중심"),
      pt("center", cx, min[1], cz, "면 중심"),
      pt("center", cx, max[1], cz, "면 중심"),
      pt("center", cx, cy, min[2], "면 중심"),
      pt("center", cx, cy, max[2], "면 중심"),
    );
  }
  return {
    min,
    max,
    points,
    edges: boxEdges(corners, "모서리"),
    volume: null,
  };
}

function snapTiny(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function ngonRing(radius: number, y: number, count: number): V3[] {
  const ring: V3[] = [];
  for (let i = 0; i < count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    ring.push(vec3(snapTiny(radius * Math.sin(theta)), y, snapTiny(radius * Math.cos(theta))));
  }
  return ring;
}

function prismTemplate(radius: number, segments: number): StudioBg3dInferenceShapeTemplate {
  const top = ngonRing(radius, 0.5, segments);
  const bottom = ngonRing(radius, -0.5, segments);
  const points: TemplatePoint[] = [
    ...top.map((local) => ({ kind: "endpoint" as const, local, tag: "윗면 꼭짓점" })),
    ...bottom.map((local) => ({ kind: "endpoint" as const, local, tag: "아랫면 꼭짓점" })),
    pt("center", 0, 0.5, 0, "윗면 중심"),
    pt("center", 0, -0.5, 0, "아랫면 중심"),
    pt("center", 0, 0, 0, "중심"),
  ];
  const edges: TemplateEdge[] = [];
  for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments;
    const t0 = top[i];
    const t1 = top[next];
    const b0 = bottom[i];
    const b1 = bottom[next];
    if (t0 && t1) edges.push(edge(t0, t1, "윗면 모서리"));
    if (b0 && b1) edges.push(edge(b0, b1, "아랫면 모서리"));
    if (t0 && b0) edges.push(edge(t0, b0, "옆 모서리"));
  }
  const xs = [...top, ...bottom].map((v) => v[0]);
  const zs = [...top, ...bottom].map((v) => v[2]);
  return {
    min: vec3(Math.min(...xs), -0.5, Math.min(...zs)),
    max: vec3(Math.max(...xs), 0.5, Math.max(...zs)),
    points,
    edges,
    volume: null,
  };
}

function rimQuadrants(radius: number, y: number, tag: string): TemplatePoint[] {
  return [
    pt("endpoint", radius, y, 0, tag),
    pt("endpoint", -radius, y, 0, tag),
    pt("endpoint", 0, y, radius, tag),
    pt("endpoint", 0, y, -radius, tag),
  ];
}

function cylinderLike(radius: number): StudioBg3dInferenceShapeTemplate {
  return {
    min: vec3(-radius, -0.5, -radius),
    max: vec3(radius, 0.5, radius),
    points: [
      pt("center", 0, 0.5, 0, "윗면 중심"),
      pt("center", 0, -0.5, 0, "아랫면 중심"),
      pt("center", 0, 0, 0, "중심"),
      ...rimQuadrants(radius, 0.5, "윗면 가장자리"),
      ...rimQuadrants(radius, -0.5, "아랫면 가장자리"),
    ],
    edges: [],
    volume: null,
  };
}

function buildPyramidTemplate(): StudioBg3dInferenceShapeTemplate {
  const base = ngonRing(0.5, -0.5, 4);
  const apex = vec3(0, 0.5, 0);
  const points: TemplatePoint[] = [
    pt("endpoint", 0, 0.5, 0, "꼭대기"),
    ...base.map((local) => ({ kind: "endpoint" as const, local, tag: "밑면 꼭짓점" })),
    pt("center", 0, -0.5, 0, "밑면 중심"),
    pt("center", 0, 0, 0, "중심"),
  ];
  const edges: TemplateEdge[] = [];
  for (let i = 0; i < 4; i += 1) {
    const from = base[i];
    const to = base[(i + 1) % 4];
    if (from && to) edges.push(edge(from, to, "밑면 모서리"));
    if (from) edges.push(edge(from, apex, "옆 모서리"));
  }
  return { min: vec3(-0.5, -0.5, -0.5), max: vec3(0.5, 0.5, 0.5), points, edges, volume: null };
}

export const SHAPE_TEMPLATES: Readonly<Record<BgPrimitiveKind, StudioBg3dInferenceShapeTemplate>> = (() => {
  const box = boxTemplate(vec3(-0.5, -0.5, -0.5), vec3(0.5, 0.5, 0.5), { faces: true });
  // 평면은 XY 평면의 정사각형이다. 네 모서리를 순서대로 잇는다.
  const orderedPlane = [
    vec3(-0.5, -0.5, 0),
    vec3(0.5, -0.5, 0),
    vec3(0.5, 0.5, 0),
    vec3(-0.5, 0.5, 0),
  ];
  const plane: StudioBg3dInferenceShapeTemplate = {
    min: vec3(-0.5, -0.5, 0),
    max: vec3(0.5, 0.5, 0),
    points: [
      ...orderedPlane.map((local) => ({ kind: "endpoint" as const, local, tag: "꼭짓점" })),
      pt("center", 0, 0, 0, "중심"),
    ],
    edges: orderedPlane.flatMap((from, index) => {
      const to = orderedPlane[(index + 1) % 4];
      return to ? [edge(from, to, "모서리")] : [];
    }),
    volume: null,
  };
  const templates: Record<BgPrimitiveKind, StudioBg3dInferenceShapeTemplate> = {
    box: { ...box, volume: "box" },
    plane: { ...plane, volume: "quad" },
    cylinder: cylinderLike(0.3),
    tube: cylinderLike(0.4),
    sphere: {
      min: vec3(-0.5, -0.5, -0.5),
      max: vec3(0.5, 0.5, 0.5),
      points: [
        pt("center", 0, 0, 0, "중심"),
        pt("endpoint", 0.5, 0, 0, "극점"),
        pt("endpoint", -0.5, 0, 0, "극점"),
        pt("endpoint", 0, 0.5, 0, "극점"),
        pt("endpoint", 0, -0.5, 0, "극점"),
        pt("endpoint", 0, 0, 0.5, "극점"),
        pt("endpoint", 0, 0, -0.5, "극점"),
      ],
      edges: [],
      volume: null,
    },
    hemisphere: {
      min: vec3(-0.5, 0, -0.5),
      max: vec3(0.5, 0.5, 0.5),
      points: [
        pt("center", 0, 0, 0, "밑면 중심"),
        pt("endpoint", 0, 0.5, 0, "꼭대기"),
        ...rimQuadrants(0.5, 0, "밑면 가장자리"),
      ],
      edges: [],
      volume: null,
    },
    cone: {
      min: vec3(-0.4, -0.5, -0.4),
      max: vec3(0.4, 0.5, 0.4),
      points: [
        pt("endpoint", 0, 0.5, 0, "꼭대기"),
        pt("center", 0, -0.5, 0, "밑면 중심"),
        pt("center", 0, 0, 0, "중심"),
        ...rimQuadrants(0.4, -0.5, "밑면 가장자리"),
      ],
      edges: [],
      volume: null,
    },
    pyramid: buildPyramidTemplate(),
    triangularPrism: prismTemplate(0.5, 3),
    hexPrism: prismTemplate(0.5, 6),
    torus: {
      min: vec3(-0.55, -0.55, -0.15),
      max: vec3(0.55, 0.55, 0.15),
      points: [
        pt("center", 0, 0, 0, "중심"),
        pt("endpoint", 0.55, 0, 0, "바깥 가장자리"),
        pt("endpoint", -0.55, 0, 0, "바깥 가장자리"),
        pt("endpoint", 0, 0.55, 0, "바깥 가장자리"),
        pt("endpoint", 0, -0.55, 0, "바깥 가장자리"),
      ],
      edges: [],
      volume: null,
    },
    ring: {
      min: vec3(-0.5, -0.5, 0),
      max: vec3(0.5, 0.5, 0),
      points: [
        pt("center", 0, 0, 0, "중심"),
        pt("endpoint", 0.5, 0, 0, "바깥 가장자리"),
        pt("endpoint", -0.5, 0, 0, "바깥 가장자리"),
        pt("endpoint", 0, 0.5, 0, "바깥 가장자리"),
        pt("endpoint", 0, -0.5, 0, "바깥 가장자리"),
        pt("endpoint", 0.2, 0, 0, "안쪽 가장자리"),
        pt("endpoint", -0.2, 0, 0, "안쪽 가장자리"),
        pt("endpoint", 0, 0.2, 0, "안쪽 가장자리"),
        pt("endpoint", 0, -0.2, 0, "안쪽 가장자리"),
      ],
      edges: [],
      volume: null,
    },
    capsule: {
      min: vec3(-0.3, -0.65, -0.3),
      max: vec3(0.3, 0.65, 0.3),
      points: [
        pt("center", 0, 0, 0, "중심"),
        pt("endpoint", 0, 0.65, 0, "윗극점"),
        pt("endpoint", 0, -0.65, 0, "아랫극점"),
        ...rimQuadrants(0.3, 0.35, "윗 원통부 경계"),
        ...rimQuadrants(0.3, -0.35, "아랫 원통부 경계"),
      ],
      edges: [],
      volume: null,
    },
  };
  return Object.freeze(templates);
})();

export function getStudioBg3dInferenceShapeTemplate(
  kind: BgPrimitiveKind,
): StudioBg3dInferenceShapeTemplate {
  return SHAPE_TEMPLATES[kind];
}
