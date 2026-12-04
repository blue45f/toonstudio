/**
 * 3D 배리센트릭 표면 펜선 · 스타일러스 필압 배율 · 삼각기둥 리본 기하 · 의상 가림 마스킹 순수 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 삼각형 무게중심 좌표(Barycentric),
 * Catmull-Rom / 4점 세분화 보간 및 삼각기둥(Triangular Prism) 단면 기하만으로 구현했다.
 */

export type Vec3 = readonly [number, number, number];
export type RgbaTuple = readonly [number, number, number, number];
export type SurfaceMeshRegionKind = "head" | "body" | "hair" | "outfit" | "accessory";
export type PenLinePressureMode = "none" | "real" | "fake";
export type PenLineColorMode = "baseLineColor" | "baseHairColor" | "baseSkinColor" | "unique";

export class SurfaceBarycentricPenLineError extends Error {
  readonly code: string;

  constructor(codeOrMessage: string, detail?: string) {
    super(detail ? `${codeOrMessage}: ${detail}` : codeOrMessage);
    this.name = "SurfaceBarycentricPenLineError";
    this.code = detail ? codeOrMessage : "INVALID_PARAMETER";
  }
}

export const DEFAULT_SURFACE_THEME_PALETTE: SurfaceThemeColorPalette = Object.freeze({
  baseLineColor: [0.12, 0.1, 0.11, 1.0] as const,
  baseHairColor: [0.22, 0.16, 0.14, 1.0] as const,
  baseSkinColor: [0.58, 0.39, 0.34, 1.0] as const,
});

export interface SurfacePartMeshGeometry {
  readonly partMeshId: string;
  readonly baseMeshType: SurfaceMeshRegionKind;
  readonly vertices: readonly Vec3[];
  readonly vertexNormals?: readonly Vec3[];
  readonly mirroredVertexMap?: Readonly<Record<number, number>>;
}

export interface SurfacePenLinePoint {
  readonly pointId: string;
  readonly baseMeshType: SurfaceMeshRegionKind;
  readonly partMeshId: string;
  readonly triangleIndex: number;
  readonly v0: number;
  readonly v1: number;
  readonly v2: number;
  readonly v0d: number;
  readonly v1d: number;
  readonly normalOffset: number;
  readonly worldPosition: Vec3;
  readonly worldNormal: Vec3;
  readonly pressure: number;
  readonly thickness: number;
  readonly isStepPoint: boolean;
}

export interface SurfacePenLineStroke {
  readonly lineId: string;
  readonly baseMeshType: SurfaceMeshRegionKind;
  readonly pressureMode: PenLinePressureMode;
  readonly colorMode: PenLineColorMode;
  readonly uniqueColor: RgbaTuple;
  readonly baseThickness: number;
  readonly stepInterpolation: "linear" | "catmullRom";
  readonly symmetryPartnerId: string | null;
  readonly points: readonly SurfacePenLinePoint[];
}

export interface SurfaceThemeColorPalette {
  readonly baseLineColor: RgbaTuple;
  readonly baseHairColor: RgbaTuple;
  readonly baseSkinColor: RgbaTuple;
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len <= 1e-8) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/** 배리센트릭 가중치(1 - v0d - v1d, v0d, v1d)로 변형된 파츠 메시에 펜선 좌표를 재투영한다. */

/** 단일 배리센트릭 펜선 포인트를 대상 파츠 메시 정점 배열 위로 재투영한다. */
export function projectPenLinePointOnMesh(
  point: SurfacePenLinePoint,
  mesh: SurfacePartMeshGeometry,
): SurfacePenLinePoint {
  const a = mesh.vertices[point.v0];
  const b = mesh.vertices[point.v1];
  const c = mesh.vertices[point.v2];
  if (!a || !b || !c) {
    throw new SurfaceBarycentricPenLineError(
      "VERTEX_INDEX_OUT_OF_RANGE",
      `Triangle vertices (${point.v0}, ${point.v1}, ${point.v2}) out of range for mesh ${mesh.partMeshId}.`,
    );
  }
  const v0d = Math.min(1, Math.max(0, point.v0d));
  const v1d = Math.min(1 - v0d, Math.max(0, point.v1d));
  const w0 = Math.max(0, 1 - v0d - v1d);
  const sx = a[0] * w0 + b[0] * v0d + c[0] * v1d;
  const sy = a[1] * w0 + b[1] * v0d + c[1] * v1d;
  const sz = a[2] * w0 + b[2] * v0d + c[2] * v1d;
  const n0 = mesh.vertexNormals?.[point.v0];
  const n1 = mesh.vertexNormals?.[point.v1];
  const n2 = mesh.vertexNormals?.[point.v2];
  let n: Vec3;
  if (n0 && n1 && n2) {
    n = normalize3([
      n0[0] * w0 + n1[0] * v0d + n2[0] * v1d,
      n0[1] * w0 + n1[1] * v0d + n2[1] * v1d,
      n0[2] * w0 + n1[2] * v0d + n2[2] * v1d,
    ]);
  } else {
    const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const rawN = cross3(e1, e2);
    n = Math.hypot(rawN[0], rawN[1], rawN[2]) > 1e-8 ? normalize3(rawN) : point.worldNormal;
  }
  return {
    ...point,
    v0d,
    v1d,
    worldNormal: n,
    worldPosition: [
      sx + n[0] * point.normalOffset,
      sy + n[1] * point.normalOffset,
      sz + n[2] * point.normalOffset,
    ] as const,
  };
}

