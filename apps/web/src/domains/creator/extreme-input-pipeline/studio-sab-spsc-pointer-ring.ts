/**
 * 64바이트 캐시라인 정렬 SharedArrayBuffer SPSC Atomics 포인터 링버퍼 및 Zero-VDOM HUD 브리지.
 * - Line 0 (0..63B): 메인 스레드 전용 writeIndex, droppedCount, strokeEpoch.
 * - Line 1 (64..127B): 워커 전용 readIndex, workerPhase.
 * - Line 2 (128..191B): 워커 -> 메인 스레드 Zero-VDOM HUD 및 WGSL 렌더 텔레메트리.
 * - Ring Slots (192B..): 2의 거듭제곱 용량 64바이트 포인터 슬롯 (단일 Atomics 배치 펜스).
 */

export const CACHE_LINE_BYTES = 64 as const;
export const PRODUCER_LINE_BYTE_OFFSET = 0 as const;
export const CONSUMER_LINE_BYTE_OFFSET = 64 as const;
export const HUD_LINE_BYTE_OFFSET = 128 as const;
export const RING_SLOTS_BYTE_OFFSET = 192 as const;
export const POINTER_SLOT_BYTES = 64 as const;

export const SPSC_EVT_POINTER_DOWN = 1 as const;
export const SPSC_EVT_COALESCED_MOVE = 2 as const;
export const SPSC_EVT_PREDICTED_MOVE = 3 as const;
export const SPSC_EVT_POINTER_UP = 4 as const;
export const SPSC_EVT_POINTER_CANCEL = 5 as const;

export type SpscPointerEventKind =
  | typeof SPSC_EVT_POINTER_DOWN
  | typeof SPSC_EVT_COALESCED_MOVE
  | typeof SPSC_EVT_PREDICTED_MOVE
  | typeof SPSC_EVT_POINTER_UP
  | typeof SPSC_EVT_POINTER_CANCEL;

export interface NativePointerSampleLike {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist?: number;
  readonly timeStamp: number;
  readonly pointerId: number;
}

export interface NativeCanvasPointerEventLike extends NativePointerSampleLike {
  getCoalescedEvents?(): readonly NativePointerSampleLike[];
  getPredictedEvents?(): readonly NativePointerSampleLike[];
}

export interface DecodedSpscPointerSlot {
  x: number;
  y: number;
  timestampMs: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twistDeg: number;
  eventKind: SpscPointerEventKind;
  pointerId: number;
  brushId: number;
  layerSlot: number;
  rgba: number;
  sequenceNo: number;
}

export interface ZeroVdomHudSnapshot {
  signalSeq: number;
  cursorX: number;
  cursorY: number;
  pressure: number;
  tiltAzimuthRad: number;
  activeLod: number;
  transportModeCode: number;
  saveStatusCode: number;
  gpuDispatchedWorkgroups: number;
  gpuCulledOffscreenTiles: number;
  gpuFrameDurationMicros: number;
}

function nextPow2Slots(requested: number): number {
  let n = Math.max(64, Math.ceil(requested)) - 1;
  n |= n >>> 1;
  n |= n >>> 2;
  n |= n >>> 4;
  n |= n >>> 8;
  n |= n >>> 16;
  return n + 1;
}

export function allocateSabSpscPointerRingBuffer(
  requestedSlots = 4096,
  allowArrayBufferFallback = false,
): SharedArrayBuffer | ArrayBuffer {
  const totalBytes = RING_SLOTS_BYTE_OFFSET + nextPow2Slots(requestedSlots) * POINTER_SLOT_BYTES;
  if (typeof SharedArrayBuffer !== "undefined") return new SharedArrayBuffer(totalBytes);
  if (allowArrayBufferFallback) return new ArrayBuffer(totalBytes);
  throw new Error("SharedArrayBuffer를 사용할 수 없습니다: COOP=same-origin 및 COEP 헤더를 확인하세요.");
}

export class SabSpscPointerRingView {
  public readonly buffer: SharedArrayBuffer | ArrayBuffer;
  public readonly isSharedMemory: boolean;
  public readonly capacitySlots: number;
  public readonly slotMask: number;
  private readonly i32: Int32Array;
  private readonly u32: Uint32Array;
  private readonly f32: Float32Array;
  private readonly f64: Float64Array;

