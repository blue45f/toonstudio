import {
  createStudioEditableMeshFromPolygons,
  type StudioEditableMesh,
  type StudioMeshVec3,
} from "../../studio-editable-half-edge-mesh";

import {
  disposeOcctObjects,
  isCallable,
  validateStudioOcctBodyReceipt,
  type StudioOcctBodyKind,
  type StudioOcctFail,
  type StudioOcctInertiaTensor,
  type StudioOcctMassProperties,
  type StudioOcctModule,
  type StudioOcctSolidResult,
  type StudioOcctTopologyReceipt,
  type StudioOcctTriangulation,
} from "./occt-contracts";

function resolveStudioOcctTriangulation(candidate: unknown): StudioOcctTriangulation | null {
  let result: unknown = candidate;
  if (!result || typeof result !== "object") return null;
  if ("get" in result) {
    try {
      const maybeGet = (result as { get?: unknown }).get;
      if (isCallable(maybeGet)) {
        const unwrapped = (maybeGet as () => unknown).call(result);
        if (unwrapped && typeof unwrapped === "object") result = unwrapped;
      }
    } catch {
      // keep original
    }
  }
  if (!result || typeof result !== "object") return null;
  const tri = result as StudioOcctTriangulation;
  if (
    isCallable(tri.NbNodes)
    && isCallable(tri.NbTriangles)
    && isCallable(tri.Node)
    && isCallable(tri.Triangle)
  ) {
    return tri;
  }
  return null;
}

function v(x: number, y: number, z: number): StudioMeshVec3 {
  return { x, y, z };
}

/** Tessellate a TopoDS_Shape into a welded triangle soup mesh. */
export function tessellateStudioOcctShape(
  oc: StudioOcctModule,
  shape: unknown,
  linearDeflection = 0.2,
): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly faceCount: number;
  readonly triangleCount: number;
} {
  const mesher = new oc.BRepMesh_IncrementalMesh_2(
    shape,
    linearDeflection,
    false,
    0.5,
    false,
  );
  const faceEnum = oc.TopAbs_ShapeEnum.TopAbs_FACE;
  const exp = new oc.TopExp_Explorer_2(shape, faceEnum, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  const positions: number[] = [];
  const indices: number[] = [];
  const weldedVertices = new Map<string, number>();
  const weldTolerance = Math.max(1e-7, Math.abs(linearDeflection) * 1e-5);
  let faceCount = 0;
  try {
    while (exp.More()) {
      faceCount += 1;
      const current = exp.Current();
      const face = oc.TopoDS.Face_1(current);
      const loc = new oc.TopLoc_Location_1();
      let rawTriangulation: unknown = null;
      let triangulation: StudioOcctTriangulation | null = null;
      let transformation: unknown = null;
      try {
        try {
          rawTriangulation = oc.BRep_Tool.Triangulation_1(face, loc);
        } catch {
          rawTriangulation = oc.BRep_Tool.Triangulation(face, loc);
        }
        triangulation = resolveStudioOcctTriangulation(rawTriangulation);
        if (!triangulation) continue;

        try {
          transformation = loc.Transformation();
        } catch {
          transformation = null;
        }
        const matrixValue = (row: number, column: number): number => {
          try {
            const value = (transformation as { Value?: (r: number, c: number) => number } | null)
              ?.Value?.(row, column);
            return Number.isFinite(value) ? Number(value) : row === column ? 1 : 0;
          } catch {
            return row === column ? 1 : 0;
          }
        };
        const m11 = matrixValue(1, 1);
        const m12 = matrixValue(1, 2);
        const m13 = matrixValue(1, 3);
        const m14 = matrixValue(1, 4);
        const m21 = matrixValue(2, 1);
        const m22 = matrixValue(2, 2);
        const m23 = matrixValue(2, 3);
        const m24 = matrixValue(2, 4);
        const m31 = matrixValue(3, 1);
        const m32 = matrixValue(3, 2);
        const m33 = matrixValue(3, 3);
        const m34 = matrixValue(3, 4);

        const nNodes = triangulation.NbNodes();
        const nTris = triangulation.NbTriangles();
        const localToGlobal = new Uint32Array(nNodes + 1);
        for (let i = 1; i <= nNodes; i += 1) {
          const point = triangulation.Node(i);
          try {
            const x = point.X();
            const y = point.Y();
            const z = point.Z();
            const tx = m11 * x + m12 * y + m13 * z + m14;
            const ty = m21 * x + m22 * y + m23 * z + m24;
            const tz = m31 * x + m32 * y + m33 * z + m34;
            const key = `${Math.round(tx / weldTolerance)}:${Math.round(ty / weldTolerance)}:${Math.round(tz / weldTolerance)}`;
            let globalIndex = weldedVertices.get(key);
            if (globalIndex === undefined) {
              globalIndex = positions.length / 3;
              weldedVertices.set(key, globalIndex);
              positions.push(tx, ty, tz);
            }
            localToGlobal[i] = globalIndex;
          } finally {
            disposeOcctObjects(point);
          }
        }

        let reversed = false;
        try {
          const orientation = (face as { Orientation_1?: () => { value?: number } }).Orientation_1?.();
          reversed = orientation?.value === 1;
        } catch {
          reversed = false;
        }
        for (let i = 1; i <= nTris; i += 1) {
          const triangle = triangulation.Triangle(i);
          try {
            const a = localToGlobal[triangle.Value(1)]!;
            const b = localToGlobal[triangle.Value(2)]!;
            const c = localToGlobal[triangle.Value(3)]!;
            if (a === b || b === c || c === a) continue;
            indices.push(a, reversed ? c : b, reversed ? b : c);
          } finally {
            disposeOcctObjects(triangle);
          }
        }
      } finally {
        // `Handle_Poly_Triangulation.get()` returns a borrowed pointee wrapper.
        // Deleting it releases shape-owned data and corrupts later OCCT calls; only
        // release the owning handle and the value wrappers created in this scope.
        disposeOcctObjects(transformation, rawTriangulation, loc, face, current);
        exp.Next();
      }
    }
  } finally {
    disposeOcctObjects(exp, mesher);
  }
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    faceCount,
    triangleCount: indices.length / 3,
  };
}

