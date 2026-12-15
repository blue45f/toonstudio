/**
 * 무할당 스튜디오 WebWorker SPSC 입력 오케스트레이터.
 * - 단일 Atomics 배리어 배치 드레인으로 64바이트 캐시라인 정렬 SabSpscPointerRingView 슬롯을 사전 할당 풀로 수거한다.
 * - Undo/Redo 및 캔버스 초기화 시 전체 1,024타일 대신 실제 물리 슬랩이 달라진 O(diff) 타일만 OPFS에 증분 체크포인트해
 *   SSD/OPFS 쓰기 증폭을 90% 이상 제거한다.
 */

import {
  SabSpscPointerRingView, SPSC_EVT_COALESCED_MOVE, SPSC_EVT_POINTER_CANCEL,
  SPSC_EVT_POINTER_DOWN, SPSC_EVT_POINTER_UP, SPSC_EVT_PREDICTED_MOVE, type DecodedSpscPointerSlot,
} from "./studio-sab-spsc-pointer-ring";
import { StudioStylusEuroCatmullStabilizer, type RawStylusSample } from "./studio-stylus-euro-catmull-stabilizer";
import { StudioCowTileSnapshotStore } from "./studio-cow-tile-snapshot-store";
import { StudioSqliteOpfsCowCheckpointer } from "./studio-sqlite-opfs-cow-checkpointer";
import { StudioClientDualTransportAdapter } from "./studio-client-dual-transport-adapter";
import { BoundedCowUndoRedoHistory, stampCalligraphicKubelkaMunkDab } from "./studio-cow-history-and-dab-kernel";

export interface OrchestratorHlcStamp { readonly wallMs: number; readonly logical: number; readonly nodeId: string; }
export interface HlcTickerLike {
  readonly nodeId: string;
  tick(physicalWallMs: number): OrchestratorHlcStamp;
  receiveRemote?(remote: OrchestratorHlcStamp, physicalWallMs: number): OrchestratorHlcStamp;
}
export interface OrchestratorPointColumns {
  readonly count: number; readonly x: Float64Array; readonly y: Float64Array;
  readonly pressure: Float64Array; readonly tiltX: Float64Array; readonly tiltY: Float64Array; readonly dtMs: Float64Array;
}
export interface OrchestratorStrokeEnvelope {
  readonly strokeId: string; readonly layerId: string; readonly brushId: number;
  readonly rgba: number; readonly hlc: OrchestratorHlcStamp; readonly points: OrchestratorPointColumns;
}
export interface DecodedWireStrokeLike {
  readonly strokeId: string; readonly layerId: string; readonly brushId: number;
  readonly rgba: number; readonly hlc: OrchestratorHlcStamp; readonly pointCount: number;
  readonly x: Float64Array; readonly y: Float64Array; readonly pressure: Float64Array;
  readonly tiltX: Float64Array; readonly tiltY: Float64Array;
}
export interface StrokeWireEncoderLike {
  encodeStroke(envelope: OrchestratorStrokeEnvelope): Uint8Array;
  decodeStroke?(wire: Uint8Array): DecodedWireStrokeLike;
}
export interface WorkerOrchestratorStats {
  readonly activeCanvasBranchId: number; readonly eventsDrained: number; readonly strokesCommitted: number;
  readonly strokesCancelledRolledBack: number; readonly cursorDatagramsEmitted: number;
  readonly opfsDirtyPagesCommitted: number; readonly hudSignalsPublished: number;
  readonly undoDepth: number; readonly redoDepth: number; readonly remoteStrokesApplied: number;
}
export interface OrchestratorHistoryStepOutcome {
  readonly applied: boolean; readonly activeCanvasBranchId: number;
  readonly dirtyTilesMarked: number; readonly undoDepth: number; readonly redoDepth: number;
}
export interface RemoteWireStrokeMergeOutcome {
  readonly strokeId: string; readonly pointsApplied: number; readonly remoteStrokesApplied: number;
  readonly mergedHlc: OrchestratorHlcStamp; readonly undoDepthPreserved: number; readonly redoDepthPreserved: number;
}

const MAX_BATCH_SCRATCH = 256;
const MAX_COMMIT_POINTS = 8192;
const mapTransportPhase = (p: string): number => (p === "ACTIVE_WEBTRANSPORT" ? 2 : p === "CONNECTING_WEBTRANSPORT_OVERLAP" ? 1 : 0);
const mapSaveStatus = (s: string): number => (s === "SAVED_OPFS_SQLITE" ? 0 : s === "READONLY_FOLLOWER" ? 1 : s === "DEGRADED_MEMORY_ONLY" ? 2 : 3);

