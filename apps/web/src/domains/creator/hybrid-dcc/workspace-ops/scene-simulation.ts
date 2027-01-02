/**
 * Hybrid DCC workspace scene, collaboration, history, diagnostics, export, animation, and cloth stepping.
 */

import { getStudioBg3dRoomPreset, buildStudioBg3dRoomParts } from "../../bg3d/studio-bg3d-room-builder";
import {
  exportStudioMeshByFormat,
  type StudioMeshExportFormat,
} from "../../export/studio-mesh-export-adapters";
import {
  addStudioArtistDelta,
  applyStudioShotOverride,
  createStudioLiveBridgeDocument,
  createStudioSharedSet,
  generateStudioToonPass,
  mutateStudioSharedObjectGeometry,
  STUDIO_TOON_PASS_KINDS,
  type StudioLiveBridgeDocument,
} from "../../live/studio-live-2d3d-bridge";
import {
  createStudioIdleClip,
  retargetStudioMotionReport,
  sampleStudioAnimationClip,
  stepStudioSpringBone,
  type StudioSpringBone,
} from "../../studio-character-animation-p2";
import {
  createStudioEditableMeshFromPolygons,
  type StudioEditableMesh,
} from "../../studio-editable-half-edge-mesh";
import { bomFromAssetParts } from "../../studio-manufacturing-bom-lite";
import { packStudioToon3dPackage, type StudioToon3dPackage } from "../../studio-toon3d-package";
import {
  compileStudioClothXpbdModelV2,
  createStudioClothXpbdRuntimeV2,
  stepStudioClothXpbdV2,
} from "../../workspace/cloth-xpbd-kernel";
import { workspaceImportStudioNativeBytes } from "../native-import/studio-hybrid-dcc-native-import-workspace";
import { collabAppendOp, collabJoin } from "../studio-dcc-collab-shell";
import {
  createStudioHybridDccComponentSelection,
  mutateStudioHybridDccComponentSelection,
  validateStudioHybridDccComponentSelection,
  type StudioHybridDccComponentSelection,
  type StudioHybridDccMeshSelectionSource,
  type StudioHybridDccSelectionResult,
} from "../studio-hybrid-dcc-component-selection";
import { scanStudioHybridDccCorruption } from "../studio-hybrid-dcc-diagnostics";
import {
  hybridDccCanRedo,
  hybridDccCanUndo,
  hybridDccCommitGeometry,
  hybridDccRedo,
  hybridDccUndo,
  snapshotStudioHybridDccState,
} from "../studio-hybrid-dcc-document";
import {
  synchronizeWorkspaceGeometryAuthority,
  type StudioHybridDccClothRuntimeCache,
  type StudioHybridDccClothStepOptions,
  type StudioHybridDccWorkspace,
} from "../studio-hybrid-dcc-geometry-sync";
import {
  hashStudioHybridDccObjectTransform,
  inverseTransformStudioHybridDccPoint,
  transformStudioHybridDccPoint,
  type StudioHybridDccObjectTransform,
} from "../studio-hybrid-dcc-object-transform";
import {
  exactClothMeshSha256,
  exactClothSimulationConfigSha256,
  preflightClothMeshBeforeHash,
  preflightClothStepConfiguration,
  readClothRuntimeCacheEntry,
  selectClothAnchorParticles,
  upsertClothRuntimeCacheEntry,
} from "./cloth-preflight";

/** Builds the exact mesh provenance consumed by component-selection authority. */
export function workspaceComponentSelectionSource(
  ws: StudioHybridDccWorkspace,
  assetId = ws.activeAssetId,
): StudioHybridDccMeshSelectionSource | null {
  if (!assetId) return null;
  const record = ws.session.state.geometry.records[assetId];
  if (!record) return null;
  return {
    assetId,
    mesh: record.mesh,
    meshRevision: record.revision,
    sourceHash: record.meshHash,
  };
}

