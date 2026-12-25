/**
 * 생성 VRM 의 옷 · 머리카락이 체형 둘레에서 쓸 **살갗 가중치 전이**.
 *
 * 둘레 장은 정점의 스킨 가중치로 부위를 정한다. 옷과 머리카락은 그 아래 살갗과 다른 본에 묶이는 일이 흔하다 —
 * 상의 밑단은 몸통(hips · spine)에 묶여 허벅지 위에 걸리고, 치마는 치마 조인트(→ hips)에 묶여 허벅지를 덮고, 신발은
 * 발에만 묶여 발목을 감싸고, 머리카락은 머리에 묶여 목덜미 · 어깨에 얹힌다. 그러면 살갗은 굵어지는데 옷은 그대로라
 * 살갗이 옷을 뚫거나(허벅지 굵기 → 치마 · 상의 밑단, 종아리 → 신발 목, 목 · 위팔 → 머리카락), 옷만 따로 좁아진다
 * (골반 너비 −1 은 치마 밑단까지 좁혀 허벅지에 닿게 했다).
 *
 * 그래서 둘레를 계산할 때만 옷 · 머리카락은 자기 가중치 대신 **가장 가까운 살갗 조각의 가중치**를 쓴다(애니메이션
 * 스킨 가중치는 그대로다). 점에서 가장 가까운 몸 정점까지의 거리를 d₀ 라 하면, d₀ + `band` 안의 몸 정점 가중치를
 * 가까울수록 크게 섞는다(섞는 비중은 d₀ 에서 1, d₀ + band 에서 0 으로 매끈하게 줄어든다). 장은 옷이 실제로 있는
 * 자리에서 계산되므로 살갗과 옷 사이 여유가 같은 비율로 남는다 — 치마 허리는 골반 장을, 허벅지를 덮는 치마는 허벅지
 * 장을 받는다. 머리카락은 살갗에서 멀어질수록 덜 따르게 `reach` 로 가중치 합을 줄인다.
 */

import { tryWasmVrmSkinFloorProject } from "../wasm64/scene3d-accelerator/scene3d-wasm64-vrm-body-shape-ops";
import { tryWasmVrmTransferSkinWeights } from "../wasm64/scene3d-accelerator/scene3d-wasm64-vrm-paint-hlr-ops";

type Vec3 = readonly [number, number, number];

const ZERO_MOVE: Vec3 = [0, 0, 0];

/** 살갗에서 이 거리(`full`)까지는 전부 따르고 `zero` 에서 0 이 된다. 없으면 거리와 무관하게 따른다. */
export type StudioVrmSkinTransferReach = { readonly full: number; readonly zero: number };

/** 전이한 가중치를 정점마다 이만큼(관절 번호 · 가중치) 넘긴다. 몸 정점 몇 개가 섞이므로 4 보다 넉넉하다. */
export const STUDIO_VRM_SKIN_TRANSFER_INFLUENCES = 8;

export type StudioVrmSkinWeightTransfer = {
  /**
   * 점들(바인드 = 저작 좌표, xyz)에 전이한 가중치 — `STUDIO_VRM_SKIN_TRANSFER_INFLUENCES` 칸씩의 관절 번호와
   * 가중치. 칸보다 많으면 큰 것부터 남기고 합을 맞춘다. `reach` 를 주면 살갗에서 먼 점의 합이 1 아래로 준다.
   */
  readonly transfer: (points: ArrayLike<number>, reach?: StudioVrmSkinTransferReach) => {
    readonly joints: Uint16Array;
    readonly weights: Float32Array;
  };
};

/**
 * 몸 정점(xyz)과 그 스킨(정점당 4칸)으로 전이를 만든다. `band` 는 가장 가까운 정점 너머로 섞는 폭이다 — 몸 메시
 * 정점 간격보다 넓어야 옷이 몸 정점 하나하나의 계단을 따라 울지 않는다.
 */