export function alignPenLinesByPartMesh(
  strokes: readonly SurfacePenLineStroke[],
  meshesById: Readonly<Record<string, SurfacePartMeshGeometry>>,
  targetRegion?: SurfaceMeshRegionKind,
): readonly SurfacePenLineStroke[] {
  return strokes.map((stroke) => {
    if (targetRegion && stroke.baseMeshType !== targetRegion) return stroke;
    const points = stroke.points.map((pt) => {
      const mesh = meshesById[pt.partMeshId];
      if (!mesh) return pt;
      const a = mesh.vertices[pt.v0];
      const b = mesh.vertices[pt.v1];
      const c = mesh.vertices[pt.v2];
      if (!a || !b || !c) return pt;
      const w0 = 1 - pt.v0d - pt.v1d;
      const w1 = pt.v0d;
      const w2 = pt.v1d;
      const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const rawN = cross3(e1, e2);
      const n = Math.hypot(rawN[0], rawN[1], rawN[2]) > 1e-8 ? normalize3(rawN) : pt.worldNormal;
      const sx = a[0] * w0 + b[0] * w1 + c[0] * w2;
      const sy = a[1] * w0 + b[1] * w1 + c[1] * w2;
      const sz = a[2] * w0 + b[2] * w1 + c[2] * w2;
      return {
        ...pt,
        worldNormal: n,
        worldPosition: [
          sx + n[0] * pt.normalOffset,
          sy + n[1] * pt.normalOffset,
          sz + n[2] * pt.normalOffset,
        ] as const,
      };
    });
    return { ...stroke, points };
  });
}

export function computePenLinePointThickness(input: {
  readonly baseThickness: number;
  readonly pressureMode: PenLinePressureMode;
  readonly pointIndex: number;
  readonly totalPoints: number;
  readonly rawPressure: number;
  readonly minPressureRatio?: number;
}): number {
  if (!Number.isFinite(input.baseThickness) || input.baseThickness <= 0) {
    throw new SurfaceBarycentricPenLineError("baseThickness must be greater than 0.");
  }
  const minRatio = Math.min(1, Math.max(0, input.minPressureRatio ?? 0.2));
  if (input.pressureMode === "none") return input.baseThickness;
  if (input.pressureMode === "real") {
    const p = Math.min(1, Math.max(0, Number.isFinite(input.rawPressure) ? input.rawPressure : 0.5));
    return input.baseThickness * (minRatio + (1 - minRatio) * p);
  }
  const denom = Math.max(1, input.totalPoints - 1);
  const t = Math.min(1, Math.max(0, input.pointIndex / denom));
  const envelope = Math.sin(Math.PI * t);
  return input.baseThickness * (minRatio + (1 - minRatio) * envelope);
}

export function resolvePenLineColor(
  stroke: Pick<SurfacePenLineStroke, "colorMode" | "uniqueColor">,
  palette: SurfaceThemeColorPalette = DEFAULT_SURFACE_THEME_PALETTE,
): RgbaTuple {
  if (stroke.colorMode === "baseLineColor") return palette.baseLineColor;
  if (stroke.colorMode === "baseHairColor") return palette.baseHairColor;
  if (stroke.colorMode === "baseSkinColor") return palette.baseSkinColor;
  return stroke.uniqueColor;
}

export function rgbaTupleToHex(rgba: RgbaTuple): string {
  return `#${rgba
    .map((c) => Math.min(255, Math.max(0, Math.round(c * 255))).toString(16).padStart(2, "0"))
    .join("")}`;
}

