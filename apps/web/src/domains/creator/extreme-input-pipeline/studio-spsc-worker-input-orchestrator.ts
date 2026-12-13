/**
 * 무할당 스튜디오 WebWorker SPSC 입력 오케스트레이터.
 * - 64바이트 캐시라인 정렬 SabSpscPointerRingView 슬롯을 사전 할당 풀로 드레인한다.
 * - 240Hz 1-Euro + C2/G2 Catmull-Rom 스태빌라이저 -> 64KB(128x128 RGBA8) CoW 타일 스탬프 래스터라이즈
 *   -> pointercancel 팜 리젝션 시 O(1) CoW 롤백 및 GPU 더티 재동기화 -> pointerup 시 HLC 커밋 및 OPFS 체크포인트를 수행한다.
 */

import {
  SabSpscPointerRingView, SPSC_EVT_COALESCED_MOVE, SPSC_EVT_POINTER_CANCEL,
  SPSC_EVT_POINTER_DOWN, SPSC_EVT_POINTER_UP, SPSC_EVT_PREDICTED_MOVE, type DecodedSpscPointerSlot,
} from "./studio-sab-spsc-pointer-ring";
import { StudioStylusEuroCatmullStabilizer, type RawStylusSample } from "./studio-stylus-euro-catmull-stabilizer";
import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore } from "./studio-cow-tile-snapshot-store";
import { StudioSqliteOpfsCowCheckpointer } from "./studio-sqlite-opfs-cow-checkpointer";
import { StudioClientDualTransportAdapter } from "./studio-client-dual-transport-adapter";
import { mixKubelkaMunkPigmentRgba8Into } from "./studio-webgpu-spectral-tile-dispatcher";

export interface OrchestratorHlcStamp { readonly wallMs: number; readonly logical: number; readonly nodeId: string; }
export interface HlcTickerLike { readonly nodeId: string; tick(physicalWallMs: number): OrchestratorHlcStamp; }
export interface OrchestratorPointColumns {
  readonly count: number; readonly x: Float64Array; readonly y: Float64Array;
  readonly pressure: Float64Array; readonly tiltX: Float64Array; readonly tiltY: Float64Array; readonly dtMs: Float64Array;
}
export interface OrchestratorStrokeEnvelope {
  readonly strokeId: string; readonly layerId: string; readonly brushId: number;
  readonly rgba: number; readonly hlc: OrchestratorHlcStamp; readonly points: OrchestratorPointColumns;
}
export interface StrokeWireEncoderLike { encodeStroke(envelope: OrchestratorStrokeEnvelope): Uint8Array; }
export interface WorkerOrchestratorStats {
  readonly activeCanvasBranchId: number; readonly eventsDrained: number; readonly strokesCommitted: number;
  readonly strokesCancelledRolledBack: number; readonly cursorDatagramsEmitted: number;
  readonly opfsDirtyPagesCommitted: number; readonly hudSignalsPublished: number;
}

const MAX_BATCH_SCRATCH = 256;
const MAX_COMMIT_POINTS = 8192;

function mapTransportPhaseToHudCode(phase: string): number {
  if (phase === "ACTIVE_WEBTRANSPORT") return 2;
  if (phase === "CONNECTING_WEBTRANSPORT_OVERLAP") return 1;
  return 0;
}

function mapSaveStatusToHudCode(status: string): number {
  if (status === "SAVED_OPFS_SQLITE") return 0;
  if (status === "READONLY_FOLLOWER") return 1;
  if (status === "DEGRADED_MEMORY_ONLY") return 2;
  return 3;
}

export class StudioSpscWorkerInputOrchestrator {
  public readonly ring: SabSpscPointerRingView;
  public readonly stabilizer: StudioStylusEuroCatmullStabilizer;
  public readonly cowStore: StudioCowTileSnapshotStore;
  public readonly opfsCheckpointer: StudioSqliteOpfsCowCheckpointer;
  public readonly dualTransport: StudioClientDualTransportAdapter;
  public readonly canvasTilesX: number;
  private readonly hlcClock: HlcTickerLike;
  private readonly strokeEncoder: StrokeWireEncoderLike;
  private readonly actorNumericId: number;