export function createStudioVrmSkinWeightTransfer(
  positions: ArrayLike<number>,
  joints: ArrayLike<number>,
  weights: ArrayLike<number>,
  band: number,
): StudioVrmSkinWeightTransfer {
  const count = Math.min(Math.floor(positions.length / 3), Math.floor(joints.length / 4), Math.floor(weights.length / 4));
  const source = Float64Array.from({ length: count * 3 }, (_unused, index) => positions[index]!);
  const squared = new Float64Array(count);
  const width = band > 0 && Number.isFinite(band) ? band : 0;
  const slots = STUDIO_VRM_SKIN_TRANSFER_INFLUENCES;

  const transfer: StudioVrmSkinWeightTransfer["transfer"] = (points, reach) => {
    const accelerated = tryWasmVrmTransferSkinWeights(source, joints, weights, count, points, width, reach);
    if (accelerated) return accelerated;
    const total = Math.floor(points.length / 3);
    const outJoints = new Uint16Array(total * slots);
    const outWeights = new Float32Array(total * slots);
    const mix = new Map<number, number>();
    for (let target = 0; target < total; target += 1) {
      const x = points[target * 3]!;
      const y = points[target * 3 + 1]!;
      const z = points[target * 3 + 2]!;
      if (count === 0 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      // 제곱 거리로 가장 가까운 정점을 찾고, 제곱근은 섞는 폭 안의 정점에만 쓴다.
      let nearestSquared = Number.POSITIVE_INFINITY;
      for (let index = 0; index < count; index += 1) {
        const dx = source[index * 3]! - x;
        const dy = source[index * 3 + 1]! - y;
        const dz = source[index * 3 + 2]! - z;
        const d = dx * dx + dy * dy + dz * dz;
        squared[index] = d;
        if (d < nearestSquared) nearestSquared = d;
      }
      const nearest = Math.sqrt(nearestSquared);
      const limit = (nearest + width) * (nearest + width);
      let keep = 1;
      if (reach) {
        const t = (nearest - reach.full) / Math.max(1e-9, reach.zero - reach.full);
        keep = t <= 0 ? 1 : t >= 1 ? 0 : 1 - t * t * (3 - 2 * t);
      }
      if (!(keep > 0)) continue;
      mix.clear();
      let sum = 0;
      for (let index = 0; index < count; index += 1) {
        if (squared[index]! > limit) continue;
        const over = Math.sqrt(squared[index]!) - nearest;
        if (over > width) continue;
        const t = width > 0 ? over / width : 0;
        const share = (1 - t * t) * (1 - t * t);
        if (!(share > 0)) continue;
        sum += share;
        for (let slot = 0; slot < 4; slot += 1) {
          const weight = weights[index * 4 + slot]!;
          if (!(weight > 0)) continue;
          const joint = joints[index * 4 + slot]!;
          mix.set(joint, (mix.get(joint) ?? 0) + share * weight);
        }
      }
      const kept = [...mix].sort((left, right) => right[1] - left[1] || left[0] - right[0]).slice(0, slots);
      const keptSum = kept.reduce((acc, [, weight]) => acc + weight, 0);
      if (!(sum > 0) || !(keptSum > 0)) continue;
      // 남은 칸의 합을 1 로 맞추고(살갗 가중치는 정점마다 합 1), 살갗에서 먼 만큼(keep) 줄인다.
      const scale = keep / keptSum;
      kept.forEach(([joint, weight], slot) => {
        outJoints[target * slots + slot] = joint;
        outWeights[target * slots + slot] = weight * scale;
      });
    }
    return { joints: outJoints, weights: outWeights };
  };
  return Object.freeze({ transfer });
}

/**
 * 살갗 **바닥** — 옷 · 머리카락이 아래 살갗 면보다 덜 나가지 않게 하는 보정. 가중치 전이는 장을 그 점에서 계산하므로
 * 몸 메시가 성긴 곳(어깨 위 큰 삼각형)에서는 살갗 면이 정점 보간으로 움직인 만큼을 못 따라갈 수 있다. 그래서
 * 가장 가까운 몸 삼각형의 점(무게중심 좌표)에서 구운 변위와 법선을 보간해, 옷 점이 그 법선 방향으로 살갗보다 덜
 * 나갔으면 모자란 만큼 더 민다. 살갗에서 `radius` 보다 먼 점이나 살갗 안쪽에서 시작한 점은 건드리지 않는다.
 */
export type StudioVrmSkinFloor = {
  /** 변위 `move` 를 받은 점이 아래 살갗 면을 따라가도록 더할 변위. */
  readonly extraAt: (point: Vec3, move: Vec3) => Vec3;
  /** 여러 점과 변위를 한 번에 보정해 펼친 `Float64Array`(xyz)로 돌려준다. */
  readonly extraBatch: (points: ArrayLike<number>, moves: ArrayLike<number>) => Float64Array;
};

/**
 * 무게중심 좌표로 본 삼각형 위 가장 가까운 점(Ericson, Real-Time Collision Detection 5.1.5). `corners` 의 `base`
 * 부터 a · b · c 좌표 9개를 읽고 결과를 `out[0..2]` 에 쓴다(뜨거운 고리라 배열을 새로 만들지 않는다).
 */
function closestBarycentric(px: number, py: number, pz: number, corners: Float64Array, base: number, out: Float64Array): void {
  const ax = corners[base]!;
  const ay = corners[base + 1]!;
  const az = corners[base + 2]!;
  const abx = corners[base + 3]! - ax;
  const aby = corners[base + 4]! - ay;
  const abz = corners[base + 5]! - az;
  const acx = corners[base + 6]! - ax;
  const acy = corners[base + 7]! - ay;
  const acz = corners[base + 8]! - az;
  const set = (u: number, v: number, w: number) => {
    out[0] = u;
    out[1] = v;
    out[2] = w;
  };
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(1, 0, 0);
  const bpx = apx - abx;
  const bpy = apy - aby;
  const bpz = apz - abz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(0, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return set(1 - v, v, 0);
  }
  const cpx = apx - acx;
  const cpy = apy - acy;
  const cpz = apz - acz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(0, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return set(1 - w, 0, w);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return set(0, 1 - w, w);
  }
  const denominator = 1 / (va + vb + vc);
  const v = vb * denominator;
  const w = vc * denominator;
  return set(1 - v - w, v, w);
}

/**
 * 몸 메시(위치 · 법선 · 삼각형 인덱스, 정점마다 구운 변위)로 살갗 바닥을 만든다. 삼각형은 `radius` 크기 격자에
 * 넣어 두고 점 주변 27칸만 본다.
 */
export function createStudioVrmSkinFloor(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  indices: ArrayLike<number>,
  displacements: ArrayLike<number>,
  radius: number,
): StudioVrmSkinFloor {
  const triangles = Math.floor(indices.length / 3);
  const cellOf = (value: number) => Math.floor(value / radius);
  // 격자 좌표 셋을 안전한 정수 하나로(각 축 ±2^15 칸 안 — 몸은 수십 칸이다).
  const key = (x: number, y: number, z: number) => ((x + 32768) * 65536 + (y + 32768)) * 65536 + (z + 32768);

  type JsFloorGrid = {
    readonly corners: Float64Array;
    readonly spheres: Float64Array;
    readonly cells: Map<number, number[]>;
    readonly seen: Int32Array;
    readonly weights: Float64Array;
    query: number;
  };
  let jsGrid: JsFloorGrid | null = null;
  const ensureJsGrid = (): JsFloorGrid => {
    if (jsGrid) return jsGrid;
    const corners = new Float64Array(triangles * 9);
    // 삼각형을 감싸는 구(무게중심 · 반지름). 구까지의 거리가 지금 가장 가까운 거리보다 멀면 정밀 계산을 건너뛴다.
    const spheres = new Float64Array(triangles * 4);
    for (let triangle = 0; triangle < triangles; triangle += 1) {
      for (let corner = 0; corner < 3; corner += 1) {
        const vertex = indices[triangle * 3 + corner]!;
        for (let axis = 0; axis < 3; axis += 1) corners[triangle * 9 + corner * 3 + axis] = positions[vertex * 3 + axis]!;
      }
      const base = triangle * 9;
      let reach = 0;
      for (let axis = 0; axis < 3; axis += 1) {
        spheres[triangle * 4 + axis] = (corners[base + axis]! + corners[base + 3 + axis]! + corners[base + 6 + axis]!) / 3;
      }
      for (let corner = 0; corner < 3; corner += 1) {
        reach = Math.max(reach, Math.hypot(
          corners[base + corner * 3]! - spheres[triangle * 4]!,
          corners[base + corner * 3 + 1]! - spheres[triangle * 4 + 1]!,
          corners[base + corner * 3 + 2]! - spheres[triangle * 4 + 2]!,
        ));
      }
      spheres[triangle * 4 + 3] = reach;
    }
    const cells = new Map<number, number[]>();
    for (let triangle = 0; radius > 0 && triangle < triangles; triangle += 1) {
      const base = triangle * 9;
      const low = [0, 1, 2].map((axis) => cellOf(Math.min(corners[base + axis]!, corners[base + 3 + axis]!, corners[base + 6 + axis]!)));
      const high = [0, 1, 2].map((axis) => cellOf(Math.max(corners[base + axis]!, corners[base + 3 + axis]!, corners[base + 6 + axis]!)));
      for (let x = low[0]!; x <= high[0]!; x += 1) {
        for (let y = low[1]!; y <= high[1]!; y += 1) {
          for (let z = low[2]!; z <= high[2]!; z += 1) {
            const list = cells.get(key(x, y, z));
            if (list) list.push(triangle);
            else cells.set(key(x, y, z), [triangle]);
          }
        }
      }
    }
    jsGrid = {
      corners,
      spheres,
      cells,
      seen: new Int32Array(triangles).fill(-1),
      weights: new Float64Array(3),
      query: 0,
    };
    return jsGrid;
  };

  type WasmFloorSource = {
    readonly bodyPos: Float64Array;
    readonly bodyNrm: Float64Array;
    readonly bodyDisp: Float64Array;
    readonly bodyIndices: Uint32Array;
    readonly bodyVertexCount: number;
    readonly triCount: number;
  };
  let wasmSource: WasmFloorSource | null | undefined;
  const ensureWasmSource = (): WasmFloorSource | null => {
    if (wasmSource !== undefined) return wasmSource;
    const bodyVertexCount = Math.min(
      Math.floor(positions.length / 3),
      Math.floor(normals.length / 3),
      Math.floor(displacements.length / 3),
    );
    if (triangles === 0 || bodyVertexCount === 0 || !Number.isFinite(radius)) {
      wasmSource = null;
      return null;
    }
    const bodyIndices = new Uint32Array(triangles * 3);
    for (let i = 0; i < triangles * 3; i += 1) {
      const idx = indices[i]!;
      if (!Number.isInteger(idx) || idx < 0 || idx >= bodyVertexCount) {
        wasmSource = null;
        return null;
      }
      bodyIndices[i] = idx;
    }
    const len = bodyVertexCount * 3;
    const bodyPos = new Float64Array(len);
    const bodyNrm = new Float64Array(len);
    const bodyDisp = new Float64Array(len);
    for (let i = 0; i < len; i += 1) {
      bodyPos[i] = positions[i]!;
      bodyNrm[i] = normals[i]!;
      bodyDisp[i] = displacements[i]!;
    }
    wasmSource = { bodyPos, bodyNrm, bodyDisp, bodyIndices, bodyVertexCount, triCount: triangles };
    return wasmSource;
  };

  const extraAt = (point: Vec3, move: Vec3): Vec3 => {
    const grid = ensureJsGrid();
    if (!point.every(Number.isFinite) || grid.cells.size === 0) return ZERO_MOVE;
    grid.query += 1;
    const query = grid.query;
    const [px, py, pz] = point;
    let bestSquared = radius * radius;
    let found = -1;
    let fu = 0;
    let fv = 0;
    let fw = 0;
    const cx = cellOf(px);
    const cy = cellOf(py);
    const cz = cellOf(pz);
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (let z = cz - 1; z <= cz + 1; z += 1) {
          for (const triangle of grid.cells.get(key(x, y, z)) ?? []) {
            if (grid.seen[triangle] === query) continue;
            grid.seen[triangle] = query;
            const sx = px - grid.spheres[triangle * 4]!;
            const sy = py - grid.spheres[triangle * 4 + 1]!;
            const sz = pz - grid.spheres[triangle * 4 + 2]!;
            const gap = Math.sqrt(sx * sx + sy * sy + sz * sz) - grid.spheres[triangle * 4 + 3]!;
            if (gap > 0 && gap * gap >= bestSquared) continue;
            const base = triangle * 9;
            closestBarycentric(px, py, pz, grid.corners, base, grid.weights);
            const [u, v, w] = grid.weights as unknown as [number, number, number];
            const dx = px - (u * grid.corners[base]! + v * grid.corners[base + 3]! + w * grid.corners[base + 6]!);
            const dy = py - (u * grid.corners[base + 1]! + v * grid.corners[base + 4]! + w * grid.corners[base + 7]!);
            const dz = pz - (u * grid.corners[base + 2]! + v * grid.corners[base + 5]! + w * grid.corners[base + 8]!);
            const squared = dx * dx + dy * dy + dz * dz;
            if (squared < bestSquared) {
              bestSquared = squared;
              found = triangle;
              fu = u;
              fv = v;
              fw = w;
            }
          }
        }
      }
    }
    if (found < 0) return ZERO_MOVE;
    const ids = [indices[found * 3]!, indices[found * 3 + 1]!, indices[found * 3 + 2]!];
    const blend = (array: ArrayLike<number>, axis: number) =>
      fu * array[ids[0]! * 3 + axis]! + fv * array[ids[1]! * 3 + axis]! + fw * array[ids[2]! * 3 + axis]!;
    const nx = blend(normals, 0);
    const ny = blend(normals, 1);
    const nz = blend(normals, 2);
    const length = Math.hypot(nx, ny, nz);
    if (!(length > 1e-9)) return ZERO_MOVE;
    const base = found * 9;
    const atx = fu * grid.corners[base]! + fv * grid.corners[base + 3]! + fw * grid.corners[base + 6]!;
    const aty = fu * grid.corners[base + 1]! + fv * grid.corners[base + 4]! + fw * grid.corners[base + 7]!;
    const atz = fu * grid.corners[base + 2]! + fv * grid.corners[base + 5]! + fw * grid.corners[base + 8]!;
    // 살갗 안쪽에서 시작한 점(설계상 겹친 자리)은 밀어내지 않는다.
    if (((px - atx) * nx + (py - aty) * ny + (pz - atz) * nz) / length < -1e-4) return ZERO_MOVE;
    const deficit = ((blend(displacements, 0) - move[0]) * nx + (blend(displacements, 1) - move[1]) * ny
      + (blend(displacements, 2) - move[2]) * nz) / length;
    return deficit > 0 ? [(deficit * nx) / length, (deficit * ny) / length, (deficit * nz) / length] : ZERO_MOVE;
  };

  const extraBatch: StudioVrmSkinFloor["extraBatch"] = (points, moves) => {
    const count = Math.min(Math.floor(points.length / 3), Math.floor(moves.length / 3));
    if (count <= 0) return new Float64Array(0);
    if (triangles === 0 || !(radius > 0)) return new Float64Array(count * 3);
    const src = ensureWasmSource();
    if (src) {
      const accelerated = tryWasmVrmSkinFloorProject(
        src.bodyPos,
        src.bodyNrm,
        src.bodyDisp,
        src.bodyVertexCount,
        src.bodyIndices,
        src.triCount,
        points,
        moves,
        count,
        radius,
      );
      if (accelerated) return accelerated;
    }
    const out = new Float64Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const base = i * 3;
      const ex = extraAt(
        [points[base]!, points[base + 1]!, points[base + 2]!],
        [moves[base]!, moves[base + 1]!, moves[base + 2]!],
      );
      out[base] = ex[0];
      out[base + 1] = ex[1];
      out[base + 2] = ex[2];
    }
    return out;
  };
  return Object.freeze({ extraAt, extraBatch });
}
