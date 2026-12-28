/**
 * `studio-wasm64-scene3d-kernels` (`memory64` `flags=0x04` + `wasm32` `flags=0x00`) 지연 로더.
 *
 * - `WebAssembly.validate(MINIMAL_WASM64_PROBE_MODULE)`로 Memory64 지원 여부를 판별해
 *   `wasm64` 우선 로드 → `wasm32` 폴백을 자동 협상한다.
 * - `BigInt`/`number` 포인터 폭 차이를 내부 어댑터에 격리해 5대 3D 커널을 고수준 TypedArray 메서드로 노출한다.
 * - `getReadyScene3dWasmKernel()`은 렌더 루프에서 동기 0-비용으로 준비된 커널을 반환한다.
 */

import { fetchAndInstantiateWasmUrl } from "../runtime-bridge/wasm64-fetch-instance";
import {
  MINIMAL_WASM64_PROBE_MODULE,
  SCENE3D_CULL_FLAG,
  SCENE3D_DECODE_FLAG,
  SCENE3D_KERNELS_EXPECTED_ABI,
  SCENE3D_KERNELS_EXPECTED_CAPABILITIES,
  SCENE3D_LIFT3D_EXPORT_NAME,
  SCENE3D_LT_FUSED_EXPORT_NAME,
  SCENE3D_REQUIRED_EXPORTS,
  SCENE3D_SCREENTONE_PATTERN,
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME,
  SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME,
  SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  SCENE3D_WASM_MEMORY64_FLAG,
} from "./scene3d-wasm64-constants";
import type {
  LoadScene3dWasmBytesOptions,
  PreloadScene3dWasmOptions,
  Scene3dRawWasmFn,
  Scene3dRgbaBytes,
  Scene3dWasmKernel,
  Scene3dWasmKernelMetadata,
  Scene3dWasmRawAccess,
} from "./scene3d-wasm64-types";

export {
  MINIMAL_WASM64_PROBE_MODULE,
  SCENE3D_ARCH_ROLE,
  SCENE3D_CULL_FLAG,
  SCENE3D_DECODE_FLAG,
  SCENE3D_KERNELS_EXPECTED_ABI,
  SCENE3D_KERNELS_EXPECTED_CAPABILITIES,
  SCENE3D_LIFT3D_EXPORT_NAME,
  SCENE3D_LIFT3D_FLAG,
  SCENE3D_LIFT3D_PARAMS_LEN,
  SCENE3D_LIFT3D_PROFILE,
  SCENE3D_LIFT3D_SUMMARY_LEN,
  SCENE3D_LT_FUSED_EXPORT_NAME,
  SCENE3D_LT_FUSED_FLAG,
  SCENE3D_LT_FUSED_PARAMS_LEN,
  SCENE3D_REQUIRED_EXPORTS,
  SCENE3D_SCREENTONE_PATTERN,
  SCENE3D_SCULPT_MODE,
  SCENE3D_SYMMETRY_AXIS,
  SCENE3D_TONE_MODE,
  SCENE3D_VRAM_ACTION,
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME,
  SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME,
  SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  SCENE3D_WASM_MEMORY64_FLAG,
} from "./scene3d-wasm64-constants";
export type {
  LoadScene3dWasmBytesOptions,
  PreloadScene3dWasmOptions,
  Scene3dBvhRaycastResult,
  Scene3dCelScreentoneInput,
  Scene3dCelScreentoneResult,
  Scene3dDecodeDepthAndLumaInput,
  Scene3dDecodeDepthAndLumaResult,
  Scene3dFlatBvh,
  Scene3dFrustumCutawayInput,
  Scene3dFrustumCutawayResult,
  Scene3dLift3dProfileCode,
  Scene3dLiveInkGbufferInput,
  Scene3dLiveInkGbufferResult,
  Scene3dRawWasmFn,
  Scene3dRgbaBytes,
  Scene3dScreentonePatternCode,
  Scene3dSculptDeformInput,
  Scene3dSculptModeCode,
  Scene3dSkpDedupResult,
  Scene3dSparseMorphResult,
  Scene3dStitchHaloTileInput,
  Scene3dToneModeCode,
  Scene3dVec3,
  Scene3dVramPlanInput,
  Scene3dVramPlanResult,
  Scene3dVrmSpringBoneInput,
  Scene3dVrmSpringBoneResult,
  Scene3dWasmBackend,
  Scene3dWasmKernel,
  Scene3dWasmKernelMetadata,
  Scene3dWasmRawAccess,
  Scene3dWeldVerticesResult,
} from "./scene3d-wasm64-types";

type WasmPtr = number | bigint;
type RawWasmFn = (...args: WasmPtr[]) => WasmPtr | void;

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;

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
  return finalizeScene3dWasmInstance(instance, memInfo, bytes.byteLength, options);
}