  private activeBranchId: number;
  private strokeUndoSnapshotBranchId = -1;
  private strokeActive = false;
  private activeBrushId = 1;
  private activeLayerSlot = 0;
  private activeRgba = 0x111111ff;
  private strokeSeq = 0;
  private cursorSeq = 0;
  private incrementalOpfsPagesPerFrame = 0;
  private pointerUpTriggeredThisDrain = false;

  private readonly slotScratch: DecodedSpscPointerSlot = {
    x: 0, y: 0, timestampMs: 0, pressure: 0, tiltX: 0, tiltY: 0, twistDeg: 0,
    eventKind: SPSC_EVT_COALESCED_MOVE, pointerId: 0, brushId: 1, layerSlot: 0, rgba: 0, sequenceNo: 0,
  };
  private readonly cursorDatagramScratch = new Uint8Array(21);
  private readonly cursorDatagramView: DataView;
  private readonly coalescedPool: RawStylusSample[] = new Array<RawStylusSample>(MAX_BATCH_SCRATCH);
  private readonly predictedPool: RawStylusSample[] = new Array<RawStylusSample>(MAX_BATCH_SCRATCH);
  private readonly stampRowScratch = new Uint8Array(16);
  private readonly commitX = new Float64Array(MAX_COMMIT_POINTS);
  private readonly commitY = new Float64Array(MAX_COMMIT_POINTS);
  private readonly commitPressure = new Float64Array(MAX_COMMIT_POINTS);
  private readonly commitTiltX = new Float64Array(MAX_COMMIT_POINTS);
  private readonly commitTiltY = new Float64Array(MAX_COMMIT_POINTS);
  private readonly commitDtMs = new Float64Array(MAX_COMMIT_POINTS);

  private eventsDrained = 0;
  private strokesCommitted = 0;
  private strokesCancelledRolledBack = 0;
  private cursorDatagramsEmitted = 0;
  private opfsDirtyPagesCommitted = 0;
  private hudSignalsPublished = 0;

  public constructor(
    ring: SabSpscPointerRingView, stabilizer: StudioStylusEuroCatmullStabilizer,
    cowStore: StudioCowTileSnapshotStore, opfsCheckpointer: StudioSqliteOpfsCowCheckpointer,
    dualTransport: StudioClientDualTransportAdapter, hlcClock: HlcTickerLike,
    strokeEncoder: StrokeWireEncoderLike, actorNumericId = 1, canvasTilesX = 6,
  ) {
    this.ring = ring; this.stabilizer = stabilizer; this.cowStore = cowStore;
    this.opfsCheckpointer = opfsCheckpointer; this.dualTransport = dualTransport;
    this.hlcClock = hlcClock; this.strokeEncoder = strokeEncoder;
    this.actorNumericId = actorNumericId >>> 0;
    this.canvasTilesX = Math.max(1, canvasTilesX | 0);
    this.activeBranchId = cowStore.forkSnapshot(cowStore.rootBranchId);

    this.cursorDatagramScratch[0] = 0x54; this.cursorDatagramScratch[1] = 0x53;
    this.cursorDatagramScratch[2] = 0x01; this.cursorDatagramScratch[3] = 0x00;
    this.cursorDatagramScratch[20] = 0;
    this.cursorDatagramView = new DataView(this.cursorDatagramScratch.buffer);
    this.cursorDatagramView.setUint32(4, this.actorNumericId, true);

    for (let i = 0; i < MAX_BATCH_SCRATCH; i += 1) {
      this.coalescedPool[i] = { x: 0, y: 0, pressure: 0, tiltX: 0, tiltY: 0, timestampMs: 0 };
      this.predictedPool[i] = { x: 0, y: 0, pressure: 0, tiltX: 0, tiltY: 0, timestampMs: 0 };
    }
  }

  public get currentCanvasBranchId(): number { return this.activeBranchId; }

  public setIncrementalOpfsPagesPerFrame(maxPages: number): void {
    this.incrementalOpfsPagesPerFrame = Math.max(0, maxPages | 0);
  }

  public stepBackgroundOpfsFlush(): number {
    if (this.pointerUpTriggeredThisDrain || !this.opfsCheckpointer.hasPendingCheckpoint) return 0;
    const budget = this.incrementalOpfsPagesPerFrame > 0 ? this.incrementalOpfsPagesPerFrame : 4;
    const written = this.opfsCheckpointer.stepPendingCheckpoint(this.cowStore, budget);
    this.opfsDirtyPagesCommitted += written;
    return written;
  }

