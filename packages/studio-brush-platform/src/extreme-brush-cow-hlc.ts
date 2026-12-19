/**
 * `64KB` (`256x256`) Copy-on-Write 타일 스냅샷 + 스트로크-격리 워시 버퍼(`D05`) +
 * 일회용 예측 테일 스크래치(`D04`/`T14`) 및 64-bit HLC 2차 평면 `ZigZag-LEB128` 동기화 엔진.
 */
import {
  getStudioBrushWorkflowWasm64,
  type DecodedHlcStrokeChunkMeta,
} from "./extreme-brush-hotpath";
import {
  compositeFiniteLayerKm38OverSubstrate,
  type SpectralRgb01,
} from "./pigment/spectral-38band-km";

export const COW_TILE_DIM = 256 as const;
export const COW_TILE_PIXELS = 65_536 as const; // 256 * 256 = 64 KiB per R8/wash plane
export const HLC_STROKE_HEADER_BYTES = 24 as const;
export const HLC_STROKE_CRC_BYTES = 4 as const;

const BI0 = BigInt(0);
const BI1 = BigInt(1);
const BI7 = BigInt(7);
const BI16 = BigInt(16);
const BI64 = BigInt(64);
const BI_7F = BigInt(0x7f);
const FNV_OFFSET_64 = BigInt("0xcbf29ce484222325");
const FNV_PRIME_64 = BigInt("0x100000001b3");
const MASK_48 = BigInt("0xffffffffffff");
const MASK_64 = BigInt("0xffffffffffffffff");

export interface ImmutableCowTilePage {
  /** 선형 sRGB + 알파 (`RGBA8` 프리멀티플라이드 또는 직선 저장; `256 * 256 * 4 = 256 KiB`). */
  readonly rgba8: Uint8Array;
  /** `64KB` (`256x256`) 광학 도막 두께(`tau * 64`, `0..255`) 단일 바이트 평면 (`T19` 안전 픽업 게이트). */
  readonly opticalMass64K: Uint8Array;
}

export interface CowTileSnapshot {
  readonly snapshotId: number;
  readonly tiles: ReadonlyMap<number, ImmutableCowTilePage>;
}

function packTileKey(tx: number, ty: number): number {
  return ((ty & 0xffff) << 16) | (tx & 0xffff);
}

function cloneTilePage(page: ImmutableCowTilePage): ImmutableCowTilePage {
  return {
    rgba8: page.rgba8.slice(),
    opticalMass64K: page.opticalMass64K.slice(),
  };
}

function createBlankTilePage(paperSrgb8: readonly [number, number, number, number]): ImmutableCowTilePage {
  const rgba8 = new Uint8Array(COW_TILE_PIXELS * 4);
  const opticalMass64K = new Uint8Array(COW_TILE_PIXELS);
  if (paperSrgb8[3] > 0) {
    for (let i = 0; i < COW_TILE_PIXELS; i += 1) {
      const b = i * 4;
      rgba8[b] = paperSrgb8[0];
      rgba8[b + 1] = paperSrgb8[1];
      rgba8[b + 2] = paperSrgb8[2];
      rgba8[b + 3] = paperSrgb8[3];
      opticalMass64K[i] = 255;
    }
  }
  return { rgba8, opticalMass64K };
}

/**
 * `64KB` (`256x256`) Copy-on-Write 타일 아레나 + 스트로크-격리 워시 버퍼(`D05`) + 예측 스크래치(`T14`).
 * - `snapshot()` / `undo()` / `redo()`는 변경되지 않은 타일 포인터를 100% 구조적으로 공유(`O(1)`).
 * - 활성 스트로크 도중 자기 교차 구간은 `64KB` `strokeWash64K` 평면에서 `max(wash, dabCov)`로 격리되어
 *   수채화 워시·치즐 마카의 알파 이중 누적 아티팩트가 원천 제거된다.
 * - `stampPredictedScratchDab()`는 `predictedOverlay`에만 기록되며 `discardPredictedScratch()` 호출 시
 *   정본 타일 해시가 `100%` 무변조로 보존된다(`T14`).
 */