function catmullRomScalar(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export function interpolateStepPointPenLine(
  stroke: SurfacePenLineStroke,
  subdivisionsPerSegment = 4,
): SurfacePenLineStroke {
  const anchors = stroke.points.filter((pt) => pt.isStepPoint);
  if (anchors.length < 2 || subdivisionsPerSegment <= 1) return stroke;
  const steps = Math.max(2, Math.floor(subdivisionsPerSegment));
  const totalOut = (anchors.length - 1) * steps + 1;
  const out: SurfacePenLinePoint[] = [];

  for (let seg = 0; seg < anchors.length - 1; seg += 1) {
    const p0 = anchors[Math.max(0, seg - 1)]!;
    const p1 = anchors[seg]!;
    const p2 = anchors[seg + 1]!;
    const p3 = anchors[Math.min(anchors.length - 1, seg + 2)]!;
    const count = seg === anchors.length - 2 ? steps + 1 : steps;
    for (let s = 0; s < count; s += 1) {
      const t = s / steps;
      const isEndpoint = s === 0 || (seg === anchors.length - 2 && s === steps);
      const pos: Vec3 =
        stroke.stepInterpolation === "catmullRom"
          ? [
              catmullRomScalar(p0.worldPosition[0], p1.worldPosition[0], p2.worldPosition[0], p3.worldPosition[0], t),
              catmullRomScalar(p0.worldPosition[1], p1.worldPosition[1], p2.worldPosition[1], p3.worldPosition[1], t),
              catmullRomScalar(p0.worldPosition[2], p1.worldPosition[2], p2.worldPosition[2], p3.worldPosition[2], t),
            ]
          : [
              p1.worldPosition[0] + (p2.worldPosition[0] - p1.worldPosition[0]) * t,
              p1.worldPosition[1] + (p2.worldPosition[1] - p1.worldPosition[1]) * t,
              p1.worldPosition[2] + (p2.worldPosition[2] - p1.worldPosition[2]) * t,
            ];
      const pressure = p1.pressure + (p2.pressure - p1.pressure) * t;
      const idx = out.length;
      const thickness = computePenLinePointThickness({
        baseThickness: stroke.baseThickness,
        pressureMode: stroke.pressureMode,
        pointIndex: idx,
        totalPoints: totalOut,
        rawPressure: pressure,
      });
      out.push({
        ...p1,
        pointId: `${stroke.lineId}_s${idx}`,
        v0d: p1.v0d + (p2.v0d - p1.v0d) * t,
        v1d: p1.v1d + (p2.v1d - p1.v1d) * t,
        worldPosition: pos,
        pressure,
        thickness,
        isStepPoint: isEndpoint,
      });
    }
  }
  return { ...stroke, points: out };
}

export function mirrorPenLineStroke(
  stroke: SurfacePenLineStroke,
  options: {
    readonly mirroredLineId: string;
    readonly meshesById?: Readonly<Record<string, SurfacePartMeshGeometry>>;
  },
): SurfacePenLineStroke {
  const points = stroke.points.map((pt, idx) => {
    const mirrorMap = options.meshesById?.[pt.partMeshId]?.mirroredVertexMap;
    const m0 = mirrorMap?.[pt.v0] ?? pt.v0;
    const m1 = mirrorMap?.[pt.v1] ?? pt.v1;
    const m2 = mirrorMap?.[pt.v2] ?? pt.v2;
    return {
      ...pt,
      pointId: `${options.mirroredLineId}_pt_${idx}`,
      v0: m0,
      v1: m2,
      v2: m1,
      v0d: pt.v1d,
      v1d: pt.v0d,
      worldPosition: [-pt.worldPosition[0], pt.worldPosition[1], pt.worldPosition[2]] as const,
      worldNormal: [-pt.worldNormal[0], pt.worldNormal[1], pt.worldNormal[2]] as const,
    };
  });
  return {
    ...stroke,
    lineId: options.mirroredLineId,
    symmetryPartnerId: stroke.lineId,
    points,
  };
}

/** 실제 태블릿 펜 입력 시 필압 구간을 최대 2.0배까지 확장하는 선폭 배율을 산출한다. */
export function computeTabletStrokeWidthMultiplier(
  pressure01: number,
  minRatio = 0.2,
  isRealTablet = false,
): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(pressure01) ? pressure01 : 1));
  const floor = Math.min(1, Math.max(0, Number.isFinite(minRatio) ? minRatio : 0.2));
  if (!isRealTablet) return 1.0;
  return Number((floor + (2.0 - floor) * p).toFixed(6));
}

export interface PrismLineRing {
  readonly leftVertex: Vec3;
  readonly rightVertex: Vec3;
  readonly ridgeVertex: Vec3;
}

