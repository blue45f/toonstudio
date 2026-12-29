/**
 * 전용 모듈 WebWorker 런타임:
 * - 메인 스레드에서 이관받은 OffscreenCanvas(또는 SAB 제로카피 프레젠테이션 버퍼)와 SharedArrayBuffer SPSC 링버퍼를 결합한다.
 * - 워커 내 navigator.gpu GPUDevice, OPFS 이중 버퍼링 슈퍼블록 자동 재수화, 64비트 HLC + 평면형 ZigZag-LEB128 코덱,
 *   64KB CoW Undo/Redo 히스토리, 120Hz/240Hz StudioOffscreenWgslCowRenderLoop를 구동한다.
 */

import { SabSpscPointerRingView, StudioMainThreadPointerProducer } from "./studio-sab-spsc-pointer-ring";
import { StudioStylusEuroCatmullStabilizer } from "./studio-stylus-euro-catmull-stabilizer";
import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore, computeBytesCrc32 } from "./studio-cow-tile-snapshot-store";
import {
  InWorkerSqliteCheckpointCatalog, MultiTabWebLockRegistry, StudioSqliteOpfsCowCheckpointer,
} from "./studio-sqlite-opfs-cow-checkpointer";
import { StudioClientDualTransportAdapter } from "./studio-client-dual-transport-adapter";
import { StudioSpscWorkerInputOrchestrator, type OrchestratorHistoryStepOutcome } from "./studio-spsc-worker-input-orchestrator";
import { StudioHybridLogicalClock, StudioPlanarZigZagStrokeCodec } from "./studio-hlc-planar-stroke-codec";
import { StudioWebGpuSpectralTileDispatcher } from "./studio-webgpu-spectral-tile-dispatcher";
import {
  StudioBrowserWebGpuOffscreenBackend,
  type BrowserOffscreenBackendProbeLike,
  type SharedRgbaSinkLike,
} from "./studio-browser-webgpu-offscreen-backend";
import {
  StudioOffscreenWgslCowRenderLoop,
  type RenderViewportRectPx,
  type WorkerRafSchedulerLike,
} from "./studio-offscreen-wgsl-cow-render-loop";
import {
  encodeSyntheticPeerWire,
  openOpfsOrMemoryExtent,
  type ExtremeDeviceLossDrillResult,
  type ExtremePeerStrokeDrillResult,
  type ExtremeWorkerCommand,
  type ExtremeWorkerDiagnosticsPayload,
  type ExtremeWorkerInitCommand,
} from "./studio-worker-protocol";

export type {
  ExtremeDeviceLossDrillResult,
  ExtremePeerStrokeDrillResult,
  ExtremeWorkerCommand,
  ExtremeWorkerDiagnosticsPayload,
  ExtremeWorkerInitCommand,
};

function createWorkerScheduler(getIntervalMs: () => number): WorkerRafSchedulerLike {
  return {
    requestFrame: (cb) => Number(globalThis.setTimeout(() => cb(performance.now()), getIntervalMs())),
    cancelFrame: (h) => globalThis.clearTimeout(h),
  };
}

let offscreenCanvas: OffscreenCanvas | null = null;
let sharedRgbaSink: SharedRgbaSinkLike | null = null;
let surfaceW = 384;
let surfaceH = 128;
let activeViewport: RenderViewportRectPx = { x: 0, y: 0, width: 384, height: 128 };
let sharedZeroCopyFlag = false;
let opfsKind: "opfs-sync-access" | "memory-extent" = "memory-extent";
let rehydratedBootGeneration = 0;
let peerSeq = 0;
let closeOpfs: (() => void) | null = null;
let gpuBackend: BrowserOffscreenBackendProbeLike | null = null;
let cowStore: StudioCowTileSnapshotStore | null = null;
let strokeCodec: StudioPlanarZigZagStrokeCodec | null = null;
let orchestrator: StudioSpscWorkerInputOrchestrator | null = null;
let fallbackProducer: StudioMainThreadPointerProducer | null = null;
let dispatcher: StudioWebGpuSpectralTileDispatcher | null = null;
let renderLoop: StudioOffscreenWgslCowRenderLoop | null = null;