export function requireStudioHybridDccSelectionValue<T>(
  result: StudioHybridDccSelectionResult<T>,
): T {
  if (result.ok) return result.value;
  throw new Error(result.diagnostics.map(({ message }) => message).join(" · "));
}

export function workspaceEnsureShots(
  ws: StudioHybridDccWorkspace,
  count: number,
): StudioHybridDccWorkspace {
  const n = Math.max(1, Math.min(64, Math.trunc(count)));
  const ids = Array.from({ length: n }, (_, i) => `shot-${i + 1}`);
  const defaults = createStudioLiveBridgeDocument(ws.bridge.set, ids);
  const existingById = new Map(ws.bridge.shots.map((shot) => [shot.id, shot] as const));
  let bridge: StudioLiveBridgeDocument = {
    ...ws.bridge,
    shots: defaults.shots.map((shot) => existingById.get(shot.id) ?? shot),
    commandSequence: ws.bridge.commandSequence + 1,
  };
  for (let i = 0; i < n; i += 1) {
    bridge = applyStudioShotOverride(bridge, ids[i]!, {
      camera: {
        position: [Math.cos((i / n) * Math.PI * 2) * 5, 1.6, Math.sin((i / n) * Math.PI * 2) * 5],
        target: [0, 1, 0],
        fov: 35,
      },
    });
  }
  return { ...ws, bridge };
}

export function workspaceAddArtistInk(
  ws: StudioHybridDccWorkspace,
  shotId: string,
): StudioHybridDccWorkspace {
  for (const pass of STUDIO_TOON_PASS_KINDS) {
    ws = {
      ...ws,
      bridge: generateStudioToonPass(ws.bridge, shotId, pass),
    };
  }
  const assetId = ws.activeAssetId ?? "prop";
  const geoHash =
    ws.session.state.geometry.records[assetId]?.meshHash ?? "geo";
  const bridge = addStudioArtistDelta(ws.bridge, {
    id: `ink-${shotId}`,
    pass: "line",
    shotId,
    points: [
      [0.2, 0.2],
      [0.5, 0.5],
    ],
    pressure: [1, 0.8],
    provenance: { objectId: assetId, confidence: 0.9 },
    creationCameraHash: `cam-${shotId}`,
    creationGeometryHash: geoHash,
    createdAt: Date.now(),
  });
  return { ...ws, bridge };
}

export function workspaceImportBytes(
  ws: StudioHybridDccWorkspace,
  fileName: string,
  bytes: Uint8Array,
): StudioHybridDccWorkspace {
  return workspaceImportStudioNativeBytes(ws, fileName, bytes);
}

export function workspaceLoadRoomPreset(
  ws: StudioHybridDccWorkspace,
  presetId = "classroom",
): StudioHybridDccWorkspace {
  const preset = getStudioBg3dRoomPreset(presetId);
  if (!preset) throw new Error(`unknown room ${presetId}`);
  const parts = buildStudioBg3dRoomParts(preset.spec);
  const objects = [
    ...ws.bridge.set.objects.filter((o) => o.id !== "room-shell"),
    {
      id: "room-shell",
      geometryHash: `room:${presetId}:${parts.length}`,
      visible: true,
      materialId: "wall",
    },
  ];
  const set = createStudioSharedSet(ws.bridge.set.id, objects);
  const bridge: StudioLiveBridgeDocument = {
    ...ws.bridge,
    set,
    commandSequence: ws.bridge.commandSequence + 1,
  };
  return { ...ws, bridge };
}

export function workspaceUndo(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  if (!hybridDccCanUndo(ws.session)) return ws;
  const session = hybridDccUndo(ws.session);
  const next = synchronizeWorkspaceGeometryAuthority(ws, session);
  return {
    ...next,
    activeAssetId: ws.activeAssetId && Object.hasOwn(session.state.geometry.records, ws.activeAssetId)
      ? ws.activeAssetId
      : Object.keys(session.state.geometry.records).sort().at(-1) ?? null,
  };
}

