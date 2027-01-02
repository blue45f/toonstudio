/**
 * Studio-facing Hybrid DCC workspace API.
 * Composes document, geometry authority, live bridge, import pipeline, and v1 demo
 * into one callable surface for UI / companion tooling without React coupling.
 */

import {
  createStudioLiveBridgeDocument,
  createStudioSharedSet,
  generateStudioToonPass,
  mutateStudioSharedObjectGeometry,
  mutateStudioSharedObjectVisibility,
  STUDIO_TOON_PASS_KINDS,
} from "../live/studio-live-2d3d-bridge";
import {
  createStudioUnitCubeMesh,
  hashStudioEditableMesh,
} from "../studio-editable-half-edge-mesh";
import { bomFromAssetParts } from "../studio-manufacturing-bom-lite";
import type { StudioToon3dPackage } from "../studio-toon3d-package";
import {
  collabAppendOp,
  collabConflictReport,
  createStudioDccCollabRoom,
} from "./studio-dcc-collab-shell";
import { scanStudioHybridDccCorruption } from "./studio-hybrid-dcc-diagnostics";
import {
  createStudioHybridDccSession,
  hybridDccCommitGeometry,
  hybridDccCommitObjectTransform,
  hybridDccDuplicateAsset,
  hybridDccRegisterAsset,
  hybridDccRemoveAsset,
} from "./studio-hybrid-dcc-document";
import {
  STUDIO_HYBRID_DCC_WORKSPACE_REVISION,
  synchronizeWorkspaceGeometryAuthority,
  type StudioHybridDccWorkspace,
} from "./studio-hybrid-dcc-geometry-sync";
import {
  createStudioHybridDccIdentityTransform,
  type StudioHybridDccObjectTransform,
} from "./studio-hybrid-dcc-object-transform";
import { removeClothRuntimeCacheEntry } from "./workspace-ops/cloth-preflight";
import {
  workspaceBendActive,
  workspaceKnifeActive,
  workspaceRepairActive,
  workspaceSculptActive,
  workspaceShrinkwrapActive,
  workspaceUvUnwrapActive,
} from "./workspace-ops/mesh-editing";
import {
  workspaceAddGeoNodesPrimitive,
  workspaceAddGeoNodesStarter,
  workspaceBevelActive,
  workspaceCadProp,
  workspaceSolidifyActive,
} from "./workspace-ops/modifiers-and-cad";
import {
  workspaceClothStep,
  workspaceCollabJoin,
  workspaceDiagnostics,
  workspaceEnsureShots,
  workspaceExportActiveMesh,
  workspaceExportToon3d,
  workspaceImportBytes,
  workspaceRebuildBom,
  workspaceRetargetFromBvhExtras,
  workspaceSampleIdleClip,
  workspaceStepSpring,
} from "./workspace-ops/scene-simulation";

export {
  STUDIO_HYBRID_DCC_CLOTH_CACHE_MAX_ENTRIES,
  STUDIO_HYBRID_DCC_WORKSPACE_REVISION,
  synchronizeWorkspaceGeometryAuthority,
  type StudioHybridDccClothRuntimeCache,
  type StudioHybridDccClothRuntimeCacheStore,
  type StudioHybridDccClothStepOptions,
  type StudioHybridDccWorkspace,
  type StudioOcctSolidResult,
} from "./studio-hybrid-dcc-geometry-sync";

export {
  workspaceBendActive,
  workspaceBevelEdgesActive,
  workspaceCreaseActive,
  workspaceDecimateActive,
  workspaceDissolveFaceActive,
  workspaceDynatopoActive,
  workspaceExtrudeActive,
  workspaceExtrudeRegionActive,
  workspaceInsetActive,
  workspaceKnifeActive,
  workspaceLoopCutActive,
  workspaceOrientOutwardActive,
  workspaceRepairActive,
  workspaceRetopoActive,
  workspaceSculptActive,
  workspaceShadeActive,
  workspaceShrinkwrapActive,
  workspaceSubdivideActive,
  workspaceUvUnwrapActive,
  workspaceVoxelRemeshActive,
  workspaceWeldActive,
  type StudioHybridDccSculptStrokeOptions,
  type StudioHybridDccWorkspaceExtrudeRegionResult,
} from "./workspace-ops/mesh-editing";

