/**
 * Hybrid DCC workspace mesh editing, topology, UV unwrap, sculpt, deform, and retopo operations.
 */

import { mutateStudioSharedObjectGeometry } from "../../live/studio-live-2d3d-bridge";
import {
  bevelStudioEditableMeshEdges,
  dissolveStudioEditableMeshFaces,
  extrudeStudioEditableMeshFacesWithReceipt,
  hashStudioEditableMesh,
  insetStudioEditableMeshFaces,
  knifeStudioEditableMesh,
  setStudioEditableMeshCrease,
  setStudioEditableMeshFaceSmooth,
  weldStudioEditableMesh,
  type StudioEditableMesh,
  type StudioEditableMeshExtrudeRegionMutation,
  type StudioEditableMeshExtrudeRegionReceipt,
} from "../../studio-editable-half-edge-mesh";
import {
  autoRetopoStudioMeshBasic,
  decimateStudioMesh,
  deformStudioMeshBend,
  dynatopoStudioMeshBrushLocal,
  orientStudioMeshOutward,
  repairStudioMesh,
  shrinkwrapStudioMesh,
  subdivideStudioMeshCatmullLite,
} from "../../studio-mesh-ops-advanced";
import {
  createStudioHybridDccComponentSelection,
  mutateStudioHybridDccComponentSelection,
  reconcileStudioHybridDccSelectionAfterExtrudeRegion,
  resolveStudioHybridDccSelectedOrDefaultFaceIds,
  type StudioHybridDccComponentSelection,
} from "../studio-hybrid-dcc-component-selection";
import {
  hybridDccCommitGeometry,
  hybridDccCommitTopologyMutation,
} from "../studio-hybrid-dcc-document";
import type { StudioHybridDccWorkspace } from "../studio-hybrid-dcc-geometry-sync";
import { applyStudioHybridDccLoopCut } from "../studio-hybrid-dcc-loop-cut-workspace";
import { workspaceUnwrapUvActive } from "../studio-hybrid-dcc-uv-edit";
import {
  applyStudioSculptStroke,
  voxelRemeshStudioMesh,
  type StudioSculptBrushKind,
} from "../studio-hybrid-sculpt-kernel";
import {
  requireStudioHybridDccSelectionValue,
  workspaceActiveMesh,
  workspaceComponentSelectionSource,
} from "./scene-simulation";

function commitWorkspaceExtrudeRegion(
  ws: StudioHybridDccWorkspace,
  assetId: string,
  mutation: StudioEditableMeshExtrudeRegionMutation,
): StudioHybridDccWorkspace {
  const session = hybridDccCommitTopologyMutation(
    ws.session,
    assetId,
    mutation.mesh,
    {
      kind: "geometry.extrude-region",
      receipt: mutation.receipt,
    },
  );
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    assetId,
    mutation.receipt.resultMeshHash,
  );
  return { ...ws, session, bridge, activeAssetId: assetId };
}

export interface StudioHybridDccWorkspaceExtrudeRegionResult {
  readonly workspace: StudioHybridDccWorkspace;
  readonly selection: StudioHybridDccComponentSelection;
  readonly receipt: StudioEditableMeshExtrudeRegionReceipt;
}

/**
 * Product region-extrude boundary: canonical face selection in, cap-face selection out.
 * Receipt hashes and stable-ID remaps are verified before the new selection becomes authoritative.
 */
export function workspaceExtrudeRegionActive(
  ws: StudioHybridDccWorkspace,
  selection: StudioHybridDccComponentSelection,
  distance: number,
): StudioHybridDccWorkspaceExtrudeRegionResult {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  if (selection.mode !== "face" || selection.elementIds.length === 0) {
    throw new Error("region extrude requires a non-empty face selection");
  }

  const source = workspaceComponentSelectionSource(ws, assetId)!;
  const resolved = requireStudioHybridDccSelectionValue(
    resolveStudioHybridDccSelectedOrDefaultFaceIds(selection, source),
  );
  const canonicalFaceSelection = requireStudioHybridDccSelectionValue(
    mutateStudioHybridDccComponentSelection(
      createStudioHybridDccComponentSelection(),
      {
        mode: "face",
        operation: "replace",
        ids: resolved.ids,
        activeId: resolved.activeId,
        source,
      },
    ),
  );
  const extruded = extrudeStudioEditableMeshFacesWithReceipt(
    record.mesh,
    resolved.ids,
    distance,
  );
  if (!extruded.ok) throw new Error(extruded.detail);

  const workspace = commitWorkspaceExtrudeRegion(ws, assetId, extruded.value);
  const resultSource = workspaceComponentSelectionSource(workspace, assetId)!;
  const reconciled = requireStudioHybridDccSelectionValue(
    reconcileStudioHybridDccSelectionAfterExtrudeRegion(
      canonicalFaceSelection,
      source,
      resultSource,
      extruded.value.receipt,
    ),
  );
  return {
    workspace,
    selection: reconciled,
    receipt: extruded.value.receipt,
  };
}

