/**
 * `studio-wasm64-scene3d-kernels` (`memory64` `flags=0x04` + `wasm32` `flags=0x00`) 지연 로더.
 *
 * - `WebAssembly.validate(MINIMAL_WASM64_PROBE_MODULE)`로 Memory64 지원 여부를 판별해
 *   `wasm64` 우선 로드 → `wasm32` 폴백을 자동 협상한다.
 * - `BigInt`/`number` 포인터 폭 차이를 내부 어댑터에 격리해 5대 3D 커널을 고수준 TypedArray 메서드로 노출한다.
 * - `getReadyScene3dWasmKernel()`은 렌더 루프에서 동기 0-비용으로 준비된 커널을 반환한다.
 */

export const MINIMAL_WASM64_PROBE_MODULE: Uint8Array = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x05, 0x04, 0x01, 0x05, 0x01, 0x02,
  0x07, 0x0a, 0x01, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00,
]);

export const SCENE3D_WASM64_URL = "/wasm/studio-wasm64-scene3d-kernels-memory64.wasm";
export const SCENE3D_WASM32_URL = "/wasm/studio-wasm64-scene3d-kernels.wasm";
export const SCENE3D_KERNELS_EXPECTED_ABI = 1;
export const SCENE3D_KERNELS_EXPECTED_CAPABILITIES = 0x1f;
export const SCENE3D_WASM_MEMORY64_FLAG = 0x04;

export const SCENE3D_SCULPT_MODE = Object.freeze({ Grab: 0, Inflate: 1, Flatten: 2, Pinch: 3, Smooth: 4 } as const);
export const SCENE3D_SYMMETRY_AXIS = Object.freeze({ None: 0, X: 1, Y: 2, Z: 4 } as const);
export const SCENE3D_DECODE_FLAG = Object.freeze({ None: 0, FlipDepthY: 1, FlipColorY: 2 } as const);
export const SCENE3D_TONE_MODE = Object.freeze({ FlatColor: 0, CelColor: 1, GrayscaleCel: 2, Screentone: 3 } as const);
export const SCENE3D_SCREENTONE_PATTERN = Object.freeze({ Dot: 0, Line: 1, Crosshatch: 2, Noise: 3 } as const);
export const SCENE3D_CULL_FLAG = Object.freeze({ None: 0, AutoCutaway: 1, NdcZeroToOne: 2 } as const);
export const SCENE3D_ARCH_ROLE = Object.freeze({
  Generic: 0, Ceiling: 1, WallFront: 2, WallLeft: 3, WallRight: 4,
  WallBack: 5, Floor: 6, DoorDynamic: 7, WindowDynamic: 8, Pillar: 9,
} as const);
export const SCENE3D_VRAM_ACTION = Object.freeze({ KeepFull: 0, CompressBc1: 1, DownsampleMip: 2, Evict: 3 } as const);
export const SCENE3D_LT_FUSED_EXPORT_NAME = "studio_scene3d_lt_fused_line_responses";
export const SCENE3D_LT_FUSED_PARAMS_LEN = 15 as const;
export const SCENE3D_LT_FUSED_FLAG = Object.freeze({
  Masked: 1 << 0, ScaleAwareAccuracy: 1 << 1, DepthEnabled: 1 << 2, DepthOutlineOnly: 1 << 3,
  HiddenLineRemoval: 1 << 4, InteriorSuppression: 1 << 5, TextureLineEnabled: 1 << 6,
  OrthoProjection: 1 << 7, HasDepthProjection: 1 << 8, HasDistanceWidth: 1 << 9,
} as const);
export const SCENE3D_LIFT3D_EXPORT_NAME = "wasm_scene3d_lift3d_build_depth_and_symmetry";
export const SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME = "wasm_scene3d_conform_vrm_garment_to_body_f32";
export const SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME = "wasm_scene3d_resolve_vrm_garment_skin_pushout_f32";
export const SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME = "wasm_scene3d_build_vrm_undermesh_trim_mask_u8";
export const SCENE3D_LIFT3D_PARAMS_LEN = 5 as const;
export const SCENE3D_LIFT3D_SUMMARY_LEN = 6 as const;
export const SCENE3D_LIFT3D_PROFILE = Object.freeze({ Round: 0, Soft: 1, Slab: 2, Relief: 3 } as const);
export const SCENE3D_LIFT3D_FLAG = Object.freeze({ RunDepth: 1 << 0, RunFindSymmetry: 1 << 1, RunApplySymmetry: 1 << 2, InvertRelief: 1 << 3, PinRim: 1 << 4, RequireConfident: 1 << 5 } as const);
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