  public switchActiveBranchForUndoRedo(targetBranchId: number): number {
    if (!this.cowStore.hasBranch(targetBranchId)) {
      throw new Error(`존재하지 않는 Undo/Redo CoW 브랜치입니다: ${targetBranchId}`);
    }
    if (targetBranchId === this.activeBranchId) return 0;
    const prev = this.activeBranchId;
    this.activeBranchId = targetBranchId;
    return this.cowStore.markBranchDiffDirtyForGpuRender(prev, targetBranchId);
  }

  public drainAndProcessRingBatch(nowWallMs: number, frameDeltaMs = 4.167): number {
    this.pointerUpTriggeredThisDrain = false;
    let coalescedCount = 0, predictedCount = 0, processed = 0;

    while (this.ring.tryDequeueInto(this.slotScratch)) {
      processed += 1;
      this.eventsDrained += 1;
      const s = this.slotScratch;

      if (s.eventKind === SPSC_EVT_POINTER_DOWN) {
        if (coalescedCount > 0 || predictedCount > 0) {
          this.flushMoveBatch(coalescedCount, predictedCount, frameDeltaMs);
          coalescedCount = 0; predictedCount = 0;
        }
        this.beginCowStrokeSession(s);
      } else if (s.eventKind === SPSC_EVT_COALESCED_MOVE && this.strokeActive) {
        if (coalescedCount >= MAX_BATCH_SCRATCH) {
          this.flushMoveBatch(coalescedCount, predictedCount, frameDeltaMs);
          coalescedCount = 0; predictedCount = 0;
        }
        const dst = this.coalescedPool[coalescedCount];
        if (dst) {
          dst.x = s.x; dst.y = s.y; dst.pressure = s.pressure;
          dst.tiltX = s.tiltX; dst.tiltY = s.tiltY; dst.timestampMs = s.timestampMs;
          coalescedCount += 1;
        }
      } else if (s.eventKind === SPSC_EVT_PREDICTED_MOVE && this.strokeActive) {
        if (predictedCount < MAX_BATCH_SCRATCH) {
          const dst = this.predictedPool[predictedCount];
          if (dst) {
            dst.x = s.x; dst.y = s.y; dst.pressure = s.pressure;
            dst.tiltX = s.tiltX; dst.tiltY = s.tiltY; dst.timestampMs = s.timestampMs;
            predictedCount += 1;
          }
        }
      } else if (s.eventKind === SPSC_EVT_POINTER_UP && this.strokeActive) {
        if (coalescedCount < MAX_BATCH_SCRATCH) {
          const dst = this.coalescedPool[coalescedCount];
          if (dst) {
            dst.x = s.x; dst.y = s.y; dst.pressure = s.pressure;
            dst.tiltX = s.tiltX; dst.tiltY = s.tiltY; dst.timestampMs = s.timestampMs;
            coalescedCount += 1;
          }
        }
        predictedCount = 0;
        this.flushMoveBatch(coalescedCount, 0, frameDeltaMs);
        coalescedCount = 0;
        this.commitActiveStrokeOnPointerUp(nowWallMs);
      } else if (s.eventKind === SPSC_EVT_POINTER_CANCEL) {
        coalescedCount = 0; predictedCount = 0;
        this.rollbackCancelledStroke();
      }
    }

    if (coalescedCount > 0 || predictedCount > 0) this.flushMoveBatch(coalescedCount, predictedCount, frameDeltaMs);
    return processed;
  }

  public getStats(): WorkerOrchestratorStats {
    return {
      activeCanvasBranchId: this.activeBranchId, eventsDrained: this.eventsDrained,
      strokesCommitted: this.strokesCommitted, strokesCancelledRolledBack: this.strokesCancelledRolledBack,
      cursorDatagramsEmitted: this.cursorDatagramsEmitted, opfsDirtyPagesCommitted: this.opfsDirtyPagesCommitted,
      hudSignalsPublished: this.hudSignalsPublished,
    };
  }

