/**
 * 3D 형태 편집기 비파괴 연산 그래프 · 실측 박스 투영 UV · 단일 셸 CSG 결합.
 *
 * - P1-5: 상부 적층 boolean-union을 내부 면·동일 평면 접촉 없는 단일 셸 계단형 솔리드로 통합.
 * - P1-6: 모든 생성 삼각형에 실측 2D 박스 투영 UV(uvs + uvTriangles)를 부여하고 scale 미고정 시 보존.
 * - P2-2: buildPerforatedManifoldWall에 양의 여백 검증을 적용해 음수/반전 개구부 링을 fail-closed 차단.
 * - P2-3/P2-4: edge-bevel과 boolean-difference를 베벨 관통 벽체로 동시 합성하며,
 *   배열·대칭·결합 이후 기초 솔리드 파괴 연산이 오면 조용히 버리지 않고 RangeError로 거부한다.
 */

import {
  validateManifoldMeshTopology,
  type IndexedMesh3d,
  type ManifoldValidationReport,
  type TriangleIndices,
  type Vec2Tuple,
  type Vec3Tuple,
} from "./manifold-topology-validator";

export {
  CLEAN_HUMAN_KITBASH_CATALOG,
  ALLOWED_COMMERCIAL_LICENSES,
  buildKitbashRightsBomCertificate,
  sha256Hex,
  type KitbashBomEntryInput,
  type KitbashCatalogPart,
  type KitbashGenreId,
  type KitbashProvenanceKind,
  type KitbashRightsBomCertificate,
} from "./kitbash-clean-human-catalog";

export {
  validateManifoldMeshTopology,
  type IndexedMesh3d,
  type ManifoldValidationReport,
  type TriangleIndices,
  type Vec2Tuple,
  type Vec3Tuple,
} from "./manifold-topology-validator";

