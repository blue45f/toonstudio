/**
 * Hybrid DCC workspace modifier stack, boolean, CAD sketch/revolve, geometry nodes, and openNURBS/IFC imports.
 */

import { mutateStudioSharedObjectGeometry } from "../../live/studio-live-2d3d-bridge";
import {
  createStudioCadSketch,
  extrudeStudioCadProfile,
  revolveStudioCadProfile,
} from "../../studio-cad-kernel-lite";
import {
  createStudioEditableMeshFromPolygons,
  studioEditableMeshToTriangleSoup,
} from "../../studio-editable-half-edge-mesh";
import {
  buildStudioGeoNodesPrimitive,
  evaluateStudioGeoNodesStarterGraph,
  type StudioGeoNodesPrimitiveKind,
} from "../../studio-geometry-nodes-workspace-bridge";
import {
  createStudioMeshModifierStack,
  evaluateStudioMeshModifierStack,
  withStudioMeshModifier,
} from "../../studio-mesh-modifier-stack";
import { createStudioDefaultSolidBooleanBackend } from "../../studio-solid-boolean-backend";
import {
  hybridDccCommitGeometry,
  hybridDccRegisterAsset,
} from "../studio-hybrid-dcc-document";
import type { StudioHybridDccWorkspace } from "../studio-hybrid-dcc-geometry-sync";
import { commitActiveMesh } from "./mesh-editing";
import { workspaceActiveMesh } from "./scene-simulation";

export async function workspaceBooleanDifference(
  ws: StudioHybridDccWorkspace,
  operandScale = 0.5,
): Promise<StudioHybridDccWorkspace> {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  let stack = createStudioMeshModifierStack(record.mesh);
  const soup = studioEditableMeshToTriangleSoup(record.mesh);
  const op = new Float32Array(soup.positions);
  for (let i = 0; i < op.length; i += 1) op[i]! *= operandScale;
  stack = withStudioMeshModifier(stack, {
    kind: "boolean",
    id: "ws-bool",
    enabled: true,
    operation: "difference",
    operand: { positions: op, indices: soup.indices },
  });
  const evaluated = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!evaluated.ok) throw new Error(evaluated.detail);
  const session = hybridDccCommitGeometry(ws.session, id, evaluated.value.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    evaluated.value.resultHash,
  );
  return { ...ws, session, bridge };
}

export async function workspaceMirrorActive(
  ws: StudioHybridDccWorkspace,
  axis: "x" | "y" | "z" = "x",
): Promise<StudioHybridDccWorkspace> {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  let stack = createStudioMeshModifierStack(record.mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "mirror",
    id: "ws-mirror",
    enabled: true,
    axis,
    merge: true,
    mergeThreshold: 1e-4,
    bisect: false,
    clip: false,
  });
  const evaluated = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!evaluated.ok) throw new Error(evaluated.detail);
  const session = hybridDccCommitGeometry(ws.session, id, evaluated.value.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    evaluated.value.resultHash,
  );
  return { ...ws, session, bridge };
}

export function workspaceCadProp(
  ws: StudioHybridDccWorkspace,
  assetId = "cad-prop",
): StudioHybridDccWorkspace {
  const sketch = createStudioCadSketch(
    [
      { kind: "line", a: [0, 0], b: [1, 0] },
      { kind: "line", a: [1, 0], b: [1, 0.6] },
      { kind: "line", a: [1, 0.6], b: [0, 0.6] },
      { kind: "line", a: [0, 0.6], b: [0, 0] },
    ],
    [
      { kind: "horizontal", curveIndex: 0 },
      { kind: "vertical", curveIndex: 1 },
    ],
  );
  void sketch;
  const solid = extrudeStudioCadProfile(
    [
      [0, 0],
      [1, 0],
      [1, 0.6],
      [0, 0.6],
    ],
    0.4,
  );
  if (!solid) throw new Error("cad extrude failed");
  const verts = [];
  for (let i = 0; i + 2 < solid.positions.length; i += 3) {
    verts.push({
      x: solid.positions[i]!,
      y: solid.positions[i + 1]!,
      z: solid.positions[i + 2]!,
    });
  }
  const faces: number[][] = [];
  for (let i = 0; i + 2 < solid.indices.length; i += 3) {
    faces.push([solid.indices[i]!, solid.indices[i + 1]!, solid.indices[i + 2]!]);
  }
  const mesh = createStudioEditableMeshFromPolygons(verts, faces);
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, mesh, {
      source: "cad-extrude",
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, mesh);
  }
  return { ...ws, session, activeAssetId: assetId };
}