export function workspaceExtrudeActive(
  ws: StudioHybridDccWorkspace,
  distance: number,
  faceIds: readonly number[] = [0],
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const extruded = extrudeStudioEditableMeshFacesWithReceipt(record.mesh, faceIds, distance);
  if (!extruded.ok) throw new Error(extruded.detail);
  return commitWorkspaceExtrudeRegion(ws, id, extruded.value);
}

export function workspaceKnifeActive(
  ws: StudioHybridDccWorkspace,
  normal: { x: number; y: number; z: number } = { x: 0, y: 1, z: 0 },
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const knifed = knifeStudioEditableMesh(record.mesh, {
    point: { x: 0, y: 0, z: 0 },
    normal,
  });
  if (!knifed.ok) throw new Error(knifed.detail);
  const session = hybridDccCommitGeometry(ws.session, id, knifed.value);
  const hash = hashStudioEditableMesh(knifed.value);
  const bridge = mutateStudioSharedObjectGeometry(ws.bridge, id, hash);
  return { ...ws, session, bridge };
}

function commitWorkspaceActiveMesh(
  ws: StudioHybridDccWorkspace,
  assetId: string,
  mesh: StudioEditableMesh,
): StudioHybridDccWorkspace {
  const session = hybridDccCommitGeometry(ws.session, assetId, mesh);
  const bridge = mutateStudioSharedObjectGeometry(ws.bridge, assetId, session.state.geometry.records[assetId]!.meshHash);
  return { ...ws, session, bridge, activeAssetId: assetId };
}

