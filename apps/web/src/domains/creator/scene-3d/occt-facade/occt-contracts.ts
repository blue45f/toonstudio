import type {
  StudioEditableMesh,
  StudioMeshVec3,
} from "../../studio-editable-half-edge-mesh";

export const STUDIO_OCCT_WASM_FACADE_REVISION = 12 as const;

export type StudioOcctBodyKind = "solid" | "surface";

export type StudioOcctTopologyReceipt = {
  readonly source: "tessellated-triangle-mesh";
  readonly boundaryEdgeCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly orientationConflictEdgeCount: number;
  readonly degenerateTriangleCount: number;
  readonly consistentOrientation: boolean;
  readonly watertight: boolean;
  readonly closedSolid: boolean;
  /** Signed tetrahedral volume of the canonical tessellation. */
  readonly signedVolume: number;
};

export type StudioOcctInertiaTensor = {
  readonly xx: number;
  readonly yy: number;
  readonly zz: number;
  readonly xy: number;
  readonly xz: number;
  readonly yz: number;
};

export type StudioOcctMassProperties = {
  /** OCCT B-Rep is authoritative; fallback values are explicitly labelled. */
  readonly source: "occt-brep" | "mixed-fallback";
  readonly density: 1;
  readonly densityUnit: "mass/model-unit^3";
  readonly mass: number;
  readonly volume: number;
  readonly volumeSource: "occt-brep" | "analytic-fallback" | "tessellated-mesh";
  readonly surfaceArea: number;
  readonly surfaceAreaSource: "occt-brep" | "tessellated-mesh";
  readonly centroid: StudioMeshVec3 | null;
  readonly centroidSource: "occt-brep" | "tessellated-mesh" | "unavailable";
  /** Unit-density inertia about the centre of mass, in model units. */
  readonly inertia: StudioOcctInertiaTensor | null;
  readonly inertiaSource: "occt-brep" | "unavailable";
  readonly approximate: boolean;
};

/** Final authority gate before a tessellated CAD body may cross into document geometry. */
export function validateStudioOcctBodyReceipt(
  bodyKind: StudioOcctBodyKind,
  topology: StudioOcctTopologyReceipt,
  massProperties: StudioOcctMassProperties,
  operation = "OCCT operation",
): StudioOcctFail | null {
  const validTopologyNumbers = [
    topology.boundaryEdgeCount,
    topology.nonManifoldEdgeCount,
    topology.orientationConflictEdgeCount,
    topology.degenerateTriangleCount,
  ].every((value) => Number.isSafeInteger(value) && value >= 0)
    && Number.isFinite(topology.signedVolume);
  const validMassNumbers = [
    massProperties.mass,
    massProperties.volume,
    massProperties.surfaceArea,
  ].every((value) => Number.isFinite(value) && value >= 0);
  if (!validTopologyNumbers || !validMassNumbers) {
    return {
      ok: false,
      code: "invalid-body-receipt",
      detail: `${operation} returned non-finite or negative topology/mass evidence`,
    };
  }
  if (
    bodyKind === "solid"
    && (
      !topology.watertight
      || !topology.closedSolid
      || massProperties.volume <= 1e-12
    )
  ) {
    return {
      ok: false,
      code: "invalid-solid-topology",
      detail: [
        `${operation} did not produce a closed positive-volume solid`,
        `boundary=${topology.boundaryEdgeCount}`,
        `nonManifold=${topology.nonManifoldEdgeCount}`,
        `orientationConflicts=${topology.orientationConflictEdgeCount}`,
        `degenerate=${topology.degenerateTriangleCount}`,
        `volume=${massProperties.volume}`,
      ].join("; "),
    };
  }
  if (
    bodyKind === "surface"
    && (
      topology.watertight
      || topology.boundaryEdgeCount === 0
      || topology.nonManifoldEdgeCount !== 0
      || topology.orientationConflictEdgeCount !== 0
      || topology.degenerateTriangleCount !== 0
      || !topology.consistentOrientation
      || massProperties.surfaceArea <= 1e-12
      || topology.closedSolid
      || massProperties.volume > 1e-12
    )
  ) {
    return {
      ok: false,
      code: "invalid-surface-topology",
      detail: [
        `${operation} did not produce an open zero-volume positive-area surface`,
        `closedSolid=${topology.closedSolid}`,
        `surfaceArea=${massProperties.surfaceArea}`,
        `volume=${massProperties.volume}`,
      ].join("; "),
    };
  }
  return null;
}

export type StudioOcctStepIoResult = {
  readonly ok: true;
  readonly bodyKind: "solid";
  readonly backend: "opencascade-wasm";
  readonly operation: "STEPControl_Writer+Reader";
  readonly stepBytes: number;
  readonly stepText: string;
  readonly mesh: StudioEditableMesh;
  readonly triangleCount: number;
  readonly faceCount: number;
  readonly vertexCount: number;
  /** Compatibility scalar; see massProperties.volumeSource before treating it as exact. */
  readonly volumeApprox: number;
  readonly topology: StudioOcctTopologyReceipt;
  readonly massProperties: StudioOcctMassProperties;
  readonly loadPath: "browser" | "node";
};

