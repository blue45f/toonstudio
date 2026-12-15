/**
 * ToonStudio Shapr3D 파라메트릭 CAD — 브라우저 내 glTF 2.0 바이너리(.glb) 솔리드 내보내기.
 *
 * 외부 Three.js 의존성 없이 파라메트릭 스케치/피처 트리 평가 결과(`Shapr3dCadEvaluationResult`)로부터
 * 닫힌 다양체(0 비다양체 엣지 · 0 고립 정점 · Z-업/Y-업 1.0=1m 미터 단위 · Y=0 바닥 접지) 삼각 메쉬를
 * 직렬화한다.
 */
import { canonicalStudioBg3dGlbFileName } from "../bg3d/studio-bg3d-canonical-glb-download";
import { STUDIO_VRM_EXPORT_MIME_TYPE, writeStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";

import type { OklchColor, Shapr3dCadEvaluationResult } from "./parametric-cad-engine";

export interface TriangleMeshManifoldDiagnostics {
  readonly vertexCount: number;
  readonly edgeCount: number;
  readonly triangleCount: number;
  readonly nonManifoldEdges: number;
  readonly boundaryEdges: number;
  readonly looseVertices: number;
  readonly degenerateTriangles: number;
  readonly signedVolumeM3: number;
  readonly watertight: boolean;
}

export interface Shapr3dCadGlbExportResult {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly byteLength: number;
  readonly fileName: string;
  readonly mimeType: typeof STUDIO_VRM_EXPORT_MIME_TYPE;
  readonly vertexCount: number;
  readonly edgeCount: number;
  readonly triangleCount: number;
  readonly nonManifoldEdges: number;
  readonly boundaryEdges: number;
  readonly looseVertices: number;
  readonly watertight: boolean;
  readonly boundsMeters: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  readonly minYMeters: number;
  readonly floorGroundedY0: boolean;
  readonly unitsPerMeter: 1;
}

type Vec2 = readonly [number, number];
type Tri = readonly [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function oklchToLinearRgb(oklch: OklchColor): readonly [number, number, number, number] {
  const L = clamp(oklch.l, 0.05, 0.95);
  const C = clamp(oklch.c, 0, 0.35);
  const hRad = (oklch.h * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, 0.04, 0.96);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, 0.04, 0.96);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s, 0.04, 0.96);
  return [r, g, bl, 1];
}

class ManifoldMeshBuilder {
  readonly positions: number[] = [];
  readonly triangles: Tri[] = [];

  addVertex(xMm: number, yMm: number, zMm: number): number {
    const idx = this.positions.length / 3;
    this.positions.push(xMm * 0.001, yMm * 0.001, zMm * 0.001);
    return idx;
  }

  addTri(a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return;
    this.triangles.push([a, b, c]);
  }

  addLoopStrip(loopA: readonly number[], loopB: readonly number[], reverse = false): void {
    const n = loopA.length;
    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      const a0 = loopA[i]!;
      const a1 = loopA[next]!;
      const b0 = loopB[i]!;
      const b1 = loopB[next]!;
      if (reverse) {
        this.addTri(a0, b1, b0);
        this.addTri(a0, a1, b1);
      } else {
        this.addTri(a0, b0, b1);
        this.addTri(a0, b1, a1);
      }
    }
  }
}

function polygonSignedArea(pts: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    area += x0 * y1 - x1 * y0;
  }
  return area * 0.5;
}

function pointInTri2D(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const cross1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const cross2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[1]);
  const cross3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
  return cross1 >= -1e-7 && cross2 >= -1e-7 && cross3 >= -1e-7;
}

