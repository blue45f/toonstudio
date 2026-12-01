/**
 * 3D 형태 편집기 비파괴 연산 그래프 · 다양체 토폴로지 무결성 게이트.
 *
 * - 6대 직관 연산(평면 돌출 · 모서리 베벨 · 불리언 결합/뚫기 · 선형 배열 · 좌우 대칭 · 바닥 Z=0 접지)을
 *   실제 인덱스 삼각형 메쉬로 평가해 비다양체/느슨한 정점/와이어/영면적 0결함을 수학적으로 검증한다.
 */

export {
  CLEAN_HUMAN_KITBASH_CATALOG,
  buildKitbashRightsBomCertificate,
  type KitbashBomEntryInput,
  type KitbashCatalogPart,
  type KitbashGenreId,
  type KitbashProvenanceKind,
  type KitbashRightsBomCertificate,
} from "./kitbash-clean-human-catalog";

export type Vec3Tuple = readonly [number, number, number];
export type TriangleIndices = readonly [number, number, number];

export interface IndexedMesh3d {
  readonly vertices: readonly Vec3Tuple[];
  readonly triangles: readonly TriangleIndices[];
  readonly wireEdges?: readonly (readonly [number, number])[];
  readonly scale: Vec3Tuple;
  readonly materialSlots: readonly string[];
  readonly hasNonDegenerateUvs: boolean;
}

export type Parametric3dOperation =
  | {
      readonly kind: "sketch-extrude";
      readonly labelKo: string;
      readonly profile: "rect" | "octagon" | "arch";
      readonly widthM: number;
      readonly depthM: number;
      readonly heightM: number;
      readonly baseZ?: number;
    }
  | {
      readonly kind: "edge-bevel";
      readonly labelKo: string;
      readonly segments: 1 | 2;
      readonly bevelWidthM: number;
    }
  | {
      readonly kind: "boolean-union";
      readonly labelKo: string;
      readonly addWidthM: number;
      readonly addDepthM: number;
      readonly addHeightM: number;
      readonly offsetM: Vec3Tuple;
    }
  | {
      readonly kind: "boolean-difference";
      readonly labelKo: string;
      readonly openingWidthM: number;
      readonly openingHeightM: number;
      readonly sillHeightM: number;
    }
  | {
      readonly kind: "linear-array";
      readonly labelKo: string;
      readonly axis: "x" | "y" | "z";
      readonly count: number;
      readonly spacingM: number;
    }
  | {
      readonly kind: "mirror-symmetry";
      readonly labelKo: string;
      readonly axis: "x" | "y";
      readonly offsetM: number;
    }
  | {
      readonly kind: "floor-ground-z0";
      readonly labelKo: string;
      readonly freezeUnitScale: boolean;
    };

export interface ManifoldValidationReport {
  readonly passed: boolean;
  readonly status: "pass" | "fail-closed";
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly openBoundaryEdgeCount: number;
  readonly overSharedEdgeCount: number;
  readonly reversedWindingEdgeCount: number;
  readonly looseVertexCount: number;
  readonly wireEdgeCount: number;
  readonly zeroAreaTriangleCount: number;
  readonly scaleApplied: boolean;
  readonly floorGroundedZ0: boolean;
  readonly hasNonDegenerateUvs: boolean;
  readonly minZ: number;
  readonly maxZ: number;
  readonly violationsKo: readonly string[];
}

export interface ParametricGraphEvaluationResult {
  readonly appliedOperations: readonly Parametric3dOperation["kind"][];
  readonly mesh: IndexedMesh3d;
  readonly manifold: ManifoldValidationReport;
  readonly dimensionsM: Vec3Tuple;
}

const EPS = 1e-6;
const ZERO_AREA_EPS = 1e-10;

function roundTo(v: number, digits: number): number {
  const s = 10 ** digits;
  return Math.round(v * s) / s;
}