export function workspaceRedo(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  if (!hybridDccCanRedo(ws.session)) return ws;
  const session = hybridDccRedo(ws.session);
  const next = synchronizeWorkspaceGeometryAuthority(ws, session);
  return {
    ...next,
    activeAssetId: ws.activeAssetId && Object.hasOwn(session.state.geometry.records, ws.activeAssetId)
      ? ws.activeAssetId
      : Object.keys(session.state.geometry.records).sort().at(-1) ?? null,
  };
}

/**
 * Aligns selection after snapshot-backed undo/redo without guessing an inverse topology remap.
 *
 * Object IDs survive when their authority records still exist. Component IDs survive only when
 * asset ID, mesh revision, and source hash are exactly unchanged. A topology transition clears
 * and rebinds them because a cap ID may otherwise alias an unrelated restored face.
 */
export function workspaceReconcileSelectionAfterHistory(
  ws: StudioHybridDccWorkspace,
  selection: StudioHybridDccComponentSelection,
): StudioHybridDccComponentSelection {
  if (selection.mode === "object") {
    const objectIds = selection.objectIds.filter((assetId) => (
      Object.hasOwn(ws.session.state.geometry.records, assetId)
    ));
    const activeId = selection.activeObjectId && objectIds.includes(selection.activeObjectId)
      ? selection.activeObjectId
      : objectIds.at(-1) ?? null;
    return requireStudioHybridDccSelectionValue(
      mutateStudioHybridDccComponentSelection(
        createStudioHybridDccComponentSelection(),
        {
          mode: "object",
          operation: "replace",
          ids: objectIds,
          activeId,
        },
      ),
    );
  }

  const source = workspaceComponentSelectionSource(
    ws,
    selection.provenance?.assetId ?? selection.activeObjectId ?? ws.activeAssetId,
  );
  if (!source) return createStudioHybridDccComponentSelection();
  if (selection.provenance?.assetId === source.assetId
    && selection.provenance.meshRevision === source.meshRevision
    && selection.provenance.sourceHash === source.sourceHash) {
    return requireStudioHybridDccSelectionValue(
      validateStudioHybridDccComponentSelection(selection, source),
    );
  }
  return requireStudioHybridDccSelectionValue(
    mutateStudioHybridDccComponentSelection(
      createStudioHybridDccComponentSelection(),
      {
        mode: selection.mode,
        operation: "replace",
        ids: [],
        source,
      },
    ),
  );
}

export function workspaceDiagnostics(ws: StudioHybridDccWorkspace) {
  return scanStudioHybridDccCorruption(ws.session.state);
}

export function workspaceExportToon3d(ws: StudioHybridDccWorkspace): StudioToon3dPackage {
  return packStudioToon3dPackage({
    documentId: ws.session.state.documentId,
    snapshot: snapshotStudioHybridDccState(ws.session.state),
    bridge: ws.bridge,
    rightsBom: ws.session.state.rightsBom,
  });
}

export function workspaceActiveMesh(
  ws: StudioHybridDccWorkspace,
): StudioEditableMesh | null {
  if (!ws.activeAssetId) return null;
  return ws.session.state.geometry.records[ws.activeAssetId]?.mesh ?? null;
}

function clothWorldPositions(
  localPositions: Float32Array,
  transform: StudioHybridDccObjectTransform,
): Float32Array {
  const world = new Float32Array(localPositions.length);
  for (let offset = 0; offset < localPositions.length; offset += 3) {
    const point = transformStudioHybridDccPoint([
      localPositions[offset]!,
      localPositions[offset + 1]!,
      localPositions[offset + 2]!,
    ], transform);
    world[offset] = point[0];
    world[offset + 1] = point[1];
    world[offset + 2] = point[2];
  }
  return world;
}

