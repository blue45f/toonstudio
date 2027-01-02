/**
 * Industrial CAD path: real OpenCascade Technology via WASM (opencascade.js).
 * Lazy-loaded; never eagerly pulled into the Studio shell bundle.
 *
 * Browser: fetch/locateFile + Embind factory (no node:* builtins).
 * Node/Vitest: dynamic node:fs + vm sandbox (same real WASM binary).
 *
 * License: opencascade.js redistributes OCCT under LGPL-2.1 — loaded dynamically
 * as a separate WASM module (not statically linked into the main app chunk).
 */

import {
  disposeOcctObjects,
  isCallable,
  STUDIO_OCCT_WASM_FACADE_REVISION,
  validateStudioOcctBodyReceipt,
  type OcctFactory,
  type StudioOcctBodyKind,
  type StudioOcctBoxSpec,
  type StudioOcctEmbindHandle,
  type StudioOcctFail,
  type StudioOcctInertiaTensor,
  type StudioOcctMassProperties,
  type StudioOcctModule,
  type StudioOcctOwner,
  type StudioOcctPositionedBoxSpec,
  type StudioOcctRuntime,
  type StudioOcctShapeHelpers,
  type StudioOcctSolidResult,
  type StudioOcctSolidWorksSuiteResult,
  type StudioOcctStepIoResult,
  type StudioOcctTopologyReceipt,
} from "./occt-facade/occt-contracts";
import { runOcctSolidWorksGradeSuite } from "./occt-facade/occt-feature-suite";
import {
  occtChamferBoxOp,
  occtCircularPatternBoxOp,
  occtDraftPrismOnBoxOp,
  occtFilletBoxOp,
  occtLinearPatternBoxOp,
  occtLoftedTowerOp,
  occtMakePipeShellSolidOp,
  occtMakePipeSolidOp,
} from "./occt-facade/occt-pattern-and-feature-ops";
import {
  occtBooleanCommonBoxesOp,
  occtBooleanCutBoxesOp,
  occtBooleanFuseBoxesOp,
  occtExtrudeRectangleOp,
  occtMakeConeSolidOp,
  occtMakeCylinderSolidOp,
  occtMakeSphereSolidOp,
  occtMakeTorusSolidOp,
  occtMakeWedgeSolidOp,
  occtMirrorBoxOp,
  occtRevolveCylinderLikeOp,
} from "./occt-facade/occt-primitives-and-booleans";
import {
  occtFillet2dExtrudeSolidOp,
  occtMakeThickShellBoxOp,
  occtOffsetShapeBoxOp,
  occtSectionBoxByPlaneOp,
  occtStepRoundTripBoxOp,
} from "./occt-facade/occt-shell-and-step-ops";
import {
  approxVolumeBox,
  inspectStudioOcctMeshTopology,
  packResult,
  soupToMesh,
  studioOcctTopologyReceiptMatchesMesh,
  tessellateStudioOcctShape,
} from "./occt-facade/occt-tessellation-and-mass";
import { instantiateStudioOcctFactory } from "./occt-wasm-streaming";

export {
  inspectStudioOcctMeshTopology,
  STUDIO_OCCT_WASM_FACADE_REVISION,
  studioOcctTopologyReceiptMatchesMesh,
  tessellateStudioOcctShape,
  validateStudioOcctBodyReceipt,
};

export type {
  StudioOcctBodyKind,
  StudioOcctEmbindHandle,
  StudioOcctFail,
  StudioOcctInertiaTensor,
  StudioOcctMassProperties,
  StudioOcctModule,
  StudioOcctRuntime,
  StudioOcctSolidResult,
  StudioOcctStepIoResult,
  StudioOcctTopologyReceipt,
};

let cachedRuntime: StudioOcctRuntime | null = null;
let cachedPromise: Promise<StudioOcctRuntime> | null = null;

function createStudioOcctOwner(): StudioOcctOwner {
  const objects: unknown[] = [];
  return {
    own<T>(value: T): T {
      if (value) objects.push(value);
      return value;
    },
    dispose(): void {
      disposeOcctObjects(...objects.reverse());
      objects.length = 0;
    },
  };
}

