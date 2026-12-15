/**
 * `crossOriginIsolated === true` 환경에서 캔버스 드로잉 워커와 메인 스레드 간
 * RGBA/마스크/높이맵 픽셀 버퍼를 재사용 가능한 `SharedArrayBuffer` 슬랩과
 * `Atomics` 시퀀스·워커 인플라이트 펜스로 무복사 스테이징하는 고속 경로 모듈.
 */

export const SAB_PIXEL_SLAB_MAGIC = 0x54534142 as const;
export const SAB_PIXEL_SLAB_VERSION = 1 as const;
export const SAB_PIXEL_SLAB_HEADER_BYTES = 64 as const;
export const SAB_PIXEL_SLAB_ALIGNMENT = 16 as const;
export const DEFAULT_SAB_PIXEL_SLAB_BYTES = 8 * 1024 * 1024;
export const SAB_FENCE_SLAB_BYTES = 4096 as const;
export const SAB_FENCE_SLOT_COUNT = 1024 as const;
export const SAB_FENCE_SETTLED = 0 as const;
export const SAB_FENCE_IN_USE = 1 as const;

const SLOT_MAGIC = 0;
const SLOT_VERSION = 1;
const SLOT_HOST_SEQ = 2;
const SLOT_WORKER_SEQ = 3;
const SLOT_DATA_BYTES = 4;
const HEADER_INT32_COUNT = SAB_PIXEL_SLAB_HEADER_BYTES / 4;

export interface SabPixelRegion { readonly offset: number; readonly byteLength: number; }
export interface SabPixelFenceRef { readonly fenceSab: SharedArrayBuffer; readonly fenceSlot: number; }
export interface SabPixelSlabLease {
  readonly sab: SharedArrayBuffer;
  readonly region: SabPixelRegion;
  readonly alignedLength: number;
  readonly seq: number;
  readonly token: number;
  readonly fence?: SabPixelFenceRef;
}
export interface SabPixelBatchSpec { readonly byteLength: number; }
export interface SabPixelBatchAllocation {
  readonly sab: SharedArrayBuffer;
  readonly leases: readonly SabPixelSlabLease[];
  readonly fence: SabPixelFenceRef;
}
export interface SabPixelReleaseOptions { readonly deferredUntilSettled?: boolean; readonly fence?: SabPixelFenceRef; }
export interface SabPixelSlabEnvironment { readonly crossOriginIsolated?: unknown; readonly sharedArrayBuffer?: unknown; readonly atomics?: unknown; }
export interface SabPixelSlabTelemetry {
  readonly capacityBytes: number;
  readonly activeLeaseCount: number;
  readonly leasedBytes: number;
  readonly quarantinedLeaseCount: number;
  readonly quarantinedBytes: number;
  readonly reallocations: number;
  readonly hostSeq: number;
  readonly workerSeq: number;
}

function alignUp16(byteLength: number): number {
  const rem = byteLength & 15;
  return rem === 0 ? byteLength : byteLength + (16 - rem);
}

export function isSabPixelSlabSupported(env?: SabPixelSlabEnvironment): boolean {
  const g = globalThis as {
    readonly crossOriginIsolated?: unknown;
    readonly SharedArrayBuffer?: unknown;
    readonly Atomics?: unknown;
  };
  const isolated = env && "crossOriginIsolated" in env ? env.crossOriginIsolated : g.crossOriginIsolated;
  if (isolated !== true) return false;
  const sabCtor = env && "sharedArrayBuffer" in env ? env.sharedArrayBuffer : g.SharedArrayBuffer;
  const atomicsObj = env && "atomics" in env ? env.atomics : g.Atomics;
  return (
    typeof sabCtor === "function"
    && typeof atomicsObj === "object"
    && atomicsObj !== null
    && typeof (atomicsObj as Atomics).store === "function"
    && typeof (atomicsObj as Atomics).load === "function"
  );
}