function triangulateCcw2D(pts: readonly Vec2[]): Tri[] {
  const n = pts.length;
  if (n < 3) return [];
  const indices = Array.from({ length: n }, (_, i) => i);
  const tris: Tri[] = [];
  let guard = n * n * 2;
  while (indices.length > 3 && guard > 0) {
    guard -= 1;
    let clipped = false;
    for (let i = 0; i < indices.length; i += 1) {
      const iPrev = indices[(i - 1 + indices.length) % indices.length]!;
      const iCurr = indices[i]!;
      const iNext = indices[(i + 1) % indices.length]!;
      const a = pts[iPrev]!;
      const b = pts[iCurr]!;
      const c = pts[iNext]!;
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-7) continue;
      let containsOther = false;
      for (const idx of indices) {
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTri2D(pts[idx]!, a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        tris.push([iPrev, iCurr, iNext]);
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (indices.length === 3) tris.push([indices[0]!, indices[1]!, indices[2]!]);
  return tris;
}

function buildRoundedProfileLoop(
  widthMm: number,
  heightMm: number,
  cornerRadiusMm: number,
  isGothicArch: boolean,
): Vec2[] {
  const halfW = widthMm * 0.5;
  const r = clamp(cornerRadiusMm, 0.8, Math.min(halfW * 0.35, heightMm * 0.25));
  const arcSteps = 3;
  const pts: Vec2[] = [];

  // Bottom-left -> bottom-right -> top-right (or arch) -> top-left CCW
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = Math.PI + (Math.PI * 0.5 * i) / arcSteps;
    pts.push([-halfW + r + Math.cos(a) * r, r + Math.sin(a) * r]);
  }
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = -Math.PI * 0.5 + (Math.PI * 0.5 * i) / arcSteps;
    pts.push([halfW - r + Math.cos(a) * r, r + Math.sin(a) * r]);
  }
  if (isGothicArch) {
    const springY = heightMm * 0.68;
    const archSteps = 6;
    for (let i = 0; i <= archSteps; i += 1) {
      const a = (Math.PI * i) / archSteps;
      const x = Math.cos(a) * halfW;
      const y = springY + Math.sin(a) * (heightMm - springY);
      pts.push([x, y]);
    }
  } else {
    for (let i = 0; i <= arcSteps; i += 1) {
      const a = (Math.PI * 0.5 * i) / arcSteps;
      pts.push([halfW - r + Math.cos(a) * r, heightMm - r + Math.sin(a) * r]);
    }
    for (let i = 0; i <= arcSteps; i += 1) {
      const a = Math.PI * 0.5 + (Math.PI * 0.5 * i) / arcSteps;
      pts.push([-halfW + r + Math.cos(a) * r, heightMm - r + Math.sin(a) * r]);
    }
  }
  return polygonSignedArea(pts) >= 0 ? pts : [...pts].reverse();
}

function appendSolidExtrusion(
  builder: ManifoldMeshBuilder,
  outerPts: readonly Vec2[],
  depthMm: number,
  innerPts: readonly Vec2[] | null,
): void {
  const halfD = depthMm * 0.5;
  const frontOuter = outerPts.map(([x, y]) => builder.addVertex(x, y, halfD));
  const backOuter = outerPts.map(([x, y]) => builder.addVertex(x, y, -halfD));
  builder.addLoopStrip(frontOuter, backOuter, false);

  if (innerPts && innerPts.length === outerPts.length) {
    const frontInner = innerPts.map(([x, y]) => builder.addVertex(x, y, halfD));
    const backInner = innerPts.map(([x, y]) => builder.addVertex(x, y, -halfD));
    builder.addLoopStrip(frontInner, backInner, true);
    builder.addLoopStrip(frontOuter, frontInner, true);
    builder.addLoopStrip(backOuter, backInner, false);
    return;
  }

  const tris = triangulateCcw2D(outerPts);
  for (const [a, b, c] of tris) {
    builder.addTri(frontOuter[a]!, frontOuter[b]!, frontOuter[c]!);
    builder.addTri(backOuter[a]!, backOuter[c]!, backOuter[b]!);
  }
}

function appendClosedCylinder(
  builder: ManifoldMeshBuilder,
  cxMm: number,
  bottomYMm: number,
  czMm: number,
  radiusMm: number,
  heightMm: number,
  segments = 16,
): void {
  const r = Math.max(2, radiusMm);
  const h = Math.max(2, heightMm);
  const botCenter = builder.addVertex(cxMm, bottomYMm, czMm);
  const topCenter = builder.addVertex(cxMm, bottomYMm + h, czMm);
  const botRing: number[] = [];
  const topRing: number[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (Math.PI * 2 * i) / segments;
    const x = cxMm + Math.cos(a) * r;
    const z = czMm - Math.sin(a) * r;
    botRing.push(builder.addVertex(x, bottomYMm, z));
    topRing.push(builder.addVertex(x, bottomYMm + h, z));
  }
  builder.addLoopStrip(topRing, botRing, false);
  for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments;
    builder.addTri(topCenter, topRing[i]!, topRing[next]!);
    builder.addTri(botCenter, botRing[next]!, botRing[i]!);
  }
}

