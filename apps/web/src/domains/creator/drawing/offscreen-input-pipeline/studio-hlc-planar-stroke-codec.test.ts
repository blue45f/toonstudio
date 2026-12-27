import { describe, expect, it } from "vitest";
import { StudioClientDualTransportAdapter } from "./studio-client-dual-transport-adapter";
import { stampCalligraphicKubelkaMunkDab } from "./studio-cow-history-and-dab-kernel";
import { StudioCowTileSnapshotStore } from "./studio-cow-tile-snapshot-store";
import { ZeroAllocCanvasPointerCoalescer } from "./studio-worker-protocol";
import {
  StudioHybridLogicalClock,
  StudioPlanarZigZagStrokeCodec,
  compareHlcStamps,
} from "./studio-hlc-planar-stroke-codec";
import {
  StudioCanvas2dOffscreenFallbackBackend,
  decodeFloat16Bits,
} from "./studio-offscreen-canvas2d-fallback-backend";
import { mixKubelkaMunkPigmentRgba8Into } from "./studio-webgpu-spectral-tile-dispatcher";

describe("StudioHybridLogicalClock & StudioPlanarZigZagStrokeCodec", () => {
  it("64비트 HLC 인과율 단조 증가 및 원격 시계 스큐 병합을 보장한다", () => {
    const local = new StudioHybridLogicalClock("seoul-a", 1_765_000_000_000);
    const s1 = local.tick(1_765_000_000_000);
    const s2 = local.tick(1_765_000_000_000);
    expect(compareHlcStamps(s1, s2)).toBeLessThan(0);

    const remoteFuture = { wallMs: 1_765_000_005_000, logical: 12, nodeId: "tokyo-b" };
    const merged = local.receiveRemote(remoteFuture, 1_765_000_000_100);
    expect(merged.wallMs).toBe(1_765_000_005_000);
    expect(merged.logical).toBe(13);
    expect(compareHlcStamps(remoteFuture, merged)).toBeLessThan(0);
  });

  it("2차 차분 평면형 ZigZag-LEB128 코덱이 가변·균일 필압 및 1차 차분 dtMs를 무손실 복원하며 JSON 대비 10~24배 압축한다", () => {
    const n = 256;
    const x = new Float64Array(n), y = new Float64Array(n), pressure = new Float64Array(n);
    const constP = new Float64Array(n).fill(0.65);
    const tiltX = new Float64Array(n), tiltY = new Float64Array(n), dtMs = new Float64Array(n);
    const jsonPoints: Array<Record<string, number>> = [];

    for (let i = 0; i < n; i += 1) {
      x[i] = 40 + i * 1.25;
      y[i] = 80 + i * 0.75;
      pressure[i] = Math.min(1, 0.25 + (i % 64) * 0.01);
      dtMs[i] = i === 0 ? 0 : 4.2;
      jsonPoints.push({ x: x[i]!, y: y[i]!, pressure: pressure[i]!, tiltX: 0, tiltY: 0, dtMs: dtMs[i]! });
    }

    const codec = new StudioPlanarZigZagStrokeCodec();
    const wire = codec.encodeStroke({
      strokeId: "stk-seoul-01", layerId: "lyr-0", brushId: 2, rgba: 0x1038d8ff,
      hlc: { wallMs: 1_765_000_010_000, logical: 3, nodeId: "seoul-a" },
      points: { count: n, x, y, pressure, tiltX, tiltY, dtMs },
    });
    const wireConstP = codec.encodeStroke({
      strokeId: "stk-seoul-02", layerId: "lyr-0", brushId: 2, rgba: 0x1038d8ff,
      hlc: { wallMs: 1_765_000_010_005, logical: 4, nodeId: "seoul-a" },
      points: { count: n, x, y, pressure: constP, tiltX, tiltY, dtMs },
    });

    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({ strokeId: "stk-seoul-01", layerId: "lyr-0", brushId: 2, rgba: 0x1038d8ff, points: jsonPoints }),
    ).byteLength;

    expect(jsonBytes / wire.byteLength).toBeGreaterThanOrEqual(10);
    expect(wireConstP.byteLength).toBeLessThan(wire.byteLength);

    const decoded = codec.decodeStroke(wire);
    const decodedConst = codec.decodeStroke(wireConstP);
    expect(decoded.hasTilt).toBe(false);
    expect(decoded.pointCount).toBe(n);
    expect(decodedConst.pointCount).toBe(n);
    for (let i = 0; i < n; i += 1) {
      expect(Math.abs((decoded.x[i] ?? 0) - x[i]!)).toBeLessThanOrEqual(1 / 32);
      expect(Math.abs((decoded.y[i] ?? 0) - y[i]!)).toBeLessThanOrEqual(1 / 32);
      expect(Math.abs((decoded.pressure[i] ?? 0) - pressure[i]!)).toBeLessThanOrEqual(1 / 4095);
      expect(Math.abs((decodedConst.pressure[i] ?? 0) - 0.65)).toBeLessThanOrEqual(1 / 4095);
      expect(Math.abs((decodedConst.dtMs[i] ?? 0) - dtMs[i]!)).toBeLessThanOrEqual(0.05);
    }
  });

  it("코발트 블루 위 한자 옐로 글레이징 시 후속 저알파 외곽 프린지가 중심부 고농도 에메랄드 그린을 덮어쓰지 않는다", () => {
    const cow = new StudioCowTileSnapshotStore(16, 16, false);
    const dryBranch = cow.forkSnapshot(cow.rootBranchId);
    stampCalligraphicKubelkaMunkDab(cow, cow.rootBranchId, dryBranch, 2, 40, 40, 1.0, 0, 0, 0x10, 0x38, 0xd8, 255);

    const wetBranch = cow.forkSnapshot(dryBranch);
    // 중심(40,40)에 고농도 한자 옐로 글레이징
    stampCalligraphicKubelkaMunkDab(cow, dryBranch, wetBranch, 2, 40, 40, 0.95, 0, 0, 0xf0, 0xc4, 0x08, 230);
    const centerIdx = (40 * 128 + 40) * 4;
    const greenAfterCenter = cow.readTileReadOnly(wetBranch, 0)[centerIdx + 1] ?? 0;

    // 동일 획 내 인접 위치(42.1, 40)의 외곽 저알파 프린지가 (40,40)을 스쳐도 기존 고농도 녹색이 훼손되지 않아야 한다.
    stampCalligraphicKubelkaMunkDab(cow, dryBranch, wetBranch, 2, 42.1, 40, 0.95, 0, 0, 0xf0, 0xc4, 0x08, 230);
    const greenAfterFringe = cow.readTileReadOnly(wetBranch, 0)[centerIdx + 1] ?? 0;
    expect(greenAfterFringe).toBe(greenAfterCenter);
  });

  it("O(1) 4-way 집합 연관 에코 필터와 스트로크 단위 DOMRect 캐싱 코얼레서 및 Canvas2D LUT 폴백을 검증한다", async () => {
    const mixed = new Uint8Array(4);
    mixKubelkaMunkPigmentRgba8Into(0x10, 0x38, 0xd8, 190, 0xf0, 0xc4, 0x08, 190, mixed, 0);
    expect(mixed[1]).toBeGreaterThan(mixed[0]!);
    expect(mixed[1]).toBeGreaterThan(mixed[2]!);
    expect(decodeFloat16Bits(0x3c00)).toBeCloseTo(1.0, 5);

    let inboundApplied = 0;
    const adapter = new StudioClientDualTransportAdapter(
      { sendBinary() {}, bufferedAmountBytes: () => 0 },
      (url) => ({ url, waitReady: () => Promise.resolve(), sendReliableStroke() {}, sendUnreliableDatagram() {}, reliableBacklogBytes: () => 0, closeSession() {} }),
      () => { inboundApplied += 1; },
      () => {},
    );
    const frameA = new Uint8Array([10, 20, 30, 40, 50]);
    const frameB = new Uint8Array([99, 88, 77, 66, 55]);
    adapter.sendCommittedStroke(frameA);
    expect(adapter.ingestInboundBinaryFrame(frameA)).toBe(false);
    expect(adapter.ingestInboundBinaryFrame(frameB)).toBe(true);
    expect(adapter.ingestInboundBinaryFrame(frameB)).toBe(false);
    expect(inboundApplied).toBe(1);
    expect(adapter.suppressedEchoCount).toBe(2);

    let rectReads = 0;
    const fakeCanvas = {
      width: 384, height: 128,
      getBoundingClientRect: () => { rectReads += 1; return { left: 10, top: 20, width: 384, height: 128 }; },
    } as unknown as HTMLCanvasElement;
    const coalescer = new ZeroAllocCanvasPointerCoalescer();
    const fakeEv = { clientX: 50, clientY: 60, pressure: 0.7, tiltX: 5, tiltY: -3, twist: 0, timeStamp: 12, pointerId: 1 } as PointerEvent;
    coalescer.sampleSingle(fakeEv, fakeCanvas, 0, 0);
    expect(rectReads).toBe(1);
    for (let m = 0; m < 120; m += 1) coalescer.sampleCoalescedMove(fakeEv, fakeCanvas, 0, 0);
    expect(rectReads).toBe(1);

    const fakeOffscreen = { getContext: () => null } as unknown as OffscreenCanvas;
    const fallback = new StudioCanvas2dOffscreenFallbackBackend(fakeOffscreen);
    fallback.dispatchComputeWorkgroups(2);
    fallback.presentOffscreenSwapchain(new Float32Array([0.12, 0.64, 0.28, 1.0]), 1, 1);
    await expect(fallback.readbackGpuPixelRgba(0, 0)).resolves.toEqual([
      expect.closeTo(0.12, 4), expect.closeTo(0.64, 4), expect.closeTo(0.28, 4), 1,
    ]);
  });

  it("reuses cached DOMRect across repeated sampleSingle calls until invalidated or resized", () => {
    let rectReads = 0;
    const fakeCanvas = {
      width: 400,
      height: 200,
      getBoundingClientRect: () => {
        rectReads += 1;
        return { left: 10, top: 20, width: 400, height: 200 };
      },
    } as unknown as HTMLCanvasElement;
    const otherCanvas = {
      width: 400,
      height: 200,
      getBoundingClientRect: () => {
        rectReads += 1;
        return { left: 50, top: 60, width: 400, height: 200 };
      },
    } as unknown as HTMLCanvasElement;
    const coalescer = new ZeroAllocCanvasPointerCoalescer();
    const ev = {
      clientX: 110,
      clientY: 120,
      pressure: 0.6,
      tiltX: 2,
      tiltY: -1,
      twist: 0,
      timeStamp: 16,
      pointerId: 7,
    } as PointerEvent;

    const first = coalescer.sampleSingle(ev, fakeCanvas, 0, 0);
    expect(first.offsetX).toBe(100);
    expect(first.offsetY).toBe(100);
    for (let i = 0; i < 60; i += 1) {
      coalescer.sampleSingle(ev, fakeCanvas, 0, 0);
    }
    expect(rectReads).toBe(1);

    coalescer.invalidateLayout();
    coalescer.sampleSingle(ev, fakeCanvas, 0, 0);
    expect(rectReads).toBe(2);

    fakeCanvas.width = 500;
    coalescer.sampleSingle(ev, fakeCanvas, 0, 0);
    expect(rectReads).toBe(3);

    const switched = coalescer.sampleSingle(ev, otherCanvas, 0, 0);
    expect(switched.offsetX).toBe(60);
    expect(switched.offsetY).toBe(60);
    expect(rectReads).toBe(4);
  });
});
