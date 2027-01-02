/**
 * Hybrid DCC workspace OCCT WASM solid operations and topology receipt validation.
 */

import {
  hybridDccCommitGeometry,
  hybridDccRegisterAsset,
} from "../studio-hybrid-dcc-document";
import type { StudioHybridDccWorkspace } from "../studio-hybrid-dcc-geometry-sync";

/** Industrial OCCT WASM box solid → workspace asset. */
export async function workspaceOcctBox(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-box",
  size: readonly [number, number, number] = [1, 1, 1],
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({ kind: "box", size });
  return commitOcctResult(ws, assetId, "occt-wasm", result);
}

/** Industrial OCCT boolean cut of two boxes. */
export async function workspaceOcctBooleanCut(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-cut",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "cut-boxes",
    a: { dx: 2, dy: 2, dz: 2 },
    b: { dx: 1, dy: 1, dz: 1, ox: 0.4, oy: 0.4, oz: 0.4 },
  });
  return commitOcctResult(ws, assetId, "occt-wasm-boolean", result);
}

async function commitOcctResult(
  ws: StudioHybridDccWorkspace,
  assetId: string,
  source: string,
  result: import("../../scene-3d/occt-wasm-facade").StudioOcctSolidResult,
): Promise<StudioHybridDccWorkspace> {
  const {
    studioOcctTopologyReceiptMatchesMesh,
    validateStudioOcctBodyReceipt,
  } = await import("../../scene-3d/occt-wasm-facade");
  if (!studioOcctTopologyReceiptMatchesMesh(result.mesh, result.topology)) {
    throw new Error(
      `OCCT refused a mesh/receipt topology mismatch: ${result.operation}`,
    );
  }
  const receiptFailure = validateStudioOcctBodyReceipt(
    result.bodyKind,
    result.topology,
    result.massProperties,
    result.operation,
  );
  if (receiptFailure) {
    throw new Error(
      `OCCT refused an invalid ${result.bodyKind} commit: ${receiptFailure.detail}`,
    );
  }
  if (result.bodyKind === "surface" && result.operation !== "BRepAlgoAPI_Section") {
    throw new Error(`OCCT refused an unsupported surface commit: ${result.operation}`);
  }
  let session = ws.session;
  if (!session.state.geometry.records[assetId]) {
    session = hybridDccRegisterAsset(session, assetId, result.mesh, {
      source,
      creator: "studio",
      license: "CC0-1.0",
      useScope: "commercial",
      derivative: "original",
    });
  } else {
    session = hybridDccCommitGeometry(session, assetId, result.mesh);
  }
  return { ...ws, session, activeAssetId: assetId, lastOcct: result };
}

/** Industrial OCCT revolve solid → workspace. */
export async function workspaceOcctRevolve(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-revolve",
  radius = 0.5,
  height = 1,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({ kind: "revolve", radius, height });
  return commitOcctResult(ws, assetId, "occt-wasm-revolve", result);
}

/** Industrial OCCT sphere solid → workspace. */
export async function workspaceOcctSphere(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-sphere",
  radius = 0.75,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({ kind: "sphere", radius });
  return commitOcctResult(ws, assetId, "occt-wasm-sphere", result);
}

/** Industrial OCCT torus solid → workspace. */
export async function workspaceOcctTorus(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-torus",
  majorRadius = 0.8,
  minorRadius = 0.2,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "torus",
    majorRadius,
    minorRadius,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-torus", result);
}

/** Industrial OCCT pipe/sweep solid → workspace. */
export async function workspaceOcctPipe(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-pipe",
  length = 1.5,
  radius = 0.12,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({ kind: "pipe", length, radius });
  return commitOcctResult(ws, assetId, "occt-wasm-pipe", result);
}

/** Industrial OCCT mirrored box assembly → workspace. */
export async function workspaceOcctMirror(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-mirror",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "mirror-box",
    size: [0.8, 0.5, 0.4],
  });
  return commitOcctResult(ws, assetId, "occt-wasm-mirror", result);
}

/** Industrial OCCT thick/shell box → workspace. */
export async function workspaceOcctThickShell(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-thick",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "thick-shell-box",
    size: [1, 1, 0.5],
    thickness: 0.05,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-thick", result);
}

/** Industrial OCCT wedge / draft solid → workspace. */
export async function workspaceOcctWedge(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-wedge",
  size: readonly [number, number, number] = [1, 1, 1],
  ltx = 0.3,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "wedge",
    size,
    ltx,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-wedge", result);
}

/** Industrial OCCT offset shape (box expand) → workspace. */
export async function workspaceOcctOffsetShape(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-offset",
  size: readonly [number, number, number] = [1, 1, 1],
  offset = 0.08,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "offset-shape-box",
    size,
    offset,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-offset", result);
}

/** Industrial OCCT 2D-fillet + extrude solid → workspace. */
export async function workspaceOcctFillet2dExtrude(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-fillet2d",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "fillet2d-extrude",
    width: 1,
    height: 1,
    depth: 0.4,
    filletRadius: 0.12,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-fillet2d", result);
}

/** Industrial OCCT pipe shell solid → workspace. */
export async function workspaceOcctPipeShell(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-pipeshell",
  length = 2,
  radius = 0.15,
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({ kind: "pipe-shell", length, radius });
  return commitOcctResult(ws, assetId, "occt-wasm-pipeshell", result);
}

/** Industrial OCCT planar section face → workspace. */
export async function workspaceOcctSection(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-section",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "section-box",
    size: [1, 1, 1],
  });
  return commitOcctResult(ws, assetId, "occt-wasm-section", result);
}

/** Industrial OCCT draft prism (MakeDPrism) → workspace. */
export async function workspaceOcctDraftPrism(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-dprism",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "draft-prism",
    baseSize: 2,
    profileInset: 0.5,
    height: 1.0,
    angle: 0.1,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-dprism", result);
}

/** Industrial OCCT linear pattern fuse → workspace. */
export async function workspaceOcctLinearPattern(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-pattern",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "linear-pattern-box",
    size: [0.8, 0.5, 0.4],
    offsetX: 1.2,
    count: 2,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-pattern", result);
}

/** Industrial OCCT circular pattern fuse → workspace. */
export async function workspaceOcctCircularPattern(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-circular",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "circular-pattern-box",
    size: [0.4, 0.3, 0.2],
    radius: 1.2,
    count: 4,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-circular", result);
}

/** Industrial STEP write+read round-trip box → workspace. */
export async function workspaceOcctStepRoundTrip(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-step",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "step-roundtrip-box",
    size: [1, 1, 1],
  });
  return commitOcctResult(ws, assetId, "occt-wasm-step", result);
}

/** Industrial OCCT fillet box → workspace. */
export async function workspaceOcctFillet(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-fillet",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "fillet-box",
    size: [1, 1, 1],
    radius: 0.08,
  });
  return commitOcctResult(ws, assetId, "occt-wasm-fillet", result);
}

/** Industrial OCCT ThruSections loft → workspace. */
export async function workspaceOcctLoft(
  ws: StudioHybridDccWorkspace,
  assetId = "occt-loft",
): Promise<StudioHybridDccWorkspace> {
  const { runStudioOcctOperation } = await import("../../workspace/occt-worker-client");
  const result = await runStudioOcctOperation({
    kind: "loft",
    levels: [
      { dx: 2, dy: 2, z: 0 },
      { dx: 1.4, dy: 1.4, z: 1 },
      { dx: 0.8, dy: 0.8, z: 2 },
    ],
  });
  return commitOcctResult(ws, assetId, "occt-wasm-loft", result);
}