export class StudioStrokeWashCowTileArena {
  private readonly paperSrgb8: readonly [number, number, number, number];
  private canonicalTiles = new Map<number, ImmutableCowTilePage>();
  private preStrokeBaseTiles = new Map<number, ImmutableCowTilePage>();
  private strokeDirtyCopied = new Set<number>();
  private strokeWash64K = new Map<number, Uint8Array>();
  private predictedScratchTiles = new Map<number, ImmutableCowTilePage>();
  private undoStack: CowTileSnapshot[] = [];
  private redoStack: CowTileSnapshot[] = [];
  private nextSnapshotId = 1;
  private activeStroke = false;
  private strokePigmentLin: SpectralRgb01 = { r: 0.1, g: 0.2, b: 0.6 };
  private strokeOpacity01 = 1;
  private strokeFilmThickness = 1.2;
  private cowClonedTileCount = 0;

  constructor(paperSrgb8: readonly [number, number, number, number] = [255, 255, 255, 255]) {
    this.paperSrgb8 = paperSrgb8;
  }

  takeSnapshot(): CowTileSnapshot {
    const snap: CowTileSnapshot = {
      snapshotId: this.nextSnapshotId++,
      tiles: new Map(this.canonicalTiles),
    };
    this.undoStack.push(snap);
    this.redoStack.length = 0;
    return snap;
  }

  undo(): boolean {
    if (this.activeStroke || this.undoStack.length === 0) return false;
    this.redoStack.push({
      snapshotId: this.nextSnapshotId++,
      tiles: new Map(this.canonicalTiles),
    });
    const prev = this.undoStack.pop()!;
    this.canonicalTiles = new Map(prev.tiles);
    return true;
  }

  redo(): boolean {
    if (this.activeStroke || this.redoStack.length === 0) return false;
    this.undoStack.push({
      snapshotId: this.nextSnapshotId++,
      tiles: new Map(this.canonicalTiles),
    });
    const next = this.redoStack.pop()!;
    this.canonicalTiles = new Map(next.tiles);
    return true;
  }

  beginStroke(params: {
    readonly pigmentLinearRgb01: SpectralRgb01;
    readonly strokeOpacity01: number;
    readonly filmThickness: number;
  }): void {
    this.discardPredictedScratch();
    this.takeSnapshot();
    this.preStrokeBaseTiles = new Map(this.canonicalTiles);
    this.strokeDirtyCopied.clear();
    this.strokeWash64K.clear();
    this.strokePigmentLin = params.pigmentLinearRgb01;
    this.strokeOpacity01 = Math.min(1, Math.max(0, params.strokeOpacity01));
    this.strokeFilmThickness = Math.max(0.05, params.filmThickness);
    this.activeStroke = true;
  }

  private ensureMutableStrokeTile(key: number): ImmutableCowTilePage {
    let tile = this.canonicalTiles.get(key);
    if (!tile) {
      tile = createBlankTilePage(this.paperSrgb8);
      this.canonicalTiles.set(key, tile);
      this.strokeDirtyCopied.add(key);
      return tile;
    }
    if (!this.strokeDirtyCopied.has(key)) {
      tile = cloneTilePage(tile);
      this.canonicalTiles.set(key, tile);
      this.strokeDirtyCopied.add(key);
      this.cowClonedTileCount += 1;
    }
    return tile;
  }

