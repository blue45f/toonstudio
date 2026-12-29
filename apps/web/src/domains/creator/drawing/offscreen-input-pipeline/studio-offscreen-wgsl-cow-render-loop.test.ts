import { describe, expect, it, vi } from "vitest";
import { formatStudioDeviceLossDrillStatus } from "./studio-device-loss-drill-status";
import {
  SabSpscPointerRingView, StudioMainThreadPointerProducer,
  allocateSabSpscPointerRingBuffer, type ZeroVdomHudSnapshot,
} from "./studio-sab-spsc-pointer-ring";
import { StudioStylusEuroCatmullStabilizer } from "./studio-stylus-euro-catmull-stabilizer";
import { StudioCowTileSnapshotStore, computeBytesCrc32 } from "./studio-cow-tile-snapshot-store";
import {
  InWorkerSqliteCheckpointCatalog, MultiTabWebLockRegistry, StudioSqliteOpfsCowCheckpointer,
} from "./studio-sqlite-opfs-cow-checkpointer";
import { StudioClientDualTransportAdapter } from "./studio-client-dual-transport-adapter";
import { StudioSpscWorkerInputOrchestrator } from "./studio-spsc-worker-input-orchestrator";
import {
  StudioWebGpuSpectralTileDispatcher, evaluateKubelkaMunk8DisplayP3Into,
  type GpuDestroyableResourceLike, type OffscreenWebGpuBackendLike,
} from "./studio-webgpu-spectral-tile-dispatcher";
import { StudioOffscreenWgslCowRenderLoop } from "./studio-offscreen-wgsl-cow-render-loop";

function createMockWebGpuBackend(deviceId: string): OffscreenWebGpuBackendLike & {
  dispatches: number;
  presents: number;
  resources: GpuDestroyableResourceLike[];
} {
  const resources: GpuDestroyableResourceLike[] = [];
  return {
    deviceId, isLost: false, dispatches: 0, presents: 0, resources,
    createTrackedBuffer(label: string): GpuDestroyableResourceLike {
      const r: GpuDestroyableResourceLike = { label, destroyed: false, destroy() { this.destroyed = true; } };
      resources.push(r);
      return r;
    },
    createTrackedAtlasTexture(label: string): GpuDestroyableResourceLike {
      const r: GpuDestroyableResourceLike = { label, destroyed: false, destroy() { this.destroyed = true; } };
      resources.push(r);
      return r;
    },
    writeAlignedBuffer(_target, dstOffset, _src, _srcOffset, byteLength) {
      if ((dstOffset & 63) !== 0 || (byteLength & 63) !== 0) {
        throw new Error(`64바이트 비정렬 GPU 업로드 감지: offset=${dstOffset}, len=${byteLength}`);
      }
    },
    dispatchComputeWorkgroups(count: number) { this.dispatches += count; },
    presentOffscreenSwapchain() { this.presents += 1; },
  };
}