  public constructor(buffer: SharedArrayBuffer | ArrayBuffer) {
    const slotBytes = buffer.byteLength - RING_SLOTS_BYTE_OFFSET;
    if (slotBytes < 64 * POINTER_SLOT_BYTES || slotBytes % POINTER_SLOT_BYTES !== 0) {
      throw new RangeError(`유효하지 않은 SPSC 링 바이트 길이입니다: ${buffer.byteLength}`);
    }
    const cap = slotBytes / POINTER_SLOT_BYTES;
    if ((cap & (cap - 1)) !== 0) {
      throw new RangeError(`SPSC 링 슬롯 용량(${cap})은 2의 거듭제곱이어야 합니다.`);
    }
    this.buffer = buffer;
    this.isSharedMemory = typeof SharedArrayBuffer !== "undefined" && buffer instanceof SharedArrayBuffer;
    this.capacitySlots = cap;
    this.slotMask = cap - 1;
    this.i32 = new Int32Array(buffer);
    this.u32 = new Uint32Array(buffer);
    this.f32 = new Float32Array(buffer);
    this.f64 = new Float64Array(buffer);
  }

  public loadWriteIndex(): number {
    return this.isSharedMemory ? Atomics.load(this.i32, 0) : (this.i32[0] ?? 0);
  }

  public storeWriteIndex(nextWrite: number): void {
    if (this.isSharedMemory) Atomics.store(this.i32, 0, nextWrite);
    else this.i32[0] = nextWrite;
  }

  public loadReadIndex(): number {
    return this.isSharedMemory ? Atomics.load(this.i32, 16) : (this.i32[16] ?? 0);
  }

  public storeReadIndex(nextRead: number): void {
    if (this.isSharedMemory) Atomics.store(this.i32, 16, nextRead);
    else this.i32[16] = nextRead;
  }

  public loadDroppedCount(): number {
    return this.isSharedMemory ? Atomics.load(this.i32, 1) : (this.i32[1] ?? 0);
  }

  public incrementDroppedCount(delta = 1): void {
    if (delta <= 0) return;
    if (this.isSharedMemory) Atomics.add(this.i32, 1, delta);
    else this.i32[1] = (this.i32[1] ?? 0) + delta;
  }

  public bumpStrokeEpoch(): number {
    if (this.isSharedMemory) return Atomics.add(this.i32, 2, 1) + 1;
    const next = (this.i32[2] ?? 0) + 1;
    this.i32[2] = next;
    return next;
  }

  public availableToRead(): number {
    return (this.loadWriteIndex() - this.loadReadIndex()) | 0;
  }

  public writeSlotAtUnchecked(
    writeIdx: number, x: number, y: number, tsMs: number,
    pressure: number, tiltX: number, tiltY: number, twistDeg: number,
    kind: SpscPointerEventKind, pointerId: number, packedTool: number, rgba: number, seqNo: number,
  ): void {
    const byteBase = RING_SLOTS_BYTE_OFFSET + ((writeIdx & this.slotMask) << 6);
    const f64Idx = byteBase >>> 3;
    const f32Idx = byteBase >>> 2;
    this.f64[f64Idx] = x;
    this.f64[f64Idx + 1] = y;
    this.f64[f64Idx + 2] = tsMs;
    this.f32[f32Idx + 6] = pressure;
    this.f32[f32Idx + 7] = tiltX;
    this.f32[f32Idx + 8] = tiltY;
    this.f32[f32Idx + 9] = twistDeg;
    this.i32[f32Idx + 10] = kind;
    this.i32[f32Idx + 11] = pointerId;
    this.u32[f32Idx + 12] = packedTool;
    this.u32[f32Idx + 13] = rgba >>> 0;
    this.u32[f32Idx + 14] = seqNo >>> 0;
    this.u32[f32Idx + 15] = 0;
  }

  public readSlotAtUnchecked(readIdx: number, out: DecodedSpscPointerSlot): void {
    const byteBase = RING_SLOTS_BYTE_OFFSET + ((readIdx & this.slotMask) << 6);
    const f64Idx = byteBase >>> 3;
    const f32Idx = byteBase >>> 2;
    out.x = this.f64[f64Idx] ?? 0;
    out.y = this.f64[f64Idx + 1] ?? 0;
    out.timestampMs = this.f64[f64Idx + 2] ?? 0;
    out.pressure = this.f32[f32Idx + 6] ?? 0;
    out.tiltX = this.f32[f32Idx + 7] ?? 0;
    out.tiltY = this.f32[f32Idx + 8] ?? 0;
    out.twistDeg = this.f32[f32Idx + 9] ?? 0;
    out.eventKind = (this.i32[f32Idx + 10] ?? SPSC_EVT_COALESCED_MOVE) as SpscPointerEventKind;
    out.pointerId = this.i32[f32Idx + 11] ?? 0;
    const packed = this.u32[f32Idx + 12] ?? 0;
    out.brushId = packed & 0xffff;
    out.layerSlot = (packed >>> 16) & 0xffff;
    out.rgba = this.u32[f32Idx + 13] ?? 0;
    out.sequenceNo = this.u32[f32Idx + 14] ?? 0;
  }