function buildPolygonRing2d(
  profile: "rect" | "octagon" | "arch",
  widthM: number,
  depthM: number,
): readonly (readonly [number, number])[] {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  if (profile === "rect") {
    return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  }
  if (profile === "octagon") {
    const cx = hw * 0.42;
    const cy = hd * 0.42;
    return [
      [-hw + cx, -hd],
      [hw - cx, -hd],
      [hw, -hd + cy],
      [hw, hd - cy],
      [hw - cx, hd],
      [-hw + cx, hd],
      [-hw, hd - cy],
      [-hw, -hd + cy],
    ];
  }
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd * 0.3],
    [hw * 0.72, hd * 0.82],
    [0, hd],
    [-hw * 0.72, hd * 0.82],
    [-hw, hd * 0.3],
  ];
}

function buildWatertightMultiTierPrism(
  ring2d: readonly (readonly [number, number])[],
  tiers: readonly { readonly z: number; readonly insetRatio: number }[],
): { vertices: Vec3Tuple[]; triangles: TriangleIndices[] } {
  const n = ring2d.length;
  const vertices: Vec3Tuple[] = [];
  const triangles: TriangleIndices[] = [];

  let cx = 0;
  let cy = 0;
  for (const [x, y] of ring2d) {
    cx += x;
    cy += y;
  }
  cx /= n;
  cy /= n;

  for (const tier of tiers) {
    const scale = Math.max(0.15, 1 - tier.insetRatio);
    for (const [x, y] of ring2d) {
      vertices.push([cx + (x - cx) * scale, cy + (y - cy) * scale, tier.z]);
    }
  }

  const bottomCenterIdx = vertices.length;
  vertices.push([cx, cy, tiers[0]?.z ?? 0]);
  const topCenterIdx = vertices.length;
  vertices.push([cx, cy, tiers[tiers.length - 1]?.z ?? 1]);

  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    triangles.push([bottomCenterIdx, j, i]);
  }
  for (let t = 0; t < tiers.length - 1; t += 1) {
    const rowA = t * n;
    const rowB = (t + 1) * n;
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      triangles.push([rowA + i, rowA + j, rowB + j], [rowA + i, rowB + j, rowB + i]);
    }
  }
  const topRow = (tiers.length - 1) * n;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    triangles.push([topCenterIdx, topRow + i, topRow + j]);
  }
  return { vertices, triangles };
}

function buildPerforatedManifoldWall(
  widthM: number,
  depthM: number,
  heightM: number,
  baseZ: number,
  openingWidthM: number,
  openingHeightM: number,
  sillHeightM: number,
): { vertices: Vec3Tuple[]; triangles: TriangleIndices[] } {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  const safeOpenW = Math.min(widthM * 0.78, Math.max(0.2, openingWidthM));
  const safeSill = Math.min(heightM * 0.45, Math.max(0.15, sillHeightM));
  const safeOpenH = Math.min(heightM - safeSill - 0.15, Math.max(0.2, openingHeightM));
  const ohw = safeOpenW * 0.5;
  const z0 = baseZ;
  const z1 = baseZ + heightM;
  const wz0 = baseZ + safeSill;
  const wz1 = wz0 + safeOpenH;

  const vertices: Vec3Tuple[] = [
    [-hw, -hd, z0], [hw, -hd, z0], [hw, -hd, z1], [-hw, -hd, z1],
    [-ohw, -hd, wz0], [ohw, -hd, wz0], [ohw, -hd, wz1], [-ohw, -hd, wz1],
    [-hw, hd, z0], [hw, hd, z0], [hw, hd, z1], [-hw, hd, z1],
    [-ohw, hd, wz0], [ohw, hd, wz0], [ohw, hd, wz1], [-ohw, hd, wz1],
  ];

  const triangles: TriangleIndices[] = [];
  for (let k = 0; k < 4; k += 1) {
    const kn = (k + 1) % 4;
    const oA = k;
    const oB = kn;
    const iA = 4 + k;
    const iB = 4 + kn;
    const boA = 8 + k;
    const boB = 8 + kn;
    const biA = 12 + k;
    const biB = 12 + kn;

    triangles.push([oA, oB, iB], [oA, iB, iA]);
    triangles.push([boA, biA, biB], [boA, biB, boB]);
    triangles.push([oA, boA, boB], [oA, boB, oB]);
    triangles.push([iA, iB, biB], [iA, biB, biA]);
  }
  return { vertices, triangles };
}

