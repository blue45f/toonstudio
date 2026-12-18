/**
 * 원격 동료의 `TSCR`(`TSHB` · `TSH1` · `TSHT`) 바이너리 브로드캐스트 프레임을
 * 제로-힙-재할당 스크래치로 디코딩해 로컬 `64KB`(`256x256` + `8px` 헤일로) CoW/WebGPU 타일 캐시에
 * 증분 합류(`incremental-append`)하거나 교차 더티 타일만 국소 재합성(`scoped-tile-replay`)하는 수신기.
 */

import {
  BRUSH_XYTP_STRIDE,
  COW_TILE_DIM,
  decodeHlcStrokeLeb128SoA,
  StudioStrokeWashCowTileArena,
  unpackTscrStrokeFrame,
  type SpectralRgb01,
} from "@toonstudio/studio-brush-platform";

import {
  resolveExtremeKmSpectralBandTier,
  type ExtremeKmSpectralTierDecision,
} from "../brush/stroke-sandbox/brush-studio-recipe-catalog-extreme-km38";
import type { DrawEl } from "../studio-element-model";
import type { StudioWebGpuCanvasHandle } from "../workspace/StudioWebGpuCanvas";
import { WEBGPU_TILE_KM_HALO_PX } from "./studio-webgpu-brush-zero-alloc-pack";
import { buildStudioGpuLiveStroke, type StudioGpuStroke } from "./studio-webgpu-stroke";

export function packWebGpuTileKey(tx: number, ty: number): number {
  return ((ty & 0xffff) << 16) | (tx & 0xffff);
}

export function unpackWebGpuTileKey(key: number): { readonly tx: number; readonly ty: number } {
  const rawTx = key & 0xffff;
  const rawTy = (key >>> 16) & 0xffff;
  return {
    tx: rawTx >= 0x8000 ? rawTx - 0x10000 : rawTx,
    ty: rawTy >= 0x8000 ? rawTy - 0x10000 : rawTy,
  };
}

interface RetainedRemoteStrokeRecord {
  readonly strokeId: string;
  readonly materialDomainId: string;
  readonly pageId: string;
  readonly actorId: number;
  readonly fencingEpoch: bigint;
  readonly hlcPacked: bigint;
  readonly flags: number;
  readonly sampleCount: number;
  readonly radiusPx: number;
  readonly pigmentLinearRgb01: SpectralRgb01;
  readonly opacity01: number;
  readonly filmThickness: number;
  readonly points: readonly number[];
  readonly pressures: readonly number[];
  readonly touchedTileKeys: readonly number[];
  readonly gpuStroke: StudioGpuStroke | null;
  readonly drawElement: DrawEl;
}

function compareStrokeCausalOrder(
  a: Pick<RetainedRemoteStrokeRecord, "fencingEpoch" | "hlcPacked" | "strokeId">,
  b: Pick<RetainedRemoteStrokeRecord, "fencingEpoch" | "hlcPacked" | "strokeId">,
): number {
  if (a.fencingEpoch !== b.fencingEpoch) return a.fencingEpoch < b.fencingEpoch ? -1 : 1;
  if (a.hlcPacked !== b.hlcPacked) return a.hlcPacked < b.hlcPacked ? -1 : 1;
  return a.strokeId < b.strokeId ? -1 : a.strokeId > b.strokeId ? 1 : 0;
}

