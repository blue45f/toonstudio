import { describe, expect, it } from "vitest";

import { StudioBg3dSkpConversionError } from "./studio-bg3d-skp-contract";
import { analyzeStudioBg3dSkpMesh } from "./studio-bg3d-skp-mesh-analysis";
import type { StudioBg3dSkpPrimitive } from "./studio-bg3d-skp-mesh-merge";

type AnyPrimitive = StudioBg3dSkpPrimitive<Float32Array | Float64Array>;

const WELD_GRID_PER_METER = 1e4;
const DEGENERATE_AREA_SQUARED = 1e-24;
const PLANE_NORMAL_QUANT = 1e3;
const PLANE_OFFSET_QUANT = 1e4;
const COPLANAR_BUCKET_PAIR_CAP = 64;
const STRICT_EPS = 1e-4;
const COUNTER_CAP = 0xffff;

interface RefTri {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
  readonly u2: number;
  readonly v2: number;
  readonly minU: number;
  readonly minV: number;
  readonly maxU: number;
  readonly maxV: number;
  readonly cu: number;
  readonly cv: number;
}

function refCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function refInside(px: number, py: number, t: RefTri): boolean {
  const c0 = refCross(t.u0, t.v0, t.u1, t.v1, px, py);
  const c1 = refCross(t.u1, t.v1, t.u2, t.v2, px, py);
  const c2 = refCross(t.u2, t.v2, t.u0, t.v0, px, py);
  return (c0 > STRICT_EPS && c1 > STRICT_EPS && c2 > STRICT_EPS)
    || (c0 < -STRICT_EPS && c1 < -STRICT_EPS && c2 < -STRICT_EPS);
}

function refIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const o1 = refCross(ax, ay, bx, by, cx, cy);
  const o2 = refCross(ax, ay, bx, by, dx, dy);
  const o3 = refCross(cx, cy, dx, dy, ax, ay);
  const o4 = refCross(cx, cy, dx, dy, bx, by);
  return ((o1 > STRICT_EPS && o2 < -STRICT_EPS) || (o1 < -STRICT_EPS && o2 > STRICT_EPS))
    && ((o3 > STRICT_EPS && o4 < -STRICT_EPS) || (o3 < -STRICT_EPS && o4 > STRICT_EPS));
}