function clothMeshWithWorldPositions(
  mesh: StudioEditableMesh,
  worldPositions: Float32Array,
  transform: StudioHybridDccObjectTransform,
): StudioEditableMesh {
  if (worldPositions.length !== mesh.vertices.length * 3) {
    throw new Error("cloth-v2-output:vertex-count-mismatch");
  }
  return {
    ...mesh,
    vertices: mesh.vertices.map((vertex, index) => {
      const local = inverseTransformStudioHybridDccPoint([
        worldPositions[index * 3]!,
        worldPositions[index * 3 + 1]!,
        worldPositions[index * 3 + 2]!,
      ], transform);
      return {
        ...vertex,
        position: { x: local[0], y: local[1], z: local[2] },
      };
    }),
  };
}

function clothTriangleAuthorityMesh(
  mesh: StudioEditableMesh,
  triangleIndices: Uint32Array,
  sourceFaceByTriangle: readonly StudioEditableMesh["faces"][number][],
): StudioEditableMesh {
  const triangleCount = triangleIndices.length / 3;
  // Once cloth authority is triangular, retain its stable IDs and edge metadata on every step.
  if (mesh.faces.length === triangleCount) return mesh;
  if (!Number.isInteger(triangleCount) || triangleCount <= 0) {
    throw new Error("cloth-v2-output:invalid-triangle-topology");
  }

  const polygons: Array<readonly [number, number, number]> = [];
  for (let offset = 0; offset < triangleIndices.length; offset += 3) {
    const a = triangleIndices[offset]!;
    const b = triangleIndices[offset + 1]!;
    const c = triangleIndices[offset + 2]!;
    if (a >= mesh.vertices.length || b >= mesh.vertices.length || c >= mesh.vertices.length) {
      throw new Error("cloth-v2-output:triangle-index-out-of-range");
    }
    polygons.push([a, b, c]);
  }

  // Provenance comes from the same bounded preflight that emitted triangleIndices, so metadata
  // cannot silently drift from a separately re-walked face loop.
  if (sourceFaceByTriangle.length !== triangleCount) {
    throw new Error("cloth-v2-output:triangle-provenance-mismatch");
  }

  const triangulated = createStudioEditableMeshFromPolygons(
    mesh.vertices.map(({ position }) => ({ ...position })),
    polygons,
  );
  const vertexIndexById = new Map(mesh.vertices.map((vertex, index) => [vertex.id, index]));
  const sourceCreaseByDirectedEdge = new Map<string, number>();
  for (const halfEdge of mesh.halfEdges) {
    const previous = mesh.halfEdges[halfEdge.prev];
    const origin = previous ? vertexIndexById.get(previous.vertex) : undefined;
    const destination = vertexIndexById.get(halfEdge.vertex);
    if (origin !== undefined && destination !== undefined) {
      sourceCreaseByDirectedEdge.set(`${origin}:${destination}`, halfEdge.crease);
    }
  }

  return {
    ...triangulated,
    vertices: triangulated.vertices.map((vertex, index) => ({
      ...vertex,
      crease: mesh.vertices[index]!.crease,
    })),
    halfEdges: triangulated.halfEdges.map((halfEdge) => {
      const origin = triangulated.halfEdges[halfEdge.prev]!.vertex;
      return {
        ...halfEdge,
        crease: sourceCreaseByDirectedEdge.get(`${origin}:${halfEdge.vertex}`) ?? 0,
      };
    }),
    faces: triangulated.faces.map((face, index) => ({
      ...face,
      materialSlot: sourceFaceByTriangle[index]!.materialSlot,
      smooth: sourceFaceByTriangle[index]!.smooth,
    })),
  };
}