type WasmPtr = number | bigint;
type RawWasmFn = (...args: WasmPtr[]) => WasmPtr | void;

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
export const SCENE3D_REQUIRED_EXPORTS: readonly string[] = Object.freeze([
  "memory", "wasm_scene3d_kernels_abi_version", "wasm_scene3d_kernels_capabilities",
  "wasm_pointer_width_bits", "wasm_alloc", "wasm_free",
  "wasm_alloc_slab", "wasm_reset_slab_arena", "wasm_slab_arena_used_bytes",
  "wasm_scene3d_skp_dedup_oriented_triangles", "wasm_scene3d_sculpt_deform_symmetric_f32",
  "wasm_scene3d_recompute_area_weighted_normals_f32", "wasm_scene3d_weld_quantized_vertices_f32",
  "wasm_scene3d_decode_three_rgba_depth_and_luma", "wasm_scene3d_extract_gbuffer_live_ink_u8",
  "wasm_scene3d_render_cel_and_screentone_rgba", "wasm_scene3d_cull_frustum_cutaway_and_pack_indirect",
  "wasm_scene3d_build_flat_bvh_3d", "wasm_scene3d_raycast_flat_bvh_3d",
  "wasm_scene3d_build_and_raycast_flat_bvh_3d", "wasm_scene3d_settle_vrm_springbone_chains_f32",
  "wasm_scene3d_accumulate_sparse_morph_targets_simd", "wasm_scene3d_plan_vram_residency_actions",
  "wasm_scene3d_stitch_halo_tile_rgba",
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME, SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME, SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
]);

let cachedMemory64Support: boolean | null = null;
let readyKernelSingleton: Scene3dWasmKernel | null = null;
let inflightPreload: Promise<Scene3dWasmKernel | null> | null = null;

/** 현재 런타임의 WebAssembly Memory64 (`i64` 선형 메모리) 지원 여부를 판별한다. */
export function detectScene3dMemory64Support(validateFn?: (bytes: Uint8Array) => boolean): boolean {
  if (validateFn) {
    try { return Boolean(validateFn(MINIMAL_WASM64_PROBE_MODULE)); } catch { return false; }
  }
  if (cachedMemory64Support !== null) return cachedMemory64Support;
  if (typeof WebAssembly === "undefined" || typeof WebAssembly.validate !== "function") {
    return (cachedMemory64Support = false);
  }
  try {
    if (!WebAssembly.validate(MINIMAL_WASM64_PROBE_MODULE as BufferSource)) return (cachedMemory64Support = false);
    const mem = new WebAssembly.Memory({ initial: BigInt(1), maximum: BigInt(2), address: "i64" } as unknown as WebAssembly.MemoryDescriptor);
    return (cachedMemory64Support = mem.buffer.byteLength >= 65_536);
  } catch {
    return (cachedMemory64Support = false);
  }
}

/** 컴파일된 `.wasm` 바이너리의 Section 5(Memory) 플래그(`0x04` = Memory64)를 파싱한다. */
export function inspectScene3dWasmMemoryFlags(bytes: Uint8Array): { readonly flags: number; readonly isMemory64: boolean } {
  if (bytes.byteLength < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new Error("유효한 WebAssembly 매직 헤더가 아닙니다.");
  }
  let pos = 8;
  while (pos < bytes.byteLength) {
    const sectionId = bytes[pos++]!;
    let size = 0;
    for (let shift = 0; pos < bytes.byteLength; shift += 7) {
      const b = bytes[pos++]!;
      size |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
    }
    const end = pos + size;
    if (sectionId === 5 && pos + 1 < end) {
      while (pos < end && (bytes[pos++]! & 0x80) !== 0) { /* count LEB128 */ }
      const flags = bytes[pos] ?? 0;
      return { flags, isMemory64: (flags & SCENE3D_WASM_MEMORY64_FLAG) === SCENE3D_WASM_MEMORY64_FLAG };
    }
    pos = end;
  }
  throw new Error("WebAssembly Section 5(Memory)를 찾을 수 없습니다.");
}

interface FrameScope {
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly putU8: (src: Scene3dRgbaBytes) => WasmPtr;
  readonly putU32: (src: Uint32Array) => WasmPtr;
  readonly putF32: (src: Float32Array | readonly number[]) => WasmPtr;
  readonly readU8: (ptr: WasmPtr, len: number) => Uint8Array;
  readonly readU8Clamped: (ptr: WasmPtr, len: number) => Uint8ClampedArray;
  readonly readU32: (ptr: WasmPtr, len: number) => Uint32Array;
  readonly readF32: (ptr: WasmPtr, len: number) => Float32Array;
  readonly readU64: (ptr: WasmPtr, len: number) => BigUint64Array;
  readonly readF32Into: (ptr: WasmPtr, dst: Float32Array) => void;
  readonly readU8Into: (ptr: WasmPtr, dst: Scene3dRgbaBytes) => void;
}