export type Parametric3dOperation =
  | {
      readonly kind: "sketch-extrude";
      readonly labelKo: string;
      readonly profile: "rect" | "octagon" | "arch";
      readonly widthM: number;
      readonly depthM: number;
      readonly heightM: number;
      readonly baseZ?: number;
      readonly initialScale?: Vec3Tuple;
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

export interface ParametricGraphEvaluationResult {
  readonly appliedOperations: readonly Parametric3dOperation["kind"][];
  readonly mesh: IndexedMesh3d;
  readonly manifold: ManifoldValidationReport;
  readonly dimensionsM: Vec3Tuple;
}

const MIN_WALL_FRAME_MARGIN_M = 0.08;
const MIN_OPENING_SPAN_M = 0.15;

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
      [-hw + cx, -hd], [hw - cx, -hd], [hw, -hd + cy], [hw, hd - cy],
      [hw - cx, hd], [-hw + cx, hd], [-hw, hd - cy], [-hw, -hd + cy],
    ];
  }
  return [
    [-hw, -hd], [hw, -hd], [hw, hd * 0.3], [hw * 0.72, hd * 0.82],
    [0, hd], [-hw * 0.72, hd * 0.82], [-hw, hd * 0.3],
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

/**
 * 창문·아치 관통 개구부(선택적 마이크로 베벨 포함)를 가진 종수-1 수밀 다양체 벽체 생성(P2-2, P2-4).
 */
function buildPerforatedManifoldWall(
  widthM: number,
  depthM: number,
  heightM: number,
  baseZ: number,
  openingWidthM: number,
  openingHeightM: number,
  sillHeightM: number,
  bevelSpec: { readonly segments: 1 | 2; readonly bevelWidthM: number } | null,
): { vertices: Vec3Tuple[]; triangles: TriangleIndices[] } {
  if (
    !Number.isFinite(widthM) || !Number.isFinite(depthM) || !Number.isFinite(heightM) ||
    !Number.isFinite(openingWidthM) || !Number.isFinite(openingHeightM) || !Number.isFinite(sillHeightM)
  ) {
    throw new RangeError("벽체 및 개구부 치수는 유한 숫자여야 합니다.");
  }
  const maxOpenW = widthM - MIN_WALL_FRAME_MARGIN_M * 2;
  const maxOpenH = heightM - sillHeightM - MIN_WALL_FRAME_MARGIN_M;
  if (
    maxOpenW < MIN_OPENING_SPAN_M ||
    sillHeightM < MIN_WALL_FRAME_MARGIN_M ||
    maxOpenH < MIN_OPENING_SPAN_M ||
    openingWidthM < MIN_OPENING_SPAN_M ||
    openingHeightM < MIN_OPENING_SPAN_M ||
    openingWidthM > maxOpenW ||
    openingHeightM > maxOpenH
  ) {
    throw new RangeError(
      `개구부 치수가 벽체 유효 여백(${MIN_WALL_FRAME_MARGIN_M}m)을 벗어나 반전·퇴화 링이 발생합니다(벽체 ${widthM}×${heightM}m, 개구부 ${openingWidthM}×${openingHeightM}m, 하단 ${sillHeightM}m).`,
    );
  }

  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  const ohw = openingWidthM * 0.5;
  const z0 = baseZ;
  const z1 = baseZ + heightM;
  const wz0 = baseZ + sillHeightM;
  const wz1 = wz0 + openingHeightM;

  const sideMargin = Math.min(hw - ohw, sillHeightM, heightM - (sillHeightM + openingHeightM));
  const rawBevel = bevelSpec ? Math.min(bevelSpec.bevelWidthM, hd * 0.4, sideMargin * 0.35) : 0;

  interface WallYSlice {
    readonly y: number;
    readonly inset: number;
  }
  const slices: WallYSlice[] =
    bevelSpec && rawBevel >= 0.005
      ? bevelSpec.segments === 2
        ? [
            { y: -hd, inset: rawBevel },
            { y: -hd + rawBevel * 0.45, inset: rawBevel * 0.45 },
            { y: -hd + rawBevel, inset: 0 },
            { y: hd - rawBevel, inset: 0 },
            { y: hd - rawBevel * 0.45, inset: rawBevel * 0.45 },
            { y: hd, inset: rawBevel },
          ]
        : [
            { y: -hd, inset: rawBevel },
            { y: -hd + rawBevel, inset: 0 },
            { y: hd - rawBevel, inset: 0 },
            { y: hd, inset: rawBevel },
          ]
      : [
          { y: -hd, inset: 0 },
          { y: hd, inset: 0 },
        ];

  const vertices: Vec3Tuple[] = [];
  for (const s of slices) {
    const oW = hw - s.inset;
    const iW = ohw + s.inset;
    const oZ0 = z0 + s.inset;
    const oZ1 = z1 - s.inset;
    const iZ0 = wz0 - s.inset;
    const iZ1 = wz1 + s.inset;
    // 각 슬라이스마다 외곽 4정점 + 내곽 4정점 = 8정점
    vertices.push(
      [-oW, s.y, oZ0], [oW, s.y, oZ0], [oW, s.y, oZ1], [-oW, s.y, oZ1],
      [-iW, s.y, iZ0], [iW, s.y, iZ0], [iW, s.y, iZ1], [-iW, s.y, iZ1],
    );
  }

  const triangles: TriangleIndices[] = [];
  const lastSliceBase = (slices.length - 1) * 8;

  // 전면(-Y 외향) 및 후면(+Y 외향) 환형 캡
  for (let k = 0; k < 4; k += 1) {
    const kn = (k + 1) % 4;
    triangles.push([k, kn, 4 + kn], [k, 4 + kn, 4 + k]);
    const boA = lastSliceBase + k;
    const boB = lastSliceBase + kn;
    const biA = lastSliceBase + 4 + k;
    const biB = lastSliceBase + 4 + kn;
    triangles.push([boA, biA, biB], [boA, biB, boB]);
  }

  // 연속 슬라이스 간 외곽 측면 + 창문 내측 개구부 측면 연결
  for (let sIdx = 0; sIdx < slices.length - 1; sIdx += 1) {
    const cur = sIdx * 8;
    const nxt = (sIdx + 1) * 8;
    for (let k = 0; k < 4; k += 1) {
      const kn = (k + 1) % 4;
      triangles.push([cur + k, nxt + k, nxt + kn], [cur + k, nxt + kn, cur + kn]);
      triangles.push([cur + 4 + k, cur + 4 + kn, nxt + 4 + kn], [cur + 4 + k, nxt + 4 + kn, nxt + 4 + k]);
    }
  }
  return { vertices, triangles };
}

/**
 * 상부 직육면체가 하부 직육면체 상단 면 내부에 정확히 올라앉는 경우
 * 내부 중복면 없이 1개 수밀 컴포넌트(종수 0)로 합치는 실물 CSG 계단 결합(P1-5).
 */
function buildSteppedSingleShellUnion(
  baseWidthM: number,
  baseDepthM: number,
  baseHeightM: number,
  baseZ: number,
  addWidthM: number,
  addDepthM: number,
  addHeightM: number,
  offsetM: Vec3Tuple,
): { vertices: Vec3Tuple[]; triangles: TriangleIndices[] } | null {
  const hw = baseWidthM * 0.5;
  const hd = baseDepthM * 0.5;
  const z0 = baseZ;
  const z1 = baseZ + baseHeightM;
  const ux0 = offsetM[0] - addWidthM * 0.5;
  const ux1 = offsetM[0] + addWidthM * 0.5;
  const uy0 = offsetM[1] - addDepthM * 0.5;
  const uy1 = offsetM[1] + addDepthM * 0.5;
  const uz0 = offsetM[2];
  const uz1 = offsetM[2] + addHeightM;

  const touchesTop = Math.abs(uz0 - z1) <= 1e-4;
  const strictlyInsideFootprint =
    ux0 > -hw + 0.01 && ux1 < hw - 0.01 && uy0 > -hd + 0.01 && uy1 < hd - 0.01;
  if (!touchesTop || !strictlyInsideFootprint || addHeightM <= 0.01) {
    return null;
  }

  const vertices: Vec3Tuple[] = [
    [-hw, -hd, z0], [hw, -hd, z0], [hw, hd, z0], [-hw, hd, z0],
    [-hw, -hd, z1], [hw, -hd, z1], [hw, hd, z1], [-hw, hd, z1],
    [ux0, uy0, z1], [ux1, uy0, z1], [ux1, uy1, z1], [ux0, uy1, z1],
    [ux0, uy0, uz1], [ux1, uy0, uz1], [ux1, uy1, uz1], [ux0, uy1, uz1],
  ];
  const triangles: TriangleIndices[] = [
    [0, 3, 2], [0, 2, 1],
    [12, 13, 14], [12, 14, 15],
  ];
  for (let k = 0; k < 4; k += 1) {
    const kn = (k + 1) % 4;
    triangles.push([k, kn, 4 + kn], [k, 4 + kn, 4 + k]);
    triangles.push([4 + k, 4 + kn, 8 + kn], [4 + k, 8 + kn, 8 + k]);
    triangles.push([8 + k, 8 + kn, 12 + kn], [8 + k, 12 + kn, 12 + k]);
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

/**
 * 모든 삼각형의 주법선 축으로 실측 박스 투영 UV를 생성한다(P1-6: 비퇴화 2D UV 면적 실측 보장).
 */
function buildBoxProjectedUvs(
  vertices: readonly Vec3Tuple[],
  triangles: readonly TriangleIndices[],
): { uvs: Vec2Tuple[]; uvTriangles: TriangleIndices[] } {
  const uvs: Vec2Tuple[] = [];
  const uvTriangles: TriangleIndices[] = [];
  const uvScale = 0.25;

  for (const [a, b, c] of triangles) {
    const va = vertices[a]!;
    const vb = vertices[b]!;
    const vc = vertices[c]!;
    const ux = vb[0] - va[0];
    const uy = vb[1] - va[1];
    const uz = vb[2] - va[2];
    const vx = vc[0] - va[0];
    const vy = vc[1] - va[1];
    const vz = vc[2] - va[2];
    const nx = Math.abs(uy * vz - uz * vy);
    const ny = Math.abs(uz * vx - ux * vz);
    const nz = Math.abs(ux * vy - uy * vx);

    const project = (p: Vec3Tuple): Vec2Tuple => {
      if (nx >= ny && nx >= nz) return [roundTo(p[1] * uvScale + 0.5, 6), roundTo(p[2] * uvScale + 0.02, 6)];
      if (ny >= nz) return [roundTo(p[0] * uvScale + 0.5, 6), roundTo(p[2] * uvScale + 0.02, 6)];
      return [roundTo(p[0] * uvScale + 0.5, 6), roundTo(p[1] * uvScale + 0.5, 6)];
    };

    const baseIdx = uvs.length;
    uvs.push(project(va), project(vb), project(vc));
    uvTriangles.push([baseIdx, baseIdx + 1, baseIdx + 2]);
  }
  return { uvs, uvTriangles };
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
  let bevelSpec: { readonly segments: 1 | 2; readonly bevelWidthM: number } | null = null;
  let openingSpec: { readonly openingWidthM: number; readonly openingHeightM: number; readonly sillHeightM: number } | null = null;
  let hasPostBaseStructuralOp = false;

  let vertices: Vec3Tuple[] = [];
  let triangles: TriangleIndices[] = [];
  let scale: Vec3Tuple = [1, 1, 1];
  const materialSlots: string[] = ["base-stone-plaster"];
  const appliedOperations: Parametric3dOperation["kind"][] = [];

  const rebuildBaseSolid = (): void => {
    if (openingSpec) {
      const built = buildPerforatedManifoldWall(
        widthM,
        depthM,
        heightM,
        baseZ,
        openingSpec.openingWidthM,
        openingSpec.openingHeightM,
        openingSpec.sillHeightM,
        bevelSpec,
      );
      vertices = built.vertices;
      triangles = built.triangles;
      return;
    }
    const ring = buildPolygonRing2d(profile, widthM, depthM);
    if (bevelSpec) {
      const clampedBevel = Math.min(heightM * 0.12, Math.max(0.01, bevelSpec.bevelWidthM));
      const inset = Math.min(0.18, clampedBevel / Math.max(0.25, Math.min(widthM, depthM)));
      const tiers =
        bevelSpec.segments === 2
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
      return;
    }
    const built = buildWatertightMultiTierPrism(ring, [
      { z: baseZ, insetRatio: 0 },
      { z: baseZ + heightM, insetRatio: 0 },
    ]);
    vertices = built.vertices;
    triangles = built.triangles;
  };

  for (const op of operations) {
    if (op.kind === "sketch-extrude") {
      if (hasPostBaseStructuralOp) {
        throw new RangeError("배열·대칭·결합 이후에는 sketch-extrude를 다시 실행할 수 없습니다.");
      }
      profile = op.profile;
      widthM = Math.max(0.2, op.widthM);
      depthM = Math.max(0.1, op.depthM);
      heightM = Math.max(0.2, op.heightM);
      baseZ = op.baseZ ?? 0;
      if (op.initialScale) scale = op.initialScale;
      rebuildBaseSolid();
      appliedOperations.push(op.kind);
    } else if (op.kind === "edge-bevel") {
      if (hasPostBaseStructuralOp) {
        throw new RangeError("배열·대칭·결합 이후에는 edge-bevel을 적용할 수 없습니다(선행 연산 유실 방지).");
      }
      bevelSpec = { segments: op.segments, bevelWidthM: op.bevelWidthM };
      rebuildBaseSolid();
      if (!materialSlots.includes("chamfer-trim-accent")) materialSlots.push("chamfer-trim-accent");
      appliedOperations.push(op.kind);
    } else if (op.kind === "boolean-difference") {
      if (hasPostBaseStructuralOp) {
        throw new RangeError("배열·대칭·결합 이후에는 boolean-difference를 적용할 수 없습니다(선행 연산 유실 방지).");
      }
      openingSpec = {
        openingWidthM: op.openingWidthM,
        openingHeightM: op.openingHeightM,
        sillHeightM: op.sillHeightM,
      };
      rebuildBaseSolid();
      if (!materialSlots.includes("window-frame-metal")) materialSlots.push("window-frame-metal");
      appliedOperations.push(op.kind);
    } else if (op.kind === "boolean-union") {
      if (vertices.length === 0) rebuildBaseSolid();
      const stepped =
        !hasPostBaseStructuralOp && !openingSpec && !bevelSpec && profile === "rect"
          ? buildSteppedSingleShellUnion(
              widthM, depthM, heightM, baseZ,
              op.addWidthM, op.addDepthM, op.addHeightM, op.offsetM,
            )
          : null;
      if (stepped) {
        vertices = stepped.vertices;
        triangles = stepped.triangles;
      } else {
        const subRing = buildPolygonRing2d("rect", Math.max(0.1, op.addWidthM), Math.max(0.1, op.addDepthM));
        const sub = buildWatertightMultiTierPrism(subRing, [
          { z: 0, insetRatio: 0 },
          { z: Math.max(0.1, op.addHeightM), insetRatio: 0 },
        ]);
        appendTranslatedMesh(vertices, triangles, sub.vertices, sub.triangles, op.offsetM);
      }
      hasPostBaseStructuralOp = true;
      appliedOperations.push(op.kind);
    } else if (op.kind === "linear-array") {
      if (vertices.length === 0) rebuildBaseSolid();
      const count = Math.max(1, Math.min(12, Math.floor(op.count)));
      const srcVerts = vertices.slice();
      const srcTris = triangles.slice();
      for (let idx = 1; idx < count; idx += 1) {
        const delta = idx * Math.max(0.1, op.spacingM);
        const offset: Vec3Tuple =
          op.axis === "x" ? [delta, 0, 0] : op.axis === "y" ? [0, delta, 0] : [0, 0, delta];
        appendTranslatedMesh(vertices, triangles, srcVerts, srcTris, offset);
      }
      hasPostBaseStructuralOp = true;
      appliedOperations.push(op.kind);
    } else if (op.kind === "mirror-symmetry") {
      if (vertices.length === 0) rebuildBaseSolid();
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
      hasPostBaseStructuralOp = true;
      appliedOperations.push(op.kind);
    } else if (op.kind === "floor-ground-z0") {
      if (vertices.length === 0) rebuildBaseSolid();
      let minZVal = Number.POSITIVE_INFINITY;
      for (const [, , z] of vertices) {
        if (z < minZVal) minZVal = z;
      }
      if (Number.isFinite(minZVal) && Math.abs(minZVal) > 0) {
        vertices = vertices.map(([x, y, z]) => [x, y, roundTo(z - minZVal, 6)]);
      }
      if (op.freezeUnitScale) scale = [1, 1, 1];
      appliedOperations.push(op.kind);
    }
  }

  const { uvs, uvTriangles } = buildBoxProjectedUvs(vertices, triangles);
  const mesh: IndexedMesh3d = {
    vertices,
    triangles,
    uvs,
    uvTriangles,
    wireEdges: [],
    scale,
    materialSlots,
  };
  const manifold = validateManifoldMeshTopology(mesh);

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZVal = Number.POSITIVE_INFINITY;
  let maxZVal = Number.NEGATIVE_INFINITY;
  for (const [x, y, z] of vertices) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZVal) minZVal = z;
    if (z > maxZVal) maxZVal = z;
  }

  return {
    appliedOperations,
    mesh,
    manifold,
    dimensionsM: [
      roundTo(Math.max(0, maxX - minX), 3),
      roundTo(Math.max(0, maxY - minY), 3),
      roundTo(Math.max(0, maxZVal - minZVal), 3),
    ],
  };
}