function refOverlap(l: RefTri, r: RefTri): boolean {
  if (l.maxU <= r.minU + STRICT_EPS || r.maxU <= l.minU + STRICT_EPS || l.maxV <= r.minV + STRICT_EPS || r.maxV <= l.minV + STRICT_EPS) {
    return false;
  }
  if (
    (Math.abs(l.cu - r.cu) <= 1e-3 && Math.abs(l.cv - r.cv) <= 1e-3)
    || refInside(l.cu, l.cv, r) || refInside(r.cu, r.cv, l)
    || refInside(l.u0, l.v0, r) || refInside(l.u1, l.v1, r) || refInside(l.u2, l.v2, r)
    || refInside(r.u0, r.v0, l) || refInside(r.u1, r.v1, l) || refInside(r.u2, r.v2, l)
  ) {
    return true;
  }
  const le = [[l.u0, l.v0, l.u1, l.v1], [l.u1, l.v1, l.u2, l.v2], [l.u2, l.v2, l.u0, l.v0]] as const;
  const re = [[r.u0, r.v0, r.u1, r.v1], [r.u1, r.v1, r.u2, r.v2], [r.u2, r.v2, r.u0, r.v0]] as const;
  for (const [ax, ay, bx, by] of le) {
    for (const [cx, cy, dx, dy] of re) {
      if (refIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return true;
    }
  }
  return false;
}

/** 기존 문자열 Map 기반 참조 구현으로 동일 ID/경계/Z-fighting 결과를 교차 검증한다. */
function referenceTopology(primitives: readonly AnyPrimitive[]) {
  const ids = new Map<string, number>();
  const welded = primitives.map((primitive) => {
    const map = new Uint32Array(primitive.positions.length / 3);
    for (let v = 0; v < map.length; v += 1) {
      const key = `${Math.round(primitive.positions[v * 3] * WELD_GRID_PER_METER)},${Math.round(primitive.positions[v * 3 + 1] * WELD_GRID_PER_METER)},${Math.round(primitive.positions[v * 3 + 2] * WELD_GRID_PER_METER)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      map[v] = id;
    }
    return map;
  });
  const stride = Math.max(ids.size, 1);
  const edges = new Map<number, number>();
  const visit = (from: number, to: number) => {
    if (from === to) return;
    const forward = from < to;
    const key = forward ? from * stride + to : to * stride + from;
    const current = edges.get(key) ?? 0;
    const f = current & COUNTER_CAP;
    const b = current >>> 16;
    edges.set(key, forward ? Math.min(f + 1, COUNTER_CAP) | (b << 16) : f | (Math.min(b + 1, COUNTER_CAP) << 16));
  };
  primitives.forEach((p, pi) => {
    const m = welded[pi]!;
    for (let i = 0; i < p.indices.length; i += 3) {
      const a = m[p.indices[i]!]!;
      const b = m[p.indices[i + 1]!]!;
      const c = m[p.indices[i + 2]!]!;
      if (a === b || b === c || a === c) continue;
      visit(a, b);
      visit(b, c);
      visit(c, a);
    }
  });
  let sharedEdges = 0;
  let conflictingEdges = 0;
  let nonManifoldEdges = 0;
  for (const val of edges.values()) {
    const f = val & COUNTER_CAP;
    const b = val >>> 16;
    const total = f + b;
    if (total > 2) nonManifoldEdges += 1;
    else if (total === 2) {
      sharedEdges += 1;
      if (f === 2 || b === 2) conflictingEdges += 1;
    }
  }
  const buckets = new Map<string, RefTri[]>();
  for (const p of primitives) {
    const { positions, indices } = p;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]! * 3;
      const b = indices[i + 1]! * 3;
      const c = indices[i + 2]! * 3;
      const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
      const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
      const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
      let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq < DEGENERATE_AREA_SQUARED) continue;
      const invLen = 1 / Math.sqrt(lenSq);
      nx *= invLen; ny *= invLen; nz *= invLen;
      if (nx < -1e-4 || (Math.abs(nx) <= 1e-4 && (ny < -1e-4 || (Math.abs(ny) <= 1e-4 && nz < 0)))) {
        nx = -nx; ny = -ny; nz = -nz;
      }
      const d = nx * ax + ny * ay + nz * az;
      const key = `${Math.round(nx * PLANE_NORMAL_QUANT)},${Math.round(ny * PLANE_NORMAL_QUANT)},${Math.round(nz * PLANE_NORMAL_QUANT)},${Math.round(d * PLANE_OFFSET_QUANT)}`;
      const absX = Math.abs(nx), absY = Math.abs(ny), absZ = Math.abs(nz);
      const [u0, v0, u1, v1, u2, v2] = absX >= absY && absX >= absZ
        ? [ay, az, by, bz, cy, cz]
        : absY >= absZ
          ? [ax, az, bx, bz, cx, cz]
          : [ax, ay, bx, by, cx, cy];
      const entry: RefTri = {
        u0, v0, u1, v1, u2, v2,
        minU: Math.min(u0, u1, u2), minV: Math.min(v0, v1, v2),
        maxU: Math.max(u0, u1, u2), maxV: Math.max(v0, v1, v2),
        cu: (u0 + u1 + u2) / 3, cv: (v0 + v1 + v2) / 3,
      };
      const list = buckets.get(key);
      if (list) list.push(entry);
      else buckets.set(key, [entry]);
    }
  }
  let coplanarZFightingPairs = 0;
  for (const list of buckets.values()) {
    const limit = Math.min(list.length, COPLANAR_BUCKET_PAIR_CAP);
    for (let i = 0; i < limit; i += 1) {
      for (let j = i + 1; j < limit; j += 1) {
        if (refOverlap(list[i]!, list[j]!)) coplanarZFightingPairs += 1;
      }
    }
  }
  return { sharedEdges, conflictingEdges, nonManifoldEdges, coplanarZFightingPairs };
}

function makePrim(positions: number[], indices: number[], materialIndex = 0): AnyPrimitive {
  const vertexCount = positions.length / 3;
  return {
    positions: new Float64Array(positions),
    normals: new Float32Array(positions.length),
    uvs: new Float32Array(vertexCount * 2),
    indices: new Uint32Array(indices),
    materialIndex,
    geomName: "analysis-test",
  };
}

describe("SKP Zero-GC 타입 배열 용접 및 동일 평면 Z-fighting 분석", () => {
  it("-0과 +0 정규화 및 0.1mm 격자 경계에서 참조 구현과 100% 일치한다", () => {
    const prims: AnyPrimitive[] = [
      makePrim([-0, -1e-6, 0, 1, 0, 0, 1, 1, -0, 0, 1, 1e-6], [0, 1, 2, 0, 2, 3]),
      makePrim([0, 0, 0, 1, -0, 0, 1, 1, 0, 0, 1, 0], [0, 2, 1, 0, 3, 2], 1),
    ];
    const ref = referenceTopology(prims);
    const actual = analyzeStudioBg3dSkpMesh(prims, { orientationTriangleBudget: 100 });
    expect(actual.orientation).toEqual({
      status: "checked",
      sharedEdges: ref.sharedEdges,
      conflictingEdges: ref.conflictingEdges,
    });
    expect(actual.integrity.nonManifoldEdges).toBe(ref.nonManifoldEdges);
    expect(actual.integrity.coplanarZFightingPairs).toBe(ref.coplanarZFightingPairs);
  });

  it("int32 경계(±214,748.3646m)는 타입 배열 고속 경로로, 214km 초과는 문자열 Map 폴백으로 동일 결과를 낸다", () => {
    const boundary = 214_748.3646;
    const nearBoundPrims: AnyPrimitive[] = [
      makePrim([boundary, 0, 0, boundary - 1, 0, 0, boundary - 1, 1, 0, boundary, 1, 0], [0, 1, 2, 0, 2, 3]),
      makePrim([-boundary, 0, 0, -boundary + 1, 0, 0, -boundary + 1, 1, 0], [0, 1, 2], 1),
    ];
    const nearRef = referenceTopology(nearBoundPrims);
    const nearActual = analyzeStudioBg3dSkpMesh(nearBoundPrims, { orientationTriangleBudget: 100 });
    expect(nearActual.orientation.sharedEdges).toBe(nearRef.sharedEdges);
    expect(nearActual.orientation.conflictingEdges).toBe(nearRef.conflictingEdges);
    expect(nearActual.integrity.nonManifoldEdges).toBe(nearRef.nonManifoldEdges);
    expect(nearActual.integrity.coplanarZFightingPairs).toBe(nearRef.coplanarZFightingPairs);

    const far = 250_000;
    const farPrims: AnyPrimitive[] = [
      makePrim([far, 0, 0, far + 2, 0, 0, far + 2, 2, 0, far, 2, 0], [0, 1, 2, 0, 2, 3]),
      makePrim([far, 0, 0, far + 2, 0, 0, far + 2, 2, 0], [0, 2, 1], 1),
    ];
    const farRef = referenceTopology(farPrims);
    const farActual = analyzeStudioBg3dSkpMesh(farPrims, { orientationTriangleBudget: 100 });
    expect(farActual.orientation.sharedEdges).toBe(farRef.sharedEdges);
    expect(farActual.orientation.conflictingEdges).toBe(farRef.conflictingEdges);
    expect(farActual.integrity.nonManifoldEdges).toBe(farRef.nonManifoldEdges);
    expect(farActual.integrity.coplanarZFightingPairs).toBe(farRef.coplanarZFightingPairs);
  });

  it("버킷 상한 64개를 초과하는 동일 평면 삼각형에서 삽입 순서(0..63)와 교차 판정이 참조 구현과 정확히 같다", () => {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < 96; i += 1) {
      const shift = i < 64 ? (i % 8) * 0.25 : 0;
      const base = positions.length / 3;
      if (i % 3 === 0) {
        // X-주 법선 평면
        positions.push(0, shift, 0, 0, shift + 1, 0, 0, shift, 1);
      } else if (i % 3 === 1) {
        // 같은 평면 반대 방향 와인딩
        positions.push(0, shift + 0.1, 0.1, 0, shift + 0.1, 0.9, 0, shift + 0.9, 0.1);
      } else {
        // 앞 64개 이후(64..95)는 모두 원점에 겹치게 두어 상한 초과 시 무시됨을 검증
        positions.push(0, shift, 0.2, 0, shift + 0.6, 0.6, 0, shift + 0.2, 1.1);
      }
      indices.push(base, base + 1, base + 2);
    }
    // Y-주 법선과 Z-주 법선 평면의 순수 변 교차(꼭짓점 미포함 Star overlap)
    const starCases: number[][] = [
      // Z-plane: 두 정삼각형 겹침 (간선 교차)
      [0, -1, 5, 1, -1, 5, 0, 1.5, 5, -1, 0.5, 5, 1, 0.5, 5, 0, -1.5, 5],
      // Y-plane
      [-1, 7, 0, 1, 7, 0, 0, 7, 1.5, -1, 7, 0.5, 1, 7, 0.5, 0, 7, -1.5],
      // 맞닿기만 하는 두 삼각형(0쌍)
      [10, 0, 0, 11, 0, 0, 10, 1, 0, 11, 0, 0, 11, 1, 0, 10, 1, 0],
    ];
    for (const coords of starCases) {
      const base = positions.length / 3;
      positions.push(...coords);
      indices.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
    }
    const prims = [makePrim(positions, indices)];
    const ref = referenceTopology(prims);
    const actual = analyzeStudioBg3dSkpMesh(prims, { orientationTriangleBudget: 1_000 });
    expect(actual.orientation.sharedEdges).toBe(ref.sharedEdges);
    expect(actual.orientation.conflictingEdges).toBe(ref.conflictingEdges);
    expect(actual.integrity.nonManifoldEdges).toBe(ref.nonManifoldEdges);
    expect(actual.integrity.coplanarZFightingPairs).toBe(ref.coplanarZFightingPairs);
    expect(actual.integrity.coplanarZFightingPairs).toBeGreaterThan(100);
  });

  it("해시 테이블 자동 확장(고유 버킷 4,500개 이상) 및 비유한 좌표 거부 계약을 지킨다", () => {
    const planeCount = 4_500;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < planeCount; i += 1) {
      const base = positions.length / 3;
      const z = i * 0.05;
      positions.push(0, 0, z, 1, 0, z, 0, 1, z);
      indices.push(base, base + 1, base + 2);
      if (i % 100 === 0) {
        const b2 = positions.length / 3;
        positions.push(0.1, 0.1, z, 0.9, 0.1, z, 0.1, 0.9, z);
        indices.push(b2, b2 + 1, b2 + 2);
      }
    }
    const prims = [makePrim(positions, indices)];
    const ref = referenceTopology(prims);
    const actual = analyzeStudioBg3dSkpMesh(prims, { orientationTriangleBudget: 10_000 });
    expect(actual.integrity.coplanarZFightingPairs).toBe(ref.coplanarZFightingPairs);
    expect(actual.integrity.coplanarZFightingPairs).toBe(45);

    const broken = makePrim([0, 0, 0, Number.NaN, 0, 0, 0, 1, 0], [0, 1, 2]);
    expect(() => analyzeStudioBg3dSkpMesh([broken], { orientationTriangleBudget: 10 })).toThrow(StudioBg3dSkpConversionError);
  });
});