async function runStudioOcctOwnedOperation(
  operation: (
    runtime: StudioOcctRuntime,
    owner: StudioOcctOwner,
  ) => Promise<StudioOcctSolidResult | StudioOcctFail> | StudioOcctSolidResult | StudioOcctFail,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  try {
    const runtime = await loadStudioOcctRuntime();
    const owner = createStudioOcctOwner();
    try {
      return await operation(runtime, owner);
    } finally {
      owner.dispose();
    }
  } catch (error) {
    return {
      ok: false,
      code: "occt-unavailable",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

type GlobalWithNodeProcess = { readonly process?: { readonly versions?: { readonly node?: string } } };
function isBrowserEnvironment(): boolean {
  // Product path includes both Window and DedicatedWorker globals. Node 18+
  // also exposes fetch, so explicitly exclude a Node host before accepting it.
  if (!isCallable(globalThis.fetch)) return false;
  try {
    const nodeVersion = (globalThis as unknown as GlobalWithNodeProcess).process?.versions?.node;
    if (typeof nodeVersion === "string" && nodeVersion.length > 0) {
      // Running under Node (Vitest/jsdom/CI). Use node-loader for the same real WASM binary.
      return false;
    }
  } catch {
    // ignore
  }
  return true;
}

async function resolveBrowserWasmUrl(): Promise<string> {
  // Vite asset URL (preferred in browser harness / app)
  try {
    const mod = await import("opencascade.js/dist/opencascade.wasm.wasm?url");
    const url = (mod as { default?: string }).default;
    if (url && Object.prototype.toString.call(url) === "[object String]") return url;
  } catch {
    // fall through
  }
  // Dev server / absolute package path
  return "/node_modules/opencascade.js/dist/opencascade.wasm.wasm";
}

async function loadBrowserOcctFactory(): Promise<{
  factory: OcctFactory;
  wasmUrl: string;
  wasmResponse: Response;
}> {
  const wasmUrl = await resolveBrowserWasmUrl();
  const wasmResponse = await fetch(wasmUrl);
  if (!wasmResponse.ok) {
    throw new Error(`OCCT wasm fetch failed: ${wasmResponse.status} ${wasmUrl}`);
  }
  const factoryMod = await import("opencascade.js/dist/opencascade.wasm.js");
  const factory = ((factoryMod as { default?: OcctFactory }).default
    ?? factoryMod) as OcctFactory;
  if (!isCallable(factory)) {
    throw new Error("opencascade browser factory missing");
  }
  return { factory, wasmUrl, wasmResponse };
}

export async function loadStudioOcctRuntime(): Promise<StudioOcctRuntime> {
  if (cachedRuntime) return cachedRuntime;
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    try {
      if (isBrowserEnvironment()) {
        const { factory, wasmUrl, wasmResponse } = await loadBrowserOcctFactory();
        const oc = await instantiateStudioOcctFactory(factory, wasmResponse, wasmUrl);
        if (!oc?.BRepPrimAPI_MakeBox_1) {
          throw new Error("opencascade module missing BRepPrimAPI_MakeBox_1");
        }
        const runtime: StudioOcctRuntime = {
          backend: "opencascade-wasm",
          occtVersionHint: "OCCT-7.4 via opencascade.js@1.1.1",
          module: oc,
          loadPath: "browser",
        };
        cachedRuntime = runtime;
        return runtime;
      }

      // Node/Vitest only — dynamic import keeps node:* out of the browser graph.
      const nodeLoaderModuleId = "./occt-wasm-node-loader";
      const { loadStudioOcctModuleFromNode } = await import(
        /* @vite-ignore */ nodeLoaderModuleId
      ) as typeof import("./occt-wasm-node-loader");
      const loaded = await loadStudioOcctModuleFromNode();
      const runtime: StudioOcctRuntime = {
        backend: "opencascade-wasm",
        occtVersionHint: "OCCT-7.4 via opencascade.js@1.1.1",
        module: loaded.module,
        loadPath: "node",
      };
      cachedRuntime = runtime;
      return runtime;
    } catch (error) {
      cachedPromise = null;
      throw error instanceof Error ? error : new Error(String(error));
    }
  })();
  return cachedPromise;
}

export function resetStudioOcctRuntimeForTests(): void {
  cachedRuntime = null;
  cachedPromise = null;
}

function makeOcctBoxShape(
  oc: StudioOcctModule,
  owner: StudioOcctOwner,
  dx: number,
  dy: number,
  dz: number,
): unknown {
  const builder = owner.own(new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz));
  return owner.own(builder.Shape());
}

function makePositionedOcctBoxShape(
  oc: StudioOcctModule,
  owner: StudioOcctOwner,
  box: {
    readonly dx: number;
    readonly dy: number;
    readonly dz: number;
    readonly ox?: number;
    readonly oy?: number;
    readonly oz?: number;
  },
): unknown {
  if (!(box.ox || box.oy || box.oz)) {
    return makeOcctBoxShape(oc, owner, box.dx, box.dy, box.dz);
  }
  const p1 = owner.own(new oc.gp_Pnt_3(box.ox ?? 0, box.oy ?? 0, box.oz ?? 0));
  const p2 = owner.own(new oc.gp_Pnt_3(
    (box.ox ?? 0) + box.dx,
    (box.oy ?? 0) + box.dy,
    (box.oz ?? 0) + box.dz,
  ));
  for (const key of [
    "BRepPrimAPI_MakeBox_3",
    "BRepPrimAPI_MakeBox_2",
    "BRepPrimAPI_MakeBox_4",
  ]) {
    if (!isCallable(oc[key])) continue;
    try {
      const builder = owner.own(new oc[key](p1, p2));
      return owner.own(builder.Shape());
    } catch {
      // Try the next generated overload.
    }
  }
  return makeOcctBoxShape(oc, owner, box.dx, box.dy, box.dz);
}

