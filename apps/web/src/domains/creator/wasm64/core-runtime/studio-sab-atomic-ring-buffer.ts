/**
 * 64-byte Cache-Line Isolated Lock-Free SPSC `SharedArrayBuffer` + `Atomics` Ring Buffer
 * with automatic `Transferable ArrayBuffer` downgrade when `crossOriginIsolated === false`.
 */

export const STUDIO_SAB_CACHE_LINE_BYTES = 64 as const;
export const STUDIO_SAB_CONTROL_BYTES = 256 as const;
export const STUDIO_SAB_FRAME_ALIGNMENT = 8 as const;
export const STUDIO_SAB_RECORD_HEADER_BYTES = 16 as const;
export const STUDIO_SAB_WRAP_SENTINEL = 0xffffffff as const;

export const STUDIO_SAB_CONTROL_SLOTS = Object.freeze({
  writeHead: 0,
  readHead: 16,
  droppedFrames: 32,
  epoch: 48,
} as const);

export type StudioBinaryFrameKind =
  | "stylus-stroke"
  | "canvas-dirty-tile"
  | "crdt-delta"
  | "npu-tensor"
  | "story-embedding";

const FRAME_KIND_TO_CODE: Readonly<Record<StudioBinaryFrameKind, number>> = Object.freeze({
  "stylus-stroke": 1,
  "canvas-dirty-tile": 2,
  "crdt-delta": 3,
  "npu-tensor": 4,
  "story-embedding": 5,
});

const CODE_TO_FRAME_KIND: Readonly<Record<number, StudioBinaryFrameKind>> = Object.freeze({
  1: "stylus-stroke",
  2: "canvas-dirty-tile",
  3: "crdt-delta",
  4: "npu-tensor",
  5: "story-embedding",
});

export interface StudioZeroCopyFrameView {
  readonly kind: StudioBinaryFrameKind;
  readonly flags: number;
  readonly sequenceId: number;
  readonly checksumFnv1a: number;
  readonly payload: Uint8Array;
  readonly zeroCopyShared: boolean;
}

export interface StudioSabRingTelemetry {
  readonly capacityBytes: number;
  readonly usedBytes: number;
  readonly availableBytes: number;
  readonly droppedFrames: number;
  readonly epoch: number;
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 64 && (n & (n - 1)) === 0;
}

export function alignUp8(byteLength: number): number {
  const rem = byteLength & 7;
  return rem === 0 ? byteLength : byteLength + (8 - rem);
}