function resolveFenceView(fence: SabPixelFenceRef): Int32Array {
  if (!(fence.fenceSab instanceof SharedArrayBuffer) || fence.fenceSab.byteLength < SAB_FENCE_SLAB_BYTES) {
    throw new RangeError("유효하지 않은 SAB 워커 펜스 버퍼입니다.");
  }
  const slotCount = fence.fenceSab.byteLength >>> 2;
  if (!Number.isSafeInteger(fence.fenceSlot) || fence.fenceSlot < 0 || fence.fenceSlot >= slotCount) {
    throw new RangeError(`유효하지 않은 SAB 워커 펜스 슬롯: ${fence.fenceSlot}`);
  }
  return new Int32Array(fence.fenceSab, 0, slotCount);
}

export function isSabFenceInUse(fence?: SabPixelFenceRef): boolean {
  if (!fence) return false;
  const view = resolveFenceView(fence);
  return Atomics.load(view, fence.fenceSlot) !== SAB_FENCE_SETTLED;
}

export function markSabFenceInUse(fence?: SabPixelFenceRef): void {
  if (!fence) return;
  const view = resolveFenceView(fence);
  Atomics.store(view, fence.fenceSlot, SAB_FENCE_IN_USE);
}

export function settleSabFence(fence?: SabPixelFenceRef): void {
  if (!fence) return;
  const view = resolveFenceView(fence);
  Atomics.store(view, fence.fenceSlot, SAB_FENCE_SETTLED);
}

function extractMessageFence(message: unknown): SabPixelFenceRef | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const candidate = (message as { readonly fence?: unknown }).fence;
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const ref = candidate as Partial<SabPixelFenceRef>;
  if (!(ref.fenceSab instanceof SharedArrayBuffer) || !Number.isSafeInteger(ref.fenceSlot)) return undefined;
  return ref as SabPixelFenceRef;
}

export function markSabMessageFenceInUse(message: unknown): void {
  markSabFenceInUse(extractMessageFence(message));
}

export function settleSabMessageFence(message: unknown): void {
  settleSabFence(extractMessageFence(message));
}

function createInitializedSlabBuffer(dataBytes: number): SharedArrayBuffer {
  const capacity = Math.max(SAB_PIXEL_SLAB_ALIGNMENT, alignUp16(dataBytes));
  const sab = new SharedArrayBuffer(SAB_PIXEL_SLAB_HEADER_BYTES + capacity);
  const ctrl = new Int32Array(sab, 0, HEADER_INT32_COUNT);
  Atomics.store(ctrl, SLOT_MAGIC, SAB_PIXEL_SLAB_MAGIC);
  Atomics.store(ctrl, SLOT_VERSION, SAB_PIXEL_SLAB_VERSION);
  Atomics.store(ctrl, SLOT_HOST_SEQ, 0);
  Atomics.store(ctrl, SLOT_WORKER_SEQ, 0);
  Atomics.store(ctrl, SLOT_DATA_BYTES, capacity);
  return sab;
}

function assertValidSabRegion(sab: SharedArrayBuffer, region: SabPixelRegion): Int32Array {
  if (!(sab instanceof SharedArrayBuffer) || sab.byteLength < SAB_PIXEL_SLAB_HEADER_BYTES) {
    throw new RangeError("유효한 SharedArrayBuffer 슬랩이 아닙니다.");
  }
  const ctrl = new Int32Array(sab, 0, HEADER_INT32_COUNT);
  if (Atomics.load(ctrl, SLOT_MAGIC) !== SAB_PIXEL_SLAB_MAGIC || Atomics.load(ctrl, SLOT_VERSION) !== SAB_PIXEL_SLAB_VERSION) {
    throw new Error("SharedArrayBuffer 슬랩 헤더 매직/버전이 일치하지 않습니다.");
  }
  if (
    !Number.isSafeInteger(region.offset)
    || !Number.isSafeInteger(region.byteLength)
    || region.offset < SAB_PIXEL_SLAB_HEADER_BYTES
    || region.byteLength < 0
    || region.offset + region.byteLength > sab.byteLength
  ) {
    throw new RangeError(`SAB 슬랩 영역 경계를 벗어났습니다: offset=${region.offset}, len=${region.byteLength}`);
  }
  return ctrl;
}

