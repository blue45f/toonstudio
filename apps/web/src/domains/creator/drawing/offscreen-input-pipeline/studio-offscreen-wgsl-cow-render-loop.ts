/**
 * 워커 오케스트레이터 64KB(128x128 RGBA8) CoW 더티 타일 비트맵 <-> OffscreenCanvas WGSL 16x16 Kubelka-Munk
 * 120Hz/240Hz 무할당(0 B/frame) 직결 렌더 루프 (O(N) Quickselect p50/p99 텔레메트리 포함).
 */

import {
  COW_TILE_DIM_PX, SUBTILE_WORDS_PER_TILE, StudioCowTileSnapshotStore,
} from "./studio-cow-tile-snapshot-store";
import { StudioSpscWorkerInputOrchestrator } from "./studio-spsc-worker-input-orchestrator";
import { StudioWebGpuSpectralTileDispatcher, type OffscreenWebGpuBackendLike } from "./studio-webgpu-spectral-tile-dispatcher";

export type TargetRefreshHz = 120 | 240;

export interface RenderViewportRectPx {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface OffscreenRenderFrameReport {
  frameIndex: number;
  pointerEventsDrained: number;
  dispatchedWorkgroups: number;
  culledOffscreenTiles: number;
  uploadedGpuBytes: number;
  frameDurationMs: number;
  deviceLostRecovered: boolean;
}

export interface OffscreenRenderTelemetrySnapshot {
  readonly totalFramesTicked: number;
  readonly idleSkippedFrames: number;
  readonly activeDispatchedFrames: number;
  readonly totalWorkgroupsDispatched: number;
  readonly totalOffscreenTilesCulled: number;
  readonly deviceLossRecoveries: number;
  readonly p50FrameMs: number;
  readonly p99FrameMs: number;
  readonly severeJankFramesOver16Ms: number;
}

export interface WorkerRafSchedulerLike {
  requestFrame(cb: (timestampMs: number) => void): number;
  cancelFrame(handle: number): void;
}

const FRAME_HIST_CAPACITY = 2048;
const FRAME_HIST_MASK = FRAME_HIST_CAPACITY - 1;

function quickselectFloat64(arr: Float64Array, leftBound: number, rightBound: number, k: number): number {
  let left = leftBound, right = rightBound;
  while (left < right) {
    const mid = (left + right) >>> 1;
    const pivot = arr[mid] ?? 0;
    arr[mid] = arr[right] ?? 0;
    arr[right] = pivot;
    let store = left;
    for (let i = left; i < right; i += 1) {
      const v = arr[i] ?? 0;
      if (v < pivot) { arr[i] = arr[store] ?? 0; arr[store] = v; store += 1; }
    }
    arr[right] = arr[store] ?? 0;
    arr[store] = pivot;
    if (k === store) return pivot;
    if (k < store) right = store - 1;
    else left = store + 1;
  }
  return arr[left] ?? 0;
}

export class StudioOffscreenWgslCowRenderLoop {
  public readonly orchestrator: StudioSpscWorkerInputOrchestrator;
  public readonly cowStore: StudioCowTileSnapshotStore;
  public readonly dispatcher: StudioWebGpuSpectralTileDispatcher;
  public readonly canvasWidthPx: number;
  public readonly canvasHeightPx: number;
  public readonly canvasTilesX: number;
  public readonly canvasTilesY: number;

  private targetHz: TargetRefreshHz;
  private nominalFrameDeltaMs: number;
  private vpX = 0;
  private vpY = 0;
  private vpWidth: number;
  private vpHeight: number;
  private viewportChanged = true;
  private lastRenderedBranchId: number;
  private lastFrameTsMs = -1;

  private readonly deferredMacroTileWords: Uint32Array;
  private readonly deferredSubtileWords: Uint32Array;
  private readonly wgLogicalTiles: Uint32Array;
  private readonly wgSubtilePackedXY: Uint32Array;
  private readonly wgAtlasOriginX: Uint32Array;
  private readonly wgAtlasOriginY: Uint32Array;

  private readonly frameHistoryMs = new Float64Array(FRAME_HIST_CAPACITY);
  private readonly sortScratchMs = new Float64Array(FRAME_HIST_CAPACITY);
  private readonly reportScratch: OffscreenRenderFrameReport = {
    frameIndex: 0, pointerEventsDrained: 0, dispatchedWorkgroups: 0,
    culledOffscreenTiles: 0, uploadedGpuBytes: 0, frameDurationMs: 0, deviceLostRecovered: false,
  };

  private totalFramesTicked = 0;
  private idleSkippedFrames = 0;
  private activeDispatchedFrames = 0;
  private totalWorkgroupsDispatched = 0;
  private totalOffscreenTilesCulled = 0;
  private deviceLossRecoveries = 0;
  private severeJankFramesOver16Ms = 0;