function finalizeScene3dWasmInstance(
  instance: WebAssembly.Instance,
  memInfo: { readonly flags: number; readonly isMemory64: boolean } | null,
  wasmByteLength: number,
  options: LoadScene3dWasmBytesOptions = {},
): Scene3dWasmKernel {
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
  if (memInfo && memory64Active !== memInfo.isMemory64) throw new Error(`포인터 폭(${pointerBits}) 불일치`);
  if (options.expectMemory64 !== undefined && memory64Active !== options.expectMemory64) {
    throw new Error(`포인터 폭(${pointerBits}) 불일치: expected memory64=${String(options.expectMemory64)}`);
  }
  const resolvedFlags = memInfo ? memInfo.flags : (memory64Active ? SCENE3D_WASM_MEMORY64_FLAG : 0);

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
    memory64Active, memoryFlags: resolvedFlags, abiVersion, capabilities,
    wasmByteLength, resolvedUrl: options.resolvedUrl ?? null,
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
      if (input.outDepth && input.outDepth.length !== px) {
        throw new RangeError("outDepth 버퍼 길이가 픽셀 수와 일치하지 않습니다.");
      }
      if (input.outLuma && input.outLuma.length !== px) {
        throw new RangeError("outLuma 버퍼 길이가 픽셀 수와 일치하지 않습니다.");
      }
      if (input.depthRgba && input.colorRgba && input.outDepth && input.outLuma) {
        const dStart = input.outDepth.byteOffset;
        const dEnd = dStart + input.outDepth.byteLength;
        const lStart = input.outLuma.byteOffset;
        const lEnd = lStart + input.outLuma.byteLength;
        if (input.outDepth === input.outLuma || (input.outDepth.buffer === input.outLuma.buffer && dStart < lEnd && lStart < dEnd)) {
          throw new RangeError("outDepth와 outLuma 버퍼는 동일하거나 바이트 범위가 겹칠 수 없습니다.");
        }
      }
      const dInPtr = input.depthRgba ? s.putU8(input.depthRgba) : s.nullPtr;
      const cInPtr = input.colorRgba ? s.putU8(input.colorRgba) : s.nullPtr;
      const dOutPtr = input.depthRgba ? s.alloc(px * 4) : s.nullPtr;
      const lOutPtr = input.colorRgba ? s.alloc(px * 4) : s.nullPtr;
      const flipFlags = (input.flipDepthY ? SCENE3D_DECODE_FLAG.FlipDepthY : 0) | (input.flipColorY ? SCENE3D_DECODE_FLAG.FlipColorY : 0);
      const pixelCount = checkRc(call("wasm_scene3d_decode_three_rgba_depth_and_luma", input.width, input.height, dInPtr, cInPtr, flipFlags, dOutPtr, lOutPtr), "decode_depth_luma");
      let depth: Float32Array | null = null;
      if (input.depthRgba) {
        if (input.outDepth) { s.readF32Into(dOutPtr, input.outDepth); depth = input.outDepth; }
        else depth = s.readF32(dOutPtr, px);
      }
      let luma: Float32Array | null = null;
      if (input.colorRgba) {
        if (input.outLuma) { s.readF32Into(lOutPtr, input.outLuma); luma = input.outLuma; }
        else luma = s.readF32(lOutPtr, px);
      }
      return { depth, luma, pixelCount };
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
      const { tileWidth, tileHeight, cropX, cropY, copyWidth, copyHeight, fullWidth, fullHeight, dstX, dstY, tileRgba, dstRgba } = input;
      if (
        !Number.isSafeInteger(tileWidth) || !Number.isSafeInteger(tileHeight) || tileWidth <= 0 || tileHeight <= 0
        || !Number.isSafeInteger(fullWidth) || !Number.isSafeInteger(fullHeight) || fullWidth <= 0 || fullHeight <= 0
        || !Number.isSafeInteger(cropX) || !Number.isSafeInteger(cropY) || cropX < 0 || cropY < 0
        || !Number.isSafeInteger(copyWidth) || !Number.isSafeInteger(copyHeight) || copyWidth < 0 || copyHeight < 0
        || !Number.isSafeInteger(dstX) || !Number.isSafeInteger(dstY) || dstX < 0 || dstY < 0
        || tileRgba.byteLength !== tileWidth * tileHeight * 4 || dstRgba.byteLength !== fullWidth * fullHeight * 4
        || cropX + copyWidth > tileWidth || cropY + copyHeight > tileHeight
        || dstX + copyWidth > fullWidth || dstY + copyHeight > fullHeight
      ) {
        throw new Error("scene3d WASM 커널 호출 실패(stitch_halo_tile): invalid bounds");
      }
      if (copyWidth === 0 || copyHeight === 0) return 0;
      const stripStart = dstY * fullWidth * 4;
      const rowStrip = dstRgba.subarray(stripStart, stripStart + copyHeight * fullWidth * 4);
      const tilePtr = s.putU8(tileRgba), dstPtr = s.putU8(rowStrip);
      const stitched = checkRc(call(
        "wasm_scene3d_stitch_halo_tile_rgba",
        tilePtr, tileWidth, tileHeight, cropX, cropY, copyWidth, copyHeight,
        dstPtr, fullWidth, copyHeight, dstX, 0,
      ), "stitch_halo_tile");
      s.readU8Into(dstPtr, rowStrip);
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
        const fetched = await fetchAndInstantiateWasmUrl(candidate.url, fetchImpl);
        const memInfo = fetched.binaryBytes ? inspectScene3dWasmMemoryFlags(fetched.binaryBytes) : null;
        if (memInfo && memInfo.isMemory64 !== candidate.expectMemory64) {
          throw new Error(`WASM 메모리 폭 불일치: expected memory64=${String(candidate.expectMemory64)}, flags=0x${memInfo.flags.toString(16)}`);
        }
        return finalizeScene3dWasmInstance(fetched.instance, memInfo, fetched.byteLength, {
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