function derivePigmentForDomain(domainId: string, actorId: number): {
  readonly hexColor: string;
  readonly pigmentLin: SpectralRgb01;
  readonly radiusPx: number;
  readonly opacity01: number;
  readonly filmThickness: number;
} {
  if (domainId.includes("km38-material")) {
    return {
      hexColor: "#0284c7",
      pigmentLin: { r: 0.02, g: 0.24, b: 0.58 },
      radiusPx: 14,
      opacity01: 0.88,
      filmThickness: 1.35,
    };
  }
  if (domainId.includes("km38-speed") || domainId.includes("lineart")) {
    return {
      hexColor: "#111827",
      pigmentLin: { r: 0.01, g: 0.012, b: 0.018 },
      radiusPx: 5,
      opacity01: 0.98,
      filmThickness: 1.0,
    };
  }
  const hueSlot = actorId % 3;
  if (hueSlot === 0) {
    return {
      hexColor: "#1d4ed8",
      pigmentLin: { r: 0.03, g: 0.12, b: 0.68 },
      radiusPx: 9,
      opacity01: 0.9,
      filmThickness: 1.15,
    };
  }
  if (hueSlot === 1) {
    return {
      hexColor: "#0f766e",
      pigmentLin: { r: 0.02, g: 0.22, b: 0.19 },
      radiusPx: 9,
      opacity01: 0.9,
      filmThickness: 1.15,
    };
  }
  return {
    hexColor: "#b45309",
    pigmentLin: { r: 0.45, g: 0.11, b: 0.01 },
    radiusPx: 9,
    opacity01: 0.9,
    filmThickness: 1.15,
  };
}

function extractPageIdFromDomain(materialDomainId: string, fallbackPageId: string): string {
  const colonIdx = materialDomainId.indexOf(":");
  if (colonIdx > 0) {
    return materialDomainId.slice(0, colonIdx);
  }
  return fallbackPageId;
}

function computeTouchedTilesWithHalo(
  points: readonly number[],
  radiusPx: number,
): readonly number[] {
  const bleed = radiusPx + WEBGPU_TILE_KM_HALO_PX;
  const tileSet = new Set<number>();
  for (let i = 0; i + 1 < points.length; i += 2) {
    const px = points[i]!;
    const py = points[i + 1]!;
    const minTx = Math.floor((px - bleed) / COW_TILE_DIM);
    const maxTx = Math.floor((px + bleed) / COW_TILE_DIM);
    const minTy = Math.floor((py - bleed) / COW_TILE_DIM);
    const maxTy = Math.floor((py + bleed) / COW_TILE_DIM);
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        tileSet.add(packWebGpuTileKey(tx, ty));
      }
    }
  }
  return Object.freeze([...tileSet].sort((a, b) => a - b));
}

export interface RemoteTscrTileMergePatch {
  readonly replayMode: "noop" | "incremental-append" | "scoped-tile-replay";
  readonly dirtyTileKeys: readonly number[];
  readonly addedDrawElements: readonly DrawEl[];
  readonly removedStrokeIds: readonly string[];
  readonly orderedGpuStrokes: readonly StudioGpuStroke[];
  readonly tierDecision: ExtremeKmSpectralTierDecision;
  readonly canonicalTileDigestHex: string;
}

export interface RemoteTscrTileMergerTelemetry {
  readonly framesIngested: number;
  readonly selfEchoesSkipped: number;
  readonly duplicatesSkipped: number;
  readonly remoteStrokesMerged: number;
  readonly tombstonesApplied: number;
  readonly incrementalTileUpdates: number;
  readonly scopedTileReplays: number;
  readonly activeRemoteStrokeCount: number;
  readonly allocatedCowTiles: number;
}

export interface StudioWebGpuRemoteTscrTileMergerOptions {
  readonly localActorId?: number;
  readonly defaultPageId?: string;
  readonly totalCanvasTiles?: number;
  readonly paperSrgb8?: readonly [number, number, number, number];
}

export class StudioWebGpuRemoteTscrTileMerger {
  readonly tileArena: StudioStrokeWashCowTileArena;
  private localActorId: number;
  private defaultPageId: string;
  private readonly totalCanvasTiles: number;
  private decodeScratchXytp = new Float64Array(4096 * BRUSH_XYTP_STRIDE);
  private readonly activeStrokes = new Map<string, RetainedRemoteStrokeRecord>();
  private readonly tombstonedHlcByStroke = new Map<string, bigint>();
  private readonly tileTopStroke = new Map<
    number,
    Pick<RetainedRemoteStrokeRecord, "fencingEpoch" | "hlcPacked" | "strokeId">
  >();

