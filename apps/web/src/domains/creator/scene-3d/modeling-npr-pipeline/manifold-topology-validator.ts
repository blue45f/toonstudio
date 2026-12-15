/**
 * 다양체 토폴로지 무결성 게이트(fail-closed).
 *
 * - P1-3: 보우타이(bowtie) 정점 링크 사이클 검사, 중복/이중면([a,b,c]+[a,c,b]) 차단,
 *   연결 컴포넌트별 부호 있는 부피(signed volume > 0) 검증으로 반전 셸(inside-out) 차단.
 * - P1-4: 위치 양자화 정점 용접(spatial welding) 선행으로 UV 심·하드 노멀 분할 메쉬의 오탐 차단.
 * - P1-5: 다중 셸 AABB + 삼각형-삼각형 교차 및 동일 평면(coplanar) 접촉 검출로 겹친 가짜 CSG 차단.
 * - P1-6: 실제 2D UV 외적 면적 계산(per-triangle UV area > 0)으로 무의미한 하드코딩 UV 플래그 제거.
 */

export type Vec2Tuple = readonly [number, number];
export type Vec3Tuple = readonly [number, number, number];
export type TriangleIndices = readonly [number, number, number];

export interface IndexedMesh3d {
  readonly vertices: readonly Vec3Tuple[];
  readonly triangles: readonly TriangleIndices[];
  readonly uvs?: readonly Vec2Tuple[];
  readonly uvTriangles?: readonly TriangleIndices[];
  readonly wireEdges?: readonly (readonly [number, number])[];
  readonly scale: Vec3Tuple;
  readonly materialSlots: readonly string[];
  readonly hasNonDegenerateUvs?: boolean;
}

export interface ManifoldValidationReport {
  readonly passed: boolean;
  readonly status: "pass" | "fail-closed";
  readonly vertexCount: number;
  readonly weldedVertexCount: number;
  readonly unweldedSeamVertexCount: number;
  readonly triangleCount: number;
  readonly componentCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly openBoundaryEdgeCount: number;
  readonly overSharedEdgeCount: number;
  readonly reversedWindingEdgeCount: number;
  readonly duplicateFaceCount: number;
  readonly bowtieVertexCount: number;
  readonly invertedShellCount: number;
  readonly shellIntersectionCount: number;
  readonly coplanarContactCount: number;
  readonly looseVertexCount: number;
  readonly wireEdgeCount: number;
  readonly zeroAreaTriangleCount: number;
  readonly degenerateUvTriangleCount: number;
  readonly scaleApplied: boolean;
  readonly floorGroundedZ0: boolean;
  readonly hasNonDegenerateUvs: boolean;
  readonly totalSignedVolumeM3: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly violationsKo: readonly string[];
}

const EPS = 1e-6;
const WELD_EPS = 1e-5;
const ZERO_AREA_EPS = 1e-10;
const UV_AREA_EPS = 1e-10;
const VOLUME_EPS = 1e-9;

function roundTo(v: number, digits: number): number {
  const s = 10 ** digits;
  return Math.round(v * s) / s;
}

function sub3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function segmentIntersectsTriangle(
  p0: Vec3Tuple,
  p1: Vec3Tuple,
  v0: Vec3Tuple,
  v1: Vec3Tuple,
  v2: Vec3Tuple,
): boolean {
  const dir = sub3(p1, p0);
  const e1 = sub3(v1, v0);
  const e2 = sub3(v2, v0);
  const h = cross3(dir, e2);
  const det = dot3(e1, h);
  if (Math.abs(det) <= 1e-10) return false;
  const invDet = 1 / det;
  const s = sub3(p0, v0);
  const u = invDet * dot3(s, h);
  if (u < -1e-6 || u > 1 + 1e-6) return false;
  const q = cross3(s, e1);
  const v = invDet * dot3(dir, q);
  if (v < -1e-6 || u + v > 1 + 1e-6) return false;
  const t = invDet * dot3(e2, q);
  return t >= -1e-6 && t <= 1 + 1e-6;
}