  stampWashDab(
    cxPx: number,
    cyPx: number,
    radiusPx: number,
    flow01: number,
    allowedTileKeys?: ReadonlySet<number>,
  ): void {
    if (!this.activeStroke || radiusPx <= 0 || flow01 <= 0) return;
    const minX = Math.floor(cxPx - radiusPx);
    const maxX = Math.ceil(cxPx + radiusPx);
    const minY = Math.floor(cyPx - radiusPx);
    const maxY = Math.ceil(cyPx + radiusPx);
    const invR = 1 / Math.max(0.5, radiusPx);

    const minTx = Math.floor(minX / COW_TILE_DIM);
    const maxTx = Math.floor(maxX / COW_TILE_DIM);
    const minTy = Math.floor(minY / COW_TILE_DIM);
    const maxTy = Math.floor(maxY / COW_TILE_DIM);

    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        const key = packTileKey(tx, ty);
        if (allowedTileKeys && !allowedTileKeys.has(key)) continue;
        let wash = this.strokeWash64K.get(key);
        if (!wash) {
          wash = new Uint8Array(COW_TILE_PIXELS);
          this.strokeWash64K.set(key, wash);
        }
        const dstTile = this.ensureMutableStrokeTile(key);
        const baseTile = this.preStrokeBaseTiles.get(key) ?? createBlankTilePage(this.paperSrgb8);

        const x0 = Math.max(minX, tx * COW_TILE_DIM);
        const x1 = Math.min(maxX, (tx + 1) * COW_TILE_DIM - 1);
        const y0 = Math.max(minY, ty * COW_TILE_DIM);
        const y1 = Math.min(maxY, (ty + 1) * COW_TILE_DIM - 1);

        for (let py = y0; py <= y1; py += 1) {
          const dy = (py + 0.5 - cyPx) * invR;
          const ly = py - ty * COW_TILE_DIM;
          for (let px = x0; px <= x1; px += 1) {
            const dx = (px + 0.5 - cxPx) * invR;
            const d2 = dx * dx + dy * dy;
            if (d2 >= 1) continue;
            const falloff = 1 - d2;
            const dabCov8 = Math.min(255, Math.max(0, Math.round(flow01 * falloff * 255)));
            const idx = ly * COW_TILE_DIM + (px - tx * COW_TILE_DIM);
            if (dabCov8 <= wash[idx]!) continue;

            // D05: 동일 스트로크 내 자기 교차는 워시 상한(max)으로 클램핑해 알파 중복 누적 방지
            wash[idx] = dabCov8;
            const cov01 = dabCov8 / 255;
            const b4 = idx * 4;
            const subLin: SpectralRgb01 = {
              r: baseTile.rgba8[b4]! / 255,
              g: baseTile.rgba8[b4 + 1]! / 255,
              b: baseTile.rgba8[b4 + 2]! / 255,
            };
            const glazed = compositeFiniteLayerKm38OverSubstrate({
              pigmentLinearRgb01: this.strokePigmentLin,
              substrateLinearRgb01: subLin,
              washCoverage01: cov01,
              strokeOpacity01: this.strokeOpacity01,
              filmThickness: this.strokeFilmThickness,
            });
            dstTile.rgba8[b4] = Math.round(glazed.r * 255);
            dstTile.rgba8[b4 + 1] = Math.round(glazed.g * 255);
            dstTile.rgba8[b4 + 2] = Math.round(glazed.b * 255);
            dstTile.rgba8[b4 + 3] = Math.max(
              baseTile.rgba8[b4 + 3]!,
              Math.round(cov01 * this.strokeOpacity01 * 255),
            );
            dstTile.opticalMass64K[idx] = Math.min(
              255,
              baseTile.opticalMass64K[idx]! + Math.round(cov01 * this.strokeFilmThickness * 64),
            );
          }
        }
      }
    }
  }

  commitStroke(): void {
    this.discardPredictedScratch();
    this.activeStroke = false;
    this.preStrokeBaseTiles.clear();
    this.strokeDirtyCopied.clear();
    this.strokeWash64K.clear();
  }

  /** T14: 정본 타일을 전혀 변조하지 않고 일회용 예측 스크래치 레이어에만 예측 댑을 기록한다. */
  stampPredictedScratchDab(cxPx: number, cyPx: number, radiusPx: number, flow01: number): void {
    if (radiusPx <= 0 || flow01 <= 0) return;
    const tx = Math.floor(cxPx / COW_TILE_DIM);
    const ty = Math.floor(cyPx / COW_TILE_DIM);
    const key = packTileKey(tx, ty);
    let scratch = this.predictedScratchTiles.get(key);
    if (!scratch) {
      const base = this.canonicalTiles.get(key) ?? createBlankTilePage(this.paperSrgb8);
      scratch = cloneTilePage(base);
      this.predictedScratchTiles.set(key, scratch);
    }
    const lx = ((Math.floor(cxPx) % COW_TILE_DIM) + COW_TILE_DIM) % COW_TILE_DIM;
    const ly = ((Math.floor(cyPx) % COW_TILE_DIM) + COW_TILE_DIM) % COW_TILE_DIM;
    const idx = ly * COW_TILE_DIM + lx;
    const b4 = idx * 4;
    scratch.rgba8[b4] = Math.round(this.strokePigmentLin.r * 255);
    scratch.rgba8[b4 + 1] = Math.round(this.strokePigmentLin.g * 255);
    scratch.rgba8[b4 + 2] = Math.round(this.strokePigmentLin.b * 255);
    scratch.rgba8[b4 + 3] = Math.min(255, Math.round(flow01 * 255));
  }

  discardPredictedScratch(): void {
    this.predictedScratchTiles.clear();
  }

  hasPredictedScratch(): boolean {
    return this.predictedScratchTiles.size > 0;
  }

  /** 원격 Undo Tombstone 또는 역순 HLC 패킷 도착 시 교차하는 더티 타일만 선택적으로 초기화한다. */
  evictCanonicalTiles(tileKeys: Iterable<number>): number {
    let evicted = 0;
    for (const key of tileKeys) {
      if (this.canonicalTiles.delete(key)) {
        evicted += 1;
      }
    }
    return evicted;
  }

  getCanonicalTilePage(tileKey: number): ImmutableCowTilePage | undefined {
    return this.canonicalTiles.get(tileKey);
  }

  readCanonicalPixelRgba8(px: number, py: number): readonly [number, number, number, number] {
    const tx = Math.floor(px / COW_TILE_DIM);
    const ty = Math.floor(py / COW_TILE_DIM);
    const tile = this.canonicalTiles.get(packTileKey(tx, ty));
    if (!tile) return this.paperSrgb8;
    const lx = ((Math.floor(px) % COW_TILE_DIM) + COW_TILE_DIM) % COW_TILE_DIM;
    const ly = ((Math.floor(py) % COW_TILE_DIM) + COW_TILE_DIM) % COW_TILE_DIM;
    const b = (ly * COW_TILE_DIM + lx) * 4;
    return [tile.rgba8[b]!, tile.rgba8[b + 1]!, tile.rgba8[b + 2]!, tile.rgba8[b + 3]!];
  }

  computeCanonicalDigestFnv1a64(): bigint {
    const keys = [...this.canonicalTiles.keys()].sort((a, b) => a - b);
    let hash = FNV_OFFSET_64;
    for (const key of keys) {
      hash = ((hash ^ BigInt(key >>> 0)) * FNV_PRIME_64) & MASK_64;
      const tile = this.canonicalTiles.get(key)!;
      for (let i = 0; i < tile.rgba8.length; i += 16) {
        hash = ((hash ^ BigInt(tile.rgba8[i]!)) * FNV_PRIME_64) & MASK_64;
      }
      for (let i = 0; i < tile.opticalMass64K.length; i += 16) {
        hash = ((hash ^ BigInt(tile.opticalMass64K[i]!)) * FNV_PRIME_64) & MASK_64;
      }
    }
    return hash;
  }

  stats(): {
    readonly allocatedCanonicalTiles: number;
    readonly cowClonedTileCount: number;
    readonly undoDepth: number;
    readonly redoDepth: number;
    readonly predictedScratchTiles: number;
  } {
    return {
      allocatedCanonicalTiles: this.canonicalTiles.size,
      cowClonedTileCount: this.cowClonedTileCount,
      undoDepth: this.undoStack.length,
      redoDepth: this.redoStack.length,
      predictedScratchTiles: this.predictedScratchTiles.size,
    };
  }
}