  private framesIngested = 0;
  private selfEchoesSkipped = 0;
  private duplicatesSkipped = 0;
  private remoteStrokesMerged = 0;
  private tombstonesApplied = 0;
  private incrementalTileUpdates = 0;
  private scopedTileReplays = 0;

  constructor(options: StudioWebGpuRemoteTscrTileMergerOptions = {}) {
    this.tileArena = new StudioStrokeWashCowTileArena(options.paperSrgb8 ?? [255, 255, 255, 255]);
    this.localActorId = options.localActorId ?? 0;
    this.defaultPageId = options.defaultPageId ?? "page-0";
    this.totalCanvasTiles = Math.max(1, options.totalCanvasTiles ?? 256);
  }

  setLocalContext(localActorId: number, activePageId: string): void {
    this.localActorId = localActorId >>> 0;
    if (activePageId) this.defaultPageId = activePageId;
  }

  getTelemetry(): RemoteTscrTileMergerTelemetry {
    return {
      framesIngested: this.framesIngested,
      selfEchoesSkipped: this.selfEchoesSkipped,
      duplicatesSkipped: this.duplicatesSkipped,
      remoteStrokesMerged: this.remoteStrokesMerged,
      tombstonesApplied: this.tombstonesApplied,
      incrementalTileUpdates: this.incrementalTileUpdates,
      scopedTileReplays: this.scopedTileReplays,
      activeRemoteStrokeCount: this.activeStrokes.size,
      allocatedCowTiles: this.tileArena.stats().allocatedCanonicalTiles,
    };
  }

  private ensureScratch(sampleCount: number): void {
    const needed = Math.max(1, sampleCount) * BRUSH_XYTP_STRIDE;
    if (this.decodeScratchXytp.length < needed) {
      let cap = this.decodeScratchXytp.length;
      while (cap < needed) cap *= 2;
      this.decodeScratchXytp = new Float64Array(cap);
    }
  }

  private stampRecordOntoTiles(
    rec: RetainedRemoteStrokeRecord,
    allowedTileKeys?: ReadonlySet<number>,
  ): void {
    this.tileArena.beginStroke({
      pigmentLinearRgb01: rec.pigmentLinearRgb01,
      strokeOpacity01: rec.opacity01,
      filmThickness: rec.filmThickness,
    });
    for (let i = 0; i < rec.sampleCount; i += 1) {
      const px = rec.points[i * 2]!;
      const py = rec.points[i * 2 + 1]!;
      const pr = rec.pressures[i] ?? 0.5;
      const r = Math.max(1, rec.radiusPx * (0.35 + 0.65 * pr));
      const flow = Math.min(1, Math.max(0.1, pr));
      this.tileArena.stampWashDab(px, py, r, flow, allowedTileKeys);
    }
    this.tileArena.commitStroke();
  }

  private replayIntersectingDirtyTiles(dirtySet: ReadonlySet<number>): void {
    if (dirtySet.size === 0) return;
    this.tileArena.evictCanonicalTiles(dirtySet);
    for (const tileKey of dirtySet) {
      this.tileTopStroke.delete(tileKey);
    }

    const candidates: RetainedRemoteStrokeRecord[] = [];
    for (const rec of this.activeStrokes.values()) {
      let intersects = false;
      for (let i = 0; i < rec.touchedTileKeys.length; i += 1) {
        if (dirtySet.has(rec.touchedTileKeys[i]!)) {
          intersects = true;
          break;
        }
      }
      if (intersects) candidates.push(rec);
    }
    candidates.sort(compareStrokeCausalOrder);

    for (const rec of candidates) {
      this.stampRecordOntoTiles(rec, dirtySet);
      for (let i = 0; i < rec.touchedTileKeys.length; i += 1) {
        const tk = rec.touchedTileKeys[i]!;
        if (dirtySet.has(tk)) {
          this.tileTopStroke.set(tk, rec);
        }
      }
    }
    this.scopedTileReplays += 1;
  }