function runOcctBinaryShapeOperation(
  oc: StudioOcctModule,
  owner: StudioOcctOwner,
  constructorNames: readonly string[],
  shapeA: unknown,
  shapeB: unknown,
): unknown | null {
  for (const key of constructorNames) {
    if (!isCallable(oc[key])) continue;
    try {
      const operation = owner.own(new oc[key](shapeA, shapeB));
      if (isCallable(operation.Build)) operation.Build();
      return owner.own(isCallable(operation.Shape) ? operation.Shape() : operation);
    } catch {
      // Try the next generated overload.
    }
  }
  return null;
}

/** Helper: planar rectangular face on XY (or XZ for revolve profiles). */
function makeRectFace(
  oc: StudioOcctModule,
  owner: StudioOcctOwner,
  corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ],
): unknown | null {
  try {
    const p1 = owner.own(new oc.gp_Pnt_3(corners[0][0], corners[0][1], corners[0][2]));
    const p2 = owner.own(new oc.gp_Pnt_3(corners[1][0], corners[1][1], corners[1][2]));
    const p3 = owner.own(new oc.gp_Pnt_3(corners[2][0], corners[2][1], corners[2][2]));
    const p4 = owner.own(new oc.gp_Pnt_3(corners[3][0], corners[3][1], corners[3][2]));
    const poly = owner.own(new oc.BRepBuilderAPI_MakePolygon_4(p1, p2, p3, p4, true));
    const wire = owner.own(poly.Wire());
    const faceMaker = owner.own(new oc.BRepBuilderAPI_MakeFace_15(wire, true));
    return owner.own(isCallable(faceMaker.Face) ? faceMaker.Face() : faceMaker.Shape());
  } catch {
    return null;
  }
}

/** Core solid: axis-aligned box via BRepPrimAPI_MakeBox. */
export async function occtMakeBoxSolid(
  dx: number,
  dy: number,
  dz: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runStudioOcctOwnedOperation((runtime, owner) => {
    const oc = runtime.module;
    const shape = makeOcctBoxShape(oc, owner, dx, dy, dz);
    const tess = tessellateStudioOcctShape(oc, shape);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "box produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeBox",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

const shapeHelpers: StudioOcctShapeHelpers = {
  makeBoxShape: makeOcctBoxShape,
  makePositionedBoxShape: makePositionedOcctBoxShape,
  runBinaryShapeOperation: runOcctBinaryShapeOperation,
  makeRectFace,
  makeBoxSolid: occtMakeBoxSolid,
};

export function occtMakeCylinderSolid(radius: number, height: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeCylinderSolidOp(runStudioOcctOwnedOperation, radius, height);
}

export function occtBooleanCutBoxes(a: StudioOcctBoxSpec, b: StudioOcctPositionedBoxSpec): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtBooleanCutBoxesOp(runStudioOcctOwnedOperation, shapeHelpers, a, b);
}

export function occtExtrudeRectangle(width: number, depth: number, height: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtExtrudeRectangleOp(runStudioOcctOwnedOperation, shapeHelpers, width, depth, height);
}

export function occtMakeSphereSolid(radius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeSphereSolidOp(runStudioOcctOwnedOperation, radius);
}

export function occtMakeThickShellBox(dx: number, dy: number, dz: number, thickness: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeThickShellBoxOp(loadStudioOcctRuntime, dx, dy, dz, thickness);
}

export function occtStepRoundTripBox(dx: number, dy: number, dz: number): Promise<StudioOcctStepIoResult | StudioOcctFail> {
  return occtStepRoundTripBoxOp(loadStudioOcctRuntime, dx, dy, dz);
}

export function occtMakeTorusSolid(majorRadius: number, minorRadius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeTorusSolidOp(runStudioOcctOwnedOperation, majorRadius, minorRadius);
}

export function occtMakeWedgeSolid(dx: number, dy: number, dz: number, ltx: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeWedgeSolidOp(runStudioOcctOwnedOperation, dx, dy, dz, ltx);
}

export function occtOffsetShapeBox(dx: number, dy: number, dz: number, offset: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtOffsetShapeBoxOp(runStudioOcctOwnedOperation, dx, dy, dz, offset);
}

export function occtFillet2dExtrudeSolid(width: number, height: number, depth: number, filletRadius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtFillet2dExtrudeSolidOp(loadStudioOcctRuntime, width, height, depth, filletRadius);
}

export function occtMakePipeShellSolid(length: number, radius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakePipeShellSolidOp(runStudioOcctOwnedOperation, length, radius);
}

export function occtSectionBoxByPlane(dx: number, dy: number, dz: number, planeZ?: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtSectionBoxByPlaneOp(runStudioOcctOwnedOperation, dx, dy, dz, planeZ);
}

export function occtDraftPrismOnBox(baseSize: number, profileInset: number, height: number, angle: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtDraftPrismOnBoxOp(runStudioOcctOwnedOperation, baseSize, profileInset, height, angle);
}

export function occtLinearPatternBox(dx: number, dy: number, dz: number, offsetX: number, count = 2): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtLinearPatternBoxOp(runStudioOcctOwnedOperation, shapeHelpers, dx, dy, dz, offsetX, count);
}

export function occtCircularPatternBox(dx: number, dy: number, dz: number, radius: number, count = 4): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtCircularPatternBoxOp(runStudioOcctOwnedOperation, shapeHelpers, dx, dy, dz, radius, count);
}