const checkRc = (rc: number, label: string): number => {
  if (rc < 0) throw new Error(`scene3d WASM 커널 호출 실패(${label}): code=${rc}`);
  return rc;
};

/** `.wasm` 바이트 버퍼에서 Memory64 또는 WASM32 3D 가속 커널 인스턴스를 생성한다. */
export async function loadScene3dWasmKernelFromBytes(
  bytes: Uint8Array,
  options: LoadScene3dWasmBytesOptions = {},
): Promise<Scene3dWasmKernel> {
  const memInfo = inspectScene3dWasmMemoryFlags(bytes);
  if (options.expectMemory64 !== undefined && memInfo.isMemory64 !== options.expectMemory64) {
    throw new Error(`WASM 메모리 폭 불일치: expected memory64=${String(options.expectMemory64)}, flags=0x${memInfo.flags.toString(16)}`);
  }
  if (!WebAssembly.validate(bytes as BufferSource)) throw new Error("WebAssembly.validate() 검증 실패");
  const { instance } = await WebAssembly.instantiate(bytes as BufferSource, {});
  const ex = instance.exports;
  for (const name of SCENE3D_REQUIRED_EXPORTS) {
    if (!(name in ex)) throw new Error(`필수 scene3d WASM export 누락: ${name}`);
  }

  const call = (name: string, ...args: WasmPtr[]): number => Number((ex[name] as RawWasmFn)(...args));
  const abiVersion = call("wasm_scene3d_kernels_abi_version");
  const capabilities = call("wasm_scene3d_kernels_capabilities");
  const pointerBits = call("wasm_pointer_width_bits");
  if (abiVersion !== SCENE3D_KERNELS_EXPECTED_ABI) throw new Error(`ABI 버전 불일치: ${abiVersion}`);
  if ((capabilities & SCENE3D_KERNELS_EXPECTED_CAPABILITIES) !== SCENE3D_KERNELS_EXPECTED_CAPABILITIES) {
    throw new Error(`기능 비트마스크 불일치: 0x${capabilities.toString(16)}`);
  }
  const memory64Active = pointerBits === 64;
  if (memory64Active !== memInfo.isMemory64) throw new Error(`포인터 폭(${pointerBits}) 불일치`);

  const memory = ex.memory as WebAssembly.Memory;
  const rawAlloc = ex.wasm_alloc as RawWasmFn;
  const rawFree = ex.wasm_free as RawWasmFn;
  const rawAllocSlab = ex.wasm_alloc_slab as RawWasmFn;
  const rawResetSlab = ex.wasm_reset_slab_arena as RawWasmFn;
  const rawSlabUsed = ex.wasm_slab_arena_used_bytes as RawWasmFn;
  const nullPtr: WasmPtr = memory64Active ? BigInt(0) : 0;
  const toUsize = (n: number): WasmPtr => {
    if (!Number.isSafeInteger(n) || n < 0 || (!memory64Active && n > 0xffff_ffff)) {
      throw new RangeError("유효하지 않은 WASM 할당 크기");
    }
    return memory64Active ? BigInt(n) : n >>> 0;
  };
  const toOff = (ptr: WasmPtr): number => {
    const n = typeof ptr === "bigint" ? Number(ptr) : ptr >>> 0;
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError("유효하지 않은 WASM 포인터 오프셋");
    return n;
  };

  let disposed = false;
  const disposeListeners = new Set<() => void>();
  const withFrame = <T>(fn: (s: FrameScope) => T): T => {
    if (disposed) throw new Error("해제된 scene3d WASM 커널은 호출할 수 없습니다.");
    const heapFallback: Array<{ readonly ptr: WasmPtr; readonly bytes: number; readonly align: number }> = [];
    let slabUsed = false;
    const alloc = (bytesLen: number, align = 16): WasmPtr => {
      if (bytesLen <= 0) return nullPtr;
      const effAlign = Math.max(16, align);
      if (bytesLen <= SLAB_LIMIT_BYTES) {
        const ptr = rawAllocSlab(bytesLen >>> 0, effAlign >>> 0) as WasmPtr;
        if (toOff(ptr) !== 0) { slabUsed = true; return ptr; }
      }
      const ptr = rawAlloc(toUsize(bytesLen), toUsize(effAlign)) as WasmPtr;
      if (toOff(ptr) === 0) throw new Error(`scene3d WASM 메모리 할당 실패(${bytesLen} B)`);
      heapFallback.push({ ptr, bytes: bytesLen, align: effAlign });
      return ptr;
    };
    const scope: FrameScope = {
      nullPtr, alloc,
      putU8(src) {
        if (src.byteLength === 0) return nullPtr;
        const p = alloc(src.byteLength);
        new Uint8Array(memory.buffer, toOff(p), src.byteLength).set(src);
        return p;
      },
      putU32(src) {
        if (src.length === 0) return nullPtr;
        const p = alloc(src.byteLength);
        new Uint32Array(memory.buffer, toOff(p), src.length).set(src);
        return p;
      },
      putF32(src) {
        const arr = src instanceof Float32Array ? src : new Float32Array(src);
        if (arr.length === 0) return nullPtr;
        const p = alloc(arr.byteLength);
        new Float32Array(memory.buffer, toOff(p), arr.length).set(arr);
        return p;
      },
      readU8: (p, n) => new Uint8Array(memory.buffer, toOff(p), n).slice(),
      readU8Clamped: (p, n) => new Uint8ClampedArray(new Uint8Array(memory.buffer, toOff(p), n).slice()),
      readU32: (p, n) => new Uint32Array(memory.buffer, toOff(p), n).slice(),
      readF32: (p, n) => new Float32Array(memory.buffer, toOff(p), n).slice(),
      readU64: (p, n) => new BigUint64Array(memory.buffer, toOff(p), n).slice(),
      readF32Into: (p, dst) => { if (dst.length > 0) dst.set(new Float32Array(memory.buffer, toOff(p), dst.length)); },
      readU8Into: (p, dst) => { if (dst.byteLength > 0) dst.set(new Uint8Array(memory.buffer, toOff(p), dst.byteLength)); },
    };
    try { return fn(scope); } finally {
      if (slabUsed) rawResetSlab();
      for (const item of heapFallback) rawFree(item.ptr, toUsize(item.bytes), toUsize(item.align));
    }
  };

  const metadata: Scene3dWasmKernelMetadata = Object.freeze({
    backend: memory64Active ? "wasm64" : "wasm32",
    addressBits: memory64Active ? 64 : 32,
    memory64Active, memoryFlags: memInfo.flags, abiVersion, capabilities,
    wasmByteLength: bytes.byteLength, resolvedUrl: options.resolvedUrl ?? null,
  });

  const extCapabilities = typeof ex.wasm_scene3d_kernels_ext_capabilities === "function"
    ? Number((ex.wasm_scene3d_kernels_ext_capabilities as RawWasmFn)())
    : 0;
  const hasFusedLtLineResponses = typeof ex[SCENE3D_LT_FUSED_EXPORT_NAME] === "function";
  const optFn = (name: string): Scene3dRawWasmFn | null => (typeof ex[name] === "function" ? (ex[name] as Scene3dRawWasmFn) : null);
  const lift3dBuildDepthAndSymmetry = optFn(SCENE3D_LIFT3D_EXPORT_NAME);
  const conformVrmGarmentToBody = optFn(SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME);
  const resolveVrmGarmentSkinPushout = optFn(SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME);
  const buildVrmUndermeshTrimMask = optFn(SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME);
  const rawAccess: Scene3dWasmRawAccess = Object.freeze({
    memory, exports: ex, memory64Active, extCapabilities, hasFusedLtLineResponses,
    hasLift3dDepthAndSymmetry: lift3dBuildDepthAndSymmetry !== null, lift3dBuildDepthAndSymmetry,
    hasVrmGarmentConformOps: conformVrmGarmentToBody !== null && resolveVrmGarmentSkinPushout !== null && buildVrmUndermeshTrimMask !== null,
    conformVrmGarmentToBody, resolveVrmGarmentSkinPushout, buildVrmUndermeshTrimMask,
    nullPtr, toUsize, toOffset: toOff,
    alloc: (bytesLen: number, align = 16) => rawAlloc(toUsize(bytesLen), toUsize(Math.max(16, align))) as WasmPtr,
    free: (ptr: WasmPtr, bytesLen: number, align = 16) => { rawFree(ptr, toUsize(bytesLen), toUsize(Math.max(16, align))); },
    allocSlab: (bytesLen: number, align = 16) => rawAllocSlab(bytesLen >>> 0, Math.max(16, align) >>> 0) as WasmPtr,
    resetSlab: () => Number(rawResetSlab()),
    isDisposed: () => disposed,
    onDispose: (listener: () => void) => {
      if (disposed) { listener(); return () => {}; }
      disposeListeners.add(listener);
      return () => { disposeListeners.delete(listener); };
    },
  });

  const kernel: Scene3dWasmKernel = {
    backend: metadata.backend, addressBits: metadata.addressBits, memory64Active,
    getMetadata: () => metadata,
    getRawAccess: () => rawAccess,
    getSlabUsedBytes: () => Number(rawSlabUsed()),
    resetSlabArena: () => Number(rawResetSlab()),

    skpDedupOrientedTriangles: (positions, normals, uvs, indices, maxTriangles = 0) => withFrame((s) => {
      const pPtr = s.putF32(positions), nPtr = s.putF32(normals), uPtr = s.putF32(uvs), iPtr = s.putU32(indices);
      const outPtr = s.alloc(Math.max(16, indices.byteLength)), metaPtr = s.alloc(16);
      const rc = checkRc(call(
        "wasm_scene3d_skp_dedup_oriented_triangles",
        pPtr, nPtr, uPtr, Math.floor(positions.length / 3), iPtr, indices.length, maxTriangles >>> 0, outPtr, metaPtr,
      ), "skp_dedup");
      const meta = s.readU32(metaPtr, 3);
      const skipped = meta[2] === 1;
      return { indices: skipped ? indices.slice() : s.readU32(outPtr, rc), keptIndexCount: meta[0]!, removedTriangles: meta[1]!, skipped };
    }),

    sculptDeformSymmetric: (input) => withFrame((s) => {
      const pPtr = s.putF32(input.positions);
      const nPtr = input.normals ? s.putF32(input.normals) : s.nullPtr;
      const offPtr = input.csrOffsets ? s.putU32(input.csrOffsets) : s.nullPtr;
      const nbrPtr = input.csrNeighbors ? s.putU32(input.csrNeighbors) : s.nullPtr;
      const paramPtr = s.putF32([
        ...input.center, ...(input.delta ?? [0, 0, 0]), ...(input.brushNormal ?? [0, 1, 0]), input.radius, input.strength,
      ]);
      const hits = checkRc(call(
        "wasm_scene3d_sculpt_deform_symmetric_f32",
        pPtr, nPtr, Math.floor(input.positions.length / 3), offPtr, nbrPtr,
        input.csrNeighbors?.length ?? 0, input.mode, (input.symmetryMask ?? 0) >>> 0, paramPtr,
      ), "sculpt_deform");
      s.readF32Into(pPtr, input.positions);
      return hits;
    }),

    recomputeAreaWeightedNormals: (positions, indices) => withFrame((s) => {
      const pPtr = s.putF32(positions), iPtr = s.putU32(indices), outPtr = s.alloc(positions.byteLength);
      checkRc(call("wasm_scene3d_recompute_area_weighted_normals_f32", pPtr, Math.floor(positions.length / 3), iPtr, indices.length, outPtr), "recompute_normals");
      return s.readF32(outPtr, positions.length);
    }),

    weldQuantizedVertices: (positions, indices, epsilon) => withFrame((s) => {
      const vCnt = Math.floor(positions.length / 3);
      const pPtr = s.putF32(positions), iPtr = s.putU32(indices);
      const outPPtr = s.alloc(positions.byteLength), outIPtr = s.alloc(indices.byteLength), remapPtr = s.alloc(vCnt * 4);
      const uniqueVertexCount = checkRc(call("wasm_scene3d_weld_quantized_vertices_f32", pPtr, vCnt, iPtr, indices.length, epsilon, outPPtr, outIPtr, remapPtr), "weld_vertices");
      return { positions: s.readF32(outPPtr, uniqueVertexCount * 3), indices: s.readU32(outIPtr, indices.length), remap: s.readU32(remapPtr, vCnt), uniqueVertexCount };
    }),

    decodeThreeRgbaDepthAndLuma: (input) => withFrame((s) => {
      const px = input.width * input.height;
      const dInPtr = input.depthRgba ? s.putU8(input.depthRgba) : s.nullPtr;
      const cInPtr = input.colorRgba ? s.putU8(input.colorRgba) : s.nullPtr;
      const dOutPtr = input.depthRgba ? s.alloc(px * 4) : s.nullPtr;
      const lOutPtr = input.colorRgba ? s.alloc(px * 4) : s.nullPtr;
      const flipFlags = (input.flipDepthY ? SCENE3D_DECODE_FLAG.FlipDepthY : 0) | (input.flipColorY ? SCENE3D_DECODE_FLAG.FlipColorY : 0);
      const pixelCount = checkRc(call("wasm_scene3d_decode_three_rgba_depth_and_luma", input.width, input.height, dInPtr, cInPtr, flipFlags, dOutPtr, lOutPtr), "decode_depth_luma");
      return { depth: input.depthRgba ? s.readF32(dOutPtr, px) : null, luma: input.colorRgba ? s.readF32(lOutPtr, px) : null, pixelCount };
    }),

    extractGbufferLiveInk: (input) => withFrame((s) => {
      const px = input.width * input.height;
      const dPtr = s.putF32(input.depth), nPtr = s.putU8(input.normalRgba);
      const lPtr = input.luma ? s.putF32(input.luma) : s.nullPtr;
      const pPtr = s.putF32([input.depthThreshold, input.depthSoftness, input.creaseCos, input.lineStrength, input.nearWidthPx, input.farWidthPx, input.lumaWeight ?? 0]);
      const outPtr = s.alloc(px);
      const activePixels = checkRc(call("wasm_scene3d_extract_gbuffer_live_ink_u8", input.width, input.height, dPtr, nPtr, lPtr, pPtr, input.hiddenLineRemoval === false ? 0 : 1, outPtr), "extract_live_ink");
      return { ink: s.readU8(outPtr, px), activePixels };
    }),

    renderCelAndScreentone: (input) => withFrame((s) => {
      const px = input.width * input.height;
      const cPtr = s.putU8(input.colorRgba), lPtr = s.putF32(input.luma);
      const pPtr = s.putF32([input.opacity, input.frequency ?? 60, input.angleDegrees ?? 45, input.waveAmount ?? 0, input.inkStrength ?? 1]);
      const outPtr = s.alloc(px * 4);
      const visiblePixels = checkRc(call(
        "wasm_scene3d_render_cel_and_screentone_rgba",
        input.width, input.height, cPtr, lPtr, input.mode, input.pattern ?? SCENE3D_SCREENTONE_PATTERN.Dot,
        input.levels, (input.windowX ?? 0) >>> 0, (input.windowY ?? 0) >>> 0, pPtr, outPtr,
      ), "render_cel_screentone");
      return { rgba: s.readU8Clamped(outPtr, px * 4), visiblePixels };
    }),

    cullFrustumCutawayAndPackIndirect: (input) => withFrame((s) => {
      const objCnt = Math.floor(input.boundsAndNormals.length / 9);
      const maxSpans = input.maxGroupSpans ?? Math.max(1, objCnt);
      const vpPtr = s.putF32(input.viewProj);
      const clPtr = s.putF32([...input.cameraPos, ...input.targetPos, ...input.lodDistancesM, input.cutawayOpacity]);
      const bnPtr = s.putF32(input.boundsAndNormals), rgPtr = s.putU32(input.rolesAndGroups), dtPtr = s.putU32(input.drawTemplates);
      const visPtr = s.alloc(Math.max(16, objCnt)), opPtr = s.alloc(Math.max(16, objCnt * 4));
      const lodPtr = s.alloc(Math.max(16, objCnt)), indPtr = s.alloc(Math.max(20, objCnt * 5 * 4));
      const spanPtr = s.alloc(maxSpans * 3 * 4), statPtr = s.alloc(16);
      const flags = (input.autoCutaway === false ? 0 : SCENE3D_CULL_FLAG.AutoCutaway) | (input.ndcZeroToOne ? SCENE3D_CULL_FLAG.NdcZeroToOne : 0);
      const visibleDrawCount = checkRc(call(
        "wasm_scene3d_cull_frustum_cutaway_and_pack_indirect",
        vpPtr, clPtr, flags, objCnt, bnPtr, rgPtr, dtPtr, visPtr, opPtr, lodPtr, indPtr, spanPtr, maxSpans, statPtr,
      ), "cull_indirect");
      const stats = s.readU32(statPtr, 3), groupCount = stats[2]!;
      return {
        visibility: s.readU8(visPtr, objCnt), opacity: s.readF32(opPtr, objCnt), lodTiers: s.readU8(lodPtr, objCnt),
        indirectDraws: s.readU32(indPtr, visibleDrawCount * 5), groupSpans: s.readU32(spanPtr, Math.min(groupCount, maxSpans) * 3),
        visibleDrawCount, cutawayCount: stats[1]!, groupCount,
      };
    }),

    buildFlatBvh3d: (primAabbs) => withFrame((s) => {
      const primCount = Math.floor(primAabbs.length / 6);
      if (primCount === 0) return { nodesBounds: new Float32Array(0), nodesMeta: new Uint32Array(0), primIndices: new Uint32Array(0), nodeCount: 0, primCount: 0 };
      const maxNodes = primCount * 2 - 1, aabbPtr = s.putF32(primAabbs);
      const nbPtr = s.alloc(maxNodes * 6 * 4), nmPtr = s.alloc(maxNodes * 2 * 4), piPtr = s.alloc(primCount * 4);
      const nodeCount = checkRc(call("wasm_scene3d_build_flat_bvh_3d", aabbPtr, primCount, nbPtr, nmPtr, piPtr), "build_bvh");
      return { nodesBounds: s.readF32(nbPtr, nodeCount * 6), nodesMeta: s.readU32(nmPtr, nodeCount * 2), primIndices: s.readU32(piPtr, primCount), nodeCount, primCount };
    }),

    raycastFlatBvh3d: (bvh, rayOrigin, rayDir, tMin, tMax, maxHits = bvh.primCount) => withFrame((s) => {
      if (bvh.nodeCount === 0 || maxHits <= 0) return { hitPrims: new Uint32Array(0), hitCount: 0, nodeCount: bvh.nodeCount };
      const nbPtr = s.putF32(bvh.nodesBounds), nmPtr = s.putU32(bvh.nodesMeta), piPtr = s.putU32(bvh.primIndices);
      const rayPtr = s.putF32([...rayOrigin, ...rayDir, tMin, tMax]), hitPtr = s.alloc(maxHits * 4);
      const hitCount = checkRc(call("wasm_scene3d_raycast_flat_bvh_3d", nbPtr, nmPtr, bvh.nodeCount, piPtr, bvh.primCount, rayPtr, hitPtr, maxHits), "raycast_bvh");
      return { hitPrims: s.readU32(hitPtr, hitCount), hitCount, nodeCount: bvh.nodeCount };
    }),

    buildAndRaycastFlatBvh3d: (primAabbs, rayOrigin, rayDir, tMin, tMax, maxHits) => withFrame((s) => {
      const primCount = Math.floor(primAabbs.length / 6);
      if (primCount === 0) return { hitPrims: new Uint32Array(0), hitCount: 0, nodeCount: 0 };
      const hitCap = maxHits ?? primCount, maxNodes = primCount * 2 - 1;
      const aabbPtr = s.putF32(primAabbs), rayPtr = s.putF32([...rayOrigin, ...rayDir, tMin, tMax]);
      const nbPtr = s.alloc(maxNodes * 6 * 4), nmPtr = s.alloc(maxNodes * 2 * 4);
      const piPtr = s.alloc(primCount * 4), hitPtr = s.alloc(Math.max(16, hitCap * 4)), ncPtr = s.alloc(16);
      const hitCount = checkRc(call("wasm_scene3d_build_and_raycast_flat_bvh_3d", aabbPtr, primCount, rayPtr, nbPtr, nmPtr, piPtr, hitPtr, hitCap, ncPtr), "build_raycast_bvh");
      return { hitPrims: s.readU32(hitPtr, hitCount), hitCount, nodeCount: s.readU32(ncPtr, 1)[0]! };
    }),

    settleVrmSpringBoneChains: (input) => withFrame((s) => {
      const chainCount = Math.floor(input.chainMeta.length / 2), jointCount = Math.floor(input.jointParams.length / 11);
      const colliderCount = input.colliders ? Math.floor(input.colliders.length / 9) : 0;
      const cmPtr = s.putU32(input.chainMeta), crPtr = s.putF32(input.chainRoots);
      const jpPtr = s.putF32(input.jointParams), jsPtr = s.putF32(input.jointState);
      const colPtr = colliderCount > 0 ? s.putF32(input.colliders!) : s.nullPtr;
      const spPtr = s.putF32([input.dt, input.settleEps, ...(input.windDir ?? [1, 0, 0]), input.windStrength ?? 0, input.windTurbulence ?? 0, input.windPhase ?? 0, input.windPhaseStep ?? 0]);
      const qPtr = input.includeWorldQuats ? s.alloc(jointCount * 16) : s.nullPtr, sumPtr = s.alloc(16);
      const stepsExecuted = checkRc(call(
        "wasm_scene3d_settle_vrm_springbone_chains_f32",
        cmPtr, crPtr, chainCount, jpPtr, jsPtr, jointCount, colPtr, colliderCount, spPtr,
        input.maxSteps >>> 0, (input.startStepIndex ?? 0) >>> 0, (input.collisionIterations ?? 4) >>> 0,
        (input.windSeed ?? 1) | 0, qPtr, sumPtr,
      ), "settle_springbone");
      s.readF32Into(jsPtr, input.jointState);
      const summary = s.readF32(sumPtr, 2);
      return { stepsExecuted, maxDelta: summary[0]!, settled: summary[1]! >= 0.5, worldQuats: input.includeWorldQuats ? s.readF32(qPtr, jointCount * 4) : null };
    }),

    accumulateSparseMorphTargets: (basePositions, targetDeltas, weights, weightEps = 1e-5) => withFrame((s) => {
      const bPtr = s.putF32(basePositions), dPtr = s.putF32(targetDeltas), wPtr = s.putF32(weights), outPtr = s.alloc(basePositions.byteLength);
      const activeTargets = checkRc(call("wasm_scene3d_accumulate_sparse_morph_targets_simd", bPtr, basePositions.length, dPtr, wPtr, weights.length, weightEps, outPtr), "sparse_morph");
      return { positions: s.readF32(outPtr, basePositions.length), activeTargets };
    }),

    planVramResidencyActions: (input) => withFrame((s) => {
      const n = input.texBytes.length;
      const tbPtr = s.putU32(input.texBytes), dmPtr = s.putF32(input.distancesM), vfPtr = s.putU8(input.visibleFlags);
      const ltPtr = s.putU32(input.lastUsedTicks), pfPtr = s.putU8(input.pinnedFlags);
      const actPtr = s.alloc(Math.max(16, n)), savPtr = s.alloc(Math.max(16, n * 4)), totPtr = s.alloc(32);
      const budget = typeof input.budgetBytes === "bigint" ? input.budgetBytes : BigInt(Math.max(0, Math.trunc(input.budgetBytes)));
      const downgradedCount = checkRc(call("wasm_scene3d_plan_vram_residency_actions", tbPtr, dmPtr, vfPtr, ltPtr, pfPtr, n, input.currentTick >>> 0, budget, actPtr, savPtr, totPtr), "plan_vram");
      const totals = s.readU64(totPtr, 3);
      return { actions: s.readU8(actPtr, n), savedBytes: s.readU32(savPtr, n), initialBytes: totals[0]!, finalResidentBytes: totals[1]!, totalSavedBytes: totals[2]!, downgradedCount };
    }),

    stitchHaloTileRgba: (input) => withFrame((s) => {
      const tilePtr = s.putU8(input.tileRgba), dstPtr = s.putU8(input.dstRgba);
      const stitched = checkRc(call(
        "wasm_scene3d_stitch_halo_tile_rgba",
        tilePtr, input.tileWidth, input.tileHeight, input.cropX, input.cropY, input.copyWidth, input.copyHeight,
        dstPtr, input.fullWidth, input.fullHeight, input.dstX, input.dstY,
      ), "stitch_halo_tile");
      s.readU8Into(dstPtr, input.dstRgba);
      return stitched;
    }),

    dispose() {
      if (!disposed) {
        for (const listener of Array.from(disposeListeners)) {
          try { listener(); } catch { /* ignore listener cleanup error */ }
        }
        disposeListeners.clear();
        disposed = true;
        rawResetSlab();
        if (readyKernelSingleton === kernel) readyKernelSingleton = null;
      }
    },
  };

  if (options.registerReady) readyKernelSingleton = kernel;
  return kernel;
}