function appendChamferedBox(
  builder: ManifoldMeshBuilder,
  cxMm: number,
  bottomYMm: number,
  czMm: number,
  wMm: number,
  hMm: number,
  dMm: number,
  chamferMm: number,
): void {
  const c = clamp(chamferMm, 0.5, Math.min(wMm, hMm, dMm) * 0.25);
  const hw = wMm * 0.5;
  const hd = dMm * 0.5;
  const ringPts: Vec2[] = [
    [-hw + c, 0], [hw - c, 0], [hw, c], [hw, hMm - c],
    [hw - c, hMm], [-hw + c, hMm], [-hw, hMm - c], [-hw, c],
  ];
  const fRing = ringPts.map(([x, y]) => builder.addVertex(cxMm + x, bottomYMm + y, czMm + hd));
  const bRing = ringPts.map(([x, y]) => builder.addVertex(cxMm + x, bottomYMm + y, czMm - hd));
  builder.addLoopStrip(fRing, bRing, false);
  for (const [a, b, t] of triangulateCcw2D(ringPts)) {
    builder.addTri(fRing[a]!, fRing[b]!, fRing[t]!);
    builder.addTri(bRing[a]!, bRing[t]!, bRing[b]!);
  }
}

export function diagnoseTriangleMeshManifold(
  positions: readonly number[],
  triangles: readonly Tri[],
): TriangleMeshManifoldDiagnostics {
  const vertexCount = Math.floor(positions.length / 3);
  const used = new Uint8Array(vertexCount);
  const directedCounts = new Map<string, number>();
  const undirectedCounts = new Map<string, number>();
  let degenerateTriangles = 0;
  let signedVolume = 0;

  for (const [ia, ib, ic] of triangles) {
    used[ia] = 1;
    used[ib] = 1;
    used[ic] = 1;
    const ax = positions[ia * 3]!;
    const ay = positions[ia * 3 + 1]!;
    const az = positions[ia * 3 + 2]!;
    const bx = positions[ib * 3]!;
    const by = positions[ib * 3 + 1]!;
    const bz = positions[ib * 3 + 2]!;
    const cx = positions[ic * 3]!;
    const cy = positions[ic * 3 + 1]!;
    const cz = positions[ic * 3 + 2]!;

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) <= 1e-12) degenerateTriangles += 1;
    signedVolume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;

    const edges: readonly [number, number][] = [[ia, ib], [ib, ic], [ic, ia]];
    for (const [u, v] of edges) {
      const dKey = `${u}->${v}`;
      directedCounts.set(dKey, (directedCounts.get(dKey) ?? 0) + 1);
      const uKey = u < v ? `${u}:${v}` : `${v}:${u}`;
      undirectedCounts.set(uKey, (undirectedCounts.get(uKey) ?? 0) + 1);
    }
  }

  let nonManifoldEdges = 0;
  let boundaryEdges = 0;
  for (const [uKey, total] of undirectedCounts) {
    const [uStr, vStr] = uKey.split(":");
    const fwd = directedCounts.get(`${uStr}->${vStr}`) ?? 0;
    const rev = directedCounts.get(`${vStr}->${uStr}`) ?? 0;
    if (total === 1) boundaryEdges += 1;
    if (total !== 2 || fwd !== 1 || rev !== 1) nonManifoldEdges += 1;
  }

  let looseVertices = 0;
  for (let i = 0; i < vertexCount; i += 1) {
    if (used[i] === 0) looseVertices += 1;
  }

  return {
    vertexCount,
    edgeCount: undirectedCounts.size,
    triangleCount: triangles.length,
    nonManifoldEdges,
    boundaryEdges,
    looseVertices,
    degenerateTriangles,
    signedVolumeM3: Math.round(signedVolume * 1e9) / 1e9,
    watertight: vertexCount > 0 && triangles.length > 0 && nonManifoldEdges === 0 && boundaryEdges === 0 && looseVertices === 0 && degenerateTriangles === 0,
  };
}