function soupToMesh(positions: Float32Array, indices: Uint32Array): StudioEditableMesh {
  const verts: StudioMeshVec3[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    verts.push(v(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  }
  const faces: number[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    faces.push([indices[i]!, indices[i + 1]!, indices[i + 2]!]);
  }
  return createStudioEditableMeshFromPolygons(verts, faces);
}

type StudioOcctTessellationMeasurement = {
  readonly topology: StudioOcctTopologyReceipt;
  readonly surfaceArea: number;
  readonly volumeCentroid: StudioMeshVec3 | null;
};

function measureStudioOcctTessellation(
  mesh: StudioEditableMesh,
): StudioOcctTessellationMeasurement {
  const edges = new Map<string, { uses: number; directionBalance: number }>();
  let degenerateTriangleCount = 0;
  let signedVolume = 0;
  let surfaceArea = 0;
  let centroidX = 0;
  let centroidY = 0;
  let centroidZ = 0;

  for (const face of mesh.faces) {
    const vertexIds: number[] = [];
    let halfEdgeId = face.he;
    const visited = new Set<number>();
    while (
      halfEdgeId >= 0
      && halfEdgeId < mesh.halfEdges.length
      && !visited.has(halfEdgeId)
    ) {
      visited.add(halfEdgeId);
      const halfEdge = mesh.halfEdges[halfEdgeId]!;
      const previous = mesh.halfEdges[halfEdge.prev];
      const origin = previous?.vertex ?? -1;
      const destination = halfEdge.vertex;
      if (origin >= 0 && destination >= 0) {
        vertexIds.push(origin);
        const low = Math.min(origin, destination);
        const high = Math.max(origin, destination);
        const key = `${low}|${high}`;
        const entry = edges.get(key) ?? { uses: 0, directionBalance: 0 };
        entry.uses += 1;
        entry.directionBalance += origin === low ? 1 : -1;
        edges.set(key, entry);
      }
      halfEdgeId = halfEdge.next;
      if (halfEdgeId === face.he) break;
    }

    const first = mesh.vertices[vertexIds[0] ?? -1]?.position;
    if (!first) continue;
    for (let index = 1; index + 1 < vertexIds.length; index += 1) {
      const b = mesh.vertices[vertexIds[index]!]!.position;
      const c = mesh.vertices[vertexIds[index + 1]!]!.position;
      const abx = b.x - first.x;
      const aby = b.y - first.y;
      const abz = b.z - first.z;
      const acx = c.x - first.x;
      const acy = c.y - first.y;
      const acz = c.z - first.z;
      const crossX = aby * acz - abz * acy;
      const crossY = abz * acx - abx * acz;
      const crossZ = abx * acy - aby * acx;
      const doubledArea = Math.hypot(crossX, crossY, crossZ);
      if (doubledArea <= 1e-12) {
        degenerateTriangleCount += 1;
        continue;
      }
      surfaceArea += doubledArea / 2;
      const tetraVolume = (
        first.x * (b.y * c.z - b.z * c.y)
        - first.y * (b.x * c.z - b.z * c.x)
        + first.z * (b.x * c.y - b.y * c.x)
      ) / 6;
      signedVolume += tetraVolume;
      centroidX += tetraVolume * (first.x + b.x + c.x) / 4;
      centroidY += tetraVolume * (first.y + b.y + c.y) / 4;
      centroidZ += tetraVolume * (first.z + b.z + c.z) / 4;
    }
  }

  let boundaryEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  let orientationConflictEdgeCount = 0;
  for (const edge of edges.values()) {
    if (edge.uses === 1) boundaryEdgeCount += 1;
    else if (edge.uses > 2) nonManifoldEdgeCount += 1;
    else if (edge.uses === 2 && edge.directionBalance !== 0) {
      orientationConflictEdgeCount += 1;
    }
  }
  const consistentOrientation = orientationConflictEdgeCount === 0;
  const watertight = boundaryEdgeCount === 0 && nonManifoldEdgeCount === 0;
  const closedSolid = watertight
    && consistentOrientation
    && degenerateTriangleCount === 0
    && Math.abs(signedVolume) > 1e-12;
  const volumeCentroid = closedSolid
    ? {
        x: centroidX / signedVolume,
        y: centroidY / signedVolume,
        z: centroidZ / signedVolume,
      }
    : null;

  return {
    topology: {
      source: "tessellated-triangle-mesh",
      boundaryEdgeCount,
      nonManifoldEdgeCount,
      orientationConflictEdgeCount,
      degenerateTriangleCount,
      consistentOrientation,
      watertight,
      closedSolid,
      signedVolume,
    },
    surfaceArea,
    volumeCentroid,
  };
}

export function inspectStudioOcctMeshTopology(
  mesh: StudioEditableMesh,
): StudioOcctTopologyReceipt {
  return measureStudioOcctTessellation(mesh).topology;
}

/**
 * Recomputes topology from the canonical editable mesh before trusting a receipt transported
 * across a Worker/process boundary. The receipt is evidence, never geometry authority.
 */
export function studioOcctTopologyReceiptMatchesMesh(
  mesh: StudioEditableMesh,
  receipt: StudioOcctTopologyReceipt,
): boolean {
  try {
    const measured = inspectStudioOcctMeshTopology(mesh);
    const signedVolumeTolerance = Math.max(
      1e-12,
      Math.abs(measured.signedVolume) * 1e-10,
    );
    return measured.source === receipt.source
      && measured.boundaryEdgeCount === receipt.boundaryEdgeCount
      && measured.nonManifoldEdgeCount === receipt.nonManifoldEdgeCount
      && measured.orientationConflictEdgeCount === receipt.orientationConflictEdgeCount
      && measured.degenerateTriangleCount === receipt.degenerateTriangleCount
      && measured.consistentOrientation === receipt.consistentOrientation
      && measured.watertight === receipt.watertight
      && measured.closedSolid === receipt.closedSolid
      && Math.abs(measured.signedVolume - receipt.signedVolume) <= signedVolumeTolerance;
  } catch {
    return false;
  }
}

export function approxVolumeBox(dx: number, dy: number, dz: number): number {
  return Math.abs(dx * dy * dz);
}

function readStudioOcctMassProperties(
  oc: StudioOcctModule,
  shape: unknown,
  analyticVolumeFallback: number,
  tessellation: StudioOcctTessellationMeasurement,
): StudioOcctMassProperties {
  let volumeProps: unknown = null;
  let surfaceProps: unknown = null;
  let centre: unknown = null;
  let inertiaMatrix: unknown = null;
  let volume: number | null = null;
  let surfaceArea: number | null = null;
  let centroid: StudioMeshVec3 | null = null;
  let inertia: StudioOcctInertiaTensor | null = null;
  try {
    volumeProps = new oc.GProp_GProps_1();
    for (const methodName of [
      "VolumeProperties_1",
      "VolumeProperties_2",
      "VolumeProperties2",
    ]) {
      const method = oc.BRepGProp?.[methodName];
      if (!isCallable(method)) continue;
      try {
        method.call(oc.BRepGProp, shape, volumeProps, true, false, false);
        const mass = (volumeProps as { Mass?: () => number }).Mass?.();
        if (!Number.isFinite(mass)) continue;
        const volumeOrientationSign = Number(mass) < 0 ? -1 : 1;
        volume = Math.abs(Number(mass));
        if (volume > 1e-12) {
          centre = (volumeProps as { CentreOfMass?: () => unknown }).CentreOfMass?.() ?? null;
          const point = centre as { X?: () => number; Y?: () => number; Z?: () => number } | null;
          const x = point?.X?.();
          const y = point?.Y?.();
          const z = point?.Z?.();
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            centroid = { x: Number(x), y: Number(y), z: Number(z) };
          }
          inertiaMatrix = (
            volumeProps as { MatrixOfInertia?: () => unknown }
          ).MatrixOfInertia?.() ?? null;
          const matrix = inertiaMatrix as { Value?: (row: number, column: number) => number } | null;
          const xx = matrix?.Value?.(1, 1);
          const yy = matrix?.Value?.(2, 2);
          const zz = matrix?.Value?.(3, 3);
          const xy = matrix?.Value?.(1, 2);
          const xz = matrix?.Value?.(1, 3);
          const yz = matrix?.Value?.(2, 3);
          if ([xx, yy, zz, xy, xz, yz].every(Number.isFinite)) {
            inertia = {
              xx: Number(xx) * volumeOrientationSign,
              yy: Number(yy) * volumeOrientationSign,
              zz: Number(zz) * volumeOrientationSign,
              xy: Number(xy) * volumeOrientationSign,
              xz: Number(xz) * volumeOrientationSign,
              yz: Number(yz) * volumeOrientationSign,
            };
          }
        }
        break;
      } catch {
        // Try the next generated overload name.
      }
    }

    surfaceProps = new oc.GProp_GProps_1();
    for (const methodName of [
      "SurfaceProperties_1",
      "SurfaceProperties_2",
      "SurfaceProperties2",
    ]) {
      const method = oc.BRepGProp?.[methodName];
      if (!isCallable(method)) continue;
      try {
        method.call(oc.BRepGProp, shape, surfaceProps, true, false);
        const mass = (surfaceProps as { Mass?: () => number }).Mass?.();
        if (!Number.isFinite(mass)) continue;
        surfaceArea = Math.abs(Number(mass));
        break;
      } catch {
        // Try the next generated overload name.
      }
    }
  } finally {
    disposeOcctObjects(inertiaMatrix, centre, surfaceProps, volumeProps);
  }

  const volumeSource: StudioOcctMassProperties["volumeSource"] = volume !== null
    ? "occt-brep"
    : tessellation.topology.closedSolid
      ? "tessellated-mesh"
      : "analytic-fallback";
  const resolvedVolume = volume
    ?? (tessellation.topology.closedSolid
      ? Math.abs(tessellation.topology.signedVolume)
      : Math.max(0, analyticVolumeFallback));
  const surfaceAreaSource: StudioOcctMassProperties["surfaceAreaSource"] = surfaceArea !== null
    ? "occt-brep"
    : "tessellated-mesh";
  const resolvedSurfaceArea = surfaceArea ?? tessellation.surfaceArea;
  const centroidSource: StudioOcctMassProperties["centroidSource"] = centroid
    ? "occt-brep"
    : tessellation.volumeCentroid
      ? "tessellated-mesh"
      : "unavailable";
  const resolvedCentroid = centroid ?? tessellation.volumeCentroid;
  const approximate = volumeSource !== "occt-brep"
    || surfaceAreaSource !== "occt-brep"
    || centroidSource !== "occt-brep"
    || inertia === null;
  return {
    source: approximate ? "mixed-fallback" : "occt-brep",
    density: 1,
    densityUnit: "mass/model-unit^3",
    mass: resolvedVolume,
    volume: resolvedVolume,
    volumeSource,
    surfaceArea: resolvedSurfaceArea,
    surfaceAreaSource,
    centroid: resolvedCentroid,
    centroidSource,
    inertia,
    inertiaSource: inertia ? "occt-brep" : "unavailable",
    approximate,
  };
}

export function packResult(
  operation: string,
  mesh: StudioEditableMesh,
  faceCount: number,
  triangleCount: number,
  volumeApprox: number,
  loadPath: "browser" | "node",
  oc?: StudioOcctModule,
  shape?: unknown,
  bodyKind: StudioOcctBodyKind = "solid",
): StudioOcctSolidResult | StudioOcctFail {
  const tessellation = measureStudioOcctTessellation(mesh);
  const massProperties = oc && shape
    ? readStudioOcctMassProperties(oc, shape, volumeApprox, tessellation)
    : {
        source: "mixed-fallback" as const,
        density: 1 as const,
        densityUnit: "mass/model-unit^3" as const,
        mass: tessellation.topology.closedSolid
          ? Math.abs(tessellation.topology.signedVolume)
          : Math.max(0, volumeApprox),
        volume: tessellation.topology.closedSolid
          ? Math.abs(tessellation.topology.signedVolume)
          : Math.max(0, volumeApprox),
        volumeSource: tessellation.topology.closedSolid
          ? "tessellated-mesh" as const
          : "analytic-fallback" as const,
        surfaceArea: tessellation.surfaceArea,
        surfaceAreaSource: "tessellated-mesh" as const,
        centroid: tessellation.volumeCentroid,
        centroidSource: tessellation.volumeCentroid
          ? "tessellated-mesh" as const
          : "unavailable" as const,
        inertia: null,
        inertiaSource: "unavailable" as const,
        approximate: true,
      };
  const bodyReceiptFailure = validateStudioOcctBodyReceipt(
    bodyKind,
    tessellation.topology,
    massProperties,
    operation,
  );
  if (bodyReceiptFailure) return bodyReceiptFailure;
  return {
    ok: true,
    bodyKind,
    mesh,
    faceCount,
    triangleCount,
    vertexCount: mesh.vertices.length,
    volumeApprox: massProperties.volume,
    topology: tessellation.topology,
    massProperties,
    backend: "opencascade-wasm",
    operation,
    loadPath,
  };
}

export { soupToMesh };