export function computeFnv1a32(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hash ^= bytes[i] ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function isSharedArrayBufferOperational(
  crossOriginIsolatedHint?: boolean,
): boolean {
  if (crossOriginIsolatedHint === false) {
    return false;
  }
  if (typeof SharedArrayBuffer !== "function" || typeof Atomics !== "object") {
    return false;
  }
  if (
    crossOriginIsolatedHint === undefined &&
    typeof globalThis === "object" &&
    "window" in globalThis &&
    "crossOriginIsolated" in globalThis &&
    (globalThis as { readonly crossOriginIsolated?: boolean }).crossOriginIsolated === false
  ) {
    return false;
  }
  try {
    const probe = new SharedArrayBuffer(STUDIO_SAB_CACHE_LINE_BYTES);
    const view = new Int32Array(probe);
    Atomics.store(view, 0, 1);
    return Atomics.load(view, 0) === 1;
  } catch {
    return false;
  }
}

export class StudioSabAtomicRingBuffer {
  private readonly sab: SharedArrayBuffer;
  private readonly control: Int32Array;
  private readonly dataBytes: Uint8Array;
  private readonly dataView: DataView;
  private readonly ringCapacityBytes: number;
  private readonly indexMask: number;

  private constructor(sab: SharedArrayBuffer, ringCapacityBytes: number) {
    this.sab = sab;
    this.control = new Int32Array(sab, 0, STUDIO_SAB_CONTROL_BYTES / 4);
    this.dataBytes = new Uint8Array(sab, STUDIO_SAB_CONTROL_BYTES, ringCapacityBytes);
    this.dataView = new DataView(sab, STUDIO_SAB_CONTROL_BYTES, ringCapacityBytes);
    this.ringCapacityBytes = ringCapacityBytes;
    this.indexMask = ringCapacityBytes - 1;
  }

  static create(ringCapacityBytes = 262_144): StudioSabAtomicRingBuffer {
    if (!isPowerOfTwo(ringCapacityBytes)) {
      throw new RangeError(
        `SharedArrayBuffer 링 용량(${ringCapacityBytes})은 64 이상의 2의 거듭제곱이어야 합니다.`,
      );
    }
    const totalBytes = STUDIO_SAB_CONTROL_BYTES + ringCapacityBytes;
    const sab = new SharedArrayBuffer(totalBytes);
    return new StudioSabAtomicRingBuffer(sab, ringCapacityBytes);
  }

  static attach(sab: SharedArrayBuffer): StudioSabAtomicRingBuffer {
    const ringCapacityBytes = sab.byteLength - STUDIO_SAB_CONTROL_BYTES;
    if (!isPowerOfTwo(ringCapacityBytes)) {
      throw new RangeError(
        `연결된 SharedArrayBuffer 데이터 영역(${ringCapacityBytes}B)이 유효한 2의 거듭제곱이 아닙니다.`,
      );
    }
    return new StudioSabAtomicRingBuffer(sab, ringCapacityBytes);
  }

  get sharedBuffer(): SharedArrayBuffer {
    return this.sab;
  }

  get capacityBytes(): number {
    return this.ringCapacityBytes;
  }

  telemetry(): StudioSabRingTelemetry {
    const writeHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead) >>> 0;
    const readHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead) >>> 0;
    const usedBytes = (writeHead - readHead) >>> 0;
    return Object.freeze({
      capacityBytes: this.ringCapacityBytes,
      usedBytes,
      availableBytes: Math.max(0, this.ringCapacityBytes - usedBytes),
      droppedFrames: Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.droppedFrames) >>> 0,
      epoch: Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.epoch) >>> 0,
    });
  }

  tryWriteFrame(
    kind: StudioBinaryFrameKind,
    payload: Uint8Array,
    sequenceId: number,
    flags = 0,
    recordDropOnFull = true,
  ): boolean {
    const recordBytes = alignUp8(STUDIO_SAB_RECORD_HEADER_BYTES + payload.byteLength);
    if (recordBytes > this.ringCapacityBytes - STUDIO_SAB_FRAME_ALIGNMENT) {
      throw new RangeError(
        `단일 프레임 크기(${recordBytes}B)가 링 버퍼 허용 상한(${this.ringCapacityBytes - 8}B)을 초과합니다.`,
      );
    }

    const writeHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead) >>> 0;
    const readHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead) >>> 0;
    const usedBytes = (writeHead - readHead) >>> 0;
    const freeBytes = this.ringCapacityBytes - usedBytes;

    const writeOffset = writeHead & this.indexMask;
    const tailRemaining = this.ringCapacityBytes - writeOffset;
    const needsWrap = tailRemaining < recordBytes;
    const requiredTotal = needsWrap ? tailRemaining + recordBytes : recordBytes;

    if (requiredTotal > freeBytes) {
      if (recordDropOnFull) {
        Atomics.add(this.control, STUDIO_SAB_CONTROL_SLOTS.droppedFrames, 1);
      }
      return false;
    }

    let targetOffset = writeOffset;
    let nextWriteHead = writeHead;

    if (needsWrap) {
      if (tailRemaining >= 4) {
        this.dataView.setUint32(writeOffset, STUDIO_SAB_WRAP_SENTINEL, true);
      }
      nextWriteHead = (writeHead + tailRemaining) >>> 0;
      targetOffset = 0;
    }

    const checksum = computeFnv1a32(payload);
    this.dataView.setUint32(targetOffset, payload.byteLength >>> 0, true);
    this.dataView.setUint8(targetOffset + 4, FRAME_KIND_TO_CODE[kind]);
    this.dataView.setUint8(targetOffset + 5, flags & 0xff);
    this.dataView.setUint16(targetOffset + 6, 0, true);
    this.dataView.setUint32(targetOffset + 8, sequenceId >>> 0, true);
    this.dataView.setUint32(targetOffset + 12, checksum, true);

    const payloadStart = targetOffset + STUDIO_SAB_RECORD_HEADER_BYTES;
    this.dataBytes.set(payload, payloadStart);
    const padStart = payloadStart + payload.byteLength;
    const recordEnd = targetOffset + recordBytes;
    for (let p = padStart; p < recordEnd; p += 1) {
      this.dataBytes[p] = 0;
    }

    nextWriteHead = (nextWriteHead + recordBytes) >>> 0;
    Atomics.store(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead, nextWriteHead | 0);
    Atomics.add(this.control, STUDIO_SAB_CONTROL_SLOTS.epoch, 1);
    Atomics.notify(this.control, STUDIO_SAB_CONTROL_SLOTS.epoch, 1);
    return true;
  }

  tryConsumeNextFrame<T>(visitor: (frame: StudioZeroCopyFrameView) => T): T | null {
    let readHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead) >>> 0;
    const writeHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead) >>> 0;
    if (readHead === writeHead) {
      return null;
    }

    let readOffset = readHead & this.indexMask;
    const tailRemaining = this.ringCapacityBytes - readOffset;

    if (tailRemaining < STUDIO_SAB_RECORD_HEADER_BYTES) {
      readHead = (readHead + tailRemaining) >>> 0;
      if (readHead === writeHead) {
        Atomics.store(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead, readHead | 0);
        return null;
      }
      readOffset = 0;
    } else {
      const markerOrLen = this.dataView.getUint32(readOffset, true);
      if (markerOrLen === STUDIO_SAB_WRAP_SENTINEL) {
        readHead = (readHead + tailRemaining) >>> 0;
        if (readHead === writeHead) {
          Atomics.store(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead, readHead | 0);
          return null;
        }
        readOffset = 0;
      }
    }

    const payloadLen = this.dataView.getUint32(readOffset, true);
    const kindCode = this.dataView.getUint8(readOffset + 4);
    const flags = this.dataView.getUint8(readOffset + 5);
    const sequenceId = this.dataView.getUint32(readOffset + 8, true);
    const declaredChecksum = this.dataView.getUint32(readOffset + 12, true);

    const kind = CODE_TO_FRAME_KIND[kindCode];
    if (!kind) {
      throw new Error(`알 수 없는 SAB 바이너리 프레임 종류 코드입니다: ${kindCode}`);
    }

    const recordBytes = alignUp8(STUDIO_SAB_RECORD_HEADER_BYTES + payloadLen);
    const payloadStart = readOffset + STUDIO_SAB_RECORD_HEADER_BYTES;
    const payloadSubarray = this.dataBytes.subarray(payloadStart, payloadStart + payloadLen);

    const computedChecksum = computeFnv1a32(payloadSubarray);
    if (computedChecksum !== declaredChecksum) {
      throw new Error(
        `SAB 프레임 FNV-1a 체크섬 불일치 (expected=0x${declaredChecksum.toString(16)}, computed=0x${computedChecksum.toString(16)})`,
      );
    }

    const output = visitor({
      kind,
      flags,
      sequenceId,
      checksumFnv1a: declaredChecksum,
      payload: payloadSubarray,
      zeroCopyShared: true,
    });

    const nextReadHead = (readHead + recordBytes) >>> 0;
    Atomics.store(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead, nextReadHead | 0);
    return output;
  }

  async waitForFrameAsync(timeoutMs = 16): Promise<"ready" | "timed-out"> {
    const readHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead) >>> 0;
    const writeHead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead) >>> 0;
    if (readHead !== writeHead) {
      return "ready";
    }
    const observedEpoch = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.epoch);
    const atomicsWithWaitAsync = Atomics as typeof Atomics & {
      waitAsync?: (
        typedArray: Int32Array,
        index: number,
        value: number,
        timeout?: number,
      ) => {
        readonly async: boolean;
        readonly value: Promise<"ok" | "not-equal" | "timed-out"> | "ok" | "not-equal" | "timed-out";
      };
    };

    if (typeof atomicsWithWaitAsync.waitAsync === "function") {
      const waitRes = atomicsWithWaitAsync.waitAsync(
        this.control,
        STUDIO_SAB_CONTROL_SLOTS.epoch,
        observedEpoch,
        timeoutMs,
      );
      if (!waitRes.async) {
        return waitRes.value === "timed-out" ? "timed-out" : "ready";
      }
      // Keep Node/worker event loop active while V8 futex promise settles.
      const keepAliveTimer = setTimeout(() => {}, Math.max(1, timeoutMs + 5));
      try {
        const outcome = await waitRes.value;
        return outcome === "timed-out" ? "timed-out" : "ready";
      } finally {
        clearTimeout(keepAliveTimer);
      }
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, Math.min(1, Math.max(0, timeoutMs)));
    });
    const nextRead = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.readHead) >>> 0;
    const nextWrite = Atomics.load(this.control, STUDIO_SAB_CONTROL_SLOTS.writeHead) >>> 0;
    return nextRead !== nextWrite ? "ready" : "timed-out";
  }
}