export async function workspaceArrayActive(
  ws: StudioHybridDccWorkspace,
  count = 3,
): Promise<StudioHybridDccWorkspace> {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  let stack = createStudioMeshModifierStack(record.mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "array",
    id: "ws-array",
    enabled: true,
    count: Math.max(1, Math.min(16, Math.trunc(count))),
    offset: { x: 1.2, y: 0, z: 0 },
    mode: "linear",
    realizeInstances: true,
  });
  const evaluated = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!evaluated.ok) throw new Error(evaluated.detail);
  const session = hybridDccCommitGeometry(ws.session, id, evaluated.value.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    evaluated.value.resultHash,
  );
  return { ...ws, session, bridge };
}

export function workspaceAddGeoNodesPrimitive(
  ws: StudioHybridDccWorkspace,
  kind: StudioGeoNodesPrimitiveKind = "sphere",
  assetId = `geo-${kind}`,
  segments = 6,
): StudioHybridDccWorkspace {
  const built = buildStudioGeoNodesPrimitive(kind, segments);
  if (!built.ok) throw new Error(built.detail);
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, built.mesh, {
      source: `geometry-nodes:${kind}`,
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, built.mesh);
  }
  return { ...ws, session, activeAssetId: assetId };
}

export function workspaceAddGeoNodesStarter(
  ws: StudioHybridDccWorkspace,
  assetId = "geo-starter",
): StudioHybridDccWorkspace {
  const built = evaluateStudioGeoNodesStarterGraph();
  if (!built.ok) throw new Error(built.detail);
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, built.mesh, {
      source: "geometry-nodes:starter-graph",
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, built.mesh);
  }
  return { ...ws, session, activeAssetId: assetId };
}

export async function workspaceSolidifyActive(
  ws: StudioHybridDccWorkspace,
  thickness = 0.05,
): Promise<StudioHybridDccWorkspace> {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  let stack = createStudioMeshModifierStack(record.mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "solidify",
    id: "ws-solidify",
    enabled: true,
    thickness,
    evenThickness: true,
    rim: true,
  });
  const evaluated = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!evaluated.ok) throw new Error(evaluated.detail);
  const session = hybridDccCommitGeometry(ws.session, id, evaluated.value.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    evaluated.value.resultHash,
  );
  return { ...ws, session, bridge };
}

export async function workspaceBevelActive(
  ws: StudioHybridDccWorkspace,
  amount = 0.05,
): Promise<StudioHybridDccWorkspace> {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  let stack = createStudioMeshModifierStack(record.mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "bevel",
    id: "ws-bevel",
    enabled: true,
    amount,
    segments: 1,
    angleLimitRad: Math.PI,
    weightInfluence: 1,
  });
  const evaluated = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!evaluated.ok) throw new Error(evaluated.detail);
  const session = hybridDccCommitGeometry(ws.session, id, evaluated.value.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    evaluated.value.resultHash,
  );
  return { ...ws, session, bridge };
}

export function workspaceCadRevolve(
  ws: StudioHybridDccWorkspace,
  assetId = "cad-revolve",
): StudioHybridDccWorkspace {
  const solid = revolveStudioCadProfile(
    [
      [0.2, 0],
      [0.4, 0.3],
      [0.35, 0.7],
      [0.15, 1],
    ],
    12,
  );
  if (!solid) throw new Error("cad revolve failed");
  const verts = [];
  for (let i = 0; i + 2 < solid.positions.length; i += 3) {
    verts.push({
      x: solid.positions[i]!,
      y: solid.positions[i + 1]!,
      z: solid.positions[i + 2]!,
    });
  }
  const faces: number[][] = [];
  for (let i = 0; i + 2 < solid.indices.length; i += 3) {
    faces.push([solid.indices[i]!, solid.indices[i + 1]!, solid.indices[i + 2]!]);
  }
  const mesh = createStudioEditableMeshFromPolygons(verts, faces);
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, mesh, {
      source: "cad-revolve",
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, mesh);
  }
  return { ...ws, session, activeAssetId: assetId };
}

/** Industrial openNURBS sphere mesh via rhino3dm. */
export async function workspaceOpenNurbsSphere(
  ws: StudioHybridDccWorkspace,
  assetId = "opennurbs-sphere",
  radius = 1,
): Promise<StudioHybridDccWorkspace> {
  const { evaluateStudioNurbsSurfaceSphere } = await import("../../studio-rhino3dm-nurbs");
  const surf = await evaluateStudioNurbsSurfaceSphere(radius, 16, 12);
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, surf.mesh, {
      source: "rhino3dm-opennurbs",
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, surf.mesh);
  }
  return { ...ws, session, activeAssetId: assetId };
}

