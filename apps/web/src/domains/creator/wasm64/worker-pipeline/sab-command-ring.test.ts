import { describe, expect, it, vi } from "vitest";

import {
  SAB_BODY_BYTES,
  SAB_CMD_BYTES,
  SAB_HEADER_BYTES,
  STROKE_SAMPLE_BYTES,
  SabCommandRing,
  SabRingFlag,
  SabRingOp,
  SabRingStatus,
  TransferableCommandChannel,
  createCommandRingTransport,
  packStrokeSample,
  unpackStrokeSample,
  type StrokeSampleRecord,
} from "./sab-command-ring";

function sampleFixture(overrides: Partial<StrokeSampleRecord> = {}): StrokeSampleRecord {
  return {
    x: 128.5,
    y: 256.25,
    pressure: 0.75,
    tiltX: 12,
    tiltY: -6,
    twist: 45,
    speed: 320,
    timestampMs: 1734321000123.5,
    toolId: 3,
    colorRgba: 0xff223344,
    strokePhase: 1,
    pointerType: 1,
    ...overrides,
  };
}

describe("sab-command-ring", () => {
  it("packs and unpacks exact 48-byte StrokeSampleRecord while rejecting non-finite coords", () => {
    const src = sampleFixture({ pressure: 0 });
    const bytes = packStrokeSample(src);
    expect(bytes.byteLength).toBe(STROKE_SAMPLE_BYTES);
    const decoded = unpackStrokeSample(bytes);
    expect(decoded.x).toBeCloseTo(128.5, 4);
    expect(decoded.y).toBeCloseTo(256.25, 4);
    expect(decoded.pressure).toBe(0);
    expect(decoded.timestampMs).toBe(1734321000123.5);
    expect(decoded.toolId).toBe(3);
    expect(decoded.colorRgba).toBe(0xff223344);
    expect(() => packStrokeSample(sampleFixture({ x: Number.NaN }))).toThrow(RangeError);
  });

  it("maintains strict SPSC ordering and cache-line header geometry across SharedArrayBuffer", () => {
    const ring = SabCommandRing.create(8, { backpressure: "reject-when-full" });
    expect(ring.buffer.byteLength).toBe(SAB_HEADER_BYTES + 8 * SAB_CMD_BYTES);
    const attached = SabCommandRing.attach(ring.buffer);

    for (let i = 1; i <= 8; i += 1) {
      const body = packStrokeSample(sampleFixture({ x: i * 10 }));
      expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: SabRingFlag.Coalesced, epoch: 1, sequence: i, bodyBytes: body })).toBe(SabRingStatus.Ok);
    }
    // Capacity full -> explicit reject
    expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: 0, epoch: 1, sequence: 9, bodyBytes: new Uint8Array(SAB_BODY_BYTES) })).toBe(SabRingStatus.RingFull);
    expect(ring.telemetry().droppedCount).toBe(1);

    for (let i = 1; i <= 8; i += 1) {
      const popped = attached.popCommand();
      expect(popped.status).toBe(SabRingStatus.Ok);
      expect(popped.command?.sequence).toBe(i);
      expect(unpackStrokeSample(popped.command!.bodyBytes).x).toBeCloseTo(i * 10, 4);
    }
    expect(attached.popCommand().status).toBe(SabRingStatus.RingEmpty);
  });

  it("handles drop-oldest backpressure and unsigned 32-bit cursor wrap-around across 0x7fffffff & 0xffffffff", () => {
    const ring = SabCommandRing.create(4, { backpressure: "drop-oldest" });
    ring.seedCursorsForTest(0x7ffffffe, 0x7ffffffe);
    for (let seq = 1; seq <= 6; seq += 1) {
      expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: 0, epoch: 1, sequence: seq, bodyBytes: new Uint8Array(4) })).toBe(SabRingStatus.Ok);
    }
    expect(ring.telemetry().occupiedSlots).toBe(4);
    expect(ring.popCommand().command?.sequence).toBe(3);

    ring.seedCursorsForTest(0xfffffffd, 0xfffffffd);
    for (let seq = 10; seq <= 13; seq += 1) {
      expect(ring.pushCommand({ op: SabRingOp.TileComposite, flags: 0, epoch: 1, sequence: seq, bodyBytes: new Uint8Array(4) })).toBe(SabRingStatus.Ok);
    }
    expect(ring.popCommand().command?.sequence).toBe(10);
    expect(ring.popCommand().command?.sequence).toBe(11);
  });

  it("discards stale epochs and enforces closed lifecycle", () => {
    const ring = SabCommandRing.create(4);
    const body = packStrokeSample(sampleFixture());
    expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: 0, epoch: 1, sequence: 1, bodyBytes: body })).toBe(SabRingStatus.Ok);
    const nextEpoch = ring.advanceEpoch();
    expect(nextEpoch).toBe(2);
    expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: 0, epoch: 1, sequence: 2, bodyBytes: body })).toBe(SabRingStatus.StaleEpoch);
    expect(ring.popCommand().status).toBe(SabRingStatus.StaleEpoch);

    ring.close();
    expect(ring.pushCommand({ op: SabRingOp.StrokeDab, flags: 0, epoch: 2, sequence: 3, bodyBytes: body })).toBe(SabRingStatus.Closed);
  });

  it("downgrades seamlessly to Transferable ArrayBuffer postMessage when crossOriginIsolated is false", () => {
    const postSpy = vi.fn<(buf: ArrayBuffer, transfer: Transferable[]) => void>();
    const transport = createCommandRingTransport({
      crossOriginIsolatedHint: false,
      postTransfer: postSpy,
    });
    expect(transport).toBeInstanceOf(TransferableCommandChannel);
    expect(transport.mode).toBe("transferable-fallback");
    const status = transport.pushCommand({
      op: SabRingOp.StrokeDab,
      flags: SabRingFlag.None,
      epoch: 1,
      sequence: 7,
      bodyBytes: packStrokeSample(sampleFixture()),
    });
    expect(status).toBe(SabRingStatus.Ok);
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [buf, transferList] = postSpy.mock.calls[0]!;
    expect(buf.byteLength).toBe(SAB_CMD_BYTES);
    expect(transferList[0]).toBe(buf);
  });
});
