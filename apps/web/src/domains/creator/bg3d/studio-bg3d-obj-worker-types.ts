/**
 * Shared constants, budgets, and structured-clone protocol types for parsing one canonical OBJ
 * package in a dedicated Worker.
 */

export const STUDIO_BG3D_OBJ_WORKER_PROTOCOL_VERSION = 1 as const;

export const STUDIO_BG3D_OBJ_WORKER_MAX_OBJ_BYTES = 256 * 1024 * 1024;
export const STUDIO_BG3D_OBJ_WORKER_MAX_MTL_BYTES = 32 * 1024 * 1024;
export const STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_LIBRARIES = 64;
export const STUDIO_BG3D_OBJ_WORKER_MAX_RESOURCES = 256;
export const STUDIO_BG3D_OBJ_WORKER_MAX_OUTPUT_BYTES = 1024 * 1024 * 1024;
export const STUDIO_BG3D_OBJ_WORKER_MAX_VERTICES = 4_000_000;
export const STUDIO_BG3D_OBJ_WORKER_MAX_TRIANGLES = 2_000_000;
export const STUDIO_BG3D_OBJ_WORKER_MAX_NODES = 2_048;
export const STUDIO_BG3D_OBJ_WORKER_MAX_MESHES = 1_024;
export const STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_SLOTS = 4_096;
export const STUDIO_BG3D_OBJ_WORKER_MAX_MATERIALS = 1_024;

export interface StudioBg3dObjWorkerBudgets {
  readonly maxObjBytes: typeof STUDIO_BG3D_OBJ_WORKER_MAX_OBJ_BYTES;
  readonly maxMtlBytes: typeof STUDIO_BG3D_OBJ_WORKER_MAX_MTL_BYTES;
  readonly maxMaterialLibraries: typeof STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_LIBRARIES;
  readonly maxResources: typeof STUDIO_BG3D_OBJ_WORKER_MAX_RESOURCES;
  readonly maxOutputBytes: typeof STUDIO_BG3D_OBJ_WORKER_MAX_OUTPUT_BYTES;
  readonly maxVertices: typeof STUDIO_BG3D_OBJ_WORKER_MAX_VERTICES;
  readonly maxTriangles: typeof STUDIO_BG3D_OBJ_WORKER_MAX_TRIANGLES;
  readonly maxNodes: typeof STUDIO_BG3D_OBJ_WORKER_MAX_NODES;
  readonly maxMeshes: typeof STUDIO_BG3D_OBJ_WORKER_MAX_MESHES;
  readonly maxMaterialSlots: typeof STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_SLOTS;
  readonly maxMaterials: typeof STUDIO_BG3D_OBJ_WORKER_MAX_MATERIALS;
}

export const STUDIO_BG3D_OBJ_WORKER_BUDGETS: StudioBg3dObjWorkerBudgets = Object.freeze({
  maxObjBytes: STUDIO_BG3D_OBJ_WORKER_MAX_OBJ_BYTES,
  maxMtlBytes: STUDIO_BG3D_OBJ_WORKER_MAX_MTL_BYTES,
  maxMaterialLibraries: STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_LIBRARIES,
  maxResources: STUDIO_BG3D_OBJ_WORKER_MAX_RESOURCES,
  maxOutputBytes: STUDIO_BG3D_OBJ_WORKER_MAX_OUTPUT_BYTES,
  maxVertices: STUDIO_BG3D_OBJ_WORKER_MAX_VERTICES,
  maxTriangles: STUDIO_BG3D_OBJ_WORKER_MAX_TRIANGLES,
  maxNodes: STUDIO_BG3D_OBJ_WORKER_MAX_NODES,
  maxMeshes: STUDIO_BG3D_OBJ_WORKER_MAX_MESHES,
  maxMaterialSlots: STUDIO_BG3D_OBJ_WORKER_MAX_MATERIAL_SLOTS,
  maxMaterials: STUDIO_BG3D_OBJ_WORKER_MAX_MATERIALS,
});

export interface StudioBg3dObjWorkerMtlEntry {
  readonly path: string;
  readonly sourceByteLength: number;
  readonly bytes: ArrayBuffer;
}

export interface StudioBg3dObjWorkerParseRequest {
  readonly version: typeof STUDIO_BG3D_OBJ_WORKER_PROTOCOL_VERSION;
  readonly kind: "parse";
  readonly requestId: number;
  readonly generationId: number;
  readonly primaryPath: string;
  readonly sourceByteLength: number;
  readonly bytes: ArrayBuffer;
  /** Canonical-path sorted, unique material sources. */
  readonly materialLibraries: readonly StudioBg3dObjWorkerMtlEntry[];
  /** Canonical-path sorted, unique package catalog including primary, MTL, and texture paths. */
  readonly resourcePaths: readonly string[];
  readonly budgets: StudioBg3dObjWorkerBudgets;
}

export type StudioBg3dObjWorkerRequest = StudioBg3dObjWorkerParseRequest;

export type StudioBg3dObjWorkerProgressStage = "parsing" | "canonicalizing";