  private rafScheduler: WorkerRafSchedulerLike | null = null;
  private rafHandle = 0;
  private running = false;
  private readonly boundRafCallback: (tsMs: number) => void;

  public constructor(
    orchestrator: StudioSpscWorkerInputOrchestrator,
    dispatcher: StudioWebGpuSpectralTileDispatcher,
    canvasWidthPx = 690,
    canvasHeightPx = 20_000,
    initialViewport: RenderViewportRectPx = { x: 0, y: 0, width: 690, height: 1280 },
    targetHz: TargetRefreshHz = 240,
  ) {
    this.orchestrator = orchestrator;
    this.cowStore = orchestrator.cowStore;
    this.dispatcher = dispatcher;
    this.canvasWidthPx = canvasWidthPx;
    this.canvasHeightPx = canvasHeightPx;
    this.canvasTilesX = orchestrator.canvasTilesX;
    this.canvasTilesY = Math.max(1, Math.ceil(canvasHeightPx / COW_TILE_DIM_PX));
    this.targetHz = targetHz;
    this.nominalFrameDeltaMs = targetHz === 240 ? 1000.0 / 240.0 : 1000.0 / 120.0;

    this.vpX = Math.max(0, Math.floor(initialViewport.x));
    this.vpY = Math.max(0, Math.floor(initialViewport.y));
    this.vpWidth = Math.max(16, Math.floor(initialViewport.width));
    this.vpHeight = Math.max(16, Math.floor(initialViewport.height));
    this.lastRenderedBranchId = orchestrator.currentCanvasBranchId;

    this.deferredMacroTileWords = new Uint32Array(this.cowStore.macroDirtyWordCount);
    this.deferredSubtileWords = new Uint32Array(this.cowStore.maxLogicalTiles * SUBTILE_WORDS_PER_TILE);

    const maxWg = dispatcher.maxWorkgroupsPerFrame;
    this.wgLogicalTiles = new Uint32Array(maxWg);
    this.wgSubtilePackedXY = new Uint32Array(maxWg);
    this.wgAtlasOriginX = new Uint32Array(maxWg);
    this.wgAtlasOriginY = new Uint32Array(maxWg);
    this.orchestrator.setIncrementalOpfsPagesPerFrame(4);

    this.boundRafCallback = (tsMs: number): void => {
      if (!this.running) return;
      this.tickFrame(tsMs, Date.now());
      if (this.running && this.rafScheduler !== null) {
        this.rafHandle = this.rafScheduler.requestFrame(this.boundRafCallback);
      }
    };
  }

  public setTargetRefreshHz(hz: TargetRefreshHz): void {
    this.targetHz = hz;
    this.nominalFrameDeltaMs = hz === 240 ? 1000.0 / 240.0 : 1000.0 / 120.0;
  }

  public get currentRefreshHz(): TargetRefreshHz { return this.targetHz; }

  public hasPendingLiveGpuDirtyWork(): boolean {
    const words = this.cowStore.gpuRenderDirtyTileWords;
    for (let i = 0; i < words.length; i += 1) if ((words[i] ?? 0) !== 0) return true;
    return false;
  }

  public hasPendingBackgroundOpfsWork(): boolean {
    return this.orchestrator.opfsCheckpointer.hasPendingCheckpoint;
  }

  public setViewport(rect: RenderViewportRectPx): void {
    const nx = Math.max(0, Math.floor(rect.x)), ny = Math.max(0, Math.floor(rect.y));
    const nw = Math.max(16, Math.floor(rect.width)), nh = Math.max(16, Math.floor(rect.height));
    if (nx !== this.vpX || ny !== this.vpY || nw !== this.vpWidth || nh !== this.vpHeight) {
      this.vpX = nx; this.vpY = ny; this.vpWidth = nw; this.vpHeight = nh;
      this.dispatcher.resetAtlasToCleanPaperSubstrate();
      this.markMappedViewportTilesDirty();
      this.viewportChanged = true;
    }
  }

  public startWorkerRafLoop(scheduler: WorkerRafSchedulerLike): void {
    if (this.running) return;
    this.rafScheduler = scheduler;
    this.running = true;
    this.rafHandle = scheduler.requestFrame(this.boundRafCallback);
  }

  public stopWorkerRafLoop(): void {
    this.running = false;
    if (this.rafScheduler !== null && this.rafHandle !== 0) {
      this.rafScheduler.cancelFrame(this.rafHandle);
      this.rafHandle = 0;
    }
  }

  public recoverFromDeviceLoss(replacementBackend: OffscreenWebGpuBackendLike): number {
    this.dispatcher.rebindBackendAfterDeviceLoss(replacementBackend);
    const markedTiles = this.markMappedViewportTilesDirty();
    this.viewportChanged = true;
    this.deviceLossRecoveries += 1;
    return markedTiles;
  }

