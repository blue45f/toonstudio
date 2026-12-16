/**
 * Lock-free 64-byte Cache-Line Aligned SPSC `SharedArrayBuffer` + `Atomics` Command Ring
 * with seamless Transferable `ArrayBuffer` fallback when `crossOriginIsolated === false`.
 */

export const SAB_ALIGN_BYTES = 64 as const;
export const SAB_HEADER_BYTES = 256 as const;
export const SAB_CMD_BYTES = 64 as const;
export const SAB_BODY_BYTES = 48 as const;
export const SAB_MAGIC = 0x54534352 as const; // "TSCR"
export const STROKE_SAMPLE_BYTES = 48 as const;

export const SabRingOp = {
  Noop: 0,
  StrokeDab: 1,
  TileComposite: 2,
  FilterRun: 3,
  FloodFill: 4,
  CrdtDeltaEncode: 5,
  CrdtDeltaDecode: 6,
  InferFrame: 7,
  FlushEpoch: 8,
  Shutdown: 9,
} as const;
export type SabRingOpCode = (typeof SabRingOp)[keyof typeof SabRingOp];

export const SabRingFlag = {
  None: 0,
  Coalesced: 1 << 0,
  HoverOnly: 1 << 1,
  DropIfBusy: 1 << 2,
  Urgent: 1 << 3,
} as const;

export const SabRingStatus = {
  Ok: 0,
  RingFull: 1,
  RingEmpty: 2,
  Closed: 3,
  StaleEpoch: 4,
  InvalidPayload: 5,
  Overrun: 6,
} as const;
export type SabRingStatusCode = (typeof SabRingStatus)[keyof typeof SabRingStatus];

export type SabRingBackpressurePolicy = "drop-oldest" | "reject-when-full";

export const SabControlSlot = {
  WriteCursor: 0,      // byte 0..63 cache line 0 (Int32 slot 0)
  ReadCursor: 16,      // byte 64..127 cache line 1 (Int32 slot 16)
  DroppedCount: 32,    // byte 128..191 cache line 2 (Int32 slot 32)
  Epoch: 48,           // byte 192..255 cache line 3 (Int32 slot 48)
  ClosedFlag: 49,      // Int32 slot 49
  Magic: 50,           // Int32 slot 50
  CapacitySlots: 51,   // Int32 slot 51
} as const;

export interface StrokeSampleRecord {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly speed: number;
  readonly timestampMs: number;
  readonly toolId: number;
  readonly colorRgba: number;
  readonly strokePhase: number;
  readonly pointerType: number;
}

export interface SabCommandSlotData {
  readonly op: SabRingOpCode;
  readonly flags: number;
  readonly epoch: number;
  readonly sequence: number;
  readonly bodyBytes: Uint8Array;
}

export interface SabCommandTelemetry {
  readonly mode: "shared-atomics" | "transferable-fallback";
  readonly capacitySlots: number;
  readonly occupiedSlots: number;
  readonly droppedCount: number;
  readonly epoch: number;
  readonly closed: boolean;
}

export interface CommandRingTransport {
  readonly mode: "shared-atomics" | "transferable-fallback";
  readonly buffer: SharedArrayBuffer | null;
  pushCommand(cmd: SabCommandSlotData): SabRingStatusCode;
  popCommand(outBody?: Uint8Array): { status: SabRingStatusCode; command: SabCommandSlotData | null };
  advanceEpoch(): number;
  readEpoch(): number;
  close(): void;
  isClosed(): boolean;
  telemetry(): SabCommandTelemetry;
}