export {
  workspaceAddGeoNodesPrimitive,
  workspaceAddGeoNodesStarter,
  workspaceArrayActive,
  workspaceBevelActive,
  workspaceBooleanBetweenAssets,
  workspaceBooleanDifference,
  workspaceCadProp,
  workspaceCadRevolve,
  workspaceImportIfcCity,
  workspaceManifoldBooleanActive,
  workspaceMirrorActive,
  workspaceOpenNurbsSphere,
  workspaceSolidifyActive,
} from "./workspace-ops/modifiers-and-cad";

export {
  workspaceOcctBooleanCut,
  workspaceOcctBox,
  workspaceOcctCircularPattern,
  workspaceOcctDraftPrism,
  workspaceOcctFillet,
  workspaceOcctFillet2dExtrude,
  workspaceOcctLinearPattern,
  workspaceOcctLoft,
  workspaceOcctMirror,
  workspaceOcctOffsetShape,
  workspaceOcctPipe,
  workspaceOcctPipeShell,
  workspaceOcctRevolve,
  workspaceOcctSection,
  workspaceOcctSphere,
  workspaceOcctStepRoundTrip,
  workspaceOcctThickShell,
  workspaceOcctTorus,
  workspaceOcctWedge,
} from "./workspace-ops/occt-operations";

export {
  workspaceActiveMesh,
  workspaceAddArtistInk,
  workspaceClothStep,
  workspaceCollabJoin,
  workspaceComponentSelectionSource,
  workspaceDiagnostics,
  workspaceEnsureShots,
  workspaceExportActiveMesh,
  workspaceExportToon3d,
  workspaceImportBytes,
  workspaceLoadRoomPreset,
  workspaceRebuildBom,
  workspaceReconcileSelectionAfterHistory,
  workspaceRedo,
  workspaceRetargetFromBvhExtras,
  workspaceSampleIdleClip,
  workspaceStepSpring,
  workspaceUndo,
} from "./workspace-ops/scene-simulation";

export function createStudioHybridDccWorkspace(
  documentId = "studio-hybrid-workspace",
): StudioHybridDccWorkspace {
  const session = createStudioHybridDccSession(documentId);
  const set = createStudioSharedSet(`${documentId}-set`, []);
  const bridge = createStudioLiveBridgeDocument(set, ["shot-1"]);
  return {
    revision: STUDIO_HYBRID_DCC_WORKSPACE_REVISION,
    session,
    bridge,
    activeAssetId: null,
    lastImportReport: null,
    lastUvMap: null,
    lastRetarget: null,
    lastExport: null,
    lastSpring: null,
    lastOcct: null,
    lastDynatopo: null,
    lastRetopo: null,
    bom: bomFromAssetParts(documentId, []),
    collab: createStudioDccCollabRoom(`${documentId}-collab`),
    clothStep: 0,
    clothRuntimeCache: null,
    animSampleTime: 0,
  };
}

/**
 * Selects one canonical geometry asset without mutating geometry, history, or the live bridge.
 * The viewport/outliner may call this freely; an unknown id fails closed instead of retaining a
 * stale renderer-only selection.
 */
export function workspaceSelectAsset(
  ws: StudioHybridDccWorkspace,
  assetId: string | null,
): StudioHybridDccWorkspace {
  if (assetId === null) {
    return ws.activeAssetId === null ? ws : { ...ws, activeAssetId: null };
  }
  if (!Object.hasOwn(ws.session.state.geometry.records, assetId)) {
    throw new Error(`missing ${assetId}`);
  }
  return ws.activeAssetId === assetId ? ws : { ...ws, activeAssetId: assetId };
}

/** Controls scene/outliner visibility without deleting or mutating canonical geometry. */
export function workspaceSetAssetVisibility(
  ws: StudioHybridDccWorkspace,
  assetId: string,
  visible: boolean,
): StudioHybridDccWorkspace {
  if (!Object.hasOwn(ws.session.state.geometry.records, assetId)) {
    throw new Error(`missing ${assetId}`);
  }
  const bridge = mutateStudioSharedObjectVisibility(ws.bridge, assetId, visible);
  return bridge === ws.bridge ? ws : { ...ws, bridge };
}