  public tryEnqueueRaw(
    x: number, y: number, tsMs: number, pressure: number, tiltX: number, tiltY: number, twistDeg: number,
    kind: SpscPointerEventKind, pointerId: number, brushId: number, layerSlot: number, rgba: number, seqNo: number,
  ): boolean {
    const writeIdx = this.loadWriteIndex();
    const readIdx = this.loadReadIndex();
    if (((writeIdx - readIdx) | 0) >= this.capacitySlots) {
      this.incrementDroppedCount(1);
      return false;
    }
    const packedTool = ((brushId & 0xffff) | ((layerSlot & 0xffff) << 16)) >>> 0;
    this.writeSlotAtUnchecked(writeIdx, x, y, tsMs, pressure, tiltX, tiltY, twistDeg, kind, pointerId, packedTool, rgba, seqNo);
    this.storeWriteIndex((writeIdx + 1) | 0);
    return true;
  }

  public tryDequeueInto(out: DecodedSpscPointerSlot): boolean {
    const readIdx = this.loadReadIndex();
    if (readIdx === this.loadWriteIndex()) return false;
    this.readSlotAtUnchecked(readIdx, out);
    this.storeReadIndex((readIdx + 1) | 0);
    return true;
  }

  public publishZeroVdomHud(
    cursorX: number, cursorY: number, pressure: number, tiltAzimuthRad: number,
    activeLod: number, transportModeCode: number, saveStatusCode: number,
  ): number {
    this.f32[32] = cursorX;
    this.f32[33] = cursorY;
    this.f32[34] = pressure;
    this.f32[35] = tiltAzimuthRad;
    this.i32[37] = activeLod;
    this.i32[38] = transportModeCode;
    this.i32[39] = saveStatusCode;
    if (this.isSharedMemory) return Atomics.add(this.i32, 36, 1) + 1;
    const next = (this.i32[36] ?? 0) + 1;
    this.i32[36] = next;
    return next;
  }

  public publishGpuRenderHudMetrics(
    dispatchedWorkgroups: number, culledOffscreenTiles: number, frameDurationMicros: number,
  ): number {
    this.i32[40] = dispatchedWorkgroups | 0;
    this.i32[41] = culledOffscreenTiles | 0;
    this.i32[42] = frameDurationMicros | 0;
    if (this.isSharedMemory) return Atomics.add(this.i32, 36, 1) + 1;
    const next = (this.i32[36] ?? 0) + 1;
    this.i32[36] = next;
    return next;
  }

  public pullZeroVdomHudIfChanged(lastSeenSeq: number, out: ZeroVdomHudSnapshot): boolean {
    const seq = this.isSharedMemory ? Atomics.load(this.i32, 36) : (this.i32[36] ?? 0);
    if (seq === lastSeenSeq) return false;
    out.signalSeq = seq;
    out.cursorX = this.f32[32] ?? 0;
    out.cursorY = this.f32[33] ?? 0;
    out.pressure = this.f32[34] ?? 0;
    out.tiltAzimuthRad = this.f32[35] ?? 0;
    out.activeLod = this.i32[37] ?? 0;
    out.transportModeCode = this.i32[38] ?? 0;
    out.saveStatusCode = this.i32[39] ?? 0;
    out.gpuDispatchedWorkgroups = this.i32[40] ?? 0;
    out.gpuCulledOffscreenTiles = this.i32[41] ?? 0;
    out.gpuFrameDurationMicros = this.i32[42] ?? 0;
    return true;
  }
}

export class StudioMainThreadPointerProducer {
  public readonly ring: SabSpscPointerRingView;
  private activePointerId = -1;
  private sequenceNo = 0;
  private brushId = 1;
  private layerSlot = 0;
  private packedTool = 1;
  private rgba = 0x111111ff;
  private readonly maxPredictedHorizon: number;

  public constructor(ring: SabSpscPointerRingView, maxPredictedHorizon = 3) {
    this.ring = ring;
    this.maxPredictedHorizon = maxPredictedHorizon;
  }

  public setActiveToolParams(brushId: number, layerSlot: number, rgba: number): void {
    this.brushId = brushId & 0xffff;
    this.layerSlot = layerSlot & 0xffff;
    this.packedTool = (this.brushId | (this.layerSlot << 16)) >>> 0;
    this.rgba = rgba >>> 0;
  }