function buildCadMeshFromEvaluation(model: Shapr3dCadEvaluationResult): ManifoldMeshBuilder {
  const p = model.effectiveParams;
  const builder = new ManifoldMeshBuilder();
  const isEnabled = (kind: string): boolean => model.featureTree.some((f) => f.kind === kind && f.status === "ok");

  const cornerRadius = isEnabled("fillet")
    ? p.filletRadiusMm
    : isEnabled("chamfer")
      ? Math.max(0.8, p.chamferSizeMm * 0.85)
      : 1.0;
  const isArch = model.preset.id === "rofan-ornate-window-frame";
  const outer = buildRoundedProfileLoop(p.profileWidthMm, p.profileHeightMm, cornerRadius, isArch);

  const shellActive = isEnabled("shell") || (isEnabled("boolean") && p.booleanMode === "cut");
  const minHalfSpan = Math.min(p.profileWidthMm * 0.5, p.profileHeightMm * 0.5);
  const canHollow = shellActive && p.wallThicknessMm * 2 + 10 < Math.min(p.profileWidthMm, p.profileHeightMm) && p.wallThicknessMm < minHalfSpan * 0.65;
  const inner = canHollow
    ? buildRoundedProfileLoop(
        p.profileWidthMm - p.wallThicknessMm * 2,
        p.profileHeightMm - p.wallThicknessMm * 2,
        Math.max(0.8, cornerRadius * 0.6),
        isArch,
      ).map(([x, y]): Vec2 => [x, y + p.wallThicknessMm])
    : null;

  appendSolidExtrusion(builder, outer, p.extrudeDepthMm, inner);

  if (isEnabled("revolve")) {
    const bossR = clamp(p.revolveRadiusMm, 6, Math.min(p.profileWidthMm, p.extrudeDepthMm) * 0.45);
    const bossH = clamp(bossR * 0.75, 6, 36);
    appendClosedCylinder(builder, 0, p.profileHeightMm + 0.5, 0, bossR, bossH, p.revolveAngleDeg >= 300 ? 20 : 12);
  }

  if (isEnabled("pattern") && p.patternCount > 1) {
    const count = clamp(Math.round(p.patternCount), 2, 6);
    const span = p.profileWidthMm * 0.72;
    const step = span / (count - 1);
    const lugW = clamp(Math.min(p.profileWidthMm * 0.14, step - 1.2), 2.4, 18);
    const lugH = clamp(p.profileHeightMm * 0.14, 4, 20);
    const lugD = clamp(p.extrudeDepthMm * 0.42, 4, 24);
    const zFront = p.extrudeDepthMm * 0.5 + lugD * 0.5 + 0.5;
    for (let i = 0; i < count; i += 1) {
      const x = -span * 0.5 + step * i;
      appendChamferedBox(builder, x, p.wallThicknessMm * 0.35, zFront, lugW, lugH, lugD, p.chamferSizeMm);
    }
  }

  return builder;
}

