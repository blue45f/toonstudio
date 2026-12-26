/**
 * `studio-wasm64-scene3d-kernels` 공개 타입 정의.
 * `scene3d-wasm64-loader.ts`에서 재수출되어 기존 import 경로가 그대로 유지된다.
 */

import type {
  SCENE3D_LIFT3D_PROFILE,
  SCENE3D_SCREENTONE_PATTERN,
  SCENE3D_SCULPT_MODE,
  SCENE3D_TONE_MODE,
} from "./scene3d-wasm64-constants";

export type Scene3dLift3dProfileCode = (typeof SCENE3D_LIFT3D_PROFILE)[keyof typeof SCENE3D_LIFT3D_PROFILE];
export type Scene3dRawWasmFn = (...args: (number | bigint)[]) => number | bigint | void;

export type Scene3dWasmBackend = "wasm64" | "wasm32";
export type Scene3dSculptModeCode = (typeof SCENE3D_SCULPT_MODE)[keyof typeof SCENE3D_SCULPT_MODE];
export type Scene3dToneModeCode = (typeof SCENE3D_TONE_MODE)[keyof typeof SCENE3D_TONE_MODE];
export type Scene3dScreentonePatternCode = (typeof SCENE3D_SCREENTONE_PATTERN)[keyof typeof SCENE3D_SCREENTONE_PATTERN];
export type Scene3dVec3 = readonly [number, number, number];
export type Scene3dRgbaBytes = Uint8Array | Uint8ClampedArray;

export interface Scene3dWasmKernelMetadata {
  readonly backend: Scene3dWasmBackend;
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly memoryFlags: number;
  readonly abiVersion: number;
  readonly capabilities: number;
  readonly wasmByteLength: number;
  readonly resolvedUrl: string | null;
}

export interface Scene3dSkpDedupResult {
  readonly indices: Uint32Array;
  readonly keptIndexCount: number;
  readonly removedTriangles: number;
  readonly skipped: boolean;
}

export interface Scene3dSculptDeformInput {
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly csrOffsets?: Uint32Array;
  readonly csrNeighbors?: Uint32Array;
  readonly mode: Scene3dSculptModeCode;
  readonly symmetryMask?: number;
  readonly center: Scene3dVec3;
  readonly delta?: Scene3dVec3;
  readonly brushNormal?: Scene3dVec3;
  readonly radius: number;
  readonly strength: number;
}

export interface Scene3dWeldVerticesResult {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly remap: Uint32Array;
  readonly uniqueVertexCount: number;
}

export interface Scene3dDecodeDepthAndLumaInput {
  readonly width: number;
  readonly height: number;
  readonly depthRgba?: Scene3dRgbaBytes;
  readonly colorRgba?: Scene3dRgbaBytes;
  readonly flipDepthY?: boolean;
  readonly flipColorY?: boolean;
  /** 지정 시 별도 `.slice()` 복사 없이 호출자 버퍼에 직접 기록한다. */
  readonly outDepth?: Float32Array;
  /** 지정 시 별도 `.slice()` 복사 없이 호출자 버퍼에 직접 기록한다. */
  readonly outLuma?: Float32Array;
}

export interface Scene3dDecodeDepthAndLumaResult {
  readonly depth: Float32Array | null;
  readonly luma: Float32Array | null;
  readonly pixelCount: number;
}

export interface Scene3dLiveInkGbufferInput {
  readonly width: number;
  readonly height: number;
  readonly depth: Float32Array;
  readonly normalRgba: Scene3dRgbaBytes;
  readonly luma?: Float32Array;
  readonly depthThreshold: number;
  readonly depthSoftness: number;
  readonly creaseCos: number;
  readonly lineStrength: number;
  readonly nearWidthPx: number;
  readonly farWidthPx: number;
  readonly lumaWeight?: number;
  readonly hiddenLineRemoval?: boolean;
}

export interface Scene3dLiveInkGbufferResult {
  readonly ink: Uint8Array;
  readonly activePixels: number;
}