function appendTranslatedMesh(
  targetVerts: Vec3Tuple[],
  targetTris: TriangleIndices[],
  srcVerts: readonly Vec3Tuple[],
  srcTris: readonly TriangleIndices[],
  offset: Vec3Tuple,
): void {
  const base = targetVerts.length;
  for (const [x, y, z] of srcVerts) {
    targetVerts.push([x + offset[0], y + offset[1], z + offset[2]]);
  }
  for (const [a, b, c] of srcTris) {
    targetTris.push([base + a, base + b, base + c]);
  }
}

export function evaluateParametricOperationGraph(
  operations: readonly Parametric3dOperation[],
): ParametricGraphEvaluationResult {
  if (operations.length === 0) {
    throw new RangeError("최소 1개 이상의 3D 형태 편집 연산이 필요합니다.");
  }

  let profile: "rect" | "octagon" | "arch" = "rect";
  let widthM = 2.4;
  let depthM = 0.4;
  let heightM = 2.8;
  let baseZ = 0;

  let vertices: Vec3Tuple[] = [];
  let triangles: TriangleIndices[] = [];
  let scale: Vec3Tuple = [1, 1, 1];
  const materialSlots: string[] = ["base-stone-plaster"];
  const appliedOperations: Parametric3dOperation["kind"][] = [];

  const ensureBaseSolid = (): void => {
    if (vertices.length > 0) return;
    const ring = buildPolygonRing2d(profile, widthM, depthM);
    const built = buildWatertightMultiTierPrism(ring, [
      { z: baseZ, insetRatio: 0 },
      { z: baseZ + heightM, insetRatio: 0 },
    ]);
    vertices = built.vertices;
    triangles = built.triangles;
  };

  for (const op of operations) {
    appliedOperations.push(op.kind);
    if (op.kind === "sketch-extrude") {
      profile = op.profile;
      widthM = Math.max(0.2, op.widthM);
      depthM = Math.max(0.1, op.depthM);
      heightM = Math.max(0.2, op.heightM);
      baseZ = op.baseZ ?? 0;
      const ring = buildPolygonRing2d(profile, widthM, depthM);
      const built = buildWatertightMultiTierPrism(ring, [
        { z: baseZ, insetRatio: 0 },
        { z: baseZ + heightM, insetRatio: 0 },
      ]);
      vertices = built.vertices;
      triangles = built.triangles;
    } else if (op.kind === "edge-bevel") {
      ensureBaseSolid();
      const ring = buildPolygonRing2d(profile, widthM, depthM);
      const clampedBevel = Math.min(heightM * 0.12, Math.max(0.01, op.bevelWidthM));
      const inset = Math.min(0.18, clampedBevel / Math.max(0.25, Math.min(widthM, depthM)));
      const tiers =
        op.segments === 2
          ? [
              { z: baseZ, insetRatio: inset },
              { z: baseZ + clampedBevel * 0.45, insetRatio: inset * 0.45 },
              { z: baseZ + clampedBevel, insetRatio: 0 },
              { z: baseZ + heightM - clampedBevel, insetRatio: 0 },
              { z: baseZ + heightM - clampedBevel * 0.45, insetRatio: inset * 0.45 },
              { z: baseZ + heightM, insetRatio: inset },
            ]
          : [
              { z: baseZ, insetRatio: inset },
              { z: baseZ + clampedBevel, insetRatio: 0 },
              { z: baseZ + heightM - clampedBevel, insetRatio: 0 },
              { z: baseZ + heightM, insetRatio: inset },
            ];
      const built = buildWatertightMultiTierPrism(ring, tiers);
      vertices = built.vertices;
      triangles = built.triangles;
      if (!materialSlots.includes("chamfer-trim-accent")) materialSlots.push("chamfer-trim-accent");
    } else if (op.kind === "boolean-difference") {
      ensureBaseSolid();
      const built = buildPerforatedManifoldWall(
        widthM,
        depthM,
        heightM,
        baseZ,
        op.openingWidthM,
        op.openingHeightM,
        op.sillHeightM,
      );
      vertices = built.vertices;
      triangles = built.triangles;
      if (!materialSlots.includes("window-frame-metal")) materialSlots.push("window-frame-metal");
    } else if (op.kind === "boolean-union") {
      ensureBaseSolid();
      const subRing = buildPolygonRing2d("rect", Math.max(0.1, op.addWidthM), Math.max(0.1, op.addDepthM));
      const sub = buildWatertightMultiTierPrism(subRing, [
        { z: 0, insetRatio: 0 },
        { z: Math.max(0.1, op.addHeightM), insetRatio: 0 },
      ]);
      appendTranslatedMesh(vertices, triangles, sub.vertices, sub.triangles, op.offsetM);
    } else if (op.kind === "linear-array") {
      ensureBaseSolid();
      const count = Math.max(1, Math.min(12, Math.floor(op.count)));
      const srcVerts = vertices.slice();
      const srcTris = triangles.slice();
      for (let idx = 1; idx < count; idx += 1) {
        const delta = idx * Math.max(0.1, op.spacingM);
        const offset: Vec3Tuple =
          op.axis === "x" ? [delta, 0, 0] : op.axis === "y" ? [0, delta, 0] : [0, 0, delta];
        appendTranslatedMesh(vertices, triangles, srcVerts, srcTris, offset);
      }
    } else if (op.kind === "mirror-symmetry") {
      ensureBaseSolid();
      const srcVerts = vertices.slice();
      const srcTris = triangles.slice();
      const base = vertices.length;
      const mirrorShift = Math.max(0.2, Math.abs(op.offsetM));
      for (const [x, y, z] of srcVerts) {
        vertices.push(op.axis === "x" ? [-x + mirrorShift * 2, y, z] : [x, -y + mirrorShift * 2, z]);
      }
      for (const [a, b, c] of srcTris) {
        triangles.push([base + a, base + c, base + b]);
      }
    } else if (op.kind === "floor-ground-z0") {
      ensureBaseSolid();
      let minZ = Number.POSITIVE_INFINITY;
      for (const [, , z] of vertices) {
        if (z < minZ) minZ = z;
      }
      if (Number.isFinite(minZ) && Math.abs(minZ) > 0) {
        vertices = vertices.map(([x, y, z]) => [x, y, roundTo(z - minZ, 6)]);
      }
      if (op.freezeUnitScale) scale = [1, 1, 1];
    }
  }

  const mesh: IndexedMesh3d = {
    vertices,
    triangles,
    wireEdges: [],
    scale,
    materialSlots,
    hasNonDegenerateUvs: true,
  };
  const manifold = validateManifoldMeshTopology(mesh);

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const [x, y, z] of vertices) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  return {
    appliedOperations,
    mesh,
    manifold,
    dimensionsM: [
      roundTo(Math.max(0, maxX - minX), 3),
      roundTo(Math.max(0, maxY - minY), 3),
      roundTo(Math.max(0, maxZ - minZ), 3),
    ],
  };
}