// IEEE 802.3 CRC-32 LUT (TS 폴백용)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Ieee(bytes: Uint8Array, len: number): number {
  let crc = 0xffffffff;
  for (let i = 0; i < len; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zigzagEncode(v: bigint): bigint {
  return v >= BI0 ? v << BI1 : ((-v) << BI1) - BI1;
}

function zigzagDecode(u: bigint): bigint {
  return (u & BI1) === BI0 ? u >> BI1 : -((u >> BI1) + BI1);
}

function writeUleb128(valIn: bigint, out: Uint8Array, cursor: number, limit: number): number {
  let val = valIn;
  let pos = cursor;
  do {
    if (pos >= limit) throw new RangeError("LEB128 출력 버퍼가 부족해요");
    let byte = Number(val & BI_7F);
    val >>= BI7;
    if (val !== BI0) byte |= 0x80;
    out[pos++] = byte;
  } while (val !== BI0);
  return pos;
}

function readUleb128(bytes: Uint8Array, cursor: number, limit: number): [bigint, number] {
  let result = BI0;
  let shift = BI0;
  let pos = cursor;
  while (true) {
    if (pos >= limit || shift >= BI64) throw new Error("손상된 LEB128 스트림이에요");
    const byte = bytes[pos++]!;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [result, pos];
    shift += BI7;
  }
}

export function packHlc64(wallTimeMs: number, logicalCounter: number): bigint {
  const wall = BigInt(Math.max(0, Math.trunc(wallTimeMs))) & MASK_48;
  const logical = BigInt(logicalCounter & 0xffff);
  return (wall << BI16) | logical;
}

/**
 * 64-bit HLC 2차 평면 `ZigZag-LEB128` 인코더 (`WASM64` 우선 실행 + 바이트 호환 TS 폴백).
 */
export function encodeHlcStrokeLeb128SoA(
  hlcPacked: bigint,
  actorId: number,
  flags: number,
  inXytp: Float64Array,
  sampleCount: number,
  outBytes: Uint8Array,
): number {
  const wasm = getStudioBrushWorkflowWasm64();
  if (wasm) {
    return wasm.encodeHlcStrokeLeb128(hlcPacked, actorId, flags, inXytp, sampleCount, outBytes);
  }
  const n = sampleCount >>> 0;
  if (outBytes.byteLength < HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES) {
    throw new RangeError("출력 버퍼가 28바이트보다 작아요");
  }
  const dv = new DataView(outBytes.buffer, outBytes.byteOffset, outBytes.byteLength);
  outBytes[0] = 0x54; // 'T'
  outBytes[1] = 0x53; // 'S'
  outBytes[2] = 0x48; // 'H'
  outBytes[3] = 0x31; // '1'
  dv.setUint16(4, 1, true);
  dv.setUint16(6, flags & 0xffff, true);
  dv.setBigUint64(8, BigInt.asUintN(64, hlcPacked), true);
  dv.setUint32(16, actorId >>> 0, true);
  dv.setUint32(20, n, true);

  const limit = outBytes.byteLength - HLC_STROKE_CRC_BYTES;
  let cursor: number = HLC_STROKE_HEADER_BYTES;

  const roundHalfAway = (v: number): bigint =>
    BigInt(v >= 0 ? Math.trunc(v + 0.5) : -Math.trunc(-v + 0.5));

  for (let axis = 0; axis < 2; axis += 1) {
    let prev0 = BI0;
    let prevD = BI0;
    for (let i = 0; i < n; i += 1) {
      const q = roundHalfAway(inXytp[i * 4 + axis]! * 16);
      let sym: bigint;
      if (i === 0) {
        prev0 = q;
        sym = q;
      } else if (i === 1) {
        prevD = q - prev0;
        prev0 = q;
        sym = prevD;
      } else {
        const d = q - prev0;
        sym = d - prevD;
        prevD = d;
        prev0 = q;
      }
      cursor = writeUleb128(zigzagEncode(sym), outBytes, cursor, limit);
    }
  }

  let prevQt = BI0;
  for (let i = 0; i < n; i += 1) {
    const qt = roundHalfAway(Math.max(0, inXytp[i * 4 + 2]!) * 16);
    const dt = i === 0 ? qt : qt - prevQt;
    prevQt = qt;
    cursor = writeUleb128(zigzagEncode(dt), outBytes, cursor, limit);
  }

  let prevQp = BI0;
  for (let i = 0; i < n; i += 1) {
    const p = Math.min(1, Math.max(0, inXytp[i * 4 + 3]!));
    const qp = roundHalfAway(p * 4095);
    const dp = i === 0 ? qp : qp - prevQp;
    prevQp = qp;
    cursor = writeUleb128(zigzagEncode(dp), outBytes, cursor, limit);
  }

  const crc = crc32Ieee(outBytes, cursor);
  dv.setUint32(cursor, crc, true);
  return cursor + HLC_STROKE_CRC_BYTES;
}

export function decodeHlcStrokeLeb128SoA(
  encoded: Uint8Array,
  outXytp: Float64Array,
): DecodedHlcStrokeChunkMeta {
  const wasm = getStudioBrushWorkflowWasm64();
  if (wasm) {
    return wasm.decodeHlcStrokeLeb128(encoded, outXytp);
  }
  if (
    encoded.byteLength < HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES ||
    encoded[0] !== 0x54 ||
    encoded[1] !== 0x53 ||
    encoded[2] !== 0x48 ||
    encoded[3] !== 0x31
  ) {
    throw new Error("유효하지 않은 TSH1 HLC 스트로크 헤더예요");
  }
  const dv = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  if (dv.getUint16(4, true) !== 1) throw new Error("지원하지 않는 TSH1 버전이에요");
  const flags = dv.getUint16(6, true);
  const hlcPacked = dv.getBigUint64(8, true);
  const actorId = dv.getUint32(16, true);
  const n = dv.getUint32(20, true);
  if (outXytp.length < n * 4) throw new RangeError("outXytp 디코딩 버퍼가 부족해요");

  const payloadEnd = encoded.byteLength - HLC_STROKE_CRC_BYTES;
  const expectedCrc = dv.getUint32(payloadEnd, true);
  if (crc32Ieee(encoded, payloadEnd) !== expectedCrc) {
    throw new Error("TSH1 스트로크 청크 CRC-32 무결성 검증에 실패했어요");
  }

  let cursor: number = HLC_STROKE_HEADER_BYTES;
  for (let axis = 0; axis < 2; axis += 1) {
    let pos = BI0;
    let delta = BI0;
    for (let i = 0; i < n; i += 1) {
      const [u, next] = readUleb128(encoded, cursor, payloadEnd);
      cursor = next;
      const sym = zigzagDecode(u);
      if (i === 0) pos = sym;
      else if (i === 1) {
        delta = sym;
        pos += delta;
      } else {
        delta += sym;
        pos += delta;
      }
      outXytp[i * 4 + axis] = Number(pos) / 16;
    }
  }

  let qt = BI0;
  for (let i = 0; i < n; i += 1) {
    const [u, next] = readUleb128(encoded, cursor, payloadEnd);
    cursor = next;
    const dt = zigzagDecode(u);
    qt = i === 0 ? dt : qt + dt;
    outXytp[i * 4 + 2] = Math.max(0, Number(qt)) / 16;
  }

  let qp = BI0;
  for (let i = 0; i < n; i += 1) {
    const [u, next] = readUleb128(encoded, cursor, payloadEnd);
    cursor = next;
    const dp = zigzagDecode(u);
    qp = i === 0 ? dp : qp + dp;
    outXytp[i * 4 + 3] = Math.min(4095, Math.max(0, Number(qp))) / 4095;
  }

  if (cursor !== payloadEnd) throw new Error("TSH1 스트림 길이가 일치하지 않아요");
  return { hlcPacked, actorId, flags, sampleCount: n };
}

export interface MaterialDomainStrokeOp {
  readonly strokeId: bigint;
  readonly actorId: number;
  readonly materialDomainId: number;
  readonly fencingEpoch: bigint;
  readonly creationHlc: bigint;
  readonly tombstoneHlc: bigint | null;
  readonly payloadDigest64: bigint;
}

/**
 * D07 / T26: 비가환 젖은 물감 도메인(`MaterialDomain`)의 `(fencingEpoch, creationHlc, strokeId)` 전순서 직렬화 및
 * 멀티 피어 무순서·중복 패킷 `100%` 상태 해시 수렴 동기화 아레나.
 */
export class StudioHlcStrokeSyncArena {
  private readonly strokes = new Map<bigint, MaterialDomainStrokeOp>();
  private clockHlc: bigint;

  constructor(initialWallMs = 1_700_000_000_000) {
    this.clockHlc = packHlc64(initialWallMs, 0);
  }

  advanceClock(remoteHlc?: bigint): bigint {
    const base = remoteHlc !== undefined && remoteHlc > this.clockHlc ? remoteHlc : this.clockHlc;
    this.clockHlc = base + BI1;
    return this.clockHlc;
  }

  applyStrokeOp(op: MaterialDomainStrokeOp): void {
    this.advanceClock(
      op.tombstoneHlc !== null && op.tombstoneHlc > op.creationHlc ? op.tombstoneHlc : op.creationHlc,
    );
    const existing = this.strokes.get(op.strokeId);
    if (!existing) {
      this.strokes.set(op.strokeId, op);
      return;
    }
    const mergedCreation = existing.creationHlc <= op.creationHlc ? existing.creationHlc : op.creationHlc;
    const mergedEpoch = existing.fencingEpoch >= op.fencingEpoch ? existing.fencingEpoch : op.fencingEpoch;
    let mergedTombstone = existing.tombstoneHlc;
    if (op.tombstoneHlc !== null) {
      mergedTombstone =
        mergedTombstone === null || op.tombstoneHlc > mergedTombstone ? op.tombstoneHlc : mergedTombstone;
    }
    this.strokes.set(op.strokeId, {
      ...existing,
      fencingEpoch: mergedEpoch,
      creationHlc: mergedCreation,
      tombstoneHlc: mergedTombstone,
    });
  }

  orderedActiveStrokes(materialDomainId?: number): MaterialDomainStrokeOp[] {
    const out: MaterialDomainStrokeOp[] = [];
    for (const op of this.strokes.values()) {
      if (op.tombstoneHlc !== null) continue;
      if (materialDomainId !== undefined && op.materialDomainId !== materialDomainId) continue;
      out.push(op);
    }
    out.sort((a, b) => {
      if (a.fencingEpoch !== b.fencingEpoch) return a.fencingEpoch < b.fencingEpoch ? -1 : 1;
      if (a.creationHlc !== b.creationHlc) return a.creationHlc < b.creationHlc ? -1 : 1;
      if (a.strokeId !== b.strokeId) return a.strokeId < b.strokeId ? -1 : 1;
      return 0;
    });
    return out;
  }

  canonicalDigestFnv1a64(): bigint {
    const ordered = [...this.strokes.values()].sort((a, b) =>
      a.strokeId < b.strokeId ? -1 : a.strokeId > b.strokeId ? 1 : 0,
    );
    let h = FNV_OFFSET_64;
    for (const op of ordered) {
      h = ((h ^ op.strokeId) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ BigInt(op.actorId >>> 0)) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ BigInt(op.materialDomainId >>> 0)) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ op.fencingEpoch) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ op.creationHlc) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ (op.tombstoneHlc ?? MASK_64)) * FNV_PRIME_64) & MASK_64;
      h = ((h ^ op.payloadDigest64) * FNV_PRIME_64) & MASK_64;
    }
    return h;
  }
}