  private flushMoveBatch(coalescedCount: number, predictedCount: number, frameDeltaMs: number): void {
    const cur = this.stabilizer.ingestBatch(this.coalescedPool, coalescedCount, this.predictedPool, predictedCount, frameDeltaMs);
    this.rasterizeStabilizedSliceIntoCowTiles(cur.emitStartSlot, cur.emitCount);
    const lastSample = coalescedCount > 0 ? this.coalescedPool[coalescedCount - 1] : this.predictedPool[predictedCount - 1];
    if (lastSample) this.emitCursorAndHud(lastSample.x, lastSample.y, lastSample.pressure, lastSample.tiltX, lastSample.tiltY, cur.activeLod);
  }

  private beginCowStrokeSession(s: DecodedSpscPointerSlot): void {
    if (
      this.strokeUndoSnapshotBranchId > 0 &&
      this.strokeUndoSnapshotBranchId !== this.activeBranchId &&
      this.strokeUndoSnapshotBranchId !== this.cowStore.rootBranchId
    ) {
      try { this.cowStore.discardBranch(this.strokeUndoSnapshotBranchId); } catch { /* already reclaimed */ }
    }
    this.strokeUndoSnapshotBranchId = this.activeBranchId;
    this.activeBranchId = this.cowStore.forkSnapshot(this.strokeUndoSnapshotBranchId);
    this.strokeActive = true;
    this.activeBrushId = s.brushId; this.activeLayerSlot = s.layerSlot; this.activeRgba = s.rgba;
    this.stabilizer.beginStroke();

    const first = this.coalescedPool[0];
    if (first) {
      first.x = s.x; first.y = s.y; first.pressure = s.pressure;
      first.tiltX = s.tiltX; first.tiltY = s.tiltY; first.timestampMs = s.timestampMs;
    }
    const cur = this.stabilizer.ingestBatch(this.coalescedPool, 1, null, 0, 4.167);
    this.rasterizeStabilizedSliceIntoCowTiles(cur.emitStartSlot, cur.emitCount);
    this.emitCursorAndHud(s.x, s.y, s.pressure, s.tiltX, s.tiltY, cur.activeLod);
  }

  private rasterizeStabilizedSliceIntoCowTiles(startSlot: number, count: number): void {
    const arena = this.stabilizer.emitArena, mask = arena.mask;
    const r = (this.activeRgba >>> 24) & 0xff, g = (this.activeRgba >>> 16) & 0xff;
    const b = (this.activeRgba >>> 8) & 0xff, a = this.activeRgba & 0xff;
    const baseBranch = this.strokeUndoSnapshotBranchId > 0 ? this.strokeUndoSnapshotBranchId : this.cowStore.rootBranchId;

    for (let i = 0; i < count; i += 1) {
      const slot = (startSlot + i) & mask;
      const px = Math.max(0, Math.trunc(arena.x[slot] ?? 0)), py = Math.max(0, Math.trunc(arena.y[slot] ?? 0));
      const tileX = (px >>> 7) % this.canvasTilesX, tileY = py >>> 7;
      const logicalTile = (tileY * this.canvasTilesX + tileX) % this.cowStore.maxLogicalTiles;
      const localX = px & 0x7c, localY = py & 0x7f;
      const byteOffset = (localY * COW_TILE_DIM_PX + localX) * 4;
      const pWeight = Math.max(1, Math.min(255, Math.round((arena.pressure[slot] ?? 0.5) * a)));
      const dryTile = this.cowStore.readTileReadOnly(baseBranch, logicalTile);

      for (let k = 0; k < 16; k += 4) {
        const ba = dryTile[byteOffset + k + 3] ?? 0;
        if (ba === 0) {
          this.stampRowScratch[k] = r; this.stampRowScratch[k + 1] = g;
          this.stampRowScratch[k + 2] = b; this.stampRowScratch[k + 3] = pWeight;
        } else {
          mixKubelkaMunkPigmentRgba8Into(
            dryTile[byteOffset + k] ?? 0, dryTile[byteOffset + k + 1] ?? 0, dryTile[byteOffset + k + 2] ?? 0, ba,
            r, g, b, pWeight, this.stampRowScratch, k,
          );
        }
      }
      this.cowStore.writeTileSubregion(this.activeBranchId, logicalTile, byteOffset, this.stampRowScratch, localX >>> 4, localY >>> 4);
    }
  }