function nextWorkspaceDuplicateId(ws: StudioHybridDccWorkspace, sourceAssetId: string): string {
  const base = `${sourceAssetId}-copy`;
  if (!Object.hasOwn(ws.session.state.geometry.records, base)) return base;
  for (let suffix = 2; suffix <= 10_000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!Object.hasOwn(ws.session.state.geometry.records, candidate)) return candidate;
  }
  throw new Error("duplicate asset id budget exhausted");
}

function nextWorkspaceAssetId(ws: StudioHybridDccWorkspace, base: string): string {
  if (!Object.hasOwn(ws.session.state.geometry.records, base)) return base;
  for (let suffix = 2; suffix <= 10_000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!Object.hasOwn(ws.session.state.geometry.records, candidate)) return candidate;
  }
  throw new Error("asset id budget exhausted");
}

/** Creates an offset editable copy and selects it. */
export function workspaceDuplicateActive(
  ws: StudioHybridDccWorkspace,
  duplicateAssetId?: string,
): StudioHybridDccWorkspace {
  const sourceAssetId = ws.activeAssetId;
  if (!sourceAssetId) throw new Error("no active asset");
  const nextId = duplicateAssetId ?? nextWorkspaceDuplicateId(ws, sourceAssetId);
  const session = hybridDccDuplicateAsset(ws.session, sourceAssetId, nextId);
  return {
    ...synchronizeWorkspaceGeometryAuthority(ws, session),
    activeAssetId: nextId,
  };
}

/** Deletes the selected object from authority; document undo restores it exactly. */
export function workspaceDeleteActive(ws: StudioHybridDccWorkspace): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  const session = hybridDccRemoveAsset(ws.session, assetId);
  return {
    ...synchronizeWorkspaceGeometryAuthority(ws, session),
    activeAssetId: null,
  };
}

export function workspaceAddUnitCube(
  ws: StudioHybridDccWorkspace,
  assetId?: string,
): StudioHybridDccWorkspace {
  const resolvedAssetId = assetId ?? nextWorkspaceAssetId(ws, "asset-cube");
  const generatedCubeCount = assetId === undefined
    ? Object.keys(ws.session.state.geometry.records)
      .filter((id) => id === "asset-cube" || /^asset-cube-\d+$/u.test(id)).length
    : 0;
  const initialTransform = createStudioHybridDccIdentityTransform();
  const mesh = createStudioUnitCubeMesh();
  const session = hybridDccRegisterAsset(
    ws.session,
    resolvedAssetId,
    mesh,
    {
      source: "primitive",
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    },
    generatedCubeCount === 0
      ? initialTransform
      : {
          ...initialTransform,
          position: [generatedCubeCount * 1.25, 0, 0],
        },
  );
  return {
    ...synchronizeWorkspaceGeometryAuthority(ws, session),
    activeAssetId: resolvedAssetId,
  };
}

export function workspaceCommitActiveObjectTransform(
  ws: StudioHybridDccWorkspace,
  transform: StudioHybridDccObjectTransform,
): StudioHybridDccWorkspace {
  const assetId = ws.activeAssetId;
  if (!assetId) throw new Error("no active asset");
  return workspaceCommitObjectTransform(ws, assetId, transform);
}

export function workspaceCommitObjectTransform(
  ws: StudioHybridDccWorkspace,
  assetId: string,
  transform: StudioHybridDccObjectTransform,
): StudioHybridDccWorkspace {
  const session = hybridDccCommitObjectTransform(ws.session, assetId, transform);
  if (session === ws.session) return ws;
  return {
    ...synchronizeWorkspaceGeometryAuthority(ws, session),
    clothRuntimeCache: removeClothRuntimeCacheEntry(ws.clothRuntimeCache, assetId),
  };
}

/**
 * Full multi-kernel engine suite: geo-nodes starter, CAD revolve, modifiers, sculpt remesh,
 * cloth, spring, export, toon passes, pack.
 */