  public onPointerDown(ev: NativeCanvasPointerEventLike): boolean {
    this.activePointerId = ev.pointerId;
    this.ring.bumpStrokeEpoch();
    this.sequenceNo += 1;
    return this.ring.tryEnqueueRaw(
      ev.offsetX, ev.offsetY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist ?? 0,
      SPSC_EVT_POINTER_DOWN, ev.pointerId, this.brushId, this.layerSlot, this.rgba, this.sequenceNo,
    );
  }

  public onPointerMove(ev: NativeCanvasPointerEventLike): number {
    if (ev.pointerId !== this.activePointerId) return 0;
    let writeIdx = this.ring.loadWriteIndex();
    let freeSlots = this.ring.capacitySlots - ((writeIdx - this.ring.loadReadIndex()) | 0);
    let enqueued = 0, dropped = 0;
    const packedTool = this.packedTool, rgba = this.rgba, pid = ev.pointerId;

    const coalesced = ev.getCoalescedEvents !== undefined ? ev.getCoalescedEvents() : null;
    const cLen = coalesced !== null ? coalesced.length : 0;
    if (cLen > 0 && coalesced !== null) {
      for (let i = 0; i < cLen; i += 1) {
        const s = coalesced[i];
        if (!s) continue;
        this.sequenceNo += 1;
        if (freeSlots > 0) {
          this.ring.writeSlotAtUnchecked(writeIdx, s.offsetX, s.offsetY, s.timeStamp, s.pressure, s.tiltX, s.tiltY, s.twist ?? 0, SPSC_EVT_COALESCED_MOVE, pid, packedTool, rgba, this.sequenceNo);
          writeIdx = (writeIdx + 1) | 0; freeSlots -= 1; enqueued += 1;
        } else dropped += 1;
      }
    } else {
      this.sequenceNo += 1;
      if (freeSlots > 0) {
        this.ring.writeSlotAtUnchecked(writeIdx, ev.offsetX, ev.offsetY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist ?? 0, SPSC_EVT_COALESCED_MOVE, pid, packedTool, rgba, this.sequenceNo);
        writeIdx = (writeIdx + 1) | 0; freeSlots -= 1; enqueued += 1;
      } else dropped += 1;
    }

    const predicted = ev.getPredictedEvents !== undefined ? ev.getPredictedEvents() : null;
    if (predicted !== null && predicted.length > 0) {
      const limit = predicted.length < this.maxPredictedHorizon ? predicted.length : this.maxPredictedHorizon;
      for (let j = 0; j < limit; j += 1) {
        const p = predicted[j];
        if (!p) continue;
        this.sequenceNo += 1;
        if (freeSlots > 0) {
          this.ring.writeSlotAtUnchecked(writeIdx, p.offsetX, p.offsetY, p.timeStamp, p.pressure, p.tiltX, p.tiltY, p.twist ?? 0, SPSC_EVT_PREDICTED_MOVE, pid, packedTool, rgba, this.sequenceNo);
          writeIdx = (writeIdx + 1) | 0; freeSlots -= 1; enqueued += 1;
        } else dropped += 1;
      }
    }

    if (enqueued > 0) this.ring.storeWriteIndex(writeIdx);
    if (dropped > 0) this.ring.incrementDroppedCount(dropped);
    return enqueued;
  }

  public onPointerUp(ev: NativeCanvasPointerEventLike): boolean {
    if (ev.pointerId !== this.activePointerId) return false;
    this.activePointerId = -1;
    this.sequenceNo += 1;
    return this.ring.tryEnqueueRaw(
      ev.offsetX, ev.offsetY, ev.timeStamp, ev.pressure, ev.tiltX, ev.tiltY, ev.twist ?? 0,
      SPSC_EVT_POINTER_UP, ev.pointerId, this.brushId, this.layerSlot, this.rgba, this.sequenceNo,
    );
  }

  public onPointerCancel(ev: NativeCanvasPointerEventLike): boolean {
    if (ev.pointerId !== this.activePointerId) return false;
    this.activePointerId = -1;
    this.sequenceNo += 1;
    return this.ring.tryEnqueueRaw(
      ev.offsetX, ev.offsetY, ev.timeStamp, 0, 0, 0, 0,
      SPSC_EVT_POINTER_CANCEL, ev.pointerId, this.brushId, this.layerSlot, this.rgba, this.sequenceNo,
    );
  }
}