export interface Scene3dCelScreentoneInput {
  readonly width: number;
  readonly height: number;
  readonly colorRgba: Scene3dRgbaBytes;
  readonly luma: Float32Array;
  readonly mode: Scene3dToneModeCode;
  readonly pattern?: Scene3dScreentonePatternCode;
  readonly levels: number;
  readonly opacity: number;
  readonly frequency?: number;
  readonly angleDegrees?: number;
  readonly waveAmount?: number;
  readonly inkStrength?: number;
  readonly windowX?: number;
  readonly windowY?: number;
}

export interface Scene3dCelScreentoneResult {
  readonly rgba: Uint8ClampedArray;
  readonly visiblePixels: number;
}

export interface Scene3dFrustumCutawayInput {
  readonly viewProj: Float32Array;
  readonly cameraPos: Scene3dVec3;
  readonly targetPos: Scene3dVec3;
  readonly lodDistancesM: Scene3dVec3;
  readonly cutawayOpacity: number;
  readonly autoCutaway?: boolean;
  readonly ndcZeroToOne?: boolean;
  readonly boundsAndNormals: Float32Array;
  readonly rolesAndGroups: Uint32Array;
  readonly drawTemplates: Uint32Array;
  readonly maxGroupSpans?: number;
}

export interface Scene3dFrustumCutawayResult {
  readonly visibility: Uint8Array;
  readonly opacity: Float32Array;
  readonly lodTiers: Uint8Array;
  readonly indirectDraws: Uint32Array;
  readonly groupSpans: Uint32Array;
  readonly visibleDrawCount: number;
  readonly cutawayCount: number;
  readonly groupCount: number;
}

export interface Scene3dFlatBvh {
  readonly nodesBounds: Float32Array;
  readonly nodesMeta: Uint32Array;
  readonly primIndices: Uint32Array;
  readonly nodeCount: number;
  readonly primCount: number;
}

export interface Scene3dBvhRaycastResult {
  readonly hitPrims: Uint32Array;
  readonly hitCount: number;
  readonly nodeCount: number;
}

export interface Scene3dVrmSpringBoneInput {
  readonly chainMeta: Uint32Array;
  readonly chainRoots: Float32Array;
  readonly jointParams: Float32Array;
  readonly jointState: Float32Array;
  readonly colliders?: Float32Array;
  readonly dt: number;
  readonly settleEps: number;
  readonly maxSteps: number;
  readonly startStepIndex?: number;
  readonly collisionIterations?: number;
  readonly windDir?: Scene3dVec3;
  readonly windStrength?: number;
  readonly windTurbulence?: number;
  readonly windSeed?: number;
  readonly windPhase?: number;
  readonly windPhaseStep?: number;
  readonly includeWorldQuats?: boolean;
}

export interface Scene3dVrmSpringBoneResult {
  readonly stepsExecuted: number;
  readonly maxDelta: number;
  readonly settled: boolean;
  readonly worldQuats: Float32Array | null;
}

export interface Scene3dSparseMorphResult {
  readonly positions: Float32Array;
  readonly activeTargets: number;
}

export interface Scene3dVramPlanInput {
  readonly texBytes: Uint32Array;
  readonly distancesM: Float32Array;
  readonly visibleFlags: Uint8Array;
  readonly lastUsedTicks: Uint32Array;
  readonly pinnedFlags: Uint8Array;
  readonly currentTick: number;
  readonly budgetBytes: bigint | number;
}

export interface Scene3dVramPlanResult {
  readonly actions: Uint8Array;
  readonly savedBytes: Uint32Array;
  readonly initialBytes: bigint;
  readonly finalResidentBytes: bigint;
  readonly totalSavedBytes: bigint;
  readonly downgradedCount: number;
}

export interface Scene3dStitchHaloTileInput {
  readonly tileRgba: Scene3dRgbaBytes;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly copyWidth: number;
  readonly copyHeight: number;
  readonly dstRgba: Scene3dRgbaBytes;
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly dstX: number;
  readonly dstY: number;
}