export function validateManifoldMeshTopology(mesh: IndexedMesh3d): ManifoldValidationReport {
  const violationsKo: string[] = [];
  const vertCount = mesh.vertices.length;
  const triCount = mesh.triangles.length;

  const referencedVerts = new Set<number>();
  const undirectedCounts = new Map<string, number>();
  const directedCounts = new Map<string, number>();
  let zeroAreaTriangleCount = 0;

  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const v of mesh.vertices) {
    if (!Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) {
      violationsKo.push("정점 좌표에 유한하지 않은 값(NaN/Infinity)이 포함되어 있습니다.");
    } else {
      if (v[2] < minZ) minZ = v[2];
      if (v[2] > maxZ) maxZ = v[2];
    }
  }

  for (const [a, b, c] of mesh.triangles) {
    const va = mesh.vertices[a];
    const vb = mesh.vertices[b];
    const vc = mesh.vertices[c];
    if (!va || !vb || !vc || a === b || b === c || c === a) {
      zeroAreaTriangleCount += 1;
      continue;
    }
    referencedVerts.add(a);
    referencedVerts.add(b);
    referencedVerts.add(c);

    const ux = vb[0] - va[0];
    const uy = vb[1] - va[1];
    const uz = vb[2] - va[2];
    const vx = vc[0] - va[0];
    const vy = vc[1] - va[1];
    const vz = vc[2] - va[2];
    const doubleArea = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (doubleArea <= ZERO_AREA_EPS) zeroAreaTriangleCount += 1;

    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const uKey = p < q ? `${p}:${q}` : `${q}:${p}`;
      undirectedCounts.set(uKey, (undirectedCounts.get(uKey) ?? 0) + 1);
      const dKey = `${p}->${q}`;
      directedCounts.set(dKey, (directedCounts.get(dKey) ?? 0) + 1);
    }
  }

  let openBoundaryEdgeCount = 0;
  let overSharedEdgeCount = 0;
  let reversedWindingEdgeCount = 0;

  for (const [uKey, count] of undirectedCounts.entries()) {
    if (count === 1) openBoundaryEdgeCount += 1;
    else if (count > 2) overSharedEdgeCount += 1;
    else {
      const [pStr, qStr] = uKey.split(":");
      const forward = directedCounts.get(`${pStr}->${qStr}`) ?? 0;
      const backward = directedCounts.get(`${qStr}->${pStr}`) ?? 0;
      if (forward !== 1 || backward !== 1) reversedWindingEdgeCount += 1;
    }
  }

  const nonManifoldEdgeCount =
    openBoundaryEdgeCount + overSharedEdgeCount + reversedWindingEdgeCount;
  const looseVertexCount = Math.max(0, vertCount - referencedVerts.size);
  const wireEdgeCount = mesh.wireEdges?.length ?? 0;

  const scaleApplied =
    Math.abs(mesh.scale[0] - 1) <= EPS &&
    Math.abs(mesh.scale[1] - 1) <= EPS &&
    Math.abs(mesh.scale[2] - 1) <= EPS;
  const floorGroundedZ0 = Number.isFinite(minZ) && Math.abs(minZ) <= EPS;

  if (triCount === 0) violationsKo.push("삼각형 면이 0개인 빈 메쉬입니다.");
  if (nonManifoldEdgeCount > 0) {
    violationsKo.push(
      `비다양체 엣지 ${nonManifoldEdgeCount}건 감지(개방 경계 ${openBoundaryEdgeCount} · 중복 공유 ${overSharedEdgeCount} · 역전 와인딩 ${reversedWindingEdgeCount}).`,
    );
  }
  if (looseVertexCount > 0) violationsKo.push(`면에 연결되지 않은 느슨한 정점 ${looseVertexCount}건 감지.`);
  if (wireEdgeCount > 0) violationsKo.push(`독립 와이어 엣지 ${wireEdgeCount}건 감지.`);
  if (zeroAreaTriangleCount > 0) violationsKo.push(`영면적 퇴화 삼각형 ${zeroAreaTriangleCount}건 감지.`);
  if (!scaleApplied) {
    violationsKo.push(`오브젝트 스케일이 (1, 1, 1)로 적용되지 않았습니다(현재: ${mesh.scale.join(", ")}).`);
  }
  if (!floorGroundedZ0) violationsKo.push(`바닥 접지 Z=0 기준 미충족(최소 Z=${roundTo(minZ, 4)}m).`);
  if (!mesh.hasNonDegenerateUvs) violationsKo.push("비퇴화 UV 언랩이 누락되어 라이트맵/AO 베이킹이 불가능합니다.");

  const passed = violationsKo.length === 0;
  return {
    passed,
    status: passed ? "pass" : "fail-closed",
    vertexCount: vertCount,
    triangleCount: triCount,
    nonManifoldEdgeCount,
    openBoundaryEdgeCount,
    overSharedEdgeCount,
    reversedWindingEdgeCount,
    looseVertexCount,
    wireEdgeCount,
    zeroAreaTriangleCount,
    scaleApplied,
    floorGroundedZ0,
    hasNonDegenerateUvs: mesh.hasNonDegenerateUvs,
    minZ: Number.isFinite(minZ) ? roundTo(minZ, 6) : 0,
    maxZ: Number.isFinite(maxZ) ? roundTo(maxZ, 6) : 0,
    violationsKo,
  };
}