  private orderedActiveGpuStrokesForPage(pageId: string): readonly StudioGpuStroke[] {
    const records: RetainedRemoteStrokeRecord[] = [];
    for (const rec of this.activeStrokes.values()) {
      if (rec.pageId === pageId && rec.gpuStroke) {
        records.push(rec);
      }
    }
    records.sort(compareStrokeCausalOrder);
    return records.map((r) => r.gpuStroke!);
  }

  private decodeSingleTsh1Record(
    strokeId: string,
    materialDomainId: string,
    fencingEpoch: bigint,
    tsh1Bytes: Uint8Array,
  ): RetainedRemoteStrokeRecord | "self-echo" | "duplicate" {
    const dv = new DataView(tsh1Bytes.buffer, tsh1Bytes.byteOffset, tsh1Bytes.byteLength);
    const actorId = dv.getUint32(16, true);
    const hlcHeader = dv.getBigUint64(8, true);
    const sampleCountHint = dv.getUint32(20, true);

    if (this.localActorId !== 0 && actorId === this.localActorId) {
      this.selfEchoesSkipped += 1;
      return "self-echo";
    }
    const tombHlc = this.tombstonedHlcByStroke.get(strokeId);
    if (tombHlc !== undefined && tombHlc >= hlcHeader) {
      this.duplicatesSkipped += 1;
      return "duplicate";
    }
    const existing = this.activeStrokes.get(strokeId);
    if (existing && existing.hlcPacked >= hlcHeader) {
      this.duplicatesSkipped += 1;
      return "duplicate";
    }

    this.ensureScratch(sampleCountHint);
    const meta = decodeHlcStrokeLeb128SoA(tsh1Bytes, this.decodeScratchXytp);
    const points = new Array<number>(meta.sampleCount * 2);
    const pressures = new Array<number>(meta.sampleCount);
    for (let i = 0; i < meta.sampleCount; i += 1) {
      points[i * 2] = this.decodeScratchXytp[i * 4]!;
      points[i * 2 + 1] = this.decodeScratchXytp[i * 4 + 1]!;
      pressures[i] = this.decodeScratchXytp[i * 4 + 3]!;
    }

    const style = derivePigmentForDomain(materialDomainId, meta.actorId);
    const isEraser = (meta.flags & 1) !== 0;
    const pageId = extractPageIdFromDomain(materialDomainId, this.defaultPageId);
    const touchedTileKeys = computeTouchedTilesWithHalo(points, style.radiusPx);
    const orderKey = `${fencingEpoch.toString(16).padStart(16, "0")}:${meta.hlcPacked.toString(16).padStart(16, "0")}:${strokeId}`;

    const baseGpu = buildStudioGpuLiveStroke({
      id: strokeId,
      points,
      pressures,
      color: style.hexColor,
      size: style.radiusPx * 2,
      opacity: style.opacity01,
      composite: isEraser ? "erase" : "normal",
    });
    const gpuStroke: StudioGpuStroke | null = baseGpu ? { ...baseGpu, orderKey } : null;

    const drawElement = {
      id: strokeId,
      type: "draw",
      kind: "freehand",
      mode: isEraser ? "eraser" : "pen",
      brush: "gpen",
      color: style.hexColor,
      size: style.radiusPx * 2,
      opacity: style.opacity01,
      points: Object.freeze(points),
      pressures: Object.freeze(pressures),
    } as unknown as DrawEl;

    return {
      strokeId,
      materialDomainId,
      pageId,
      actorId: meta.actorId,
      fencingEpoch,
      hlcPacked: meta.hlcPacked,
      flags: meta.flags,
      sampleCount: meta.sampleCount,
      radiusPx: style.radiusPx,
      pigmentLinearRgb01: style.pigmentLin,
      opacity01: style.opacity01,
      filmThickness: style.filmThickness,
      points: Object.freeze(points),
      pressures: Object.freeze(pressures),
      touchedTileKeys,
      gpuStroke,
      drawElement,
    };
  }