function projectTo2d(p: Vec3Tuple, dropAxis: 0 | 1 | 2): Vec2Tuple {
  if (dropAxis === 0) return [p[1], p[2]];
  if (dropAxis === 1) return [p[0], p[2]];
  return [p[0], p[1]];
}

function orient2d(a: Vec2Tuple, b: Vec2Tuple, c: Vec2Tuple): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTri2d(p: Vec2Tuple, a: Vec2Tuple, b: Vec2Tuple, c: Vec2Tuple): boolean {
  const o1 = orient2d(a, b, p);
  const o2 = orient2d(b, c, p);
  const o3 = orient2d(c, a, p);
  const hasNeg = o1 < -1e-8 || o2 < -1e-8 || o3 < -1e-8;
  const hasPos = o1 > 1e-8 || o2 > 1e-8 || o3 > 1e-8;
  return !(hasNeg && hasPos);
}

function segmentsIntersect2d(a: Vec2Tuple, b: Vec2Tuple, c: Vec2Tuple, d: Vec2Tuple): boolean {
  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);
  return ((o1 > 1e-8 && o2 < -1e-8) || (o1 < -1e-8 && o2 > 1e-8)) &&
    ((o3 > 1e-8 && o4 < -1e-8) || (o3 < -1e-8 && o4 > 1e-8));
}

function classifyTrianglePair(
  a0: Vec3Tuple,
  a1: Vec3Tuple,
  a2: Vec3Tuple,
  b0: Vec3Tuple,
  b1: Vec3Tuple,
  b2: Vec3Tuple,
): "none" | "coplanar" | "intersect" {
  // 빠른 AABB 배제
  const minAx = Math.min(a0[0], a1[0], a2[0]);
  const maxAx = Math.max(a0[0], a1[0], a2[0]);
  const minBx = Math.min(b0[0], b1[0], b2[0]);
  const maxBx = Math.max(b0[0], b1[0], b2[0]);
  if (maxAx < minBx - WELD_EPS || maxBx < minAx - WELD_EPS) return "none";

  const minAy = Math.min(a0[1], a1[1], a2[1]);
  const maxAy = Math.max(a0[1], a1[1], a2[1]);
  const minBy = Math.min(b0[1], b1[1], b2[1]);
  const maxBy = Math.max(b0[1], b1[1], b2[1]);
  if (maxAy < minBy - WELD_EPS || maxBy < minAy - WELD_EPS) return "none";

  const minAz = Math.min(a0[2], a1[2], a2[2]);
  const maxAz = Math.max(a0[2], a1[2], a2[2]);
  const minBz = Math.min(b0[2], b1[2], b2[2]);
  const maxBz = Math.max(b0[2], b1[2], b2[2]);
  if (maxAz < minBz - WELD_EPS || maxBz < minAz - WELD_EPS) return "none";

  const nA = cross3(sub3(a1, a0), sub3(a2, a0));
  const lenA = Math.hypot(nA[0], nA[1], nA[2]);
  if (lenA <= ZERO_AREA_EPS) return "none";
  const unitA: Vec3Tuple = [nA[0] / lenA, nA[1] / lenA, nA[2] / lenA];

  const d0 = dot3(sub3(b0, a0), unitA);
  const d1 = dot3(sub3(b1, a0), unitA);
  const d2 = dot3(sub3(b2, a0), unitA);

  // 동일 평면 접촉 판정
  if (Math.abs(d0) <= WELD_EPS && Math.abs(d1) <= WELD_EPS && Math.abs(d2) <= WELD_EPS) {
    const absX = Math.abs(unitA[0]);
    const absY = Math.abs(unitA[1]);
    const absZ = Math.abs(unitA[2]);
    const dropAxis: 0 | 1 | 2 = absX >= absY && absX >= absZ ? 0 : absY >= absZ ? 1 : 2;
    const pa = [projectTo2d(a0, dropAxis), projectTo2d(a1, dropAxis), projectTo2d(a2, dropAxis)] as const;
    const pb = [projectTo2d(b0, dropAxis), projectTo2d(b1, dropAxis), projectTo2d(b2, dropAxis)] as const;

    const aCenter: Vec2Tuple = [(pa[0][0] + pa[1][0] + pa[2][0]) / 3, (pa[0][1] + pa[1][1] + pa[2][1]) / 3];
    const bCenter: Vec2Tuple = [(pb[0][0] + pb[1][0] + pb[2][0]) / 3, (pb[0][1] + pb[1][1] + pb[2][1]) / 3];
    if (pointInTri2d(aCenter, pb[0], pb[1], pb[2]) || pointInTri2d(bCenter, pa[0], pa[1], pa[2])) {
      return "coplanar";
    }
    for (let i = 0; i < 3; i += 1) {
      if (pointInTri2d(pa[i]!, pb[0], pb[1], pb[2]) || pointInTri2d(pb[i]!, pa[0], pa[1], pa[2])) {
        return "coplanar";
      }
      for (let j = 0; j < 3; j += 1) {
        if (segmentsIntersect2d(pa[i]!, pa[(i + 1) % 3]!, pb[j]!, pb[(j + 1) % 3]!)) {
          return "coplanar";
        }
      }
    }
    return "none";
  }

  // 삼각형 B가 평면 A의 한쪽에만 있으면 교차 불가
  if ((d0 > WELD_EPS && d1 > WELD_EPS && d2 > WELD_EPS) || (d0 < -WELD_EPS && d1 < -WELD_EPS && d2 < -WELD_EPS)) {
    return "none";
  }

  const edgesA: readonly (readonly [Vec3Tuple, Vec3Tuple])[] = [[a0, a1], [a1, a2], [a2, a0]];
  const edgesB: readonly (readonly [Vec3Tuple, Vec3Tuple])[] = [[b0, b1], [b1, b2], [b2, b0]];
  for (const [p0, p1] of edgesA) {
    if (segmentIntersectsTriangle(p0, p1, b0, b1, b2)) return "intersect";
  }
  for (const [p0, p1] of edgesB) {
    if (segmentIntersectsTriangle(p0, p1, a0, a1, a2)) return "intersect";
  }
  return "none";
}