export function workspaceClothStep(
  ws: StudioHybridDccWorkspace,
  options: StudioHybridDccClothStepOptions = {},
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  const objectTransform = ws.session.state.objectTransforms[assetId];
  if (!objectTransform) throw new Error(`missing transform ${assetId}`);
  const clothMeshPreflight = preflightClothMeshBeforeHash(record.mesh);
  const sourceMeshSha256 = exactClothMeshSha256(record.mesh);
  const objectTransformHash = hashStudioHybridDccObjectTransform(objectTransform);
  const gravity = options.gravity ?? [0, -9.81, 0];
  const selfCollisionEnabled = options.selfCollisionEnabled ?? true;
  const solverIterations = options.solverIterations ?? 8;
  const capsules = preflightClothStepConfiguration(
    gravity,
    selfCollisionEnabled,
    solverIterations,
    options.capsules ?? [],
  );
  const simulationConfigSha256 = exactClothSimulationConfigSha256(
    gravity,
    selfCollisionEnabled,
    solverIterations,
    capsules,
  );
  const cached = readClothRuntimeCacheEntry(
    ws.clothRuntimeCache,
    assetId,
    record.mesh.vertices.length,
  );
  const resumable = cached?.sourceMeshSha256 === sourceMeshSha256
    && cached.objectTransformHash === objectTransformHash
    && cached.simulationConfigSha256 === simulationConfigSha256
    && cached.triangleIndices.length === clothMeshPreflight.triangleIndices.length
    && cached.triangleIndices.every((value, index) => (
      value === clothMeshPreflight.triangleIndices[index]
    ))
    ? cached
    : null;
  const restPositions = resumable
    ? new Float32Array(resumable.restPositions)
    : clothWorldPositions(clothMeshPreflight.positions, objectTransform);
  const triangleIndices = resumable
    ? new Uint32Array(resumable.triangleIndices)
    : new Uint32Array(clothMeshPreflight.triangleIndices);
  const fixedParticleIndices = resumable
    ? new Uint32Array(resumable.fixedParticleIndices)
    : selectClothAnchorParticles(restPositions);
  const compiled = compileStudioClothXpbdModelV2({
    restPositions,
    triangleIndices,
    fixedParticleIndices,
    gravity,
    selfCollisionEnabled,
    solverIterations,
  });
  if (!compiled.ok) throw new Error(`cloth-v2-compile:${compiled.code}:${compiled.detail}`);
  if (resumable && compiled.model.topologySha256 !== resumable.topologySha256) {
    throw new Error("cloth-v2-compile:topology-mismatch:cached topology changed");
  }
  const runtime = createStudioClothXpbdRuntimeV2(compiled.model, resumable ? {
    positions: resumable.positions,
    velocities: resumable.velocities,
  } : undefined);
  if (!runtime.ok) throw new Error(`cloth-v2-runtime:${runtime.code}:${runtime.detail}`);
  if (resumable) runtime.runtime.stepIndex = resumable.stepIndex;
  const stepped = stepStudioClothXpbdV2(runtime.runtime, {
    expectedStepIndex: runtime.runtime.stepIndex,
    expectedTopologySha256: compiled.model.topologySha256,
    capsules,
    solverIterations,
  });
  if (!stepped.ok) throw new Error(`cloth-v2-step:${stepped.code}:${stepped.detail}`);
  const authorityMesh = clothTriangleAuthorityMesh(
    record.mesh,
    compiled.model.triangleIndices,
    clothMeshPreflight.sourceFaceByTriangle,
  );
  const mesh = clothMeshWithWorldPositions(
    authorityMesh,
    runtime.runtime.positions,
    objectTransform,
  );
  const session = hybridDccCommitGeometry(ws.session, assetId, mesh);
  const meshHash = session.state.geometry.records[assetId]!.meshHash;
  const bridge = mutateStudioSharedObjectGeometry(ws.bridge, assetId, meshHash);
  const clothRuntimeCache: StudioHybridDccClothRuntimeCache = {
    kind: "studio-hybrid-dcc-cloth-runtime-cache",
    version: 1,
    assetId,
    meshHash,
    sourceMeshSha256: exactClothMeshSha256(mesh),
    objectTransformHash,
    topologySha256: compiled.model.topologySha256,
    restPositions: new Float32Array(compiled.model.restPositions),
    triangleIndices: new Uint32Array(compiled.model.triangleIndices),
    fixedParticleIndices: new Uint32Array(fixedParticleIndices),
    positions: new Float32Array(runtime.runtime.positions),
    velocities: new Float32Array(runtime.runtime.velocities),
    stepIndex: runtime.runtime.stepIndex,
    lastReceiptSha256: stepped.receipt.receiptSha256,
    simulationConfigSha256,
  };
  return {
    ...ws,
    session,
    bridge,
    activeAssetId: assetId,
    clothStep: ws.clothStep + 1,
    clothRuntimeCache: upsertClothRuntimeCacheEntry(ws.clothRuntimeCache, clothRuntimeCache),
  };
}