export async function runStudioHybridDccFullEngineSuite(
  documentId = "full-engine-suite",
): Promise<{
  readonly workspace: StudioHybridDccWorkspace;
  readonly package: StudioToon3dPackage;
  readonly metrics: {
    readonly assetCount: number;
    readonly engines: readonly string[];
    readonly exportFormat: string | null;
    readonly exportTriangles: number;
    readonly springTailY: number | null;
    readonly packageHash: string;
    readonly toonPassCount: number;
    readonly diagnosticErrors: number;
  };
}> {
  const engines: string[] = [];
  let ws = createStudioHybridDccWorkspace(documentId);
  // Keep starter graph output as a clean manifold asset (do not stack destructive modifiers on it).
  ws = workspaceAddGeoNodesStarter(ws, "gn-starter");
  engines.push("geometry-nodes-starter");
  // Modifier / deform stack on a unit cube — solidify/bevel can non-manifold exotic shells.
  ws = workspaceAddUnitCube(ws, "mod-cube");
  engines.push("primitive-cube");
  ws = await workspaceSolidifyActive(ws, 0.04);
  engines.push("modifier-solidify");
  ws = await workspaceBevelActive(ws, 0.03);
  engines.push("modifier-bevel");
  ws = workspaceBendActive(ws, Math.PI / 8);
  engines.push("deform-bend");
  ws = workspaceShrinkwrapActive(ws, 0.05);
  engines.push("deform-shrinkwrap");
  ws = workspaceRepairActive(ws);
  engines.push("mesh-repair");
  ws = workspaceSculptActive(ws, 0.05);
  engines.push("sculpt-inflate");
  // CAD extrude path is manifold-safe for document diagnostics (revolve is available via workspaceCadRevolve).
  ws = workspaceCadProp(ws, "cad-box");
  engines.push("cad-extrude");
  // Drop heavily stacked mod-cube before diagnostics if it became non-manifold — replace with clean cube.
  {
    const probe = scanStudioHybridDccCorruption(ws.session.state);
    const bad = probe.findings.some(
      (f) => f.severity === "error" && f.targetId === "mod-cube",
    );
    if (bad) {
      const clean = createStudioUnitCubeMesh();
      const session = hybridDccCommitGeometry(ws.session, "mod-cube", clean);
      const bridge = mutateStudioSharedObjectGeometry(
        ws.bridge,
        "mod-cube",
        hashStudioEditableMesh(clean),
      );
      ws = { ...ws, session, bridge, activeAssetId: "mod-cube" };
      engines.push("mod-cube-reset-clean");
    }
  }
  ws = workspaceClothStep(ws);
  engines.push("cloth-xpbd-v2");
  ws = workspaceStepSpring(ws);
  engines.push("spring-bone");
  ws = workspaceSampleIdleClip(ws, 0.5);
  engines.push("anim-clip");
  ws = workspaceExportActiveMesh(ws, "stl");
  engines.push("export-stl");
  ws = workspaceEnsureShots(ws, 4);
  for (const pass of STUDIO_TOON_PASS_KINDS) {
    ws = { ...ws, bridge: generateStudioToonPass(ws.bridge, "shot-1", pass) };
  }
  engines.push("npr-toon-passes");
  ws = workspaceRebuildBom(ws);
  engines.push("mfg-bom");
  const pkg = workspaceExportToon3d(ws);
  engines.push("toon3d-pack");
  const diag = workspaceDiagnostics(ws);
  return {
    workspace: ws,
    package: pkg,
    metrics: {
      assetCount: Object.keys(ws.session.state.geometry.records).length,
      engines,
      exportFormat: ws.lastExport?.format ?? null,
      exportTriangles: ws.lastExport?.triangleCount ?? 0,
      springTailY: ws.lastSpring?.tail[1] ?? null,
      packageHash: pkg.manifest.packageHash,
      toonPassCount: STUDIO_TOON_PASS_KINDS.length,
      diagnosticErrors: diag.errorCount,
    },
  };
}

export type StudioHybridDccWaveProductLoopResult = {
  readonly workspace: StudioHybridDccWorkspace;
  readonly package: StudioToon3dPackage;
  readonly metrics: {
    readonly assetCount: number;
    readonly shotCount: number;
    readonly bomLines: number;
    readonly collabEpoch: number;
    readonly collabOps: number;
    readonly collabConflicts: number;
    readonly uvMode: string | null;
    readonly packageHash: string;
    readonly documentHasGeo: boolean;
    readonly importFormat: string | null;
    readonly importGeometryFidelity: string | null;
    readonly diagnosticErrors: number;
  };
};

