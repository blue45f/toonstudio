/**
 * Zero-Copy 멀티스레드 워커 풀 전송 버퍼 유틸리티.
 *
 * - `navigator.hardwareConcurrency` 기반 안전 워커 풀 크기 산출
 * - 중복 없는 `Transferable` (`ArrayBuffer` 등) 수집 및 바이트 계측
 * - COOP/COEP `crossOriginIsolated` 환경 전용 `Atomics` 기반 `SharedArrayBuffer` 링버퍼
 */

const SAB_HEADER_INT32_COUNT = 4; // [writePos, readPos, capacityBytes, writesCount]
const SAB_HEADER_BYTES = SAB_HEADER_INT32_COUNT * 4;

/**
 * `navigator.hardwareConcurrency`에서 UI 메인 스레드 여유 코어를 남겨 안전한 워커 수를 계산한다.
 */
export function resolveOptimalWorkerPoolSize(options: {
  readonly hardwareConcurrency?: number;
  readonly maxWorkers?: number;
  readonly reserveMainThreadCores?: number;
} = {}): number {
  const navCores =
    typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
      ? navigator.hardwareConcurrency
      : 4;
  const rawCores = options.hardwareConcurrency ?? navCores;
  const safeCores = Number.isFinite(rawCores) && rawCores >= 1 ? Math.floor(rawCores) : 4;
  const reserve = Math.max(0, Math.floor(options.reserveMainThreadCores ?? (safeCores >= 8 ? 2 : 1)));
  const maxAllowed = Math.max(1, Math.floor(options.maxWorkers ?? 8));
  return Math.min(maxAllowed, Math.max(1, safeCores - reserve));
}

/**
 * 객체 그래프에서 중복 없는 Transferable `ArrayBuffer` 목록을 추출한다 (`SharedArrayBuffer` 제외).
 */
export function collectUniqueTransferableBuffers(
  value: unknown,
  explicit: readonly Transferable[] = [],
): Transferable[] {
  const seen = new Set<unknown>();
  const result: Transferable[] = [];
  const isSab = (candidate: unknown): boolean =>
    typeof SharedArrayBuffer === "function" && candidate instanceof SharedArrayBuffer;

  const pushUnique = (item: unknown): void => {
    if (!item || seen.has(item) || isSab(item)) return;
    if (
      item instanceof ArrayBuffer
      || (typeof MessagePort === "function" && item instanceof MessagePort)
      || (typeof OffscreenCanvas === "function" && item instanceof OffscreenCanvas)
      || (typeof ImageBitmap === "function" && item instanceof ImageBitmap)
    ) {
      seen.add(item);
      result.push(item as Transferable);
    }
  };

  for (const entry of explicit) {
    pushUnique(entry);
  }

  const visited = new Set<object>();
  const walk = (node: unknown, depth: number): void => {
    if (depth > 4 || !node || typeof node !== "object") return;
    if (visited.has(node)) return;
    visited.add(node);

    if (node instanceof ArrayBuffer) {
      pushUnique(node);
      return;
    }
    if (ArrayBuffer.isView(node)) {
      pushUnique(node.buffer);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    for (const val of Object.values(node as Record<string, unknown>)) {
      walk(val, depth + 1);
    }
  };

  walk(value, 0);
  return result;
}

export function measureTransferablesByteLength(transferables: readonly Transferable[]): number {
  let bytes = 0;
  for (const item of transferables) {
    if (item instanceof ArrayBuffer) {
      bytes += item.byteLength;
    }
  }
  return bytes;
}

/**
 * COOP/COEP `crossOriginIsolated` 환경에서 동작하는 경량 Atomics 기반 SharedArrayBuffer 링버퍼.
 */
export class SabByteRingBuffer {
  readonly buffer: SharedArrayBuffer;
  readonly capacityBytes: number;
  private readonly ctrl: Int32Array;
  private readonly data: Uint8Array;

  constructor(capacityBytes = 256 * 1024) {
    if (typeof SharedArrayBuffer !== "function") {
      throw new Error("SharedArrayBuffer is not available in this runtime");
    }
    this.capacityBytes = Math.max(1024, Math.floor(capacityBytes));
    this.buffer = new SharedArrayBuffer(SAB_HEADER_BYTES + this.capacityBytes);
    this.ctrl = new Int32Array(this.buffer, 0, SAB_HEADER_INT32_COUNT);
    this.data = new Uint8Array(this.buffer, SAB_HEADER_BYTES, this.capacityBytes);
    Atomics.store(this.ctrl, 0, 0);
    Atomics.store(this.ctrl, 1, 0);
    Atomics.store(this.ctrl, 2, this.capacityBytes);
    Atomics.store(this.ctrl, 3, 0);
  }

  usedBytes(): number {
    const writePos = Atomics.load(this.ctrl, 0);
    const readPos = Atomics.load(this.ctrl, 1);
    return Math.max(0, writePos - readPos);
  }

  write(bytes: Uint8Array): { readonly ok: boolean; readonly offset: number; readonly seq: number } {
    if (bytes.byteLength > this.capacityBytes) {
      return { ok: false, offset: 0, seq: 0 };
    }
    const writePos = Atomics.load(this.ctrl, 0);
    const readPos = Atomics.load(this.ctrl, 1);
    if (writePos - readPos + bytes.byteLength > this.capacityBytes) {
      return { ok: false, offset: 0, seq: 0 };
    }
    const startOffset = writePos % this.capacityBytes;
    const firstChunk = Math.min(bytes.byteLength, this.capacityBytes - startOffset);
    this.data.set(bytes.subarray(0, firstChunk), startOffset);
    if (firstChunk < bytes.byteLength) {
      this.data.set(bytes.subarray(firstChunk), 0);
    }
    Atomics.store(this.ctrl, 0, writePos + bytes.byteLength);
    const seq = Atomics.add(this.ctrl, 3, 1) + 1;
    return { ok: true, offset: startOffset, seq };
  }

  read(offset: number, byteLength: number): Uint8Array {
    const out = new Uint8Array(byteLength);
    const firstChunk = Math.min(byteLength, this.capacityBytes - offset);
    out.set(this.data.subarray(offset, offset + firstChunk), 0);
    if (firstChunk < byteLength) {
      out.set(this.data.subarray(0, byteLength - firstChunk), firstChunk);
    }
    return out;
  }

  release(byteLength: number): void {
    const readPos = Atomics.load(this.ctrl, 1);
    const writePos = Atomics.load(this.ctrl, 0);
    const nextRead = Math.min(writePos, readPos + Math.max(0, byteLength));
    Atomics.store(this.ctrl, 1, nextRead);
  }
}