export function occtMakePipeSolid(length: number, radius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakePipeSolidOp(runStudioOcctOwnedOperation, length, radius);
}

export function occtMirrorBox(dx: number, dy: number, dz: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMirrorBoxOp(runStudioOcctOwnedOperation, dx, dy, dz);
}

export function occtMakeConeSolid(radius1: number, radius2: number, height: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtMakeConeSolidOp(runStudioOcctOwnedOperation, radius1, radius2, height);
}

export function occtRevolveCylinderLike(radius: number, height: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtRevolveCylinderLikeOp(runStudioOcctOwnedOperation, shapeHelpers, radius, height);
}

export function occtBooleanCommonBoxes(a: StudioOcctBoxSpec, b: StudioOcctPositionedBoxSpec): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtBooleanCommonBoxesOp(runStudioOcctOwnedOperation, shapeHelpers, a, b);
}

export function occtChamferBox(dx: number, dy: number, dz: number, dist: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtChamferBoxOp(runStudioOcctOwnedOperation, shapeHelpers, dx, dy, dz, dist);
}

export function occtBooleanFuseBoxes(a: StudioOcctBoxSpec, b: StudioOcctPositionedBoxSpec): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtBooleanFuseBoxesOp(runStudioOcctOwnedOperation, shapeHelpers, a, b);
}

export function occtFilletBox(dx: number, dy: number, dz: number, radius: number): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtFilletBoxOp(runStudioOcctOwnedOperation, shapeHelpers, dx, dy, dz, radius);
}

export function occtLoftedTower(levels: readonly { readonly dx: number; readonly dy: number; readonly z: number }[]): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return occtLoftedTowerOp(runStudioOcctOwnedOperation, shapeHelpers, levels);
}

export function occtSolidWorksGradeSuite(): Promise<StudioOcctSolidWorksSuiteResult> {
  return runOcctSolidWorksGradeSuite({
    makeBoxSolid: occtMakeBoxSolid,
    makeCylinderSolid: occtMakeCylinderSolid,
    makeSphereSolid: occtMakeSphereSolid,
    makeTorusSolid: occtMakeTorusSolid,
    makeConeSolid: occtMakeConeSolid,
    makeWedgeSolid: occtMakeWedgeSolid,
    makePipeSolid: occtMakePipeSolid,
    makePipeShellSolid: occtMakePipeShellSolid,
    extrudeRectangle: occtExtrudeRectangle,
    revolveCylinderLike: occtRevolveCylinderLike,
    booleanCutBoxes: occtBooleanCutBoxes,
    booleanFuseBoxes: occtBooleanFuseBoxes,
    booleanCommonBoxes: occtBooleanCommonBoxes,
    filletBox: occtFilletBox,
    fillet2dExtrudeSolid: occtFillet2dExtrudeSolid,
    chamferBox: occtChamferBox,
    mirrorBox: occtMirrorBox,
    makeThickShellBox: occtMakeThickShellBox,
    offsetShapeBox: occtOffsetShapeBox,
    sectionBoxByPlane: occtSectionBoxByPlane,
    draftPrismOnBox: occtDraftPrismOnBox,
    linearPatternBox: occtLinearPatternBox,
    circularPatternBox: occtCircularPatternBox,
    loftedTower: occtLoftedTower,
    stepRoundTripBox: occtStepRoundTripBox,
  });
}