/** Industrial web-ifc city import → workspace meshes. */
export async function workspaceImportIfcCity(
  ws: StudioHybridDccWorkspace,
  ifcText?: string,
): Promise<StudioHybridDccWorkspace> {
  const { createStudioIfcCityFixture, importStudioIfcCity } = await import("../../studio-web-ifc-city");
  const city = await importStudioIfcCity(
    ifcText ?? createStudioIfcCityFixture({ buildings: 2, storeysPerBuilding: 3 }),
  );
  if (!city.ok) throw new Error(`IFC city: ${city.detail}`);
  let session = ws.session;
  let active: string | null = ws.activeAssetId;
  city.meshes.forEach((mesh, i) => {
    const id = `ifc-city-${i}`;
    if (!session.state.geometry.records[id]) {
      session = hybridDccRegisterAsset(session, id, mesh, {
        source: "web-ifc-city",
        creator: "studio",
        license: "CC0-1.0",
        useScope: "commercial",
        derivative: "original",
      });
    } else {
      session = hybridDccCommitGeometry(session, id, mesh);
    }
    active = id;
  });
  return { ...ws, session, activeAssetId: active };
}

/**
 * Multi-asset solid boolean: difference of two registered geometry assets
 * via the default Manifold backend (MOD-014 product path).
 */
export async function workspaceBooleanBetweenAssets(
  ws: StudioHybridDccWorkspace,
  leftAssetId: string,
  rightAssetId: string,
  operation: "difference" | "union" | "intersection" = "difference",
  outAssetId = "boolean-result",
): Promise<StudioHybridDccWorkspace> {
  const leftRec = ws.session.state.geometry.records[leftAssetId];
  const rightRec = ws.session.state.geometry.records[rightAssetId];
  if (!leftRec || !rightRec) {
    throw new Error(`missing assets left=${leftAssetId} right=${rightAssetId}`);
  }
  const leftSoup = studioEditableMeshToTriangleSoup(leftRec.mesh);
  const rightSoup = studioEditableMeshToTriangleSoup(rightRec.mesh);
  let stack = createStudioMeshModifierStack(leftRec.mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "boolean",
    id: "multi-asset-bool",
    enabled: true,
    operation,
    operand: { positions: rightSoup.positions, indices: rightSoup.indices },
  });
  const e = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!e.ok) throw new Error(e.detail);
  const soupOut = studioEditableMeshToTriangleSoup(e.value.mesh);
  if (soupOut.indices.length / 3 < 4) {
    throw new Error(`multi-asset boolean degenerate tris=${soupOut.indices.length / 3}`);
  }
  let session = ws.session;
  if (!session.state.geometry.records[outAssetId]) {
    session = hybridDccRegisterAsset(session, outAssetId, e.value.mesh, {
      source: `boolean-${operation}`,
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, outAssetId, e.value.mesh);
  }
  void leftSoup;
  return { ...ws, session, activeAssetId: outAssetId };
}

/**
 * MOD-014 Manifold (default backend) solid difference on the active mesh
 * against an offset/scaled copy of itself.
 */
export async function workspaceManifoldBooleanActive(
  ws: StudioHybridDccWorkspace,
): Promise<StudioHybridDccWorkspace> {
  const mesh = workspaceActiveMesh(ws);
  if (!mesh) throw new Error("no active asset");
  const soup = studioEditableMeshToTriangleSoup(mesh);
  const op = new Float32Array(soup.positions);
  for (let i = 0; i < op.length; i += 3) op[i]! += 0.35;
  for (let i = 0; i < op.length; i += 1) op[i]! *= 0.72;
  let stack = createStudioMeshModifierStack(mesh);
  stack = withStudioMeshModifier(stack, {
    kind: "boolean",
    id: "manifold-diff",
    enabled: true,
    operation: "difference",
    operand: { positions: op, indices: soup.indices },
  });
  const e = await evaluateStudioMeshModifierStack(stack, {
    booleanBackend: createStudioDefaultSolidBooleanBackend(),
  });
  if (!e.ok) throw new Error(e.detail);
  const soupOut = studioEditableMeshToTriangleSoup(e.value.mesh);
  if (soupOut.indices.length / 3 < 8) {
    throw new Error(`manifold boolean degenerate tris=${soupOut.indices.length / 3}`);
  }
  return commitActiveMesh(ws, e.value.mesh);
}
