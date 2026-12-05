/**
 * `@toonstudio/studio-brush-platform` 내추럴 미디어(만화 딥펜·유화 임파스토) 및
 * 2D↔3D Linked-Ink 바리센트릭 평가기 전용 Native `wasm64` (`memory64`, `i64` 포인터) 가속기.
 */

import { BRUSH_WASM_MEMORY64_FLAG } from "./wasm64-brush-kernel-bridge";

export interface StudioBrushNaturalMediaWasm64 {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly stepDipPenNibFlex: (
    state2: Float32Array,
    pressure: number,
    dtMs: number,
    spec7: readonly [number, number, number, number, number, number, number],
  ) => readonly [number, number, number, number];
  readonly evaluateDipPenRailroading: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    crossPos: number,
  ) => readonly [number, number, number, number];
  readonly sampleDipPenCrossSection: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    samples: number,
  ) => Float32Array;
  readonly oilDepositWindow: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    dep: Float32Array,
    color: readonly [number, number, number],
    mixing: number,
  ) => void;
  readonly oilPushWindow: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    amount: Float32Array,
    dirX: Int8Array,
    dirY: Int8Array,
    mixing: number,
  ) => void;
  readonly oilScrapePaletteKnife: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    params7: readonly [number, number, number, number, number, number, number],
  ) => void;
  readonly oilStepBinghamLeveling: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    params4: readonly [number, number, number, number],
  ) => number;
  readonly oilComputeReliefNormals: (
    width: number,
    heightPx: number,
    height: Float32Array,
    reliefScale: number,
  ) => Float32Array;
  readonly projectWorldPointScreen: (
    worldPos: readonly [number, number, number],
    camera14: readonly number[],
  ) => readonly [number, number, number, number];
  readonly evaluateLinkedInkBatch: (
    triangles9: Float64Array,
    anchors8: Float64Array,
    camera16: Float64Array,
  ) => { readonly samples7: Float64Array; readonly summary8: Float64Array; readonly validCount: number };
  readonly dispose: () => void;
}

let activeNaturalMediaWasm64: StudioBrushNaturalMediaWasm64 | null = null;

export function registerStudioBrushNaturalMediaWasm64(
  instance: StudioBrushNaturalMediaWasm64 | null,
): void {
  activeNaturalMediaWasm64 = instance;
}

export function getStudioBrushNaturalMediaWasm64(): StudioBrushNaturalMediaWasm64 | null {
  return activeNaturalMediaWasm64;
}

function inspectIsMemory64(bytes: Uint8Array): boolean {
  if (
    bytes.byteLength < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    return false;
  }
  const readLeb = (start: number): readonly [number, number] | null => {
    let val = 0;
    let shift = 0;
    let pos = start;
    while (pos < bytes.byteLength && shift < 35) {
      const b = bytes[pos] ?? 0;
      pos += 1;
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return [val >>> 0, pos];
      shift += 7;
    }
    return null;
  };
  let offset = 8;
  while (offset < bytes.byteLength) {
    const sid = bytes[offset] ?? 0;
    offset += 1;
    const sz = readLeb(offset);
    if (!sz) break;
    const [secSize, payloadStart] = sz;
    if (sid === 5) {
      const cnt = readLeb(payloadStart);
      if (cnt && cnt[0] >= 1) {
        const fl = readLeb(cnt[1]);
        if (fl) return (fl[0] & BRUSH_WASM_MEMORY64_FLAG) === BRUSH_WASM_MEMORY64_FLAG;
      }
    }
    offset = payloadStart + secSize;
  }
  return false;
}