/** 준비된 3D WASM 가속 커널 싱글턴을 동기 조회한다(미로딩 시 `null`). */
export function getReadyScene3dWasmKernel(): Scene3dWasmKernel | null {
  return readyKernelSingleton;
}

/** 테스트·정리용으로 준비된 싱글턴 캐시를 재설정한다. */
export function resetScene3dWasmKernelCache(next: Scene3dWasmKernel | null = null): void {
  readyKernelSingleton = next;
  inflightPreload = null;
}

/** Memory64/WASM32 자동 협상 지연 로더(동시 호출 병합, 실패 시 `null` 반환으로 안전 폴백). */
export async function preloadScene3dWasmKernel(
  options: PreloadScene3dWasmOptions = {},
): Promise<Scene3dWasmKernel | null> {
  if (readyKernelSingleton) return readyKernelSingleton;
  if (inflightPreload) return inflightPreload;

  const task = (async (): Promise<Scene3dWasmKernel | null> => {
    const fetchImpl = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
    if (!fetchImpl) return null;

    const force = options.forceBackend ?? "auto";
    const want64 = force === "wasm64" || (force === "auto" && detectScene3dMemory64Support(options.validateFn));
    const candidates: Array<{ readonly url: string; readonly expectMemory64: boolean }> = [];
    if (want64) candidates.push({ url: options.wasm64Url ?? SCENE3D_WASM64_URL, expectMemory64: true });
    if (force !== "wasm64") candidates.push({ url: options.wasm32Url ?? SCENE3D_WASM32_URL, expectMemory64: false });

    for (const candidate of candidates) {
      try {
        const res = await fetchImpl(candidate.url);
        if (!res.ok) continue;
        const buf = new Uint8Array(await res.arrayBuffer());
        return await loadScene3dWasmKernelFromBytes(buf, {
          expectMemory64: candidate.expectMemory64,
          resolvedUrl: candidate.url,
          registerReady: true,
        });
      } catch {
        // 다음 후보(wasm32 폴백)로 안전 전환한다.
      }
    }
    return null;
  })();

  inflightPreload = task;
  try { return await task; } finally { inflightPreload = null; }
}