export interface Scene3dWasmRawAccess {
  readonly memory: WebAssembly.Memory;
  readonly exports: WebAssembly.Exports;
  readonly memory64Active: boolean;
  readonly extCapabilities: number;
  readonly hasFusedLtLineResponses: boolean;
  readonly hasLift3dDepthAndSymmetry: boolean;
  readonly lift3dBuildDepthAndSymmetry: Scene3dRawWasmFn | null;
  readonly hasVrmGarmentConformOps: boolean;
  readonly conformVrmGarmentToBody: Scene3dRawWasmFn | null;
  readonly resolveVrmGarmentSkinPushout: Scene3dRawWasmFn | null;
  readonly buildVrmUndermeshTrimMask: Scene3dRawWasmFn | null;
  readonly nullPtr: number | bigint;
  readonly toUsize: (n: number) => number | bigint;
  readonly toOffset: (ptr: number | bigint) => number;
  readonly alloc: (bytes: number, align?: number) => number | bigint;
  readonly free: (ptr: number | bigint, bytes: number, align?: number) => void;
  readonly allocSlab: (bytes: number, align?: number) => number | bigint;
  readonly resetSlab: () => number;
  readonly isDisposed: () => boolean;
  readonly onDispose: (listener: () => void) => () => void;
}

export interface Scene3dWasmKernel {
  readonly backend: Scene3dWasmBackend;
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly getMetadata: () => Scene3dWasmKernelMetadata;
  readonly getRawAccess: () => Scene3dWasmRawAccess;
  readonly getSlabUsedBytes: () => number;
  readonly resetSlabArena: () => number;
  readonly skpDedupOrientedTriangles: (
    positions: Float32Array, normals: Float32Array, uvs: Float32Array, indices: Uint32Array, maxTriangles?: number,
  ) => Scene3dSkpDedupResult;
  readonly sculptDeformSymmetric: (input: Scene3dSculptDeformInput) => number;
  readonly recomputeAreaWeightedNormals: (positions: Float32Array, indices: Uint32Array) => Float32Array;
  readonly weldQuantizedVertices: (positions: Float32Array, indices: Uint32Array, epsilon: number) => Scene3dWeldVerticesResult;
  readonly decodeThreeRgbaDepthAndLuma: (input: Scene3dDecodeDepthAndLumaInput) => Scene3dDecodeDepthAndLumaResult;
  readonly extractGbufferLiveInk: (input: Scene3dLiveInkGbufferInput) => Scene3dLiveInkGbufferResult;
  readonly renderCelAndScreentone: (input: Scene3dCelScreentoneInput) => Scene3dCelScreentoneResult;
  readonly cullFrustumCutawayAndPackIndirect: (input: Scene3dFrustumCutawayInput) => Scene3dFrustumCutawayResult;
  readonly buildFlatBvh3d: (primAabbs: Float32Array) => Scene3dFlatBvh;
  readonly raycastFlatBvh3d: (
    bvh: Scene3dFlatBvh, rayOrigin: Scene3dVec3, rayDir: Scene3dVec3, tMin: number, tMax: number, maxHits?: number,
  ) => Scene3dBvhRaycastResult;
  readonly buildAndRaycastFlatBvh3d: (
    primAabbs: Float32Array, rayOrigin: Scene3dVec3, rayDir: Scene3dVec3, tMin: number, tMax: number, maxHits?: number,
  ) => Scene3dBvhRaycastResult;
  readonly settleVrmSpringBoneChains: (input: Scene3dVrmSpringBoneInput) => Scene3dVrmSpringBoneResult;
  readonly accumulateSparseMorphTargets: (
    basePositions: Float32Array, targetDeltas: Float32Array, weights: Float32Array, weightEps?: number,
  ) => Scene3dSparseMorphResult;
  readonly planVramResidencyActions: (input: Scene3dVramPlanInput) => Scene3dVramPlanResult;
  readonly stitchHaloTileRgba: (input: Scene3dStitchHaloTileInput) => number;
  readonly dispose: () => void;
}

export interface LoadScene3dWasmBytesOptions {
  readonly expectMemory64?: boolean;
  readonly resolvedUrl?: string | null;
  readonly registerReady?: boolean;
}

export interface PreloadScene3dWasmOptions {
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
  readonly forceBackend?: "auto" | Scene3dWasmBackend;
  readonly fetchFn?: typeof fetch;
  readonly validateFn?: (bytes: Uint8Array) => boolean;
}