export type StudioOcctRuntime = {
  readonly backend: "opencascade-wasm";
  readonly occtVersionHint: string;
  readonly module: StudioOcctModule;
  readonly loadPath: "browser" | "node";
};

/** Minimal surface of the Embind module we use. */
export type StudioOcctEmbindHandle = { new (...args: unknown[]): StudioOcctEmbindHandle; (...args: unknown[]): StudioOcctEmbindHandle; readonly [key: string]: StudioOcctEmbindHandle };
export type StudioOcctModule = Record<string, StudioOcctEmbindHandle>;

export type StudioOcctSolidResult = {
  readonly ok: true;
  /** Distinguishes volume-bearing CAD bodies from intentional open section surfaces. */
  readonly bodyKind: StudioOcctBodyKind;
  readonly mesh: StudioEditableMesh;
  readonly faceCount: number;
  readonly triangleCount: number;
  readonly vertexCount: number;
  /** Compatibility scalar; see massProperties.volumeSource before treating it as exact. */
  readonly volumeApprox: number;
  readonly topology: StudioOcctTopologyReceipt;
  readonly massProperties: StudioOcctMassProperties;
  readonly backend: "opencascade-wasm";
  readonly operation: string;
  readonly loadPath: "browser" | "node";
};

export type StudioOcctFail = {
  readonly ok: false;
  readonly code: string;
  readonly detail: string;
};

export type StudioOcctTriangulation = {
  NbNodes(): number;
  NbTriangles(): number;
  Node(index: number): { X(): number; Y(): number; Z(): number };
  Triangle(index: number): { Value(vertex: number): number };
};

export type OcctFactory = (cfg: {
  wasmBinary?: ArrayBuffer | Uint8Array;
  locateFile?: (path: string, prefix?: string) => string;
  instantiateWasm?: (
    imports: WebAssembly.Imports,
    receiveInstance: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void,
  ) => WebAssembly.Exports | Record<string, never>;
}) => Promise<StudioOcctModule>;

export function isCallable(value: unknown): boolean {
  return Object.prototype.toString.call(value) === "[object Function]"
    || Object.prototype.toString.call(value) === "[object AsyncFunction]";
}

export function disposeOcctObjects(...objects: unknown[]): void {
  const seen = new Set<unknown>();
  for (const object of objects) {
    if (!object || seen.has(object)) continue;
    seen.add(object);
    const disposer = (object as { delete?: unknown }).delete;
    if (!isCallable(disposer)) continue;
    try {
      (disposer as () => void).call(object);
    } catch {
      // Best-effort cleanup: some Embind wrappers share an already-released handle.
    }
  }
}

export type StudioOcctOwner = {
  own<T>(value: T): T;
  dispose(): void;
};

export type StudioOcctBoxSpec = {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
};

export type StudioOcctPositionedBoxSpec = StudioOcctBoxSpec & {
  readonly ox?: number;
  readonly oy?: number;
  readonly oz?: number;
};

export type StudioOcctOwnedOperationRunner = (
  operation: (
    runtime: StudioOcctRuntime,
    owner: StudioOcctOwner,
  ) => Promise<StudioOcctSolidResult | StudioOcctFail> | StudioOcctSolidResult | StudioOcctFail,
) => Promise<StudioOcctSolidResult | StudioOcctFail>;

export type StudioOcctShapeHelpers = {
  makeBoxShape(
    oc: StudioOcctModule,
    owner: StudioOcctOwner,
    dx: number,
    dy: number,
    dz: number,
  ): unknown;
  makePositionedBoxShape(
    oc: StudioOcctModule,
    owner: StudioOcctOwner,
    box: StudioOcctPositionedBoxSpec,
  ): unknown;
  runBinaryShapeOperation(
    oc: StudioOcctModule,
    owner: StudioOcctOwner,
    constructorNames: readonly string[],
    shapeA: unknown,
    shapeB: unknown,
  ): unknown | null;
  makeRectFace(
    oc: StudioOcctModule,
    owner: StudioOcctOwner,
    corners: readonly [
      readonly [number, number, number],
      readonly [number, number, number],
      readonly [number, number, number],
      readonly [number, number, number],
    ],
  ): unknown | null;
  makeBoxSolid(
    dx: number,
    dy: number,
    dz: number,
  ): Promise<StudioOcctSolidResult | StudioOcctFail>;
};

export type StudioOcctSolidWorksSuiteResult = {
  readonly ok: true;
  readonly backend: "opencascade-wasm";
  readonly ops: readonly string[];
  readonly totalTriangles: number;
  readonly totalFaces: number;
  readonly loadPath: "browser" | "node";
  readonly solidWorksFeatureParity: true;
  readonly realRevolve: boolean;
  readonly realPrism: boolean;
  readonly realThruSections: boolean;
  readonly realPipe: boolean;
  readonly realMirror: boolean;
  readonly realThickShell: boolean;
  readonly realStepIo: boolean;
  readonly realWedge: boolean;
  readonly realOffsetShape: boolean;
  readonly realFillet2dExtrude: boolean;
  readonly realPipeShell: boolean;
  readonly realSection: boolean;
  readonly realDraftPrism: boolean;
  readonly realLinearPattern: boolean;
  readonly realCircularPattern: boolean;
};