function computeAtlasDigest(): number | null {
  if (!dispatcher) return null;
  const f32 = dispatcher.atlasRgbaF32;
  if (f32.byteLength === 0) return null;
  return computeBytesCrc32(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
}

function drainAllPendingWork(): void {
  if (!renderLoop || !orchestrator) return;
  let guard = 0;
  while ((orchestrator.ring.availableToRead() > 0 || renderLoop.hasPendingLiveGpuDirtyWork() || renderLoop.hasPendingBackgroundOpfsWork()) && guard < 256) {
    renderLoop.tickFrame(performance.now(), Date.now());
    guard += 1;
  }
}

function primeVisiblePaperSubstrate(vp: RenderViewportRectPx): void {
  if (!cowStore || !renderLoop) return;
  const minTx = Math.max(0, Math.floor(vp.x / COW_TILE_DIM_PX));
  const maxTx = Math.min(renderLoop.canvasTilesX - 1, Math.floor((vp.x + vp.width - 1) / COW_TILE_DIM_PX));
  const minTy = Math.max(0, Math.floor(vp.y / COW_TILE_DIM_PX));
  const maxTy = Math.min(renderLoop.canvasTilesY - 1, Math.floor((vp.y + vp.height - 1) / COW_TILE_DIM_PX));
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      cowStore.markTileAllSubtilesDirtyForGpuRender((ty * renderLoop.canvasTilesX + tx) % cowStore.maxLogicalTiles);
    }
  }
  for (let guard = 0; guard < 32 && renderLoop.hasPendingLiveGpuDirtyWork(); guard += 1) renderLoop.tickFrame(performance.now(), Date.now());
}

async function handleUnexpectedGpuDeviceLoss(): Promise<void> {
  if (!renderLoop) return;
  const fresh = await StudioBrowserWebGpuOffscreenBackend.create(offscreenCanvas, () => { void handleUnexpectedGpuDeviceLoss(); }, sharedRgbaSink);
  gpuBackend = fresh;
  renderLoop.recoverFromDeviceLoss(fresh);
  primeVisiblePaperSubstrate(activeViewport);
}

const workerScope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<ExtremeWorkerCommand>) => void) | null;
  postMessage(msg: unknown): void;
};