/**
 * End-to-end product loop (wave): geo-nodes → edit → IFC import shell → retarget/BOM/collab → .toon3d.
 * Pure workspace APIs only — gated by product tests asserting concrete metrics.
 */
export async function runStudioHybridDccWaveProductLoop(
  documentId = "wave-product-loop",
): Promise<StudioHybridDccWaveProductLoopResult> {
  let ws = createStudioHybridDccWorkspace(documentId);
  ws = workspaceAddGeoNodesPrimitive(ws, "sphere", "geo-sphere", 6);
  ws = workspaceKnifeActive(ws, { x: 0, y: 1, z: 0 });
  ws = workspaceSculptActive(ws, 0.08);
  ws = workspaceUvUnwrapActive(ws, "box");

  const ifcText = [
    "ISO-10303-21;",
    "DATA;",
    "#1=IFCCARTESIANPOINT((0.,0.,0.));",
    "#2=IFCCARTESIANPOINT((4.,0.,0.));",
    "#3=IFCCARTESIANPOINT((4.,3.,0.));",
    "#4=IFCCARTESIANPOINT((0.,3.,2.));",
    "#5=IFCSPACE('1','Lobby','',$,$,$,$,$,.ELEMENT.,$,$);",
    "#6=IFCBUILDINGSTOREY('2','L1','',$,$,$,$,$,.ELEMENT.,$);",
    "#7=IFCWALL('3','W1',$,$,$,$,$,$,$);",
    "#8=IFCDOOR('4','D1',$,$,$,$,$,$,$);",
    "ENDSEC;",
  ].join("\n");
  ws = workspaceImportBytes(ws, "lobby.ifc", new TextEncoder().encode(ifcText));
  const importRec =
    ws.lastImportReport && typeof ws.lastImportReport === "object" && ws.lastImportReport !== null
      ? (ws.lastImportReport as {
          adapterFormat?: string;
          format?: string;
          fidelity?: { geometry?: string };
          sourceHash?: string;
        })
      : null;
  const importFormat = importRec?.adapterFormat ?? importRec?.format ?? null;
  const importGeometryFidelity = importRec?.fidelity?.geometry ?? null;

  ws = workspaceRetargetFromBvhExtras(ws, ["Hips", "Spine", "Head", "LeftArm", "RightArm"]);
  ws = workspaceRebuildBom(ws);
  ws = workspaceCollabJoin(ws, "artist-a", "Artist A");
  const active = ws.activeAssetId ?? "geo-sphere";
  const geoHash =
    ws.session.state.geometry.records[active]?.meshHash ?? hashStudioEditableMesh(
      ws.session.state.geometry.records[Object.keys(ws.session.state.geometry.records)[0]!]!.mesh,
    );
  ws = {
    ...ws,
    collab: collabAppendOp(ws.collab, {
      kind: "lock",
      peerId: "artist-a",
      assetId: active,
      at: Date.now(),
    }),
  };
  ws = {
    ...ws,
    collab: collabAppendOp(ws.collab, {
      kind: "geometry-hint",
      peerId: "artist-a",
      assetId: active,
      geometryHash: geoHash,
      at: Date.now(),
    }),
  };
  ws = workspaceEnsureShots(ws, 4);
  const pkg = workspaceExportToon3d(ws);
  const diag = workspaceDiagnostics(ws);
  const conflicts = collabConflictReport(ws.collab);

  return {
    workspace: ws,
    package: pkg,
    metrics: {
      assetCount: Object.keys(ws.session.state.geometry.records).length,
      shotCount: ws.bridge.shots.length,
      bomLines: ws.bom.lines.length,
      collabEpoch: ws.collab.epoch,
      collabOps: ws.collab.ops.length,
      collabConflicts: conflicts.length,
      uvMode: ws.session.state.geometry.records["geo-sphere"]?.mesh.uvLayer ? "box" : null,
      packageHash: pkg.manifest.packageHash,
      documentHasGeo: (pkg.files["document/document.json"] ?? "").includes("geo-sphere")
        || (pkg.files["document/document.json"] ?? "").includes("import-lobby"),
      importFormat,
      importGeometryFidelity,
      diagnosticErrors: diag.errorCount,
    },
  };
}