/**
 * Shapr3D 파라메트릭 평가 결과로부터 유효한 바이너리 glTF 2.0 `.glb` 바이트를 생성한다.
 * - 스케일: `1.0 unit = 1m` (파라메트릭 mm 치수를 `/ 1000` 변환)
 * - 원점: X/Z 중심 정렬, 최저점 `minY = 0` 바닥 접지
 */
export function exportShapr3dCadGlb(model: Shapr3dCadEvaluationResult): Shapr3dCadGlbExportResult {
  const builder = buildCadMeshFromEvaluation(model);
  const vertexCount = builder.positions.length / 3;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < vertexCount; i += 1) {
    const x = builder.positions[i * 3]!;
    const y = builder.positions[i * 3 + 1]!;
    const z = builder.positions[i * 3 + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const shiftX = (minX + maxX) * 0.5;
  const shiftY = minY;
  const shiftZ = (minZ + maxZ) * 0.5;
  for (let i = 0; i < vertexCount; i += 1) {
    builder.positions[i * 3] = builder.positions[i * 3]! - shiftX;
    builder.positions[i * 3 + 1] = builder.positions[i * 3 + 1]! - shiftY;
    builder.positions[i * 3 + 2] = builder.positions[i * 3 + 2]! - shiftZ;
  }

  const shiftedMin: [number, number, number] = [minX - shiftX, 0, minZ - shiftZ];
  const shiftedMax: [number, number, number] = [maxX - shiftX, maxY - shiftY, maxZ - shiftZ];
  const diag = diagnoseTriangleMeshManifold(builder.positions, builder.triangles);
  if (!diag.watertight) {
    throw new Error(
      `CAD GLB 다양체 검증에 실패했어요 (비다양체 ${diag.nonManifoldEdges}, 경계 ${diag.boundaryEdges}, 고립 정점 ${diag.looseVertices}).`,
    );
  }

  const posArray = new Float32Array(builder.positions);
  const normAccum = new Float32Array(vertexCount * 3);
  const uvArray = new Float32Array(vertexCount * 2);
  const triCount = builder.triangles.length;
  const useUint32 = vertexCount > 65535;
  const idxArray = useUint32 ? new Uint32Array(triCount * 3) : new Uint16Array(triCount * 3);

  const spanX = Math.max(1e-5, shiftedMax[0] - shiftedMin[0]);
  const spanY = Math.max(1e-5, shiftedMax[1] - shiftedMin[1]);
  const spanZ = Math.max(1e-5, shiftedMax[2] - shiftedMin[2]);

  for (let i = 0; i < vertexCount; i += 1) {
    const px = posArray[i * 3]!;
    const py = posArray[i * 3 + 1]!;
    const pz = posArray[i * 3 + 2]!;
    uvArray[i * 2] = (px - shiftedMin[0]) / spanX;
    uvArray[i * 2 + 1] = ((py - shiftedMin[1]) / spanY + (pz - shiftedMin[2]) / spanZ) * 0.5;
  }

  for (let t = 0; t < triCount; t += 1) {
    const [ia, ib, ic] = builder.triangles[t]!;
    idxArray[t * 3] = ia;
    idxArray[t * 3 + 1] = ib;
    idxArray[t * 3 + 2] = ic;
    const ax = posArray[ia * 3]!;
    const ay = posArray[ia * 3 + 1]!;
    const az = posArray[ia * 3 + 2]!;
    const ux = posArray[ib * 3]! - ax;
    const uy = posArray[ib * 3 + 1]! - ay;
    const uz = posArray[ib * 3 + 2]! - az;
    const vx = posArray[ic * 3]! - ax;
    const vy = posArray[ic * 3 + 1]! - ay;
    const vz = posArray[ic * 3 + 2]! - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const v of [ia, ib, ic]) {
      normAccum[v * 3] = normAccum[v * 3]! + nx;
      normAccum[v * 3 + 1] = normAccum[v * 3 + 1]! + ny;
      normAccum[v * 3 + 2] = normAccum[v * 3 + 2]! + nz;
    }
  }

  for (let i = 0; i < vertexCount; i += 1) {
    const nx = normAccum[i * 3]!;
    const ny = normAccum[i * 3 + 1]!;
    const nz = normAccum[i * 3 + 2]!;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-9) {
      normAccum[i * 3] = nx / len;
      normAccum[i * 3 + 1] = ny / len;
      normAccum[i * 3 + 2] = nz / len;
    } else {
      normAccum[i * 3] = 0;
      normAccum[i * 3 + 1] = 1;
      normAccum[i * 3 + 2] = 0;
    }
  }

  const posBytes = posArray.byteLength;
  const normBytes = normAccum.byteLength;
  const uvBytes = uvArray.byteLength;
  const idxBytes = idxArray.byteLength;
  const idxPad = (4 - (idxBytes % 4)) % 4;
  const binLength = posBytes + normBytes + uvBytes + idxBytes + idxPad;
  const binary = new Uint8Array(binLength);
  let offset = 0;
  binary.set(new Uint8Array(posArray.buffer, posArray.byteOffset, posBytes), offset);
  const posOffset = offset;
  offset += posBytes;
  binary.set(new Uint8Array(normAccum.buffer, normAccum.byteOffset, normBytes), offset);
  const normOffset = offset;
  offset += normBytes;
  binary.set(new Uint8Array(uvArray.buffer, uvArray.byteOffset, uvBytes), offset);
  const uvOffset = offset;
  offset += uvBytes;
  binary.set(new Uint8Array(idxArray.buffer, idxArray.byteOffset, idxBytes), offset);
  const idxOffset = offset;

  const gltfJson = {
    asset: { version: "2.0", generator: "ToonStudio Shapr3D CAD Exporter" },
    scene: 0,
    scenes: [{ name: "CADScene", nodes: [0] }],
    nodes: [{ name: model.preset.id, mesh: 0 }],
    meshes: [{
      name: model.preset.id,
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
        indices: 3,
        material: 0,
      }],
    }],
    materials: [{
      name: `${model.preset.id}-material`,
      pbrMetallicRoughness: {
        baseColorFactor: oklchToLinearRgb(model.preset.accentOklch),
        metallicFactor: 0.14,
        roughnessFactor: 0.42,
      },
      doubleSided: false,
    }],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: posOffset, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: normOffset, byteLength: normBytes, target: 34962 },
      { buffer: 0, byteOffset: uvOffset, byteLength: uvBytes, target: 34962 },
      { buffer: 0, byteOffset: idxOffset, byteLength: idxBytes, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: vertexCount,
        type: "VEC3",
        min: shiftedMin,
        max: shiftedMax,
      },
      { bufferView: 1, componentType: 5126, count: vertexCount, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: vertexCount, type: "VEC2" },
      {
        bufferView: 3,
        componentType: useUint32 ? 5125 : 5123,
        count: triCount * 3,
        type: "SCALAR",
      },
    ],
  };

  const bytes = writeStudioVrmExportGlb({ json: gltfJson, binary });
  return {
    bytes,
    byteLength: bytes.byteLength,
    fileName: canonicalStudioBg3dGlbFileName(`cad-${model.preset.id}`),
    mimeType: STUDIO_VRM_EXPORT_MIME_TYPE,
    vertexCount: diag.vertexCount,
    edgeCount: diag.edgeCount,
    triangleCount: diag.triangleCount,
    nonManifoldEdges: diag.nonManifoldEdges,
    boundaryEdges: diag.boundaryEdges,
    looseVertices: diag.looseVertices,
    watertight: diag.watertight,
    boundsMeters: { min: shiftedMin, max: shiftedMax },
    minYMeters: 0,
    floorGroundedY0: true,
    unitsPerMeter: 1,
  };
}

export function triggerShapr3dCadGlbDownload(glb: Shapr3dCadGlbExportResult): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document === "undefined") {
    return;
  }
  const blob = new Blob([glb.bytes], { type: glb.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = glb.fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}