export type StudioTransportMode = "shared-array-buffer" | "transferable-array-buffer";

export interface StudioTransferableFrameEnvelope {
  readonly kind: StudioBinaryFrameKind;
  readonly flags: number;
  readonly sequenceId: number;
  readonly checksumFnv1a: number;
  readonly detachedBuffer: ArrayBuffer;
}

export interface StudioMessagePortLike {
  postMessage(message: StudioTransferableFrameEnvelope, transfer: Transferable[]): void;
  onmessage: ((event: { readonly data: StudioTransferableFrameEnvelope }) => void) | null;
}

export interface StudioZeroCopyTransportOptions {
  readonly ringCapacityBytes?: number;
  readonly crossOriginIsolated?: boolean;
  readonly fallbackPort?: StudioMessagePortLike;
}

export class StudioZeroCopyTransportChannel {
  readonly mode: StudioTransportMode;
  private readonly sabRing: StudioSabAtomicRingBuffer | null;
  private readonly fallbackPort: StudioMessagePortLike | null;
  private readonly localFallbackQueue: Array<StudioTransferableFrameEnvelope | undefined> = [];
  private fallbackReadHead = 0;

  constructor(options: StudioZeroCopyTransportOptions = {}) {
    if (isSharedArrayBufferOperational(options.crossOriginIsolated)) {
      this.mode = "shared-array-buffer";
      this.sabRing = StudioSabAtomicRingBuffer.create(options.ringCapacityBytes ?? 262_144);
      this.fallbackPort = null;
    } else {
      this.mode = "transferable-array-buffer";
      this.sabRing = null;
      this.fallbackPort = options.fallbackPort ?? null;
      if (this.fallbackPort) {
        this.fallbackPort.onmessage = (event) => {
          this.localFallbackQueue.push(event.data);
        };
      }
    }
  }