export function readSabRegionU8(sab: SharedArrayBuffer, region: SabPixelRegion): Uint8Array {
  const ctrl = assertValidSabRegion(sab, region);
  Atomics.load(ctrl, SLOT_HOST_SEQ);
  return new Uint8Array(sab, region.offset, region.byteLength);
}

export function writeSabRegionU8(sab: SharedArrayBuffer, region: SabPixelRegion, data: Uint8Array): void {
  const ctrl = assertValidSabRegion(sab, region);
  if (data.byteLength > region.byteLength) {
    throw new RangeError(`SAB 기록 크기가 할당 영역(${region.byteLength}B)을 초과했습니다: ${data.byteLength}B`);
  }
  new Uint8Array(sab, region.offset, data.byteLength).set(data);
  Atomics.add(ctrl, SLOT_WORKER_SEQ, 1);
}

export function writeSabRegionF32(sab: SharedArrayBuffer, region: SabPixelRegion, data: Float32Array): void {
  writeSabRegionU8(sab, region, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
}

interface ActiveRange {
  readonly offset: number;
  readonly alignedLength: number;
  readonly token: number;
  readonly fence?: SabPixelFenceRef;
}

interface QuarantinedRange extends ActiveRange {
  readonly sab: SharedArrayBuffer;
  readonly fence: SabPixelFenceRef;
}

export class StudioWasm64SabPixelSlab {
  private sab: SharedArrayBuffer;
  readonly fenceSab: SharedArrayBuffer;
  private readonly fenceCtrl: Int32Array;
  private readonly slotRefCounts = new Uint16Array(SAB_FENCE_SLOT_COUNT);
  private readonly leasesBySab = new WeakMap<SharedArrayBuffer, ActiveRange[]>();
  private readonly quarantined: QuarantinedRange[] = [];
  private nextFenceSlot = 0;
  private nextLeaseToken = 1;
  private reallocations = 0;

  constructor(initialDataBytes: number = DEFAULT_SAB_PIXEL_SLAB_BYTES) {
    if (!Number.isSafeInteger(initialDataBytes) || initialDataBytes < 64) {
      throw new RangeError(`유효하지 않은 SAB 슬랩 초기 용량: ${initialDataBytes}`);
    }
    this.sab = createInitializedSlabBuffer(initialDataBytes);
    this.fenceSab = new SharedArrayBuffer(SAB_FENCE_SLAB_BYTES);
    this.fenceCtrl = new Int32Array(this.fenceSab, 0, SAB_FENCE_SLOT_COUNT);
    this.leasesBySab.set(this.sab, []);
  }

  get sharedBuffer(): SharedArrayBuffer {
    return this.sab;
  }

  acquire(byteLength: number): SabPixelSlabLease {
    return this.allocateBatch([{ byteLength }]).leases[0]!;
  }

  allocateBatch(specs: readonly SabPixelBatchSpec[]): SabPixelBatchAllocation {
    const alignedLengths = specs.map((spec) => {
      if (!Number.isSafeInteger(spec.byteLength) || spec.byteLength < 0) {
        throw new RangeError(`유효하지 않은 SAB 영역 크기: ${spec.byteLength}`);
      }
      return Math.max(SAB_PIXEL_SLAB_ALIGNMENT, alignUp16(spec.byteLength));
    });
    this.reclaimQuarantined();
    const fence = this.acquireFenceSlot(specs.length);
    const totalNeeded = alignedLengths.reduce((sum, n) => sum + n, 0);
    let offsets = this.planBatchOffsets(this.sab, alignedLengths);
    if (offsets === null) {
      this.growSlab(totalNeeded);
      offsets = this.planBatchOffsets(this.sab, alignedLengths);
    }
    if (!offsets || offsets.length !== specs.length) {
      this.releaseFenceSlotRef(fence, specs.length);
      throw new RangeError(`SAB 배치 할당에 실패했습니다: 요청=${totalNeeded}B`);
    }
    const targetSab = this.sab;
    const leases = specs.map((spec, idx) =>
      this.commitLease(targetSab, offsets[idx]!, spec.byteLength, alignedLengths[idx]!, fence),
    );
    return { sab: targetSab, leases, fence };
  }

  stageIntoLease(lease: SabPixelSlabLease, source: Uint8Array | Uint8ClampedArray): SabPixelSlabLease {
    assertValidSabRegion(lease.sab, lease.region);
    if (source.byteLength > lease.region.byteLength) {
      throw new RangeError(`SAB 스테이징 크기가 임대 크기(${lease.region.byteLength}B)를 초과했습니다: ${source.byteLength}B`);
    }
    if (source.byteLength > 0) {
      new Uint8Array(lease.sab, lease.region.offset, source.byteLength).set(
        new Uint8Array(source.buffer, source.byteOffset, source.byteLength),
      );
    }
    const seq = this.publishFence(lease.sab);
    return { ...lease, seq };
  }

  stageBytes(source: Uint8Array | Uint8ClampedArray): SabPixelSlabLease {
    const lease = this.acquire(source.byteLength);
    return this.stageIntoLease(lease, source);
  }

  publishFence(sab: SharedArrayBuffer = this.sab): number {
    const ctrl = new Int32Array(sab, 0, HEADER_INT32_COUNT);
    return (Atomics.add(ctrl, SLOT_HOST_SEQ, 1) + 1) | 0;
  }

  readOutputU8(lease: SabPixelSlabLease): Uint8Array {
    const ctrl = assertValidSabRegion(lease.sab, lease.region);
    Atomics.load(ctrl, SLOT_WORKER_SEQ);
    const out = new Uint8Array(lease.region.byteLength);
    if (lease.region.byteLength > 0) {
      out.set(new Uint8Array(lease.sab, lease.region.offset, lease.region.byteLength));
    }
    return out;
  }

  readOutputF32(lease: SabPixelSlabLease): Float32Array {
    const u8 = this.readOutputU8(lease);
    return new Float32Array(u8.buffer, 0, u8.byteLength >>> 2);
  }

  release(lease: SabPixelSlabLease, options?: SabPixelReleaseOptions): void {
    const active = this.leasesBySab.get(lease.sab);
    if (!active) return;
    const idx = active.findIndex(
      (entry) => entry.offset === lease.region.offset && entry.alignedLength === lease.alignedLength && entry.token === lease.token,
    );
    if (idx < 0) return;
    const [removed] = active.splice(idx, 1);
    const fence = options?.fence ?? removed?.fence ?? lease.fence;
    if (options?.deferredUntilSettled && fence && isSabFenceInUse(fence)) {
      this.quarantined.push({
        sab: lease.sab,
        offset: removed!.offset,
        alignedLength: removed!.alignedLength,
        token: removed!.token,
        fence,
      });
      return;
    }
    if (fence) this.releaseFenceSlotRef(fence, 1);
  }

  reclaimQuarantined(): number {
    let reclaimed = 0;
    for (let i = this.quarantined.length - 1; i >= 0; i -= 1) {
      const entry = this.quarantined[i]!;
      if (isSabFenceInUse(entry.fence)) continue;
      this.quarantined.splice(i, 1);
      this.releaseFenceSlotRef(entry.fence, 1);
      reclaimed += 1;
    }
    return reclaimed;
  }

  telemetry(): SabPixelSlabTelemetry {
    this.reclaimQuarantined();
    const ctrl = new Int32Array(this.sab, 0, HEADER_INT32_COUNT);
    const active = this.leasesBySab.get(this.sab) ?? [];
    const leasedBytes = active.reduce((sum, entry) => sum + entry.alignedLength, 0);
    const quarantinedBytes = this.quarantined.reduce((sum, entry) => sum + entry.alignedLength, 0);
    return Object.freeze({
      capacityBytes: Atomics.load(ctrl, SLOT_DATA_BYTES) >>> 0,
      activeLeaseCount: active.length,
      leasedBytes,
      quarantinedLeaseCount: this.quarantined.length,
      quarantinedBytes,
      reallocations: this.reallocations,
      hostSeq: Atomics.load(ctrl, SLOT_HOST_SEQ) >>> 0,
      workerSeq: Atomics.load(ctrl, SLOT_WORKER_SEQ) >>> 0,
    });
  }

  private acquireFenceSlot(leaseCount: number): SabPixelFenceRef {
    for (let probed = 0; probed < SAB_FENCE_SLOT_COUNT; probed += 1) {
      const slot = (this.nextFenceSlot + probed) % SAB_FENCE_SLOT_COUNT;
      if (this.slotRefCounts[slot] === 0 && Atomics.load(this.fenceCtrl, slot) === SAB_FENCE_SETTLED) {
        this.nextFenceSlot = (slot + 1) % SAB_FENCE_SLOT_COUNT;
        this.slotRefCounts[slot] = leaseCount;
        return { fenceSab: this.fenceSab, fenceSlot: slot };
      }
    }
    throw new RangeError("동시 SAB 워커 펜스 슬롯 상한(1024)에 도달했습니다.");
  }

  private releaseFenceSlotRef(fence: SabPixelFenceRef, count: number): void {
    if (fence.fenceSab !== this.fenceSab) return;
    const prev = this.slotRefCounts[fence.fenceSlot] ?? 0;
    this.slotRefCounts[fence.fenceSlot] = prev > count ? prev - count : 0;
  }

  private growSlab(requiredBytes: number): void {
    const currentDataBytes = this.sab.byteLength - SAB_PIXEL_SLAB_HEADER_BYTES;
    let nextCapacity = Math.max(currentDataBytes * 2, SAB_PIXEL_SLAB_ALIGNMENT);
    while (nextCapacity < requiredBytes) nextCapacity *= 2;
    this.sab = createInitializedSlabBuffer(nextCapacity);
    this.leasesBySab.set(this.sab, []);
    this.reallocations += 1;
  }

  private occupiedOnSab(sab: SharedArrayBuffer): Array<{ readonly offset: number; readonly alignedLength: number }> {
    const active = this.leasesBySab.get(sab) ?? [];
    const quarantinedForSab = this.quarantined.filter((entry) => entry.sab === sab);
    return [...active, ...quarantinedForSab].sort((left, right) => left.offset - right.offset);
  }

  private planBatchOffsets(sab: SharedArrayBuffer, alignedLengths: readonly number[]): number[] | null {
    const occupied = this.occupiedOnSab(sab);
    const offsets: number[] = [];
    for (const alignedLength of alignedLengths) {
      let cursor: number = SAB_PIXEL_SLAB_HEADER_BYTES;
      let placed: number | null = null;
      for (const entry of occupied) {
        if (entry.offset - cursor >= alignedLength) {
          placed = cursor;
          break;
        }
        cursor = Math.max(cursor, entry.offset + entry.alignedLength);
      }
      if (placed === null) {
        if (cursor + alignedLength > sab.byteLength) return null;
        placed = cursor;
      }
      offsets.push(placed);
      occupied.push({ offset: placed, alignedLength });
      occupied.sort((left, right) => left.offset - right.offset);
    }
    return offsets;
  }

  private commitLease(
    sab: SharedArrayBuffer,
    offset: number,
    byteLength: number,
    alignedLength: number,
    fence: SabPixelFenceRef,
  ): SabPixelSlabLease {
    const token = this.nextLeaseToken;
    this.nextLeaseToken += 1;
    const active = this.leasesBySab.get(sab) ?? [];
    active.push({ offset, alignedLength, token, fence });
    active.sort((left, right) => left.offset - right.offset);
    this.leasesBySab.set(sab, active);
    const ctrl = new Int32Array(sab, 0, HEADER_INT32_COUNT);
    return {
      sab,
      region: { offset, byteLength },
      alignedLength,
      seq: Atomics.load(ctrl, SLOT_HOST_SEQ) | 0,
      token,
      fence,
    };
  }
}

let sharedSabPixelSlab: StudioWasm64SabPixelSlab | null = null;

export function getSharedStudioWasm64SabPixelSlab(): StudioWasm64SabPixelSlab {
  return (sharedSabPixelSlab ??= new StudioWasm64SabPixelSlab());
}

export function resetSharedStudioWasm64SabPixelSlabForTests(): void { sharedSabPixelSlab = null; }