export function workspaceCollabJoin(
  ws: StudioHybridDccWorkspace,
  peerId: string,
  displayName: string,
): StudioHybridDccWorkspace {
  let collab = collabJoin(ws.collab, {
    peerId,
    displayName,
    color: "#4f8cff",
    selection: ws.activeAssetId ? [ws.activeAssetId] : [],
  });
  if (ws.activeAssetId) {
    collab = collabAppendOp(collab, {
      kind: "select",
      peerId,
      assetIds: [ws.activeAssetId],
      at: Date.now(),
    });
  }
  return { ...ws, collab };
}

/** BVH/humanoid retarget report (CHR-P2) — pure diagnostics, no bake. */
export function workspaceRetargetFromBvhExtras(
  ws: StudioHybridDccWorkspace,
  sourceBones: readonly string[],
  targetBones: readonly string[] = [
    "hips",
    "spine",
    "chest",
    "neck",
    "head",
    "leftUpperArm",
    "rightUpperArm",
    "leftUpperLeg",
    "rightUpperLeg",
  ],
): StudioHybridDccWorkspace {
  const lastRetarget = retargetStudioMotionReport({
    source: "bvh",
    target: "vrm-humanoid",
    sourceBones,
    targetBones,
    sourceUp: "y",
    targetUp: "y",
    sourceUnit: 1,
    targetUnit: 1,
  });
  return { ...ws, lastRetarget };
}

export function workspaceRebuildBom(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  const parts = Object.entries(ws.session.state.geometry.records).map(([id, rec]) => ({
    id,
    name: id,
    volumeM3: Math.max(0.001, rec.mesh.faces.length * 0.0001),
  }));
  return { ...ws, bom: bomFromAssetParts(ws.session.state.documentId, parts) };
}

export function workspaceExportActiveMesh(
  ws: StudioHybridDccWorkspace,
  format: StudioMeshExportFormat = "obj",
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const record = ws.session.state.geometry.records[assetId];
  if (!record) throw new Error(`missing ${assetId}`);
  if (record.modifierStack.modifiers.length > 0) {
    throw new Error(
      "비파괴 변형이 화면에 적용되어 있어요. 원본 케이지를 조용히 내보내지 않도록 변형 적용 후 다시 내보내 주세요.",
    );
  }
  const lastExport = exportStudioMeshByFormat(record.mesh, format);
  return { ...ws, lastExport };
}

export function workspaceStepSpring(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  const base: StudioSpringBone = ws.lastSpring ?? {
    id: "hair-0",
    head: [0, 1.5, 0],
    tail: [0, 1.2, 0.1],
    stiffness: 0.6,
    drag: 0.2,
    gravity: [0, -9.8, 0],
    velocity: [0, 0, 0],
  };
  return { ...ws, lastSpring: stepStudioSpringBone(base, 1 / 60) };
}

export function workspaceSampleIdleClip(
  ws: StudioHybridDccWorkspace,
  time = 0.25,
): StudioHybridDccWorkspace {
  const clip = createStudioIdleClip();
  void sampleStudioAnimationClip(clip, time);
  return { ...ws, animSampleTime: time };
}