  private markMappedViewportTilesDirty(): number {
    const activeBranch = this.orchestrator.currentCanvasBranchId;
    const minTileX = Math.max(0, this.vpX >>> 7);
    const maxTileX = Math.min(this.canvasTilesX - 1, (this.vpX + this.vpWidth - 1) >>> 7);
    const minTileY = Math.max(0, this.vpY >>> 7);
    const maxTileY = Math.min(this.canvasTilesY - 1, (this.vpY + this.vpHeight - 1) >>> 7);
    let markedTiles = 0;
    for (let ty = minTileY; ty <= maxTileY; ty += 1) {
      for (let tx = minTileX; tx <= maxTileX; tx += 1) {
        const logicalTile = (ty * this.canvasTilesX + tx) % this.cowStore.maxLogicalTiles;
        if (this.cowStore.markTileOccupiedSubtilesDirtyForGpuRender(activeBranch, logicalTile)) markedTiles += 1;
      }
    }
    return markedTiles;
  }

  public tickFrame(frameTimestampMs: number, nowWallMs = 1_765_640_000_000): OffscreenRenderFrameReport {
    const t0 = performance.now();
    const dtMs = this.lastFrameTsMs < 0
      ? this.nominalFrameDeltaMs
      : Math.max(0.5, Math.min(33.33, frameTimestampMs - this.lastFrameTsMs));
    this.lastFrameTsMs = frameTimestampMs;

    const drained = this.orchestrator.drainAndProcessRingBatch(nowWallMs, dtMs);
    const activeBranch = this.orchestrator.currentCanvasBranchId;
    if (activeBranch !== this.lastRenderedBranchId) {
      if (this.cowStore.hasBranch(this.lastRenderedBranchId)) {
        this.cowStore.markBranchDiffDirtyForGpuRender(this.lastRenderedBranchId, activeBranch);
      }
      this.lastRenderedBranchId = activeBranch;
    }

    const liveMacro = this.cowStore.gpuRenderDirtyTileWords, liveSub = this.cowStore.gpuRenderDirtySubtileWords;
    const macroCount = this.cowStore.macroDirtyWordCount, checkDeferred = this.viewportChanged;
    this.viewportChanged = false;

    const vpRight = this.vpX + this.vpWidth, vpBottom = this.vpY + this.vpHeight;
    const maxSubX = Math.min(this.vpWidth, this.dispatcher.atlasWidthPx);
    const maxSubY = Math.min(this.vpHeight, this.dispatcher.atlasHeightPx);
    const maxWg = this.dispatcher.maxWorkgroupsPerFrame, tilesX = this.canvasTilesX;
    let wgCount = 0, culledTiles = 0;

    for (let w = 0; w < macroCount; w += 1) {
      let combinedWord = (liveMacro[w] ?? 0) | (checkDeferred ? (this.deferredMacroTileWords[w] ?? 0) : 0);
      if (combinedWord === 0) continue;
      liveMacro[w] = 0;
      if (checkDeferred) this.deferredMacroTileWords[w] = 0;

      while (combinedWord !== 0) {
        const lsb = combinedWord & -combinedWord;
        const logicalTile = (w << 5) + (31 - Math.clz32(lsb));
        combinedWord ^= lsb;
        if (logicalTile >= this.cowStore.maxLogicalTiles) continue;

        const tileY = (logicalTile / tilesX) | 0;
        const tileX = logicalTile - tileY * tilesX;
        const tileOriginX = tileX << 7, tileOriginY = tileY << 7;
        const subBase = logicalTile * SUBTILE_WORDS_PER_TILE;

        if (!(tileOriginX + COW_TILE_DIM_PX > this.vpX && tileOriginX < vpRight && tileOriginY + COW_TILE_DIM_PX > this.vpY && tileOriginY < vpBottom)) {
          this.deferredMacroTileWords[w] = (this.deferredMacroTileWords[w] ?? 0) | lsb;
          for (let sw = 0; sw < SUBTILE_WORDS_PER_TILE; sw += 1) {
            const lw = liveSub[subBase + sw] ?? 0;
            if (lw !== 0) { this.deferredSubtileWords[subBase + sw] = (this.deferredSubtileWords[subBase + sw] ?? 0) | lw; liveSub[subBase + sw] = 0; }
          }
          culledTiles += 1;
          continue;
        }

        const relTileX = tileOriginX - this.vpX, relTileY = tileOriginY - this.vpY;
        for (let sw = 0; sw < SUBTILE_WORDS_PER_TILE; sw += 1) {
          let subWord = (liveSub[subBase + sw] ?? 0) | (this.deferredSubtileWords[subBase + sw] ?? 0);
          if (subWord === 0) continue;
          liveSub[subBase + sw] = 0;
          this.deferredSubtileWords[subBase + sw] = 0;

          while (subWord !== 0) {
            const sLsb = subWord & -subWord;
            const subIdx = (sw << 5) + (31 - Math.clz32(sLsb));
            subWord ^= sLsb;
            const subX = subIdx & 7, subY = (subIdx >>> 3) & 7;
            const atlasX = relTileX + (subX << 4), atlasY = relTileY + (subY << 4);
            if (atlasX < 0 || atlasY < 0 || atlasX >= maxSubX || atlasY >= maxSubY) {
              this.deferredMacroTileWords[w] = (this.deferredMacroTileWords[w] ?? 0) | lsb;
              this.deferredSubtileWords[subBase + sw] = (this.deferredSubtileWords[subBase + sw] ?? 0) | sLsb;
              continue;
            }
            if (wgCount >= maxWg) {
              this.cowStore.gpuRenderDirtyTileWords[w] = (this.cowStore.gpuRenderDirtyTileWords[w] ?? 0) | lsb;
              liveSub[subBase + sw] = (liveSub[subBase + sw] ?? 0) | sLsb | subWord;
              break;
            }
            this.wgLogicalTiles[wgCount] = logicalTile;
            this.wgSubtilePackedXY[wgCount] = (subY << 3) | subX;
            this.wgAtlasOriginX[wgCount] = atlasX; this.wgAtlasOriginY[wgCount] = atlasY;
            wgCount += 1;
          }
        }
      }
    }

    let uploadedBytes = 0;
    if (wgCount > 0) {
      const dispatchRes = this.dispatcher.dispatchDirtySubtileWorklist(
        this.cowStore, activeBranch, this.wgLogicalTiles, this.wgSubtilePackedXY, this.wgAtlasOriginX, this.wgAtlasOriginY, wgCount,
      );
      uploadedBytes = dispatchRes.uploadedPayloadBytes;
      this.activeDispatchedFrames += 1;
      this.totalWorkgroupsDispatched += dispatchRes.dispatchedWorkgroups;
    } else {
      this.idleSkippedFrames += 1;
    }
    this.orchestrator.stepBackgroundOpfsFlush();

    this.totalOffscreenTilesCulled += culledTiles;
    const elapsedMs = performance.now() - t0;
    this.frameHistoryMs[this.totalFramesTicked & FRAME_HIST_MASK] = elapsedMs;
    this.totalFramesTicked += 1;
    if (elapsedMs > 16.67) this.severeJankFramesOver16Ms += 1;
    if (wgCount > 0 || culledTiles > 0) {
      this.orchestrator.ring.publishGpuRenderHudMetrics(wgCount, culledTiles, Math.round(elapsedMs * 1000.0));
    }

    this.reportScratch.frameIndex = this.totalFramesTicked;
    this.reportScratch.pointerEventsDrained = drained;
    this.reportScratch.dispatchedWorkgroups = wgCount;
    this.reportScratch.culledOffscreenTiles = culledTiles;
    this.reportScratch.uploadedGpuBytes = uploadedBytes;
    this.reportScratch.frameDurationMs = elapsedMs;
    this.reportScratch.deviceLostRecovered = false;
    return this.reportScratch;
  }