  /**
   * 수신된 `TSCR` 바이너리 프레임(`ArrayBuffer` 또는 `Uint8Array`)을 검증·디코딩하여
   * 로컬 `64KB` CoW 타일 아레나에 증분 반영하고 WebGPU·편집기 합류 패치를 반환한다.
   */
  ingestTscrBinaryFrame(
    rawSource: ArrayBuffer | Uint8Array,
    gpuTimestampP99Ms = 1.8,
  ): RemoteTscrTileMergePatch {
    const bytes = rawSource instanceof Uint8Array ? rawSource : new Uint8Array(rawSource);
    this.framesIngested += 1;
    const unpacked = unpackTscrStrokeFrame(bytes);

    if (unpacked.kind === "tsht") {
      const tomb = unpacked.tombstone;
      if (this.localActorId !== 0 && tomb.actorId === this.localActorId) {
        this.selfEchoesSkipped += 1;
        return this.buildNoopPatch(gpuTimestampP99Ms);
      }
      const prevTomb = this.tombstonedHlcByStroke.get(tomb.strokeId);
      if (prevTomb !== undefined && prevTomb >= tomb.hlcPacked) {
        this.duplicatesSkipped += 1;
        return this.buildNoopPatch(gpuTimestampP99Ms);
      }
      this.tombstonedHlcByStroke.set(tomb.strokeId, tomb.hlcPacked);
      const removed = this.activeStrokes.get(tomb.strokeId);
      if (!removed) {
        return this.buildNoopPatch(gpuTimestampP99Ms);
      }
      this.activeStrokes.delete(tomb.strokeId);
      this.tombstonesApplied += 1;
      const dirtySet = new Set<number>(removed.touchedTileKeys);
      this.replayIntersectingDirtyTiles(dirtySet);

      const dirtyTileKeys = [...dirtySet].sort((a, b) => a - b);
      return {
        replayMode: "scoped-tile-replay",
        dirtyTileKeys,
        addedDrawElements: [],
        removedStrokeIds: [tomb.strokeId],
        orderedGpuStrokes: this.orderedActiveGpuStrokesForPage(this.defaultPageId),
        tierDecision: resolveExtremeKmSpectralBandTier({
          dirtyTileCount: dirtyTileKeys.length,
          totalCanvasTiles: this.totalCanvasTiles,
          gpuTimestampP99Ms,
        }),
        canonicalTileDigestHex: this.tileArena
          .computeCanonicalDigestFnv1a64()
          .toString(16)
          .padStart(16, "0"),
      };
    }

    const items =
      unpacked.kind === "tshb"
        ? unpacked.items
        : [
            {
              materialDomainId: `${this.defaultPageId}:ink`,
              strokeId: `tsh1-remote-${String(this.framesIngested)}`,
              fencingEpoch: BigInt(0),
              tsh1Bytes: unpacked.tsh1Bytes,
            },
          ];

    const newlyAccepted: RetainedRemoteStrokeRecord[] = [];
    for (const item of items) {
      const epochBig =
        typeof item.fencingEpoch === "bigint"
          ? item.fencingEpoch
          : BigInt(Math.max(0, Math.trunc(item.fencingEpoch)));
      const decoded = this.decodeSingleTsh1Record(
        item.strokeId,
        item.materialDomainId,
        epochBig,
        item.tsh1Bytes,
      );
      if (decoded === "self-echo" || decoded === "duplicate") continue;
      newlyAccepted.push(decoded);
    }

    if (newlyAccepted.length === 0) {
      return this.buildNoopPatch(gpuTimestampP99Ms);
    }

    newlyAccepted.sort(compareStrokeCausalOrder);
    const incrementalDirty = new Set<number>();
    const outOfOrderDirty = new Set<number>();
    const addedDrawElements: DrawEl[] = [];

    for (const rec of newlyAccepted) {
      const priorVersion = this.activeStrokes.get(rec.strokeId);
      this.activeStrokes.set(rec.strokeId, rec);
      this.remoteStrokesMerged += 1;
      addedDrawElements.push(rec.drawElement);

      let requiresReplay = priorVersion !== undefined;
      if (!requiresReplay) {
        for (let i = 0; i < rec.touchedTileKeys.length; i += 1) {
          const top = this.tileTopStroke.get(rec.touchedTileKeys[i]!);
          if (top && compareStrokeCausalOrder(rec, top) < 0) {
            requiresReplay = true;
            break;
          }
        }
      }

      if (requiresReplay) {
        if (priorVersion) {
          for (const tk of priorVersion.touchedTileKeys) outOfOrderDirty.add(tk);
        }
        for (const tk of rec.touchedTileKeys) outOfOrderDirty.add(tk);
      } else {
        this.stampRecordOntoTiles(rec);
        for (const tk of rec.touchedTileKeys) {
          this.tileTopStroke.set(tk, rec);
          incrementalDirty.add(tk);
        }
        this.incrementalTileUpdates += rec.touchedTileKeys.length;
      }
    }

    let replayMode: RemoteTscrTileMergePatch["replayMode"] = "incremental-append";
    if (outOfOrderDirty.size > 0) {
      this.replayIntersectingDirtyTiles(outOfOrderDirty);
      for (const tk of outOfOrderDirty) incrementalDirty.add(tk);
      replayMode = "scoped-tile-replay";
    }

    const dirtyTileKeys = [...incrementalDirty].sort((a, b) => a - b);
    return {
      replayMode,
      dirtyTileKeys,
      addedDrawElements,
      removedStrokeIds: [],
      orderedGpuStrokes: this.orderedActiveGpuStrokesForPage(this.defaultPageId),
      tierDecision: resolveExtremeKmSpectralBandTier({
        dirtyTileCount: dirtyTileKeys.length,
        totalCanvasTiles: this.totalCanvasTiles,
        gpuTimestampP99Ms,
      }),
      canonicalTileDigestHex: this.tileArena
        .computeCanonicalDigestFnv1a64()
        .toString(16)
        .padStart(16, "0"),
    };
  }