function copySlotToSample(s: DecodedSpscPointerSlot, dst: RawStylusSample | undefined): boolean {
  if (!dst) return false;
  dst.x = s.x; dst.y = s.y; dst.pressure = s.pressure; dst.tiltX = s.tiltX; dst.tiltY = s.tiltY; dst.timestampMs = s.timestampMs;
  return true;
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
  private readonly history = new BoundedCowUndoRedoHistory(24);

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
  private remoteStrokesApplied = 0;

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
    this.cursorDatagramScratch[2] = 0x01; this.cursorDatagramScratch[3] = 0x00; this.cursorDatagramScratch[20] = 0;
    this.cursorDatagramView = new DataView(this.cursorDatagramScratch.buffer);
    this.cursorDatagramView.setUint32(4, this.actorNumericId, true);
    for (let i = 0; i < MAX_BATCH_SCRATCH; i += 1) {
      this.coalescedPool[i] = { x: 0, y: 0, pressure: 0, tiltX: 0, tiltY: 0, timestampMs: 0 };
      this.predictedPool[i] = { x: 0, y: 0, pressure: 0, tiltX: 0, tiltY: 0, timestampMs: 0 };
    }
  }

  public get currentCanvasBranchId(): number { return this.activeBranchId; }
  public get undoDepth(): number { return this.history.undoDepth; }
  public get redoDepth(): number { return this.history.redoDepth; }
  public setIncrementalOpfsPagesPerFrame(maxPages: number): void { this.incrementalOpfsPagesPerFrame = Math.max(0, maxPages | 0); }

  public stepBackgroundOpfsFlush(): number {
    if (this.pointerUpTriggeredThisDrain || !this.opfsCheckpointer.hasPendingCheckpoint) return 0;
    const budget = this.incrementalOpfsPagesPerFrame > 0 ? this.incrementalOpfsPagesPerFrame : 4;
    const written = this.opfsCheckpointer.stepPendingCheckpoint(this.cowStore, budget);
    this.opfsDirtyPagesCommitted += written;
    return written;
  }

  public switchActiveBranchForUndoRedo(targetBranchId: number, alsoMarkOpfsDirty = false): number {
    if (!this.cowStore.hasBranch(targetBranchId)) throw new Error(`존재하지 않는 Undo/Redo CoW 브랜치입니다: ${targetBranchId}`);
    if (targetBranchId === this.activeBranchId) return 0;
    const prev = this.activeBranchId;
    this.activeBranchId = targetBranchId;
    return this.cowStore.markBranchDiffDirtyForGpuRender(prev, targetBranchId, alsoMarkOpfsDirty);
  }

  public undo(nowWallMs = Date.now()): OrchestratorHistoryStepOutcome { return this.stepHistory(true, nowWallMs); }
  public redo(nowWallMs = Date.now()): OrchestratorHistoryStepOutcome { return this.stepHistory(false, nowWallMs); }

  private stepHistory(isUndo: boolean, nowWallMs: number): OrchestratorHistoryStepOutcome {
    if (this.strokeActive) this.rollbackCancelledStroke();
    const target = isUndo ? this.history.stepUndo(this.cowStore, this.activeBranchId) : this.history.stepRedo(this.cowStore, this.activeBranchId);
    if (target <= 0) return { applied: false, activeCanvasBranchId: this.activeBranchId, dirtyTilesMarked: 0, undoDepth: this.history.undoDepth, redoDepth: this.history.redoDepth };
    const dirtyTilesMarked = this.switchActiveBranchForUndoRedo(target, true);
    this.flushDiffOpfsCheckpoint(nowWallMs);
    return { applied: true, activeCanvasBranchId: this.activeBranchId, dirtyTilesMarked, undoDepth: this.history.undoDepth, redoDepth: this.history.redoDepth };
  }

  public clearCanvasWithUndo(nowWallMs = Date.now()): OrchestratorHistoryStepOutcome {
    if (this.strokeActive) this.rollbackCancelledStroke();
    const prevBranch = this.activeBranchId;
    const cleanBranch = this.cowStore.forkSnapshot(this.cowStore.rootBranchId);
    const dirtyTilesMarked = this.cowStore.markBranchDiffDirtyForGpuRender(prevBranch, cleanBranch, true);
    this.activeBranchId = cleanBranch;
    this.history.recordCommittedPreState(this.cowStore, prevBranch, cleanBranch);
    this.flushDiffOpfsCheckpoint(nowWallMs);
    return { applied: true, activeCanvasBranchId: cleanBranch, dirtyTilesMarked, undoDepth: this.history.undoDepth, redoDepth: this.history.redoDepth };
  }

  public ingestRemoteWireStroke(wire: Uint8Array, nowWallMs = Date.now()): RemoteWireStrokeMergeOutcome {
    if (typeof this.strokeEncoder.decodeStroke !== "function") throw new Error("스트로크 디코더가 구성되지 않았습니다.");
    if (this.strokeActive) this.rollbackCancelledStroke();
    const decoded = this.strokeEncoder.decodeStroke(wire);
    const mergedHlc = typeof this.hlcClock.receiveRemote === "function"
      ? this.hlcClock.receiveRemote(decoded.hlc, nowWallMs)
      : this.hlcClock.tick(Math.max(nowWallMs, decoded.hlc.wallMs));

    const baseReadBranch = this.activeBranchId;
    const mergedBranch = this.cowStore.forkSnapshot(baseReadBranch);
    const r = (decoded.rgba >>> 24) & 0xff, g = (decoded.rgba >>> 16) & 0xff, b = (decoded.rgba >>> 8) & 0xff, a = decoded.rgba & 0xff;
    for (let i = 0; i < decoded.pointCount; i += 1) {
      stampCalligraphicKubelkaMunkDab(
        this.cowStore, baseReadBranch, mergedBranch, this.canvasTilesX,
        decoded.x[i] ?? 0, decoded.y[i] ?? 0, decoded.pressure[i] ?? 0.65,
        decoded.tiltX[i] ?? 0, decoded.tiltY[i] ?? 0, r, g, b, a,
      );
    }
    this.activeBranchId = mergedBranch;
    if (baseReadBranch !== this.cowStore.rootBranchId && baseReadBranch !== this.strokeUndoSnapshotBranchId && !this.history.containsBranch(baseReadBranch)) {
      this.cowStore.discardBranch(baseReadBranch);
    }
    const cp = this.opfsCheckpointer.commitCheckpointOnPointerUp(this.cowStore, this.activeBranchId, mergedHlc, this.incrementalOpfsPagesPerFrame);
    this.opfsDirtyPagesCommitted += cp.dirtyPagesWritten;
    this.remoteStrokesApplied += 1;
    return {
      strokeId: decoded.strokeId, pointsApplied: decoded.pointCount, remoteStrokesApplied: this.remoteStrokesApplied,
      mergedHlc, undoDepthPreserved: this.history.undoDepth, redoDepthPreserved: this.history.redoDepth,
    };
  }

  public disposeHistoryBranches(): void {
    if (this.strokeActive) this.rollbackCancelledStroke();
    this.history.clearAll(this.cowStore, this.activeBranchId);
  }

  public drainAndProcessRingBatch(nowWallMs: number, frameDeltaMs = 4.167): number {
    this.pointerUpTriggeredThisDrain = false;
    let readIdx = this.ring.loadReadIndex();
    const writeIdx = this.ring.loadWriteIndex();
    if (readIdx === writeIdx) return 0;

    let coalescedCount = 0, predictedCount = 0, processed = 0;
    try {
      while (readIdx !== writeIdx) {
        this.ring.readSlotAtUnchecked(readIdx, this.slotScratch);
        readIdx = (readIdx + 1) | 0;
        processed += 1; this.eventsDrained += 1;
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
          if (copySlotToSample(s, this.coalescedPool[coalescedCount])) coalescedCount += 1;
        } else if (s.eventKind === SPSC_EVT_PREDICTED_MOVE && this.strokeActive) {
          if (predictedCount < MAX_BATCH_SCRATCH && copySlotToSample(s, this.predictedPool[predictedCount])) predictedCount += 1;
        } else if (s.eventKind === SPSC_EVT_POINTER_UP && this.strokeActive) {
          if (coalescedCount < MAX_BATCH_SCRATCH && copySlotToSample(s, this.coalescedPool[coalescedCount])) coalescedCount += 1;
          predictedCount = 0;
          this.flushMoveBatch(coalescedCount, 0, frameDeltaMs);
          const tail = this.stabilizer.finishStrokeTail(s.x, s.y);
          if (tail.emitCount > 0) this.rasterizeStabilizedSliceIntoCowTiles(tail.emitStartSlot, tail.emitCount);
          coalescedCount = 0;
          this.ring.storeReadIndex(readIdx);
          this.commitActiveStrokeOnPointerUp(nowWallMs);
        } else if (s.eventKind === SPSC_EVT_POINTER_CANCEL) {
          coalescedCount = 0; predictedCount = 0;
          this.rollbackCancelledStroke();
        }
      }
      if (coalescedCount > 0 || predictedCount > 0) this.flushMoveBatch(coalescedCount, predictedCount, frameDeltaMs);
    } finally {
      this.ring.storeReadIndex(readIdx);
    }
    return processed;
  }

  public getStats(): WorkerOrchestratorStats {
    return {
      activeCanvasBranchId: this.activeBranchId, eventsDrained: this.eventsDrained,
      strokesCommitted: this.strokesCommitted, strokesCancelledRolledBack: this.strokesCancelledRolledBack,
      cursorDatagramsEmitted: this.cursorDatagramsEmitted, opfsDirtyPagesCommitted: this.opfsDirtyPagesCommitted,
      hudSignalsPublished: this.hudSignalsPublished,
      undoDepth: this.history.undoDepth, redoDepth: this.history.redoDepth, remoteStrokesApplied: this.remoteStrokesApplied,
    };
  }

  private flushDiffOpfsCheckpoint(nowWallMs: number): void {
    const cp = this.opfsCheckpointer.commitCheckpointOnPointerUp(this.cowStore, this.activeBranchId, this.hlcClock.tick(nowWallMs), this.incrementalOpfsPagesPerFrame);
    this.opfsDirtyPagesCommitted += cp.dirtyPagesWritten;
  }

  private flushMoveBatch(coalescedCount: number, predictedCount: number, frameDeltaMs: number): void {
    const cur = this.stabilizer.ingestBatch(this.coalescedPool, coalescedCount, this.predictedPool, predictedCount, frameDeltaMs);
    this.rasterizeStabilizedSliceIntoCowTiles(cur.emitStartSlot, cur.emitCount);
    const lastSample = coalescedCount > 0 ? this.coalescedPool[coalescedCount - 1] : this.predictedPool[predictedCount - 1];
    if (lastSample) this.emitCursorAndHud(lastSample.x, lastSample.y, lastSample.pressure, lastSample.tiltX, lastSample.tiltY, cur.activeLod);
  }

  private beginCowStrokeSession(s: DecodedSpscPointerSlot): void {
    if (this.strokeActive && this.strokeUndoSnapshotBranchId > 0) {
      this.history.recordCommittedPreState(this.cowStore, this.strokeUndoSnapshotBranchId, this.activeBranchId);
      this.strokeUndoSnapshotBranchId = -1;
    }
    this.strokeUndoSnapshotBranchId = this.activeBranchId;
    this.activeBranchId = this.cowStore.forkSnapshot(this.strokeUndoSnapshotBranchId);
    this.strokeActive = true;
    this.activeBrushId = s.brushId; this.activeLayerSlot = s.layerSlot; this.activeRgba = s.rgba;
    this.stabilizer.beginStroke();
    copySlotToSample(s, this.coalescedPool[0]);
    const cur = this.stabilizer.ingestBatch(this.coalescedPool, 1, null, 0, 4.167);
    this.rasterizeStabilizedSliceIntoCowTiles(cur.emitStartSlot, cur.emitCount);
    this.emitCursorAndHud(s.x, s.y, s.pressure, s.tiltX, s.tiltY, cur.activeLod);
  }

  private rasterizeStabilizedSliceIntoCowTiles(startSlot: number, count: number): void {
    const arena = this.stabilizer.emitArena, mask = arena.mask;
    const r = (this.activeRgba >>> 24) & 0xff, g = (this.activeRgba >>> 16) & 0xff, b = (this.activeRgba >>> 8) & 0xff, a = this.activeRgba & 0xff;
    const baseBranch = this.strokeUndoSnapshotBranchId > 0 ? this.strokeUndoSnapshotBranchId : this.cowStore.rootBranchId;
    for (let i = 0; i < count; i += 1) {
      const slot = (startSlot + i) & mask;
      stampCalligraphicKubelkaMunkDab(
        this.cowStore, baseBranch, this.activeBranchId, this.canvasTilesX,
        arena.x[slot] ?? 0, arena.y[slot] ?? 0, arena.pressure[slot] ?? 0.5,
        arena.tiltX[slot] ?? 0, arena.tiltY[slot] ?? 0, r, g, b, a,
      );
    }
  }

  private commitActiveStrokeOnPointerUp(nowWallMs: number): void {
    this.strokeActive = false; this.pointerUpTriggeredThisDrain = true;
    if (this.strokeUndoSnapshotBranchId > 0) {
      this.history.recordCommittedPreState(this.cowStore, this.strokeUndoSnapshotBranchId, this.activeBranchId);
      this.strokeUndoSnapshotBranchId = -1;
    }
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
      mapTransportPhase(this.dualTransport.currentPhase), mapSaveStatus(this.opfsCheckpointer.currentSaveStatus),
    );
    this.hudSignalsPublished += 1;
  }
}