export type StudioBg3dObjWorkerRenderableKind = "mesh" | "line-segments" | "points";
export type StudioBg3dObjWorkerAttributeName = "position" | "normal" | "color" | "uv";

export interface StudioBg3dObjWorkerAttribute {
  readonly name: StudioBg3dObjWorkerAttributeName;
  readonly itemSize: 2 | 3;
  readonly count: number;
  readonly normalized: false;
  readonly arrayType: "float32";
  readonly buffer: ArrayBuffer;
}

export interface StudioBg3dObjWorkerGroup {
  readonly start: number;
  readonly count: number;
  /** Index into the owning renderable's materialSlots array. */
  readonly materialIndex: number;
}

export interface StudioBg3dObjWorkerMaterialSlot {
  readonly name: string;
  /** Index into the result's canonical materials array. */
  readonly canonicalMaterialIndex: number;
  readonly flatShading: boolean;
  readonly vertexColors: boolean;
}

export interface StudioBg3dObjWorkerRenderable {
  readonly kind: StudioBg3dObjWorkerRenderableKind;
  readonly name: string;
  readonly vertexCount: number;
  readonly attributes: readonly StudioBg3dObjWorkerAttribute[];
  readonly groups: readonly StudioBg3dObjWorkerGroup[];
  readonly materialSlots: readonly StudioBg3dObjWorkerMaterialSlot[];
}

export interface StudioBg3dObjWorkerNode {
  readonly name: string;
  /** Parent nodes must precede children, so the graph is acyclic by construction. */
  readonly parentIndex: number | null;
  readonly renderableIndex: number | null;
}

export type StudioBg3dObjWorkerTextureSlot =
  | "ambient"
  | "base-color"
  | "specular"
  | "emissive"
  | "normal"
  | "bump"
  | "displacement"
  | "alpha"
  | "reflection";

export interface StudioBg3dObjWorkerTextureBinding {
  readonly slot: StudioBg3dObjWorkerTextureSlot;
  readonly resourcePath: string;
  readonly offset: readonly [number, number];
  readonly repeat: readonly [number, number];
  readonly bumpScale: number;
  readonly displacementBias: number;
  readonly displacementScale: number;
}

export interface StudioBg3dObjWorkerMaterial {
  readonly name: string;
  readonly sourceMtlPath: string | null;
  readonly synthesized: boolean;
  readonly ambient: readonly [number, number, number];
  readonly diffuse: readonly [number, number, number];
  readonly specular: readonly [number, number, number];
  readonly emissive: readonly [number, number, number];
  readonly shininess: number;
  readonly opacity: number;
  /** Texture slots use canonical enum order and may not repeat. */
  readonly textures: readonly StudioBg3dObjWorkerTextureBinding[];
}

export interface StudioBg3dObjWorkerMetrics {
  readonly nodes: number;
  /** All mesh, line-segments, and points renderables count against this bound. */
  readonly meshes: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly outputBytes: number;
  readonly materials: number;
  readonly materialSlots: number;
  readonly usedResources: number;
}

export interface StudioBg3dObjWorkerCanonicalResult {
  readonly primaryPath: string;
  readonly nodes: readonly StudioBg3dObjWorkerNode[];
  readonly renderables: readonly StudioBg3dObjWorkerRenderable[];
  readonly materials: readonly StudioBg3dObjWorkerMaterial[];
  /** Canonical-path sorted, unique transitive OBJ -> MTL -> texture closure. */
  readonly usedResourcePaths: readonly string[];
  readonly metrics: StudioBg3dObjWorkerMetrics;
}

export interface StudioBg3dObjWorkerProgressResponse {
  readonly version: typeof STUDIO_BG3D_OBJ_WORKER_PROTOCOL_VERSION;
  readonly kind: "progress";
  readonly requestId: number;
  readonly generationId: number;
  readonly stage: StudioBg3dObjWorkerProgressStage;
  readonly progress: number;
}

export interface StudioBg3dObjWorkerResultResponse {
  readonly version: typeof STUDIO_BG3D_OBJ_WORKER_PROTOCOL_VERSION;
  readonly kind: "result";
  readonly requestId: number;
  readonly generationId: number;
  readonly result: StudioBg3dObjWorkerCanonicalResult;
}

export type StudioBg3dObjWorkerFailureCode =
  | "geometry-memory-too-large"
  | "material-budget-exceeded"
  | "mesh-budget-exceeded"
  | "missing-resource"
  | "node-budget-exceeded"
  | "parse-failed"
  | "protocol"
  | "triangle-budget-exceeded"
  | "unsafe-resource-uri"
  | "vertex-budget-exceeded";

export interface StudioBg3dObjWorkerErrorResponse {
  readonly version: typeof STUDIO_BG3D_OBJ_WORKER_PROTOCOL_VERSION;
  readonly kind: "error";
  readonly requestId: number;
  readonly generationId: number;
  readonly code: StudioBg3dObjWorkerFailureCode;
}

export type StudioBg3dObjWorkerResponse =
  | StudioBg3dObjWorkerProgressResponse
  | StudioBg3dObjWorkerResultResponse
  | StudioBg3dObjWorkerErrorResponse;