export function buildPrismLineMesh(stroke: SurfacePenLineStroke): {
  readonly rings: readonly PrismLineRing[];
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const pts = stroke.points;
  const rings: PrismLineRing[] = [];
  const positions = new Float32Array(pts.length * 9);

  for (let i = 0; i < pts.length; i += 1) {
    const cur = pts[i]!;
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(pts.length - 1, i + 1)]!;
    const rawTan: Vec3 = [
      next.worldPosition[0] - prev.worldPosition[0],
      next.worldPosition[1] - prev.worldPosition[1],
      next.worldPosition[2] - prev.worldPosition[2],
    ];
    const tan: Vec3 = Math.hypot(rawTan[0], rawTan[1], rawTan[2]) > 1e-8 ? normalize3(rawTan) : [1, 0, 0];
    const n = normalize3(cur.worldNormal);
    const side = normalize3(cross3(n, tan));
    const halfW = cur.thickness * 0.5;
    const ridgeH = cur.thickness * 0.3;

    const leftVertex: Vec3 = [
      cur.worldPosition[0] - side[0] * halfW,
      cur.worldPosition[1] - side[1] * halfW,
      cur.worldPosition[2] - side[2] * halfW,
    ];
    const rightVertex: Vec3 = [
      cur.worldPosition[0] + side[0] * halfW,
      cur.worldPosition[1] + side[1] * halfW,
      cur.worldPosition[2] + side[2] * halfW,
    ];
    const ridgeVertex: Vec3 = [
      cur.worldPosition[0] + n[0] * ridgeH,
      cur.worldPosition[1] + n[1] * ridgeH,
      cur.worldPosition[2] + n[2] * ridgeH,
    ];
    rings.push({ leftVertex, rightVertex, ridgeVertex });
    const base = i * 9;
    positions.set([...leftVertex, ...rightVertex, ...ridgeVertex], base);
  }

  const segCount = Math.max(0, pts.length - 1);
  const indices = new Uint32Array(segCount * 18);
  for (let s = 0; s < segCount; s += 1) {
    const a = s * 3;
    const b = (s + 1) * 3;
    const offset = s * 18;
    indices.set(
      [
        a, a + 2, b + 2, a, b + 2, b,
        a + 2, a + 1, b + 1, a + 2, b + 1, b + 2,
        a + 1, a, b, a + 1, b, b + 1,
      ],
      offset,
    );
  }
  return { rings, positions, indices };
}

export function filterCostumeOccludedBodyStrokes(
  strokes: readonly SurfacePenLineStroke[],
  mask: {
    readonly maskTextureWidth: number;
    readonly maskTextureHeight: number;
    readonly maskTexPixels: Uint8Array;
  },
  uvSamplesByLineId: Readonly<Record<string, readonly (readonly [number, number])[]>>,
): {
  readonly visibleStrokes: readonly SurfacePenLineStroke[];
  readonly occludedLineIds: readonly string[];
} {
  const visibleStrokes: SurfacePenLineStroke[] = [];
  const occludedLineIds: string[] = [];

  for (const stroke of strokes) {
    if (stroke.baseMeshType !== "body") {
      visibleStrokes.push(stroke);
      continue;
    }
    const uvs = uvSamplesByLineId[stroke.lineId] ?? [];
    let occluded = false;
    for (const [u, v] of uvs) {
      const px = Math.min(mask.maskTextureWidth - 1, Math.max(0, Math.floor(u * mask.maskTextureWidth)));
      const py = Math.min(mask.maskTextureHeight - 1, Math.max(0, Math.floor(v * mask.maskTextureHeight)));
      if ((mask.maskTexPixels[py * mask.maskTextureWidth + px] ?? 255) < 128) {
        occluded = true;
        break;
      }
    }
    if (occluded) occludedLineIds.push(stroke.lineId);
    else visibleStrokes.push(stroke);
  }
  return { visibleStrokes, occludedLineIds };
}

/** Dyn-Levin-Gregory 4점 보간 세분화 중점 공식 (-1/16, 9/16, 9/16, -1/16). */
export function evaluateDynLevinGregoryMidpoint(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3): Vec3 {
  return [
    (9 * (p1[0] + p2[0]) - (p0[0] + p3[0])) / 16,
    (9 * (p1[1] + p2[1]) - (p0[1] + p3[1])) / 16,
    (9 * (p1[2] + p2[2]) - (p0[2] + p3[2])) / 16,
  ];
}

export function schedulePenLineFrameBudget(
  strokeCostsMs: readonly number[],
  startIndex: number,
  frameBudgetMs = 8,
): {
  readonly processedCount: number;
  readonly nextIndex: number;
  readonly elapsedMs: number;
  readonly completedAll: boolean;
} {
  let elapsedMs = 0;
  let processedCount = 0;
  let idx = Math.max(0, startIndex);
  while (idx < strokeCostsMs.length) {
    const cost = Math.max(0, strokeCostsMs[idx]!);
    if (processedCount > 0 && elapsedMs + cost > frameBudgetMs) break;
    elapsedMs += cost;
    processedCount += 1;
    idx += 1;
    if (elapsedMs >= frameBudgetMs) break;
  }
  return {
    processedCount,
    nextIndex: idx,
    elapsedMs,
    completedAll: idx >= strokeCostsMs.length,
  };
}