  get sharedRingBuffer(): StudioSabAtomicRingBuffer | null {
    return this.sabRing;
  }

  sendFrame(
    kind: StudioBinaryFrameKind,
    payload: Uint8Array,
    sequenceId: number,
    flags = 0,
  ): boolean {
    if (this.sabRing) {
      return this.sabRing.tryWriteFrame(kind, payload, sequenceId, flags);
    }

    const checksumFnv1a = computeFnv1a32(payload);
    let detachedBuffer: ArrayBuffer;
    if (
      payload.buffer instanceof ArrayBuffer &&
      payload.byteOffset === 0 &&
      payload.byteLength === payload.buffer.byteLength
    ) {
      detachedBuffer = payload.buffer;
    } else {
      const tight = new Uint8Array(payload.byteLength);
      tight.set(payload);
      detachedBuffer = tight.buffer;
    }

    const envelope: StudioTransferableFrameEnvelope = {
      kind,
      flags,
      sequenceId,
      checksumFnv1a,
      detachedBuffer,
    };

    if (this.fallbackPort) {
      this.fallbackPort.postMessage(envelope, [detachedBuffer]);
    } else {
      this.localFallbackQueue.push(envelope);
    }
    return true;
  }

  consumeNextFrame<T>(visitor: (frame: StudioZeroCopyFrameView) => T): T | null {
    if (this.sabRing) {
      return this.sabRing.tryConsumeNextFrame(visitor);
    }
    if (this.fallbackReadHead >= this.localFallbackQueue.length) {
      return null;
    }
    const next = this.localFallbackQueue[this.fallbackReadHead];
    this.localFallbackQueue[this.fallbackReadHead] = undefined;
    this.fallbackReadHead += 1;
    if (this.fallbackReadHead >= this.localFallbackQueue.length) {
      this.localFallbackQueue.length = 0;
      this.fallbackReadHead = 0;
    } else if (this.fallbackReadHead >= 64 && this.fallbackReadHead * 2 >= this.localFallbackQueue.length) {
      this.localFallbackQueue.splice(0, this.fallbackReadHead);
      this.fallbackReadHead = 0;
    }
    if (!next) {
      return null;
    }
    const payload = new Uint8Array(next.detachedBuffer);
    const computed = computeFnv1a32(payload);
    if (computed !== next.checksumFnv1a) {
      throw new Error("Transferable 폴백 프레임 FNV-1a 체크섬 불일치가 감지되었습니다.");
    }
    return visitor({
      kind: next.kind,
      flags: next.flags,
      sequenceId: next.sequenceId,
      checksumFnv1a: next.checksumFnv1a,
      payload,
      zeroCopyShared: false,
    });
  }
}