function pointInsideClosedShell(
  point: Vec3Tuple,
  shellTris: readonly TriangleIndices[],
  verts: readonly Vec3Tuple[],
): boolean {
  // 비축정렬 광선(+X, 미소 Y/Z 편향) 홀짝 교차 검사
  const farEnd: Vec3Tuple = [point[0] + 1e4, point[1] + 1.37e-3, point[2] + 2.91e-3];
  let hits = 0;
  for (const [a, b, c] of shellTris) {
    const va = verts[a];
    const vb = verts[b];
    const vc = verts[c];
    if (va && vb && vc && segmentIntersectsTriangle(point, farEnd, va, vb, vc)) {
      hits += 1;
    }
  }
  return hits % 2 === 1;
}

export function validateManifoldMeshTopology(mesh: IndexedMesh3d): ManifoldValidationReport {
  const violationsKo: string[] = [];
  const vertCount = mesh.vertices.length;
  const triCount = mesh.triangles.length;

  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let hasNonFiniteVertex = false;

  // P1-4: 공간 양자화 기반 정점 용접 (UV 심·하드 노멀 분할 정점 정규화)
  const weldMap = new Map<string, number>();
  const origToWelded = new Int32Array(vertCount);
  const weldedVerts: Vec3Tuple[] = [];

  for (let i = 0; i < vertCount; i += 1) {
    const v = mesh.vertices[i]!;
    if (!Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) {
      hasNonFiniteVertex = true;
      origToWelded[i] = -1;
      continue;
    }
    if (v[2] < minZ) minZ = v[2];
    if (v[2] > maxZ) maxZ = v[2];
    const qKey = `${Math.round(v[0] / WELD_EPS)},${Math.round(v[1] / WELD_EPS)},${Math.round(v[2] / WELD_EPS)}`;
    let wid = weldMap.get(qKey);
    if (wid === undefined) {
      wid = weldedVerts.length;
      weldMap.set(qKey, wid);
      weldedVerts.push(v);
    }
    origToWelded[i] = wid;
  }
  if (hasNonFiniteVertex) {
    violationsKo.push("정점 좌표에 유한하지 않은 값(NaN/Infinity)이 포함되어 있습니다.");
  }

  const referencedOrigVerts = new Set<number>();
  const undirectedEdgeToTris = new Map<string, number[]>();
  const directedCounts = new Map<string, number>();
  const faceTripleSeen = new Set<string>();
  const vertexLinks = new Map<number, (readonly [number, number])[]>();
  const weldedTris: TriangleIndices[] = [];

  let zeroAreaTriangleCount = 0;
  let duplicateFaceCount = 0;
  let degenerateUvTriangleCount = 0;

  const hasUvArray = Array.isArray(mesh.uvs) && mesh.uvs.length > 0;
  const uvTriSource = mesh.uvTriangles ?? mesh.triangles;

  for (let ti = 0; ti < triCount; ti += 1) {
    const [oa, ob, oc] = mesh.triangles[ti]!;
    const vaOrig = mesh.vertices[oa];
    const vbOrig = mesh.vertices[ob];
    const vcOrig = mesh.vertices[oc];
    const a = oa >= 0 && oa < vertCount ? origToWelded[oa]! : -1;
    const b = ob >= 0 && ob < vertCount ? origToWelded[ob]! : -1;
    const c = oc >= 0 && oc < vertCount ? origToWelded[oc]! : -1;

    if (!vaOrig || !vbOrig || !vcOrig || a < 0 || b < 0 || c < 0 || a === b || b === c || c === a) {
      zeroAreaTriangleCount += 1;
      degenerateUvTriangleCount += 1;
      continue;
    }

    referencedOrigVerts.add(oa);
    referencedOrigVerts.add(ob);
    referencedOrigVerts.add(oc);

    // P1-6: 실제 2D UV 외적 면적 검증
    if (!hasUvArray) {
      degenerateUvTriangleCount += 1;
    } else {
      const uvTri = uvTriSource[ti];
      const uvA = uvTri ? mesh.uvs![uvTri[0]] : undefined;
      const uvB = uvTri ? mesh.uvs![uvTri[1]] : undefined;
      const uvC = uvTri ? mesh.uvs![uvTri[2]] : undefined;
      if (
        !uvA || !uvB || !uvC ||
        !Number.isFinite(uvA[0]) || !Number.isFinite(uvA[1]) ||
        !Number.isFinite(uvB[0]) || !Number.isFinite(uvB[1]) ||
        !Number.isFinite(uvC[0]) || !Number.isFinite(uvC[1])
      ) {
        degenerateUvTriangleCount += 1;
      } else {
        const uvArea = 0.5 * Math.abs((uvB[0] - uvA[0]) * (uvC[1] - uvA[1]) - (uvB[1] - uvA[1]) * (uvC[0] - uvA[0]));
        if (uvArea <= UV_AREA_EPS) degenerateUvTriangleCount += 1;
      }
    }

    const va = weldedVerts[a]!;
    const vb = weldedVerts[b]!;
    const vc = weldedVerts[c]!;
    const nVec = cross3(sub3(vb, va), sub3(vc, va));
    if (Math.hypot(nVec[0], nVec[1], nVec[2]) <= ZERO_AREA_EPS) {
      zeroAreaTriangleCount += 1;
      continue;
    }

    // P1-3: 중복/이중면([a,b,c] + [a,c,b]) 차단
    const sortedTriple = [a, b, c].sort((x, y) => x - y).join(",");
    if (faceTripleSeen.has(sortedTriple)) {
      duplicateFaceCount += 1;
      continue;
    }
    faceTripleSeen.add(sortedTriple);

    const wTriIndex = weldedTris.length;
    weldedTris.push([a, b, c]);

    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const uKey = p < q ? `${p}:${q}` : `${q}:${p}`;
      let list = undirectedEdgeToTris.get(uKey);
      if (!list) {
        list = [];
        undirectedEdgeToTris.set(uKey, list);
      }
      list.push(wTriIndex);
      const dKey = `${p}->${q}`;
      directedCounts.set(dKey, (directedCounts.get(dKey) ?? 0) + 1);
    }

    // P1-3: 정점별 링크(반대편 방향 엣지) 수집
    for (const [center, nextV, prevV] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
      let links = vertexLinks.get(center);
      if (!links) {
        links = [];
        vertexLinks.set(center, links);
      }
      links.push([nextV, prevV]);
    }
  }

  let openBoundaryEdgeCount = 0;
  let overSharedEdgeCount = 0;
  let reversedWindingEdgeCount = 0;

  for (const [uKey, tris] of undirectedEdgeToTris.entries()) {
    if (tris.length === 1) openBoundaryEdgeCount += 1;
    else if (tris.length > 2) overSharedEdgeCount += 1;
    else {
      const [pStr, qStr] = uKey.split(":");
      const forward = directedCounts.get(`${pStr}->${qStr}`) ?? 0;
      const backward = directedCounts.get(`${qStr}->${pStr}`) ?? 0;
      if (forward !== 1 || backward !== 1) reversedWindingEdgeCount += 1;
    }
  }

  // P1-3: 보우타이 정점 링크 단일 사이클 검증
  let bowtieVertexCount = 0;
  for (const links of vertexLinks.values()) {
    const outMap = new Map<number, number>();
    const inCounts = new Map<number, number>();
    let invalidDegree = false;
    for (const [u, w] of links) {
      if (outMap.has(u)) {
        invalidDegree = true;
        break;
      }
      outMap.set(u, w);
      inCounts.set(w, (inCounts.get(w) ?? 0) + 1);
    }
    if (invalidDegree || outMap.size !== links.length) {
      bowtieVertexCount += 1;
      continue;
    }
    for (const count of inCounts.values()) {
      if (count !== 1) {
        invalidDegree = true;
        break;
      }
    }
    if (invalidDegree) {
      bowtieVertexCount += 1;
      continue;
    }
    // 단일 연결 사이클인지 순회 검증
    const start = links[0]![0];
    let curr = start;
    let visitedCount = 0;
    while (visitedCount < links.length) {
      const next = outMap.get(curr);
      if (next === undefined) break;
      curr = next;
      visitedCount += 1;
      if (curr === start) break;
    }
    if (visitedCount !== links.length || curr !== start) {
      bowtieVertexCount += 1;
    }
  }

  // P1-3: 연결 컴포넌트별 부호 있는 부피(signed volume > 0) 검증
  const triVisited = new Uint8Array(weldedTris.length);
  const components: TriangleIndices[][] = [];
  let invertedShellCount = 0;
  let totalSignedVolumeM3 = 0;

  for (let i = 0; i < weldedTris.length; i += 1) {
    if (triVisited[i]) continue;
    const comp: TriangleIndices[] = [];
    const queue = [i];
    triVisited[i] = 1;
    let head = 0;
    while (head < queue.length) {
      const curIdx = queue[head++]!;
      const tri = weldedTris[curIdx]!;
      comp.push(tri);
      for (const [p, q] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]] as const) {
        const uKey = p < q ? `${p}:${q}` : `${q}:${p}`;
        for (const nb of undirectedEdgeToTris.get(uKey) ?? []) {
          if (!triVisited[nb]) {
            triVisited[nb] = 1;
            queue.push(nb);
          }
        }
      }
    }
    components.push(comp);
    let vol6 = 0;
    for (const [a, b, c] of comp) {
      vol6 += dot3(weldedVerts[a]!, cross3(weldedVerts[b]!, weldedVerts[c]!));
    }
    const compVol = vol6 / 6;
    totalSignedVolumeM3 += compVol;
    if (compVol <= VOLUME_EPS) {
      invertedShellCount += 1;
    }
  }

  // P1-5: 다중 셸 교차 · 동일 평면 접촉 · 완전 내포 검출
  let shellIntersectionCount = 0;
  let coplanarContactCount = 0;
  if (components.length > 1) {
    const compBoxes = components.map((comp) => {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let minZb = Number.POSITIVE_INFINITY;
      let maxZb = Number.NEGATIVE_INFINITY;
      for (const [a, b, c] of comp) {
        for (const v of [weldedVerts[a]!, weldedVerts[b]!, weldedVerts[c]!]) {
          if (v[0] < minX) minX = v[0];
          if (v[0] > maxX) maxX = v[0];
          if (v[1] < minY) minY = v[1];
          if (v[1] > maxY) maxY = v[1];
          if (v[2] < minZb) minZb = v[2];
          if (v[2] > maxZb) maxZb = v[2];
        }
      }
      return { minX, maxX, minY, maxY, minZ: minZb, maxZ: maxZb };
    });

    for (let ci = 0; ci < components.length; ci += 1) {
      for (let cj = ci + 1; cj < components.length; cj += 1) {
        const ba = compBoxes[ci]!;
        const bb = compBoxes[cj]!;
        if (
          ba.maxX < bb.minX - WELD_EPS || bb.maxX < ba.minX - WELD_EPS ||
          ba.maxY < bb.minY - WELD_EPS || bb.maxY < ba.minY - WELD_EPS ||
          ba.maxZ < bb.minZ - WELD_EPS || bb.maxZ < ba.minZ - WELD_EPS
        ) {
          continue;
        }
        let foundIntersect = false;
        let foundCoplanar = false;
        for (const ta of components[ci]!) {
          for (const tb of components[cj]!) {
            const rel = classifyTrianglePair(
              weldedVerts[ta[0]]!, weldedVerts[ta[1]]!, weldedVerts[ta[2]]!,
              weldedVerts[tb[0]]!, weldedVerts[tb[1]]!, weldedVerts[tb[2]]!,
            );
            if (rel === "intersect") {
              foundIntersect = true;
              break;
            }
            if (rel === "coplanar") {
              foundCoplanar = true;
            }
          }
          if (foundIntersect) break;
        }
        if (foundIntersect) shellIntersectionCount += 1;
        if (foundCoplanar) coplanarContactCount += 1;
        // 삼각형 교차 없이 한 셸이 다른 셸 내부에 완전히 포함된 경우도 차단
        if (!foundIntersect && !foundCoplanar && components[ci]!.length > 0 && components[cj]!.length > 0) {
          const sampleA = weldedVerts[components[ci]![0]![0]]!;
          const sampleB = weldedVerts[components[cj]![0]![0]]!;
          if (
            pointInsideClosedShell(sampleA, components[cj]!, weldedVerts) ||
            pointInsideClosedShell(sampleB, components[ci]!, weldedVerts)
          ) {
            shellIntersectionCount += 1;
          }
        }
      }
    }
  }

  const nonManifoldEdgeCount =
    openBoundaryEdgeCount + overSharedEdgeCount + reversedWindingEdgeCount;
  const looseVertexCount = Math.max(0, vertCount - referencedOrigVerts.size);
  const wireEdgeCount = mesh.wireEdges?.length ?? 0;
  const unweldedSeamVertexCount = Math.max(0, referencedOrigVerts.size - weldedVerts.length);

  const scaleApplied =
    Number.isFinite(mesh.scale[0]) && Number.isFinite(mesh.scale[1]) && Number.isFinite(mesh.scale[2]) &&
    Math.abs(mesh.scale[0] - 1) <= EPS &&
    Math.abs(mesh.scale[1] - 1) <= EPS &&
    Math.abs(mesh.scale[2] - 1) <= EPS;
  const floorGroundedZ0 = Number.isFinite(minZ) && Math.abs(minZ) <= EPS;
  const hasNonDegenerateUvs =
    hasUvArray && triCount > 0 && degenerateUvTriangleCount === 0 && mesh.hasNonDegenerateUvs !== false;

  if (triCount === 0) violationsKo.push("삼각형 면이 0개인 빈 메쉬입니다.");
  if (nonManifoldEdgeCount > 0) {
    violationsKo.push(
      `비다양체 엣지 ${nonManifoldEdgeCount}건 감지(개방 경계 ${openBoundaryEdgeCount} · 중복 공유 ${overSharedEdgeCount} · 역전 와인딩 ${reversedWindingEdgeCount}).`,
    );
  }
  if (duplicateFaceCount > 0) violationsKo.push(`중복·이중 삼각형 면 ${duplicateFaceCount}건 감지.`);
  if (bowtieVertexCount > 0) violationsKo.push(`보우타이(핀치) 비다양체 정점 ${bowtieVertexCount}건 감지.`);
  if (invertedShellCount > 0) violationsKo.push(`내부가 뒤집힌 반전 셸(signed volume <= 0) ${invertedShellCount}건 감지.`);
  if (shellIntersectionCount > 0) violationsKo.push(`겹치는 다중 셸 교차 ${shellIntersectionCount}건 감지(CSG 미통합).`);
  if (coplanarContactCount > 0) violationsKo.push(`동일 평면 접촉 다중 셸 ${coplanarContactCount}건 감지(Z-파이팅 위험).`);
  if (looseVertexCount > 0) violationsKo.push(`면에 연결되지 않은 느슨한 정점 ${looseVertexCount}건 감지.`);
  if (wireEdgeCount > 0) violationsKo.push(`독립 와이어 엣지 ${wireEdgeCount}건 감지.`);
  if (zeroAreaTriangleCount > 0) violationsKo.push(`영면적 퇴화 삼각형 ${zeroAreaTriangleCount}건 감지.`);
  if (!scaleApplied) {
    violationsKo.push(`오브젝트 스케일이 (1, 1, 1)로 적용되지 않았습니다(현재: ${mesh.scale.join(", ")}).`);
  }
  if (!floorGroundedZ0) violationsKo.push(`바닥 접지 Z=0 기준 미충족(최소 Z=${roundTo(minZ, 4)}m).`);
  if (!hasNonDegenerateUvs) {
    violationsKo.push(
      hasUvArray
        ? `UV 면적이 0 이하인 퇴화 삼각형 ${degenerateUvTriangleCount}건이 감지되었습니다.`
        : "실제 UV 좌표 배열이 누락되어 라이트맵/AO 베이킹이 불가능합니다.",
    );
  }

  const passed = violationsKo.length === 0;
  return {
    passed,
    status: passed ? "pass" : "fail-closed",
    vertexCount: vertCount,
    weldedVertexCount: weldedVerts.length,
    unweldedSeamVertexCount,
    triangleCount: triCount,
    componentCount: components.length,
    nonManifoldEdgeCount,
    openBoundaryEdgeCount,
    overSharedEdgeCount,
    reversedWindingEdgeCount,
    duplicateFaceCount,
    bowtieVertexCount,
    invertedShellCount,
    shellIntersectionCount,
    coplanarContactCount,
    looseVertexCount,
    wireEdgeCount,
    zeroAreaTriangleCount,
    degenerateUvTriangleCount,
    scaleApplied,
    floorGroundedZ0,
    hasNonDegenerateUvs,
    totalSignedVolumeM3: roundTo(totalSignedVolumeM3, 6),
    minZ: Number.isFinite(minZ) ? roundTo(minZ, 6) : 0,
    maxZ: Number.isFinite(maxZ) ? roundTo(maxZ, 6) : 0,
    violationsKo,
  };
}