  private commitActiveStrokeOnPointerUp(nowWallMs: number): void {
    this.strokeActive = false;
    this.pointerUpTriggeredThisDrain = true;
    const arena = this.stabilizer.emitArena, totalPts = Math.min(arena.count, MAX_COMMIT_POINTS);
    if (totalPts <= 0) return;

    const startIdx = arena.count - totalPts, mask = arena.mask;
    let prevTs = arena.timestampMs[startIdx & mask] ?? 0;
    for (let i = 0; i < totalPts; i += 1) {
      const slot = (startIdx + i) & mask;
      this.commitX[i] = arena.x[slot] ?? 0; this.commitY[i] = arena.y[slot] ?? 0;
      this.commitPressure[i] = arena.pressure[slot] ?? 0;
      this.commitTiltX[i] = arena.tiltX[slot] ?? 0; this.commitTiltY[i] = arena.tiltY[slot] ?? 0;
      const ts = arena.timestampMs[slot] ?? prevTs;
      this.commitDtMs[i] = i === 0 ? 0 : Math.max(0, ts - prevTs);
      prevTs = ts;
    }

    this.strokeSeq += 1;
    const hlc = this.hlcClock.tick(nowWallMs);
    const wireFrame = this.strokeEncoder.encodeStroke({
      strokeId: `stk-${this.hlcClock.nodeId}-${this.strokeSeq}`,
      layerId: `lyr-${this.activeLayerSlot}`, brushId: this.activeBrushId, rgba: this.activeRgba, hlc,
      points: { count: totalPts, x: this.commitX, y: this.commitY, pressure: this.commitPressure, tiltX: this.commitTiltX, tiltY: this.commitTiltY, dtMs: this.commitDtMs },
    });

    this.dualTransport.sendCommittedStroke(wireFrame);
    const cp = this.opfsCheckpointer.commitCheckpointOnPointerUp(this.cowStore, this.activeBranchId, hlc, this.incrementalOpfsPagesPerFrame);
    this.opfsDirtyPagesCommitted += cp.dirtyPagesWritten;
    this.strokesCommitted += 1;

    const lastIdx = totalPts - 1;
    this.emitCursorAndHud(this.commitX[lastIdx] ?? 0, this.commitY[lastIdx] ?? 0, this.commitPressure[lastIdx] ?? 0, this.commitTiltX[lastIdx] ?? 0, this.commitTiltY[lastIdx] ?? 0, 0);
  }

  private rollbackCancelledStroke(): void {
    if (!this.strokeActive) return;
    this.strokeActive = false;
    if (this.strokeUndoSnapshotBranchId > 0 && this.strokeUndoSnapshotBranchId !== this.activeBranchId) {
      const cleanSnapshot = this.strokeUndoSnapshotBranchId, dirtyAborted = this.activeBranchId;
      this.cowStore.markBranchDiffDirtyForGpuRender(dirtyAborted, cleanSnapshot);
      this.activeBranchId = cleanSnapshot;
      this.strokeUndoSnapshotBranchId = -1;
      this.cowStore.discardBranch(dirtyAborted);
    }
    this.stabilizer.beginStroke();
    this.strokesCancelledRolledBack += 1;
  }

  private emitCursorAndHud(x: number, y: number, pressure: number, tiltX: number, tiltY: number, activeLod: number): void {
    this.cursorSeq = (this.cursorSeq + 1) >>> 0;
    this.cursorDatagramView.setUint32(8, this.cursorSeq, true);
    this.cursorDatagramView.setInt32(12, Math.round(x * 16.0), true);
    this.cursorDatagramView.setInt32(16, Math.round(y * 16.0), true);
    this.dualTransport.sendEphemeralCursor(this.cursorDatagramScratch);
    this.cursorDatagramsEmitted += 1;

    this.ring.publishZeroVdomHud(
      x, y, pressure, Math.atan2(tiltY, tiltX), activeLod,
      mapTransportPhaseToHudCode(this.dualTransport.currentPhase),
      mapSaveStatusToHudCode(this.opfsCheckpointer.currentSaveStatus),
    );
    this.hudSignalsPublished += 1;
  }
}