  /**
   * 로컬 작가의 펜이 떠 있는 유휴 상태일 때 WebGPU 오버레이 표면에 원격 확정 획들을 증분 피딩한다.
   */
  syncToWebGpuCanvasIfIdle(
    handle: StudioWebGpuCanvasHandle | null,
    isLocalPenDown: boolean,
    patch: RemoteTscrTileMergePatch,
  ): boolean {
    if (!handle || isLocalPenDown || patch.replayMode === "noop") return false;
    if (!handle.isBackendAvailable()) return false;
    const outcome = handle.syncPinnedStrokes(patch.orderedGpuStrokes);
    return outcome.status === "accepted";
  }

  private buildNoopPatch(gpuTimestampP99Ms: number): RemoteTscrTileMergePatch {
    return {
      replayMode: "noop",
      dirtyTileKeys: [],
      addedDrawElements: [],
      removedStrokeIds: [],
      orderedGpuStrokes: this.orderedActiveGpuStrokesForPage(this.defaultPageId),
      tierDecision: resolveExtremeKmSpectralBandTier({
        dirtyTileCount: 0,
        totalCanvasTiles: this.totalCanvasTiles,
        gpuTimestampP99Ms,
      }),
      canonicalTileDigestHex: this.tileArena
        .computeCanonicalDigestFnv1a64()
        .toString(16)
        .padStart(16, "0"),
    };
  }
}