function isValidPowerOfTwoCapacity(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && n <= 16_384 && (n & (n - 1)) === 0;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 48-byte fixed StrokeSample binary layout (little-endian):
 * [0..7]   f64 timestampMs
 * [8..11]  f32 x
 * [12..15] f32 y
 * [16..19] f32 pressure
 * [20..23] f32 tiltX
 * [24..27] f32 tiltY
 * [28..31] f32 twist
 * [32..35] f32 speed
 * [36..39] u32 toolId
 * [40..43] u32 colorRgba
 * [44]     u8  strokePhase
 * [45]     u8  pointerType
 * [46..47] u16 reserved
 */
export function packStrokeSample(
  sample: StrokeSampleRecord,
  out: Uint8Array = new Uint8Array(STROKE_SAMPLE_BYTES),
): Uint8Array {
  if (out.byteLength < STROKE_SAMPLE_BYTES) {
    throw new RangeError(`StrokeSample buffer requires >= ${STROKE_SAMPLE_BYTES} bytes`);
  }
  if (!isFiniteNumber(sample.x) || !isFiniteNumber(sample.y) || !isFiniteNumber(sample.timestampMs)) {
    throw new RangeError("StrokeSample contains non-finite spatial or temporal coordinate");
  }
  const view = new DataView(out.buffer, out.byteOffset, STROKE_SAMPLE_BYTES);
  view.setFloat64(0, sample.timestampMs, true);
  view.setFloat32(8, sample.x, true);
  view.setFloat32(12, sample.y, true);
  view.setFloat32(16, Math.min(1, Math.max(0, isFiniteNumber(sample.pressure) ? sample.pressure : 0)), true);
  view.setFloat32(20, isFiniteNumber(sample.tiltX) ? sample.tiltX : 0, true);
  view.setFloat32(24, isFiniteNumber(sample.tiltY) ? sample.tiltY : 0, true);
  view.setFloat32(28, isFiniteNumber(sample.twist) ? sample.twist : 0, true);
  view.setFloat32(32, Math.max(0, isFiniteNumber(sample.speed) ? sample.speed : 0), true);
  view.setUint32(36, sample.toolId >>> 0, true);
  view.setUint32(40, sample.colorRgba >>> 0, true);
  view.setUint8(44, sample.strokePhase & 0xff);
  view.setUint8(45, sample.pointerType & 0xff);
  view.setUint16(46, 0, true);
  return out.subarray(0, STROKE_SAMPLE_BYTES);
}

export function unpackStrokeSample(bytes: Uint8Array): StrokeSampleRecord {
  if (bytes.byteLength < STROKE_SAMPLE_BYTES) {
    throw new RangeError(`StrokeSample buffer requires >= ${STROKE_SAMPLE_BYTES} bytes`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, STROKE_SAMPLE_BYTES);
  return {
    timestampMs: view.getFloat64(0, true),
    x: view.getFloat32(8, true),
    y: view.getFloat32(12, true),
    pressure: view.getFloat32(16, true),
    tiltX: view.getFloat32(20, true),
    tiltY: view.getFloat32(24, true),
    twist: view.getFloat32(28, true),
    speed: view.getFloat32(32, true),
    toolId: view.getUint32(36, true),
    colorRgba: view.getUint32(40, true),
    strokePhase: view.getUint8(44),
    pointerType: view.getUint8(45),
  };
}

export function isSabIsolationSupported(crossOriginHint?: boolean): boolean {
  if (crossOriginHint === false) return false;
  if (typeof SharedArrayBuffer !== "function" || typeof Atomics !== "object") return false;
  if (
    crossOriginHint === undefined
    && typeof globalThis === "object"
    && "crossOriginIsolated" in globalThis
    && (globalThis as { readonly crossOriginIsolated?: boolean }).crossOriginIsolated === false
  ) {
    return false;
  }
  try {
    const probe = new SharedArrayBuffer(SAB_ALIGN_BYTES);
    const view = new Int32Array(probe);
    Atomics.store(view, 0, 1);
    return Atomics.load(view, 0) === 1;
  } catch {
    return false;
  }
}

export class SabCommandRing implements CommandRingTransport {
  public readonly mode = "shared-atomics" as const;
  public readonly buffer: SharedArrayBuffer;
  public readonly capacitySlots: number;
  private readonly capacityMask: number;
  private readonly backpressure: SabRingBackpressurePolicy;
  private readonly ctrl: Int32Array;
  private readonly bytes: Uint8Array;
  private readonly cmdView: DataView;

  private constructor(buffer: SharedArrayBuffer, capacitySlots: number, backpressure: SabRingBackpressurePolicy) {
    this.buffer = buffer;
    this.capacitySlots = capacitySlots;
    this.capacityMask = capacitySlots - 1;
    this.backpressure = backpressure;
    this.ctrl = new Int32Array(buffer, 0, SAB_HEADER_BYTES / 4);
    this.bytes = new Uint8Array(buffer);
    this.cmdView = new DataView(buffer);
  }

  public static create(
    capacitySlots = 512,
    options: { readonly backpressure?: SabRingBackpressurePolicy; readonly initialEpoch?: number } = {},
  ): SabCommandRing {
    if (!isValidPowerOfTwoCapacity(capacitySlots)) {
      throw new RangeError(`SAB ring capacitySlots must be power-of-two in [2..16384], received ${capacitySlots}`);
    }
    const buffer = new SharedArrayBuffer(SAB_HEADER_BYTES + capacitySlots * SAB_CMD_BYTES);
    const ring = new SabCommandRing(buffer, capacitySlots, options.backpressure ?? "reject-when-full");
    Atomics.store(ring.ctrl, SabControlSlot.Magic, SAB_MAGIC | 0);
    Atomics.store(ring.ctrl, SabControlSlot.CapacitySlots, capacitySlots | 0);
    Atomics.store(ring.ctrl, SabControlSlot.WriteCursor, 0);
    Atomics.store(ring.ctrl, SabControlSlot.ReadCursor, 0);
    Atomics.store(ring.ctrl, SabControlSlot.DroppedCount, 0);
    Atomics.store(ring.ctrl, SabControlSlot.ClosedFlag, 0);
    Atomics.store(ring.ctrl, SabControlSlot.Epoch, (options.initialEpoch ?? 1) | 0);
    return ring;
  }

  public static attach(
    buffer: SharedArrayBuffer,
    options: { readonly backpressure?: SabRingBackpressurePolicy } = {},
  ): SabCommandRing {
    if (buffer.byteLength < SAB_HEADER_BYTES + 2 * SAB_CMD_BYTES) {
      throw new RangeError("Attached SharedArrayBuffer smaller than minimum SAB ring header");
    }
    const ctrl = new Int32Array(buffer, 0, SAB_HEADER_BYTES / 4);
    const magic = Atomics.load(ctrl, SabControlSlot.Magic) >>> 0;
    const capacity = Atomics.load(ctrl, SabControlSlot.CapacitySlots) >>> 0;
    if (magic !== SAB_MAGIC || !isValidPowerOfTwoCapacity(capacity)) {
      throw new Error("Invalid SharedArrayBuffer command ring magic or capacity");
    }
    if (buffer.byteLength < SAB_HEADER_BYTES + capacity * SAB_CMD_BYTES) {
      throw new RangeError("SharedArrayBuffer byteLength does not match ring slot capacity");
    }
    return new SabCommandRing(buffer, capacity, options.backpressure ?? "reject-when-full");
  }

  public advanceEpoch(): number {
    return (Atomics.add(this.ctrl, SabControlSlot.Epoch, 1) + 1) >>> 0;
  }

  public readEpoch(): number {
    return Atomics.load(this.ctrl, SabControlSlot.Epoch) >>> 0;
  }

  public isClosed(): boolean {
    return Atomics.load(this.ctrl, SabControlSlot.ClosedFlag) !== 0;
  }

  public close(): void {
    Atomics.store(this.ctrl, SabControlSlot.ClosedFlag, 1);
  }

  public seedCursorsForTest(writeCursorUnsigned: number, readCursorUnsigned: number): void {
    Atomics.store(this.ctrl, SabControlSlot.WriteCursor, writeCursorUnsigned | 0);
    Atomics.store(this.ctrl, SabControlSlot.ReadCursor, readCursorUnsigned | 0);
  }

  private reserveWriteSlot(writeCur: number): SabRingStatusCode {
    let readCur = Atomics.load(this.ctrl, SabControlSlot.ReadCursor) >>> 0;
    let used = (writeCur - readCur) >>> 0;
    const maxDropSteps = this.capacitySlots + 1;
    for (let step = 0; used >= this.capacitySlots && step < maxDropSteps; step += 1) {
      if (this.backpressure !== "drop-oldest") {
        Atomics.add(this.ctrl, SabControlSlot.DroppedCount, 1);
        return SabRingStatus.RingFull;
      }
      const nextRead = (readCur + 1) >>> 0;
      const witnessed = Atomics.compareExchange(
        this.ctrl,
        SabControlSlot.ReadCursor,
        readCur | 0,
        nextRead | 0,
      ) >>> 0;
      if (witnessed === readCur) {
        Atomics.add(this.ctrl, SabControlSlot.DroppedCount, 1);
        readCur = nextRead;
      } else {
        readCur = witnessed;
      }
      used = (writeCur - readCur) >>> 0;
    }
    if (used >= this.capacitySlots) {
      Atomics.add(this.ctrl, SabControlSlot.DroppedCount, 1);
      return SabRingStatus.RingFull;
    }
    return SabRingStatus.Ok;
  }

  public pushCommand(cmd: SabCommandSlotData): SabRingStatusCode {
    if (this.isClosed()) return SabRingStatus.Closed;
    if (cmd.bodyBytes.byteLength > SAB_BODY_BYTES) return SabRingStatus.InvalidPayload;
    const currentEpoch = this.readEpoch();
    if ((cmd.epoch >>> 0) < currentEpoch) return SabRingStatus.StaleEpoch;

    const writeCur = Atomics.load(this.ctrl, SabControlSlot.WriteCursor) >>> 0;
    const slotStatus = this.reserveWriteSlot(writeCur);
    if (slotStatus !== SabRingStatus.Ok) return slotStatus;

    const slotIndex = writeCur & this.capacityMask;
    const byteOffset = SAB_HEADER_BYTES + slotIndex * SAB_CMD_BYTES;
    this.cmdView.setUint32(byteOffset, cmd.op >>> 0, true);
    this.cmdView.setUint32(byteOffset + 4, cmd.flags >>> 0, true);
    this.cmdView.setUint32(byteOffset + 8, cmd.epoch >>> 0, true);
    this.cmdView.setUint32(byteOffset + 12, cmd.sequence >>> 0, true);
    const bodyStart = byteOffset + 16;
    this.bytes.fill(0, bodyStart, bodyStart + SAB_BODY_BYTES);
    if (cmd.bodyBytes.byteLength > 0) {
      this.bytes.set(cmd.bodyBytes, bodyStart);
    }
    Atomics.store(this.ctrl, SabControlSlot.WriteCursor, ((writeCur + 1) >>> 0) | 0);
    return SabRingStatus.Ok;
  }

  private readSlotFields(readCur: number, outBody: Uint8Array): SabCommandSlotData {
    const slotIndex = readCur & this.capacityMask;
    const byteOffset = SAB_HEADER_BYTES + slotIndex * SAB_CMD_BYTES;
    const op = this.cmdView.getUint32(byteOffset, true) as SabRingOpCode;
    const flags = this.cmdView.getUint32(byteOffset + 4, true);
    const epoch = this.cmdView.getUint32(byteOffset + 8, true);
    const sequence = this.cmdView.getUint32(byteOffset + 12, true);
    const bodySlice = this.bytes.subarray(byteOffset + 16, byteOffset + SAB_CMD_BYTES);
    outBody.set(bodySlice, 0);
    return { op, flags, epoch, sequence, bodyBytes: outBody.subarray(0, SAB_BODY_BYTES) };
  }

  public popCommand(outBody: Uint8Array = new Uint8Array(SAB_BODY_BYTES)): {
    status: SabRingStatusCode;
    command: SabCommandSlotData | null;
  } {
    const maxAttempts = this.capacitySlots * 4 + 16;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const readCur = Atomics.load(this.ctrl, SabControlSlot.ReadCursor) >>> 0;
      const writeCur = Atomics.load(this.ctrl, SabControlSlot.WriteCursor) >>> 0;
      const used = (writeCur - readCur) >>> 0;
      if (used === 0) {
        return { status: this.isClosed() ? SabRingStatus.Closed : SabRingStatus.RingEmpty, command: null };
      }
      if (used > this.capacitySlots) {
        return { status: SabRingStatus.Overrun, command: null };
      }
      const command = this.readSlotFields(readCur, outBody);
      const afterWriteCur = Atomics.load(this.ctrl, SabControlSlot.WriteCursor) >>> 0;
      const witnessedRead = Atomics.compareExchange(
        this.ctrl,
        SabControlSlot.ReadCursor,
        readCur | 0,
        ((readCur + 1) >>> 0) | 0,
      ) >>> 0;
      if (witnessedRead !== readCur) {
        if (this.backpressure !== "drop-oldest") {
          return { status: SabRingStatus.Overrun, command: null };
        }
        continue;
      }
      if (((afterWriteCur - readCur) >>> 0) > this.capacitySlots) {
        return { status: SabRingStatus.Overrun, command: null };
      }
      const activeEpoch = this.readEpoch();
      if (command.epoch < activeEpoch && command.op !== SabRingOp.FlushEpoch && command.op !== SabRingOp.Shutdown) {
        return { status: SabRingStatus.StaleEpoch, command: null };
      }
      return { status: SabRingStatus.Ok, command };
    }
    return { status: SabRingStatus.Overrun, command: null };
  }

  public telemetry(): SabCommandTelemetry {
    const writeCur = Atomics.load(this.ctrl, SabControlSlot.WriteCursor) >>> 0;
    const readCur = Atomics.load(this.ctrl, SabControlSlot.ReadCursor) >>> 0;
    return {
      mode: "shared-atomics",
      capacitySlots: this.capacitySlots,
      occupiedSlots: (writeCur - readCur) >>> 0,
      droppedCount: Atomics.load(this.ctrl, SabControlSlot.DroppedCount) >>> 0,
      epoch: this.readEpoch(),
      closed: this.isClosed(),
    };
  }
}

export class TransferableCommandChannel implements CommandRingTransport {
  public readonly mode = "transferable-fallback" as const;
  public readonly buffer = null;
  private readonly capacitySlots: number;
  private readonly backpressure: SabRingBackpressurePolicy;
  private readonly queue: ArrayBuffer[] = [];
  private readonly postTransfer?: (frame: ArrayBuffer, transfer: Transferable[]) => void;
  private epochValue = 1;
  private droppedCount = 0;
  private closedFlag = false;

  public constructor(
    capacitySlots = 512,
    options: {
      readonly backpressure?: SabRingBackpressurePolicy;
      readonly postTransfer?: (frame: ArrayBuffer, transfer: Transferable[]) => void;
    } = {},
  ) {
    this.capacitySlots = Math.max(2, capacitySlots);
    this.backpressure = options.backpressure ?? "reject-when-full";
    this.postTransfer = options.postTransfer;
  }

  public advanceEpoch(): number {
    this.epochValue = (this.epochValue + 1) >>> 0;
    return this.epochValue;
  }

  public readEpoch(): number {
    return this.epochValue;
  }

  public isClosed(): boolean {
    return this.closedFlag;
  }

  public close(): void {
    this.closedFlag = true;
    this.queue.length = 0;
  }

  public pushCommand(cmd: SabCommandSlotData): SabRingStatusCode {
    if (this.closedFlag) return SabRingStatus.Closed;
    if (cmd.bodyBytes.byteLength > SAB_BODY_BYTES) return SabRingStatus.InvalidPayload;
    if ((cmd.epoch >>> 0) < this.epochValue) return SabRingStatus.StaleEpoch;

    const frame = new ArrayBuffer(SAB_CMD_BYTES);
    const view = new DataView(frame);
    view.setUint32(0, cmd.op >>> 0, true);
    view.setUint32(4, cmd.flags >>> 0, true);
    view.setUint32(8, cmd.epoch >>> 0, true);
    view.setUint32(12, cmd.sequence >>> 0, true);
    new Uint8Array(frame, 16, SAB_BODY_BYTES).set(cmd.bodyBytes, 0);

    if (this.postTransfer) {
      this.postTransfer(frame, [frame]);
      return SabRingStatus.Ok;
    }
    if (this.queue.length >= this.capacitySlots) {
      if (this.backpressure === "drop-oldest") {
        this.queue.shift();
        this.droppedCount += 1;
      } else {
        this.droppedCount += 1;
        return SabRingStatus.RingFull;
      }
    }
    this.queue.push(frame);
    return SabRingStatus.Ok;
  }

  public popCommand(outBody: Uint8Array = new Uint8Array(SAB_BODY_BYTES)): {
    status: SabRingStatusCode;
    command: SabCommandSlotData | null;
  } {
    const next = this.queue.shift();
    if (!next) {
      return { status: this.closedFlag ? SabRingStatus.Closed : SabRingStatus.RingEmpty, command: null };
    }
    const view = new DataView(next);
    const op = view.getUint32(0, true) as SabRingOpCode;
    const flags = view.getUint32(4, true);
    const epoch = view.getUint32(8, true);
    const sequence = view.getUint32(12, true);
    outBody.set(new Uint8Array(next, 16, SAB_BODY_BYTES), 0);
    if (epoch < this.epochValue && op !== SabRingOp.FlushEpoch && op !== SabRingOp.Shutdown) {
      return { status: SabRingStatus.StaleEpoch, command: null };
    }
    return { status: SabRingStatus.Ok, command: { op, flags, epoch, sequence, bodyBytes: outBody.subarray(0, SAB_BODY_BYTES) } };
  }

  public telemetry(): SabCommandTelemetry {
    return {
      mode: "transferable-fallback",
      capacitySlots: this.capacitySlots,
      occupiedSlots: this.queue.length,
      droppedCount: this.droppedCount,
      epoch: this.epochValue,
      closed: this.closedFlag,
    };
  }
}

export function createCommandRingTransport(options: {
  readonly capacitySlots?: number;
  readonly backpressure?: SabRingBackpressurePolicy;
  readonly crossOriginIsolatedHint?: boolean;
  readonly postTransfer?: (frame: ArrayBuffer, transfer: Transferable[]) => void;
} = {}): CommandRingTransport {
  const capacity = options.capacitySlots ?? 512;
  if (isSabIsolationSupported(options.crossOriginIsolatedHint)) {
    return SabCommandRing.create(capacity, { backpressure: options.backpressure });
  }
  return new TransferableCommandChannel(capacity, {
    backpressure: options.backpressure,
    postTransfer: options.postTransfer,
  });
}