export async function createStudioBrushNaturalMediaWasm64FromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: { readonly autoRegister?: boolean } = {},
): Promise<StudioBrushNaturalMediaWasm64> {
  const view =
    wasmBytes instanceof Uint8Array
      ? new Uint8Array(wasmBytes)
      : new Uint8Array(wasmBytes.slice(0));
  const isMem64 = inspectIsMemory64(view);
  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  const exp = instance.exports as Record<string, unknown>;
  if (
    !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" ||
    typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_dip_pen_nib_flex_batch !== "function" ||
    typeof exp.wasm_impasto_oil_deposit_and_push !== "function" ||
    typeof exp.wasm_linked_ink_barycentric_eval !== "function"
  ) {
    throw new Error("유효한 내추럴 미디어 Wasm64 확장 스위트 시그니처가 아니에요");
  }

  const memory = exp.memory;
  const rawAlloc = exp.wasm_alloc as (len: number | bigint) => number | bigint;
  const rawFree = exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void;
  const ptrArg = (p: number): number | bigint => (isMem64 ? BigInt(p) : p >>> 0);

  let disposed = false;
  const withScope = <T>(
    fn: (
      allocF32: (src: Float32Array | readonly number[]) => number,
      zeroF32: (count: number) => number,
      allocF64: (src: Float64Array | readonly number[]) => number,
      zeroF64: (count: number) => number,
      allocU8: (src: Uint8Array) => number,
    ) => T,
  ): T => {
    if (disposed) throw new Error("해제된 내추럴 미디어 Wasm64 가속기예요");
    const pairs: [number, number][] = [];
    const allocRaw = (bytes: number): number => {
      if (bytes <= 0) return 0;
      const r = rawAlloc(isMem64 ? BigInt(bytes) : bytes >>> 0);
      const p = typeof r === "bigint" ? Number(r) : r >>> 0;
      if (!Number.isSafeInteger(p) || p <= 0) {
        throw new Error(`Wasm64 선형 메모리 할당 실패 (${bytes} B)`);
      }
      pairs.push([p, bytes]);
      return p;
    };
    try {
      return fn(
        (src) => {
          const p = allocRaw(src.length * 4);
          if (p > 0) new Float32Array(memory.buffer, p, src.length).set(src);
          return p;
        },
        (count) => allocRaw(count * 4),
        (src) => {
          const p = allocRaw(src.length * 8);
          if (p > 0) new Float64Array(memory.buffer, p, src.length).set(src);
          return p;
        },
        (count) => allocRaw(count * 8),
        (src) => {
          const p = allocRaw(src.length);
          if (p > 0) new Uint8Array(memory.buffer, p, src.length).set(src);
          return p;
        },
      );
    } finally {
      while (pairs.length > 0) {
        const pair = pairs.pop();
        if (pair) rawFree(ptrArg(pair[0]), isMem64 ? BigInt(pair[1]) : pair[1] >>> 0);
      }
    }
  };

  const fnFlex = exp.wasm_dip_pen_nib_flex_batch as (...a: (number | bigint)[]) => number;
  const fnRail = exp.wasm_dip_pen_railroad_lut as (...a: (number | bigint)[]) => number;
  const fnOilOp = exp.wasm_impasto_oil_deposit_and_push as (...a: (number | bigint)[]) => number;
  const fnBingham = exp.wasm_impasto_bingham_and_normals as (...a: (number | bigint)[]) => number;
  const fnProj = exp.wasm_project_world_points_screen as (...a: (number | bigint)[]) => number;
  const fnLink = exp.wasm_linked_ink_barycentric_eval as (...a: (number | bigint)[]) => number;

  const runOilMutation = (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    invoke: (
      n: number,
      hP: number,
      bP: number,
      wP: number,
      rP: number,
      gP: number,
      blP: number,
      allocF32: (s: Float32Array | readonly number[]) => number,
      zeroF32: (c: number) => number,
      allocU8: (s: Uint8Array) => number,
    ) => number,
  ): number =>
    withScope((allocF32, zeroF32, _a64, _z64, allocU8) => {
      const n = width * heightPx;
      const hP = allocF32(height.subarray(0, n));
      const bP = allocF32(base.subarray(0, n));
      const wP = allocF32(wet.subarray(0, n));
      const rP = allocF32(cr.subarray(0, n));
      const gP = allocF32(cg.subarray(0, n));
      const blP = allocF32(cb.subarray(0, n));
      const ret = invoke(n, hP, bP, wP, rP, gP, blP, allocF32, zeroF32, allocU8);
      height.set(new Float32Array(memory.buffer, hP, n), 0);
      wet.set(new Float32Array(memory.buffer, wP, n), 0);
      cr.set(new Float32Array(memory.buffer, rP, n), 0);
      cg.set(new Float32Array(memory.buffer, gP, n), 0);
      cb.set(new Float32Array(memory.buffer, blP, n), 0);
      return ret;
    });

  const accel: StudioBrushNaturalMediaWasm64 = {
    addressBits: isMem64 ? 64 : 32,
    memory64Active: isMem64,

    stepDipPenNibFlex: (state2, pressure, dtMs, spec7) =>
      withScope((allocF32, zeroF32) => {
        const stP = allocF32(state2.subarray(0, 2));
        const prP = allocF32([pressure]);
        const dtP = allocF32([dtMs]);
        const spP = allocF32(spec7);
        const outP = zeroF32(4);
        const rc = fnFlex(ptrArg(stP), ptrArg(prP), ptrArg(dtP), 1, ptrArg(spP), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_dip_pen_nib_flex_batch 오류: ${rc}`);
        state2.set(new Float32Array(memory.buffer, stP, 2), 0);
        const o = new Float32Array(memory.buffer, outP, 4);
        return [o[0] ?? 0, o[1] ?? 0.05, o[2] ?? 0.025, o[3] ?? 0.025];
      }),

    evaluateDipPenRailroading: (nibGap, gapMax, railroadThresholdRatio, crossPos) =>
      withScope((_a, zeroF32) => {
        const metaP = zeroF32(4);
        const rc = fnRail(nibGap, gapMax, railroadThresholdRatio, crossPos, 0, ptrArg(0), ptrArg(metaP));
        if (rc < 0) throw new Error(`wasm_dip_pen_railroad_lut 오류: ${rc}`);
        const m = new Float32Array(memory.buffer, metaP, 4);
        return [m[0] ?? 0, m[1] ?? 1, m[2] ?? 1, m[3] ?? 1];
      }),

    sampleDipPenCrossSection: (nibGap, gapMax, railroadThresholdRatio, samples) =>
      withScope((_a, zeroF32) => {
        const count = Math.max(3, Math.floor(samples));
        const lutP = zeroF32(count);
        const rc = fnRail(nibGap, gapMax, railroadThresholdRatio, 0, count >>> 0, ptrArg(lutP), ptrArg(0));
        if (rc < 0) throw new Error(`wasm_dip_pen_railroad_lut 오류: ${rc}`);
        return new Float32Array(memory.buffer, lutP, count).slice();
      }),

    oilDepositWindow: (width, heightPx, height, base, wet, cr, cg, cb, dep, color, mixing) => {
      runOilMutation(width, heightPx, height, base, wet, cr, cg, cb, (n, hP, bP, wP, rP, gP, blP, allocF32) => {
        const paddedDep = dep.length >= n ? dep.subarray(0, n) : (() => {
          const tmp = new Float32Array(n);
          tmp.set(dep);
          return tmp;
        })();
        const depP = allocF32(paddedDep);
        const parP = allocF32([color[0], color[1], color[2], mixing]);
        const rc = fnOilOp(0, width >>> 0, heightPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(depP), ptrArg(0), ptrArg(parP));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(0) 오류: ${rc}`);
        return rc;
      });
    },

    oilPushWindow: (width, heightPx, height, base, wet, cr, cg, cb, amount, dirX, dirY, mixing) => {
      runOilMutation(width, heightPx, height, base, wet, cr, cg, cb, (n, hP, bP, wP, rP, gP, blP, allocF32, _z, allocU8) => {
        const amtP = allocF32(amount.subarray(0, n));
        const dirPacked = new Uint8Array(n * 2);
        dirPacked.set(new Uint8Array(dirX.buffer, dirX.byteOffset, n), 0);
        dirPacked.set(new Uint8Array(dirY.buffer, dirY.byteOffset, n), n);
        const dirP = allocU8(dirPacked);
        const parP = allocF32([mixing]);
        const rc = fnOilOp(1, width >>> 0, heightPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(amtP), ptrArg(dirP), ptrArg(parP));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(1) 오류: ${rc}`);
        return rc;
      });
    },

    oilScrapePaletteKnife: (width, heightPx, height, base, wet, cr, cg, cb, params7) => {
      runOilMutation(width, heightPx, height, base, wet, cr, cg, cb, (_n, hP, bP, wP, rP, gP, blP, allocF32) => {
        const parP = allocF32(params7);
        const rc = fnOilOp(2, width >>> 0, heightPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(0), ptrArg(0), ptrArg(parP));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(2) 오류: ${rc}`);
        return rc;
      });
    },

    oilStepBinghamLeveling: (width, heightPx, height, base, wet, cr, cg, cb, params4) =>
      runOilMutation(width, heightPx, height, base, wet, cr, cg, cb, (_n, hP, bP, wP, rP, gP, blP, allocF32, zeroF32) => {
        const parP = allocF32(params4);
        const outP = zeroF32(1);
        const rc = fnBingham(0, width >>> 0, heightPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(parP), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_impasto_bingham_and_normals(0) 오류: ${rc}`);
        return new Float32Array(memory.buffer, outP, 1)[0] ?? 0;
      }),

    oilComputeReliefNormals: (width, heightPx, height, reliefScale) =>
      withScope((allocF32, zeroF32) => {
        const n = width * heightPx;
        const hP = allocF32(height.subarray(0, n));
        const parP = allocF32([reliefScale]);
        const outP = zeroF32(n * 3);
        const rc = fnBingham(1, width >>> 0, heightPx >>> 0, ptrArg(hP), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(parP), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_impasto_bingham_and_normals(1) 오류: ${rc}`);
        return new Float32Array(memory.buffer, outP, n * 3).slice();
      }),

    projectWorldPointScreen: (worldPos, camera14) =>
      withScope((_a32, _z32, allocF64, zeroF64) => {
        const ptP = allocF64(worldPos);
        const camP = allocF64(camera14);
        const outP = zeroF64(4);
        const rc = fnProj(ptrArg(ptP), 1, ptrArg(camP), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_project_world_points_screen 오류: ${rc}`);
        const o = new Float64Array(memory.buffer, outP, 4);
        return [o[0] ?? 0, o[1] ?? 0, o[2] ?? 0.1, o[3] ?? 0];
      }),

    evaluateLinkedInkBatch: (triangles9, anchors8, camera16) =>
      withScope((_a32, _z32, allocF64, zeroF64) => {
        const triCnt = Math.floor(triangles9.length / 9);
        const ancCnt = Math.floor(anchors8.length / 8);
        const triP = triCnt > 0 ? allocF64(triangles9) : 0;
        const ancP = ancCnt > 0 ? allocF64(anchors8) : 0;
        const camP = allocF64(camera16);
        const smpP = ancCnt > 0 ? zeroF64(ancCnt * 7) : 0;
        const sumP = zeroF64(8);
        const validCount = fnLink(ptrArg(triP), triCnt >>> 0, ptrArg(ancP), ancCnt >>> 0, ptrArg(camP), ptrArg(smpP), ptrArg(sumP));
        if (validCount < 0) throw new Error(`wasm_linked_ink_barycentric_eval 오류: ${validCount}`);
        return {
          samples7: validCount > 0 ? new Float64Array(memory.buffer, smpP, validCount * 7).slice() : new Float64Array(0),
          summary8: new Float64Array(memory.buffer, sumP, 8).slice(),
          validCount,
        };
      }),

    dispose() {
      disposed = true;
      if (activeNaturalMediaWasm64 === accel) {
        activeNaturalMediaWasm64 = null;
      }
    },
  };

  if (options.autoRegister) {
    activeNaturalMediaWasm64 = accel;
  }
  return accel;
}