  public resetTelemetry(): void {
    this.frameHistoryMs.fill(0);
    this.totalFramesTicked = 0; this.idleSkippedFrames = 0; this.activeDispatchedFrames = 0;
    this.totalWorkgroupsDispatched = 0; this.totalOffscreenTilesCulled = 0;
    this.deviceLossRecoveries = 0; this.severeJankFramesOver16Ms = 0;
  }

  public getTelemetrySnapshot(): OffscreenRenderTelemetrySnapshot {
    const sampleCount = Math.min(this.totalFramesTicked, FRAME_HIST_CAPACITY);
    let p50 = 0, p99 = 0;
    if (sampleCount > 0) {
      this.sortScratchMs.set(this.frameHistoryMs.subarray(0, sampleCount), 0);
      const k50 = Math.floor(sampleCount * 0.5);
      const k99 = Math.min(sampleCount - 1, Math.floor(sampleCount * 0.99));
      p50 = quickselectFloat64(this.sortScratchMs, 0, sampleCount - 1, k50);
      p99 = k99 === k50 ? p50 : quickselectFloat64(this.sortScratchMs, k50, sampleCount - 1, k99);
    }
    return {
      totalFramesTicked: this.totalFramesTicked, idleSkippedFrames: this.idleSkippedFrames,
      activeDispatchedFrames: this.activeDispatchedFrames, totalWorkgroupsDispatched: this.totalWorkgroupsDispatched,
      totalOffscreenTilesCulled: this.totalOffscreenTilesCulled, deviceLossRecoveries: this.deviceLossRecoveries,
      p50FrameMs: p50, p99FrameMs: p99, severeJankFramesOver16Ms: this.severeJankFramesOver16Ms,
    };
  }
}