workerScope.onmessage = (event: MessageEvent<ExtremeWorkerCommand>) => {
  const cmd = event.data;
  void (async () => {
    try {
      if (cmd.type === "init") {
        offscreenCanvas = cmd.canvas;
        surfaceW = cmd.surfaceWidthPx;
        surfaceH = cmd.surfaceHeightPx;
        activeViewport = cmd.viewport;
        sharedZeroCopyFlag = cmd.sharedZeroCopy;
        if (cmd.sharedPresentBuffer) {
          const seqView = new Int32Array(cmd.sharedPresentBuffer, 0, 1);
          const pixels = new Uint8Array(cmd.sharedPresentBuffer, 64, surfaceW * surfaceH * 4);
          sharedRgbaSink = {
            width: surfaceW, height: surfaceH, pixels,
            notifyFramePresented: () => { Atomics.add(seqView, 0, 1); },
          };
        }
        const ringView = new SabSpscPointerRingView(cmd.ringBuffer);
        fallbackProducer = new StudioMainThreadPointerProducer(ringView, 2);

        const tilesX = Math.max(1, Math.ceil(cmd.canvasWidthPx / COW_TILE_DIM_PX));
        const tilesY = Math.max(1, Math.ceil(cmd.canvasHeightPx / COW_TILE_DIM_PX));
        cowStore = new StudioCowTileSnapshotStore(Math.max(64, tilesX * tilesY), Math.min(384, Math.max(64, tilesX * 24)), false);

        const opened = await openOpfsOrMemoryExtent(cmd.manuscriptId);
        opfsKind = opened.kind; closeOpfs = opened.close;
        const checkpointer = new StudioSqliteOpfsCowCheckpointer(
          cmd.manuscriptId, cmd.tabId, opened.extent, new InWorkerSqliteCheckpointCatalog(), new MultiTabWebLockRegistry(),
        );
        const transport = new StudioClientDualTransportAdapter(
          { sendBinary() {}, bufferedAmountBytes: () => 0 },
          (url) => ({ url, waitReady: () => Promise.resolve(), sendReliableStroke() {}, sendUnreliableDatagram() {}, reliableBacklogBytes: () => 0, closeSession() {} }),
          () => {}, () => {},
        );
        strokeCodec = new StudioPlanarZigZagStrokeCodec();
        orchestrator = new StudioSpscWorkerInputOrchestrator(
          ringView, new StudioStylusEuroCatmullStabilizer(), cowStore, checkpointer, transport,
          new StudioHybridLogicalClock(`worker-${cmd.tabId}`, Date.now()), strokeCodec, 1, tilesX,
        );
        rehydratedBootGeneration = checkpointer.rehydrateFromPersistentExtent(cowStore, orchestrator.currentCanvasBranchId).generation;

        const atlasW = Math.max(COW_TILE_DIM_PX, Math.ceil(cmd.viewport.width / COW_TILE_DIM_PX) * COW_TILE_DIM_PX);
        const atlasH = Math.max(COW_TILE_DIM_PX, Math.ceil(cmd.viewport.height / COW_TILE_DIM_PX) * COW_TILE_DIM_PX);
        gpuBackend = await StudioBrowserWebGpuOffscreenBackend.create(offscreenCanvas, () => { void handleUnexpectedGpuDeviceLoss(); }, sharedRgbaSink);
        dispatcher = new StudioWebGpuSpectralTileDispatcher(gpuBackend, atlasW, atlasH, 128);
        renderLoop = new StudioOffscreenWgslCowRenderLoop(orchestrator, dispatcher, cmd.canvasWidthPx, cmd.canvasHeightPx, cmd.viewport, cmd.targetHz);
        primeVisiblePaperSubstrate(cmd.viewport);
        renderLoop.startWorkerRafLoop(createWorkerScheduler(() => (renderLoop?.currentRefreshHz === 120 ? 8.333 : 4.167)));

        workerScope.postMessage({
          type: "ready", requestId: cmd.requestId, gpu: gpuBackend.getDiagnostics(),
          opfsBackendKind: opfsKind, sharedZeroCopy: sharedZeroCopyFlag, rehydratedBootGeneration,
        });
        return;
      }

      if (cmd.type === "set-tool") { fallbackProducer?.setActiveToolParams(cmd.brushId, cmd.layerSlot, cmd.rgba); return; }

      if (cmd.type === "fallback-pointer" && fallbackProducer && renderLoop) {
        if (cmd.phase === "down") fallbackProducer.onPointerDown(cmd.sample);
        else if (cmd.phase === "move") fallbackProducer.onPointerMove(cmd.sample);
        else if (cmd.phase === "up") fallbackProducer.onPointerUp(cmd.sample);
        else fallbackProducer.onPointerCancel(cmd.sample);
        renderLoop.tickFrame(performance.now(), Date.now());
        return;
      }

      if (cmd.type === "set-viewport" && renderLoop) {
        activeViewport = cmd.viewport;
        renderLoop.setViewport(cmd.viewport); primeVisiblePaperSubstrate(cmd.viewport);
        workerScope.postMessage({ type: "ack", requestId: cmd.requestId }); return;
      }

      if (cmd.type === "set-refresh-hz" && renderLoop) {
        renderLoop.setTargetRefreshHz(cmd.targetHz);
        workerScope.postMessage({ type: "ack", requestId: cmd.requestId }); return;
      }

      if ((cmd.type === "clear-canvas" || cmd.type === "undo" || cmd.type === "redo") && orchestrator && renderLoop) {
        const payload: OrchestratorHistoryStepOutcome = cmd.type === "clear-canvas"
          ? orchestrator.clearCanvasWithUndo(Date.now())
          : cmd.type === "undo" ? orchestrator.undo(Date.now()) : orchestrator.redo(Date.now());
        drainAllPendingWork();
        workerScope.postMessage({ type: "history-result", requestId: cmd.requestId, payload }); return;
      }

      if ((cmd.type === "replay-remote-stroke" || cmd.type === "simulate-peer-stroke") && orchestrator && strokeCodec && renderLoop) {
        peerSeq += 1;
        const wire = cmd.type === "replay-remote-stroke"
          ? cmd.wire
          : encodeSyntheticPeerWire(strokeCodec, cmd.rgba ?? 0xf0c408ff, cmd.y ?? (activeViewport.y + 64), peerSeq);
        const merged = orchestrator.ingestRemoteWireStroke(wire, Date.now());
        drainAllPendingWork();
        const payload: ExtremePeerStrokeDrillResult = { ...merged, wireBytes: wire.byteLength };
        workerScope.postMessage({ type: "peer-merge-result", requestId: cmd.requestId, payload }); return;
      }

      if (cmd.type === "simulate-device-loss" && renderLoop && gpuBackend && cowStore) {
        drainAllPendingWork();
        const preLossAtlasCrc32 = computeAtlasDigest();
        gpuBackend.forceSimulateDeviceLoss();
        const freshBackend = await StudioBrowserWebGpuOffscreenBackend.create(offscreenCanvas, () => { void handleUnexpectedGpuDeviceLoss(); }, sharedRgbaSink);
        gpuBackend = freshBackend;
        const rehydratedTiles = renderLoop.recoverFromDeviceLoss(freshBackend);
        primeVisiblePaperSubstrate(activeViewport);
        let recoveryFrames = 0;
        while (renderLoop.hasPendingLiveGpuDirtyWork() && recoveryFrames < 48) {
          renderLoop.tickFrame(performance.now(), Date.now());
          recoveryFrames += 1;
        }
        const postRecoveryAtlasCrc32 = computeAtlasDigest();
        const crcParityMatched = preLossAtlasCrc32 !== null && postRecoveryAtlasCrc32 !== null
          ? preLossAtlasCrc32 === postRecoveryAtlasCrc32
          : null;
        const payload: ExtremeDeviceLossDrillResult = {
          preLossAtlasCrc32, postRecoveryAtlasCrc32, crcParityMatched,
          rehydratedTiles, recoveryFrames,
          postRecoverySamplePixel: await freshBackend.readbackGpuPixelRgba(cmd.sampleX ?? 0, cmd.sampleY ?? 0),
          gpu: freshBackend.getDiagnostics(), zeroCowSlabLeakVerified: cowStore.verifyZeroSlabLeakInvariant(),
        };
        workerScope.postMessage({ type: "device-loss-result", requestId: cmd.requestId, payload });
        return;
      }

      if (cmd.type === "query-diagnostics" && renderLoop && orchestrator && dispatcher && gpuBackend && cowStore) {
        drainAllPendingWork();
        const samplePixel = await gpuBackend.readbackGpuPixelRgba(cmd.sampleX ?? 0, cmd.sampleY ?? 0);
        const payload: ExtremeWorkerDiagnosticsPayload = {
          sharedZeroCopy: sharedZeroCopyFlag, opfsBackendKind: opfsKind, rehydratedBootGeneration,
          gpu: gpuBackend.getDiagnostics(), atlasCrc32: computeAtlasDigest(), gpuSamplePixel: samplePixel,
          orchestrator: orchestrator.getStats(), renderLoop: renderLoop.getTelemetrySnapshot(),
          lastWireStrokeBytes: strokeCodec?.lastWireByteLength ?? 0,
          activeGpuResourceCount: dispatcher.activeGpuResourceCount, destroyedGpuResourceCount: dispatcher.totalDestroyedResourceCount,
          zeroCowSlabLeakVerified: cowStore.verifyZeroSlabLeakInvariant(),
        };
        workerScope.postMessage({ type: "diagnostics", requestId: cmd.requestId, payload });
        return;
      }

      if (cmd.type === "dispose") {
        renderLoop?.stopWorkerRafLoop();
        orchestrator?.disposeHistoryBranches();
        if (cowStore && orchestrator?.opfsCheckpointer.hasPendingCheckpoint) orchestrator.opfsCheckpointer.stepPendingCheckpoint(cowStore, 4096);
        dispatcher?.dispose();
        gpuBackend?.forceSimulateDeviceLoss();
        closeOpfs?.();
        workerScope.postMessage({ type: "disposed", requestId: cmd.requestId, activeGpuResourceCount: dispatcher?.activeGpuResourceCount ?? 0 });
      }
    } catch (err) {
      if ("requestId" in cmd && typeof cmd.requestId === "number") {
        workerScope.postMessage({ type: "rpc-error", requestId: cmd.requestId, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      }
    }
  })();
};