export function workspaceInsetActive(
  ws: StudioHybridDccWorkspace,
  factor = 0.2,
  faceIds: readonly number[] = [0],
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const result = insetStudioEditableMeshFaces(record.mesh, faceIds, factor);
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceBevelEdgesActive(
  ws: StudioHybridDccWorkspace,
  amount = 0.12,
  halfEdgeIds?: readonly number[],
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const selected = halfEdgeIds ?? record.mesh.halfEdges.slice(0, 1).map(({ id }) => id);
  const result = bevelStudioEditableMeshEdges(record.mesh, selected, amount);
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceLoopCutActive(
  ws: StudioHybridDccWorkspace,
  factor = 0.5,
  startHalfEdgeId?: number,
): StudioHybridDccWorkspace {
  return applyStudioHybridDccLoopCut(ws, factor, startHalfEdgeId, commitWorkspaceActiveMesh);
}

export function workspaceWeldActive(
  ws: StudioHybridDccWorkspace,
  distance = 1e-5,
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const result = weldStudioEditableMesh(record.mesh, distance);
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceDissolveFaceActive(
  ws: StudioHybridDccWorkspace,
  faceIds: readonly number[] = [0],
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const result = dissolveStudioEditableMeshFaces(record.mesh, faceIds);
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceCreaseActive(
  ws: StudioHybridDccWorkspace,
  crease = 0.75,
  halfEdgeIds?: readonly number[],
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const selected = halfEdgeIds ?? record.mesh.halfEdges.slice(0, 1).map(({ id }) => id);
  const result = setStudioEditableMeshCrease(record.mesh, selected, crease);
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceShadeActive(
  ws: StudioHybridDccWorkspace,
  smooth: boolean,
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const result = setStudioEditableMeshFaceSmooth(
    record.mesh,
    record.mesh.faces.map(({ id }) => id),
    smooth,
  );
  if (!result.ok) throw new Error(result.detail);
  return commitWorkspaceActiveMesh(ws, assetId, result.value);
}

export function workspaceUvUnwrapActive(
  ws: StudioHybridDccWorkspace,
  mode: "planar-xy" | "box" = "box",
): StudioHybridDccWorkspace {
  return workspaceUnwrapUvActive(ws, mode);
}

export interface StudioHybridDccSculptStrokeOptions {
  readonly kind?: StudioSculptBrushKind;
  readonly center?: { readonly x: number; readonly y: number; readonly z: number };
  readonly radius?: number;
  readonly strength?: number;
  readonly direction?: { readonly x: number; readonly y: number; readonly z: number };
}

export function workspaceSculptActive(
  ws: StudioHybridDccWorkspace,
  strengthOrOptions: number | StudioHybridDccSculptStrokeOptions = 0.15,
): StudioHybridDccWorkspace {
  const options: StudioHybridDccSculptStrokeOptions = typeof strengthOrOptions === "number"
    ? { strength: strengthOrOptions }
    : strengthOrOptions;
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const sculpted = applyStudioSculptStroke(record.mesh, {
    kind: options.kind ?? "inflate",
    center: options.center ?? { x: 0.5, y: 0.5, z: 0.5 },
    radius: options.radius ?? 0.75,
    strength: options.strength ?? 0.15,
    ...(options.direction ? { direction: options.direction } : {}),
  });
  if (!sculpted.ok) throw new Error(sculpted.detail);
  const session = hybridDccCommitGeometry(ws.session, id, sculpted.mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    hashStudioEditableMesh(sculpted.mesh),
  );
  return { ...ws, session, bridge };
}

export function workspaceSubdivideActive(
  ws: StudioHybridDccWorkspace,
  levels = 1,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const subdiv = subdivideStudioMeshCatmullLite(record.mesh, levels);
  if (!subdiv.ok) throw new Error(subdiv.detail);
  const session = hybridDccCommitGeometry(ws.session, id, subdiv.value);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    hashStudioEditableMesh(subdiv.value),
  );
  return { ...ws, session, bridge };
}

export function workspaceDecimateActive(
  ws: StudioHybridDccWorkspace,
  ratio = 0.5,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const dec = decimateStudioMesh(record.mesh, ratio);
  if (!dec.ok) throw new Error(dec.detail);
  const session = hybridDccCommitGeometry(ws.session, id, dec.value);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    hashStudioEditableMesh(dec.value),
  );
  return { ...ws, session, bridge };
}

export function commitActiveMesh(
  ws: StudioHybridDccWorkspace,
  mesh: StudioEditableMesh,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const session = hybridDccCommitGeometry(ws.session, id, mesh);
  const bridge = mutateStudioSharedObjectGeometry(
    ws.bridge,
    id,
    hashStudioEditableMesh(mesh),
  );
  return { ...ws, session, bridge };
}

export function workspaceBendActive(
  ws: StudioHybridDccWorkspace,
  angleRad = Math.PI / 6,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const bent = deformStudioMeshBend(record.mesh, angleRad, "y");
  if (!bent.ok) throw new Error(bent.detail);
  return commitActiveMesh(ws, bent.value);
}

export function workspaceRepairActive(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const repaired = repairStudioMesh(record.mesh);
  if (!repaired.ok) throw new Error(repaired.detail);
  return commitActiveMesh(ws, repaired.value.mesh);
}

/** Flip inverted face windings so normals point outward (CSG/Manifold prep). */
export function workspaceOrientOutwardActive(
  ws: StudioHybridDccWorkspace,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const oriented = orientStudioMeshOutward(record.mesh);
  if (!oriented.ok) throw new Error(oriented.detail);
  return commitActiveMesh(ws, oriented.value.mesh);
}

export function workspaceShrinkwrapActive(
  ws: StudioHybridDccWorkspace,
  factor = 0.15,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const wrapped = shrinkwrapStudioMesh(record.mesh, { x: 0, y: 0, z: 0 }, factor);
  if (!wrapped.ok) throw new Error(wrapped.detail);
  return commitActiveMesh(ws, wrapped.value);
}

export function workspaceVoxelRemeshActive(
  ws: StudioHybridDccWorkspace,
  cellSize = 0.15,
): StudioHybridDccWorkspace {
  const id = ws.activeAssetId;
  if (!id) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[id];
  if (!record) throw new Error(`missing ${id}`);
  const remeshed = voxelRemeshStudioMesh(record.mesh, cellSize);
  if (!remeshed.ok) throw new Error(remeshed.detail);
  return commitActiveMesh(ws, remeshed.mesh);
}

/** SCP-006 dynatopo refine/coarsen on active mesh. */
export function workspaceDynatopoActive(
  ws: StudioHybridDccWorkspace,
  mode: "refine" | "coarsen" = "refine",
  radius = 0.75,
): StudioHybridDccWorkspace {
  const mesh = workspaceActiveMesh(ws);
  if (!mesh) throw new Error("no active asset");
  const result = dynatopoStudioMeshBrushLocal(
    mesh,
    { center: { x: 0.5, y: 0.5, z: 0.5 }, radius },
    mode,
  );
  if (!result.ok) throw new Error(result.detail);
  const next = commitActiveMesh(ws, result.value.mesh);
  return {
    ...next,
    lastDynatopo: {
      facesBefore: result.value.facesBefore,
      facesAfter: result.value.facesAfter,
      boundaryEdges: result.value.boundaryEdges,
      mode,
    },
  };
}

/** SCP-011 auto-retopo on active mesh. */
export function workspaceRetopoActive(
  ws: StudioHybridDccWorkspace,
  targetFaces = 8,
): StudioHybridDccWorkspace {
  const mesh = workspaceActiveMesh(ws);
  if (!mesh) throw new Error("no active asset");
  const result = autoRetopoStudioMeshBasic(mesh, { targetFaces, symmetryX: true });
  if (!result.ok) throw new Error(result.detail);
  const next = commitActiveMesh(ws, result.value.mesh);
  return {
    ...next,
    lastRetopo: {
      facesBefore: result.value.facesBefore,
      facesAfter: result.value.facesAfter,
      targetFaces: result.value.targetFaces,
      meanError: result.value.meanError,
    },
  };
}