function atlasDigestCrc32(f32: Float32Array): number {
  return computeBytesCrc32(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
}

describe("StudioOffscreenWgslCowRenderLoop", () => {
  it("유휴 프레임 디스패치 0건, 690x20000px 뷰포트 오프스크린 보류·스크롤 플러시, pointercancel VRAM 즉시 롤백 및 device.lost 복구를 수행한다", () => {
    const sab = allocateSabSpscPointerRingBuffer(1024, true);
    const producerRing = new SabSpscPointerRingView(sab);
    const consumerRing = new SabSpscPointerRingView(sab);
    const producer = new StudioMainThreadPointerProducer(producerRing, 2);

    const cowStore = new StudioCowTileSnapshotStore(1024, 192, false);
    const disk = new Uint8Array(64 * 65_536);
    const checkpointer = new StudioSqliteOpfsCowCheckpointer(
      "ep-vitest-01", "tab-1",
      {
        writeAtOffset(off, src) { disk.set(src, off); return src.byteLength; },
        readAtOffset(off, dst) { dst.set(disk.subarray(off, off + dst.byteLength)); return dst.byteLength; },
        flush() {}, getSizeBytes: () => disk.byteLength,
      },
      new InWorkerSqliteCheckpointCatalog(),
      new MultiTabWebLockRegistry(),
    );
    const transport = new StudioClientDualTransportAdapter(
      { sendBinary() {}, bufferedAmountBytes: () => 0 },
      (url) => ({
        url, waitReady: () => Promise.resolve(),
        sendReliableStroke() {}, sendUnreliableDatagram() {},
        reliableBacklogBytes: () => 0, closeSession() {},
      }),
      () => {}, () => {},
    );
    let logicalCounter = 0;
    const orchestrator = new StudioSpscWorkerInputOrchestrator(
      consumerRing, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, transport,
      { nodeId: "wacom-kr", tick: (wallMs) => ({ wallMs, logical: ++logicalCounter, nodeId: "wacom-kr" }) },
      { encodeStroke: () => new Uint8Array([1, 2, 3, 4]) },
      1, 6,
    );

    const gpu1 = createMockWebGpuBackend("gpu-primary");
    const dispatcher = new StudioWebGpuSpectralTileDispatcher(gpu1, 768, 1280, 128);
    const loop = new StudioOffscreenWgslCowRenderLoop(
      orchestrator, dispatcher, 690, 20_000, { x: 0, y: 0, width: 690, height: 1280 }, 240,
    );
    const cleanPaperAtlasCrc = atlasDigestCrc32(dispatcher.atlasRgbaF32);

    // 1. 유휴 프레임: 0 디스패치
    const idleReport = loop.tickFrame(0);
    expect(idleReport.dispatchedWorkgroups).toBe(0);
    expect(gpu1.dispatches).toBe(0);

    // 2. 오프스크린(y = 18,432px -> tileY = 144) 더티 타일 보류 및 스크롤 진입 시 즉시 플러시
    const offscreenTile = 144 * 6 + 1;
    const subtile23Offset = ((3 * 16) * 128 + (2 * 16)) * 4;
    cowStore.writeTileSubregion(orchestrator.currentCanvasBranchId, offscreenTile, subtile23Offset, new Uint8Array([20, 90, 220, 255]), 2, 3);
    const culledFrame = loop.tickFrame(4.167);
    expect(culledFrame.dispatchedWorkgroups).toBe(0);
    expect(culledFrame.culledOffscreenTiles).toBe(1);

    loop.setViewport({ x: 0, y: 18_432, width: 690, height: 1280 });
    const scrolledFrame = loop.tickFrame(8.334);
    expect(scrolledFrame.dispatchedWorkgroups).toBeGreaterThanOrEqual(1);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).not.toBe(cleanPaperAtlasCrc);

    loop.setViewport({ x: 0, y: 0, width: 690, height: 1280 });
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).toBe(cleanPaperAtlasCrc);

    // 3. 활성 스트로크 도중 pointercancel 팜 리젝션 -> OffscreenCanvas 아틀라스 1프레임 비트 단위 복원
    producer.setActiveToolParams(1, 0, 0x0d38e0ff);
    producer.onPointerDown({ offsetX: 64, offsetY: 64, pressure: 0.8, tiltX: 5, tiltY: 4, timeStamp: 12, pointerId: 1 });
    producer.onPointerMove({ offsetX: 84, offsetY: 84, pressure: 0.85, tiltX: 5, tiltY: 4, timeStamp: 16, pointerId: 1 });
    const midStrokeReport = loop.tickFrame(16.0);
    expect(midStrokeReport.dispatchedWorkgroups).toBeGreaterThan(0);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).not.toBe(cleanPaperAtlasCrc);

    producer.onPointerCancel({ offsetX: 84, offsetY: 84, pressure: 0, tiltX: 0, tiltY: 0, timeStamp: 20, pointerId: 1 });
    const cancelRecoveryReport = loop.tickFrame(20.167);
    expect(cancelRecoveryReport.dispatchedWorkgroups).toBeGreaterThan(0);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).toBe(cleanPaperAtlasCrc);
    expect(cowStore.verifyZeroSlabLeakInvariant()).toBe(true);

    // 4. 정상 커밋 후 WebGPU device.lost 복구 및 구 리소스 100% destroy 검증
    producer.onPointerDown({ offsetX: 120, offsetY: 140, pressure: 0.9, tiltX: 3, tiltY: 2, timeStamp: 30, pointerId: 1 });
    producer.onPointerMove({ offsetX: 145, offsetY: 165, pressure: 0.9, tiltX: 3, tiltY: 2, timeStamp: 34, pointerId: 1 });
    producer.onPointerUp({ offsetX: 160, offsetY: 180, pressure: 0.7, tiltX: 3, tiltY: 2, timeStamp: 38, pointerId: 1 });
    loop.tickFrame(38.5);
    const committedAtlasCrc = atlasDigestCrc32(dispatcher.atlasRgbaF32);
    expect(committedAtlasCrc).not.toBe(cleanPaperAtlasCrc);

    const hudSnap: ZeroVdomHudSnapshot = {
      signalSeq: 0, cursorX: 0, cursorY: 0, pressure: 0, tiltAzimuthRad: 0,
      activeLod: 0, transportModeCode: 0, saveStatusCode: 0,
      gpuDispatchedWorkgroups: 0, gpuCulledOffscreenTiles: 0, gpuFrameDurationMicros: 0,
    };
    expect(producerRing.pullZeroVdomHudIfChanged(0, hudSnap)).toBe(true);
    expect(hudSnap.gpuDispatchedWorkgroups).toBeGreaterThan(0);

    const gpu2 = createMockWebGpuBackend("gpu-recovered");
    const rehydratedTiles = loop.recoverFromDeviceLoss(gpu2);
    expect(rehydratedTiles).toBeGreaterThan(0);
    expect(gpu1.resources.every((r) => r.destroyed)).toBe(true);

    let step = 0;
    do {
      loop.tickFrame(42.667 + step * 4.167);
      step += 1;
    } while (loop.hasPendingLiveGpuDirtyWork() && step < 48);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).toBe(committedAtlasCrc);

    // 5. Kubelka-Munk 청색 + 황색 감산 혼색 채도 이득 검증
    const kmP3 = new Float32Array(3);
    evaluateKubelkaMunk8DisplayP3Into(0.01, 0.06, 0.78, 0.92, 0.78, 0.02, 0.5, 1.65, kmP3);
    expect(kmP3[1]).toBeGreaterThan(kmP3[0]);
    expect(kmP3[1]).toBeGreaterThan(kmP3[2]);

    dispatcher.dispose();
    expect(dispatcher.activeGpuResourceCount).toBe(0);
  });

  it("128px 비정렬 스크롤(vpY=64)에서 상·하단 이탈 서브타일을 아틀라스 충돌 없이 클리핑하고 resetTelemetry()로 카운터를 초기화한다", () => {
    const sab = allocateSabSpscPointerRingBuffer(512, true);
    const consumerRing = new SabSpscPointerRingView(sab);
    const cowStore = new StudioCowTileSnapshotStore(1024, 64, false);
    const disk = new Uint8Array(16 * 65_536);
    const checkpointer = new StudioSqliteOpfsCowCheckpointer(
      "ep-scroll-clip", "tab-clip",
      {
        writeAtOffset(off, src) { disk.set(src, off); return src.byteLength; },
        readAtOffset(off, dst) { dst.set(disk.subarray(off, off + dst.byteLength)); return dst.byteLength; },
        flush() {}, getSizeBytes: () => disk.byteLength,
      },
      new InWorkerSqliteCheckpointCatalog(),
      new MultiTabWebLockRegistry(),
    );
    const transport = new StudioClientDualTransportAdapter(
      { sendBinary() {}, bufferedAmountBytes: () => 0 },
      (url) => ({
        url, waitReady: () => Promise.resolve(),
        sendReliableStroke() {}, sendUnreliableDatagram() {},
        reliableBacklogBytes: () => 0, closeSession() {},
      }),
      () => {}, () => {},
    );
    const orchestrator = new StudioSpscWorkerInputOrchestrator(
      consumerRing, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, transport,
      { nodeId: "clip-test", tick: (wallMs) => ({ wallMs, logical: 1, nodeId: "clip-test" }) },
      { encodeStroke: () => new Uint8Array([1, 2, 3, 4]) },
      1, 6,
    );
    const uploadedUniforms: number[] = [];
    const gpu = createMockWebGpuBackend("gpu-clip");
    const origWrite = gpu.writeAlignedBuffer.bind(gpu);
    gpu.writeAlignedBuffer = (target, dstOffset, src, srcOffset, byteLength) => {
      origWrite(target, dstOffset, src, srcOffset, byteLength);
      if (target.label === "spectral-dispatch-uniform-256b" && src instanceof Uint32Array) {
        uploadedUniforms.push(src[2] ?? 0);
      }
    };

    const dispatcher = new StudioWebGpuSpectralTileDispatcher(gpu, 768, 1280, 128);
    const loop = new StudioOffscreenWgslCowRenderLoop(
      orchestrator, dispatcher, 690, 20_000, { x: 0, y: 64, width: 690, height: 1280 }, 240,
    );

    const readAtlasRgb = (x: number, y: number): [number, number, number] => {
      const idx = (y * dispatcher.atlasWidthPx + x) * 4;
      return [
        dispatcher.atlasRgbaF32[idx] ?? 0,
        dispatcher.atlasRgbaF32[idx + 1] ?? 0,
        dispatcher.atlasRgbaF32[idx + 2] ?? 0,
      ];
    };
    const paperRgb = readAtlasRgb(0, 0);
    const branchId = orchestrator.currentCanvasBranchId;

    // tileY=0, subY=1 (canvas y=16..31) -> vpY=64 상단 바깥이므로 반드시 클리핑되어 atlasY=0/16을 오염시키지 않아야 한다.
    cowStore.writeTileSubregion(branchId, 0, ((1 * 16) * 128 + 0) * 4, new Uint8Array([240, 20, 20, 255]), 0, 1);
    // tileY=0, subY=4 (canvas y=64..79) -> vpY=64 최상단이므로 정확히 atlasY=0에 배치되어야 한다.
    cowStore.writeTileSubregion(branchId, 0, ((4 * 16) * 128 + 0) * 4, new Uint8Array([15, 70, 240, 255]), 0, 4);
    // tileY=1, subY=0 (canvas y=128..143) -> vpY=64 기준 atlasY=64에 배치되어 tileY=0/subY=4와 충돌하지 않아야 한다.
    cowStore.writeTileSubregion(branchId, 6, 0, new Uint8Array([20, 210, 40, 255]), 0, 0);
    // tileY=10, subY=4 (canvas y=1344..1359) -> vpBottom=1344 하단 바깥이므로 wrap-around 없이 클리핑되어야 한다.
    cowStore.writeTileSubregion(branchId, 10 * 6, ((4 * 16) * 128 + 0) * 4, new Uint8Array([230, 200, 10, 255]), 0, 4);

    const clippedTick = loop.tickFrame(4.167);
    expect(clippedTick.dispatchedWorkgroups).toBe(2);
    // 리틀엔디안 unpack_rgba8 규약(R=250, G=248, B=244, A=255 -> 0xfff4f8fa) 검증
    expect(uploadedUniforms[0]).toBe(0xfff4f8fa);

    // atlasY=0은 청색 도료(tileY=0, subY=4), atlasY=16은 깨끗한 종이 기질, atlasY=64는 녹색 도료(tileY=1, subY=0)
    const topVisiblePx = readAtlasRgb(0, 0);
    const gapPaperPx = readAtlasRgb(0, 16);
    const secondTilePx = readAtlasRgb(0, 64);
    expect(topVisiblePx[2]).toBeGreaterThan(topVisiblePx[0]);
    expect(gapPaperPx).toEqual(paperRgb);
    expect(secondTilePx[1]).toBeGreaterThan(secondTilePx[2]);

    // vpY=0으로 복귀하면 이전에 상단 클리핑되었던 tileY=0/subY=1(적색)이 atlasY=16에 정확히 플러시된다.
    loop.setViewport({ x: 0, y: 0, width: 690, height: 1280 });
    const restoredTick = loop.tickFrame(8.334);
    expect(restoredTick.dispatchedWorkgroups).toBe(3);
    const restoredTopRed = readAtlasRgb(0, 16);
    const restoredBlue = readAtlasRgb(0, 64);
    const restoredGreen = readAtlasRgb(0, 128);
    expect(restoredTopRed[0]).toBeGreaterThan(restoredTopRed[2]);
    expect(restoredBlue).toEqual(topVisiblePx);
    expect(restoredGreen).toEqual(secondTilePx);

    // resetTelemetry() 검증
    expect(loop.getTelemetrySnapshot().totalFramesTicked).toBe(2);
    loop.resetTelemetry();
    const afterReset = loop.getTelemetrySnapshot();
    expect(afterReset.totalFramesTicked).toBe(0);
    expect(afterReset.activeDispatchedFrames).toBe(0);
    expect(afterReset.totalWorkgroupsDispatched).toBe(0);
    expect(afterReset.severeJankFramesOver16Ms).toBe(0);
    expect(afterReset.p99FrameMs).toBe(0);

    dispatcher.dispose();
  });

  it("24단계 상한 O(1) CoW Undo/Redo 슬랩 회수, 128px 타일 경계 2D 필압·틸트 댑, 원격 HLC 피어 합류 및 이중 버퍼링 OPFS 슈퍼블록 토른 라이트 복원을 검증한다", async () => {
    const { StudioHybridLogicalClock, StudioPlanarZigZagStrokeCodec } = await import("./studio-hlc-planar-stroke-codec");
    const { linearFloatToSrgb8Lut } = await import("./studio-browser-webgpu-offscreen-backend");

    expect(linearFloatToSrgb8Lut(0)).toBe(0);
    expect(linearFloatToSrgb8Lut(1)).toBe(255);
    expect(Math.abs(linearFloatToSrgb8Lut(0.5) - 188)).toBeLessThanOrEqual(1);

    const sab = allocateSabSpscPointerRingBuffer(1024, true);
    const producerRing = new SabSpscPointerRingView(sab);
    const consumerRing = new SabSpscPointerRingView(sab);
    const producer = new StudioMainThreadPointerProducer(producerRing, 2);

    const cowStore = new StudioCowTileSnapshotStore(128, 96, false);
    const disk = new Uint8Array(64 * 65_536);
    const extent = {
      writeAtOffset(off: number, src: Uint8Array) { disk.set(src, off); return src.byteLength; },
      readAtOffset(off: number, dst: Uint8Array) { dst.set(disk.subarray(off, off + dst.byteLength)); return dst.byteLength; },
      flush() {}, getSizeBytes: () => disk.byteLength,
    };
    const checkpointer = new StudioSqliteOpfsCowCheckpointer(
      "ep-advancement-01", "tab-main", extent,
      new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
    );
    const transport = new StudioClientDualTransportAdapter(
      { sendBinary() {}, bufferedAmountBytes: () => 0 },
      (url) => ({ url, waitReady: () => Promise.resolve(), sendReliableStroke() {}, sendUnreliableDatagram() {}, reliableBacklogBytes: () => 0, closeSession() {} }),
      () => {}, () => {},
    );
    const codec = new StudioPlanarZigZagStrokeCodec();
    const orchestrator = new StudioSpscWorkerInputOrchestrator(
      consumerRing, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, transport,
      new StudioHybridLogicalClock("artist-seoul", 1_765_650_000_000), codec, 1, 3,
    );
    const gpu = createMockWebGpuBackend("gpu-adv");
    const dispatcher = new StudioWebGpuSpectralTileDispatcher(gpu, 384, 128, 128);
    const loop = new StudioOffscreenWgslCowRenderLoop(
      orchestrator, dispatcher, 384, 128, { x: 0, y: 0, width: 384, height: 128 }, 240,
    );
    const blankCrc = atlasDigestCrc32(dispatcher.atlasRgbaF32);

    producer.setActiveToolParams(1, 0, 0x1038d8ff);
    producer.onPointerDown({ offsetX: 118, offsetY: 64, pressure: 0.9, tiltX: 22, tiltY: -8, timeStamp: 10, pointerId: 1 });
    producer.onPointerMove({ offsetX: 126, offsetY: 64, pressure: 0.92, tiltX: 22, tiltY: -8, timeStamp: 14, pointerId: 1 });
    producer.onPointerMove({ offsetX: 134, offsetY: 64, pressure: 0.92, tiltX: 22, tiltY: -8, timeStamp: 18, pointerId: 1 });
    producer.onPointerUp({ offsetX: 142, offsetY: 64, pressure: 0.85, tiltX: 22, tiltY: -8, timeStamp: 22, pointerId: 1 });
    loop.tickFrame(22.5, 1_765_650_000_100);
    expect(cowStore.isTileMappedNonZero(orchestrator.currentCanvasBranchId, 0)).toBe(true);
    expect(cowStore.isTileMappedNonZero(orchestrator.currentCanvasBranchId, 1)).toBe(true);
    const stroke1Crc = atlasDigestCrc32(dispatcher.atlasRgbaF32);
    expect(stroke1Crc).not.toBe(blankCrc);

    expect(orchestrator.undo(1_765_650_000_200).applied).toBe(true);
    loop.tickFrame(22.5, 1_765_650_000_200);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).toBe(blankCrc);
    expect(orchestrator.redo(1_765_650_000_300).applied).toBe(true);
    loop.tickFrame(26.5, 1_765_650_000_300);
    expect(atlasDigestCrc32(dispatcher.atlasRgbaF32)).toBe(stroke1Crc);

    const peerWire = codec.encodeStroke({
      strokeId: "peer-1", layerId: "lyr-0", brushId: 1, rgba: 0xf0c408ff,
      hlc: { wallMs: 1_765_650_000_800, logical: 2, nodeId: "peer-busan" },
      points: {
        count: 3, x: new Float64Array([125, 128, 131]), y: new Float64Array([64, 64, 64]),
        pressure: new Float64Array([0.85, 0.85, 0.85]), tiltX: new Float64Array(3), tiltY: new Float64Array(3),
        dtMs: new Float64Array([0, 4, 4]),
      },
    });
    const merged = orchestrator.ingestRemoteWireStroke(peerWire, 1_765_650_000_500);
    loop.tickFrame(30.5, 1_765_650_000_900);
    expect(merged.undoDepthPreserved).toBe(1);

    for (let s = 0; s < 28; s += 1) {
      const px = 20 + (s * 7) % 220;
      producer.onPointerDown({ offsetX: px, offsetY: 40, pressure: 0.7, tiltX: 0, tiltY: 0, timeStamp: 100 + s * 10, pointerId: 2 });
      producer.onPointerUp({ offsetX: px + 4, offsetY: 42, pressure: 0.7, tiltX: 0, tiltY: 0, timeStamp: 104 + s * 10, pointerId: 2 });
      loop.tickFrame(105 + s * 10, 1_765_650_001_000 + s * 100);
    }
    expect(orchestrator.undoDepth).toBe(24);

    const viewA = new DataView(disk.buffer, 0, 32), viewB = new DataView(disk.buffer, 32_768, 32);
    const genA = viewA.getUint32(8, true), genB = viewB.getUint32(8, true);
    const newerOffset = genA >= genB ? 0 : 32_768;
    const expectedFallbackGen = Math.min(genA, genB);
    disk[newerOffset + 16] = (disk[newerOffset + 16] ?? 0) ^ 0xff;

    const restartedCow = new StudioCowTileSnapshotStore(128, 64, false);
    const restartedBranch = restartedCow.forkSnapshot(restartedCow.rootBranchId);
    const restartedCp = new StudioSqliteOpfsCowCheckpointer(
      "ep-advancement-01", "tab-restarted", extent,
      new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
    );
    const rehydrated = restartedCp.rehydrateFromPersistentExtent(restartedCow, restartedBranch);
    expect(rehydrated.generation).toBe(expectedFallbackGen);
    expect(rehydrated.restoredTiles).toBeGreaterThan(0);

    orchestrator.disposeHistoryBranches();
    dispatcher.dispose();
    expect(cowStore.verifyZeroSlabLeakInvariant()).toBe(true);
    expect(restartedCow.verifyZeroSlabLeakInvariant()).toBe(true);
  });

  it("네이티브 WebGPU 백엔드(requiresCpuAtlas=false)는 25.1MB CPU 아틀라스 할당과 픽셀별 CPU KM8 루프를 생략하고 폴백 전환 시 재할당한다", async () => {
    const colorKernel = await import("./studio-spectral-pigment-color-kernel");
    const km8Spy = vi.spyOn(colorKernel, "evaluateKubelkaMunk8DisplayP3Into");
    try {
      const uploadedPigments: Uint32Array[] = [];
      let clearCalls = 0;
      const nativeGpu: OffscreenWebGpuBackendLike = {
        ...createMockWebGpuBackend("gpu-native-no-cpu-atlas"),
        requiresCpuAtlas: false,
        writeAlignedBuffer(target, dstOffset, src, srcOffset, byteLength) {
          if ((dstOffset & 63) !== 0 || (byteLength & 63) !== 0) {
            throw new Error(`64바이트 비정렬 GPU 업로드 감지: offset=${dstOffset}, len=${byteLength}`);
          }
          if (target.label === "cow-pigment-subtiles-1kb") {
            const view = new Uint8Array(src.buffer, src.byteOffset + srcOffset, byteLength);
            uploadedPigments.push(new Uint32Array(view.slice().buffer));
          }
        },
        clearAtlasToPaperSubstrate() {
          clearCalls += 1;
        },
      };

      const cowStore = new StudioCowTileSnapshotStore(1024, 64, false);
      const branchId = cowStore.forkSnapshot(cowStore.rootBranchId);
      const inkPixel = new Uint8Array([15, 70, 240, 255]);
      const expectedPacked = new Uint32Array(inkPixel.buffer)[0]!;
      cowStore.writeTileSubregion(branchId, 0, 0, inkPixel, 0, 0);

      const dispatcher = new StudioWebGpuSpectralTileDispatcher(nativeGpu, 1024, 1536, 128);
      // 1024 * 1536 * 4 * 4 = 25,165,824 B CPU 버퍼 미할당 확인
      expect(dispatcher.atlasRgbaF32.byteLength).toBe(0);
      expect(clearCalls).toBe(1);
      // 생성자 종이 기질 단일 계산 1회만 허용하고, 디스패치 픽셀별 루프는 0회여야 한다.
      km8Spy.mockClear();

      const summary = dispatcher.dispatchDirtySubtileWorklist(
        cowStore,
        branchId,
        new Uint32Array([0]),
        new Uint32Array([0]),
        new Uint32Array([0]),
        new Uint32Array([0]),
        1,
      );
      expect(summary.dispatchedWorkgroups).toBe(1);
      expect(km8Spy).not.toHaveBeenCalled();
      expect(uploadedPigments).toHaveLength(1);
      expect(uploadedPigments[0]?.[0]).toBe(expectedPacked);

      dispatcher.resetAtlasToCleanPaperSubstrate();
      expect(clearCalls).toBe(2);
      expect(km8Spy).not.toHaveBeenCalled();

      // device.lost 후 Canvas2D 폴백(requiresCpuAtlas 미지정 -> true)으로 전환 시 CPU 아틀라스를 안전하게 재할당한다.
      const fallbackGpu = createMockWebGpuBackend("canvas2d-fallback");
      dispatcher.rebindBackendAfterDeviceLoss(fallbackGpu);
      expect(dispatcher.atlasRgbaF32.byteLength).toBe(1024 * 1536 * 4 * 4);
      dispatcher.dispatchDirtySubtileWorklist(
        cowStore,
        branchId,
        new Uint32Array([0]),
        new Uint32Array([0]),
        new Uint32Array([0]),
        new Uint32Array([0]),
        1,
      );
      expect(km8Spy).toHaveBeenCalledTimes(1);

      dispatcher.dispose();
      cowStore.discardBranch(branchId);
      expect(cowStore.verifyZeroSlabLeakInvariant()).toBe(true);
    } finally {
      km8Spy.mockRestore();
    }
  });
});


describe("GPU 복구 증거 표시", () => {
  it("CRC 미검증 또는 슬랩 누수 불변식 실패는 통과로 표시하지 않는다", () => {
    const native = formatStudioDeviceLossDrillStatus({ crcParityMatched: null, zeroCowSlabLeakVerified: true, recoveryFrames: 3 });
    expect(native).toContain("전체 픽셀 일치 미검증");
    expect(native).not.toContain("통과");
    const failed = formatStudioDeviceLossDrillStatus({ crcParityMatched: true, zeroCowSlabLeakVerified: false, recoveryFrames: 3 });
    expect(failed).toContain("검증 실패");
    expect(failed).not.toMatch(/통과|누수 0건/u);
    const verified = formatStudioDeviceLossDrillStatus({ crcParityMatched: true, zeroCowSlabLeakVerified: true, recoveryFrames: 3 });
    expect(verified).toContain("CRC32 일치");
    expect(verified).toContain("통과");
    expect(formatStudioDeviceLossDrillStatus({ crcParityMatched: false, zeroCowSlabLeakVerified: true, recoveryFrames: 3 })).not.toContain("통과");
  });
});
