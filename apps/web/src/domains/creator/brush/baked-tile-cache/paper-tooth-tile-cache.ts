/**
 * Generation-tagged 64×64 sparse block-aligned paper-tooth cache and memoized opacity alpha tables
 * for real-media live/baked stamping.
 *
 * Subdividing world space into 64×64 blocks (4,096 pixels = 32 KiB Float64 + 8 KiB Uint16 = 40 KiB
 * per block, up to 768 blocks <= 30 MiB) eliminates cyclic LRU thrashing on multi-hundred-tile
 * canvases (e.g., 5120×4096) while preserving 0-ULP IEEE-754 Float64 `(1 - tooth)` identity and
 * O(1) zero-fill generation recycling.
 */

const INV_2_POW_32 = 1 / 4294967296;
const CANONICAL_TILE_HEIGHT = 256;
export const PAPER_TOOTH_BLOCK_SHIFT = 6 as const;
export const PAPER_TOOTH_BLOCK_SIZE = 64 as const;
export const PAPER_TOOTH_BLOCK_MASK = 63 as const;
export const PAPER_TOOTH_BLOCK_PIXELS = 4096 as const;
const MAX_BLOCK_SLOTS = 768;

export const IS_LITTLE_ENDIAN_U32 =
  new Uint8Array(new Uint32Array([0x1122_3344]).buffer)[0] === 0x44;

export interface ScaledSaTables {
  readonly saUnit: Float64Array;
  readonly saByte: Uint8Array;
  readonly saAlphaWord: Uint32Array;
}

const cachedSaUnit = new Float64Array(256);
const cachedSaByte = new Uint8Array(256);
const cachedSaAlphaWord = new Uint32Array(256);
const cachedSaTables: ScaledSaTables = {
  saUnit: cachedSaUnit,
  saByte: cachedSaByte,
  saAlphaWord: cachedSaAlphaWord,
};
let cachedSaOpacity = -1;

function clampByteLocal(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

export function resolveScaledSaTables(opacity: number): ScaledSaTables {
  if (opacity === cachedSaOpacity) return cachedSaTables;
  cachedSaOpacity = opacity;
  for (let b = 0; b < 256; b += 1) {
    const sa = (b * opacity) / 255;
    const ab = clampByteLocal(sa * 255);
    cachedSaUnit[b] = sa;
    cachedSaByte[b] = ab;
    cachedSaAlphaWord[b] = (ab << 24) >>> 0;
  }
  return cachedSaTables;
}

export interface PaperToothTileSlot {
  key: number;
  bx: number;
  by: number;
  grainSeed: number;
  seedTerm: number;
  fineSeedTerm: number;
  gen: number;
  lastTouch: number;
  readonly genStamp: Uint16Array;
  readonly oneMinusTooth: Float64Array;
}

export function paperCoarseHashWithSeedTerm(ix: number, iy: number, seedTerm: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + seedTerm) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * INV_2_POW_32;
}

export function paperFineHashWithRowTerm(wxInt: number, fineRowTerm: number): number {
  let h = (Math.imul(wxInt, 374761393) + fineRowTerm) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * INV_2_POW_32;
}

function packBlockSlotKey(bx: number, by: number): number {
  return ((bx & 0xffff) << 16) | (by & 0xffff);
}

export class PaperToothTileCache {
  private readonly slots: PaperToothTileSlot[] = [];
  private readonly slotByKey = new Map<number, PaperToothTileSlot>();
  private readonly cellIx = new Int32Array(64);
  private readonly cellIy = new Int32Array(64);
  private readonly cellCoeff = new Float64Array(256);
  private cellSeedTerm = 0;
  private cellReady = false;
  private lastIx = 0x7fffffff;
  private lastIy = 0x7fffffff;
  private lastCA = 0;
  private lastCBA = 0;
  private lastCC = 0;
  private lastCDC = 0;
  private clock = 0;
  private evictCursor = 0;
  private mruSlot: PaperToothTileSlot | null = null;

  private bumpGeneration(slot: PaperToothTileSlot): void {
    if (slot.gen >= 0xfffe) {
      slot.genStamp.fill(0);
      slot.gen = 1;
    } else {
      slot.gen += 1;
    }
  }

  acquireSlot(
    bx: number,
    by: number,
    grainSeed: number,
    seedTerm: number,
    fineSeedTerm: number,
  ): PaperToothTileSlot {
    const mru = this.mruSlot;
    if (mru !== null && mru.bx === bx && mru.by === by && mru.grainSeed === grainSeed) {
      return mru;
    }
    if (!this.cellReady || this.cellSeedTerm !== seedTerm) {
      this.cellReady = true;
      this.cellSeedTerm = seedTerm;
      this.cellIx.fill(0x7fffffff);
      this.lastIx = 0x7fffffff;
      this.lastIy = 0x7fffffff;
    }
    const key = packBlockSlotKey(bx, by);
    const existing = this.slotByKey.get(key);
    if (existing !== undefined) {
      existing.lastTouch = ++this.clock;
      if (existing.bx !== bx || existing.by !== by || existing.grainSeed !== grainSeed) {
        existing.bx = bx;
        existing.by = by;
        existing.grainSeed = grainSeed;
        existing.seedTerm = seedTerm;
        existing.fineSeedTerm = fineSeedTerm;
        this.bumpGeneration(existing);
      }
      this.mruSlot = existing;
      return existing;
    }
    const slots = this.slots;
    if (slots.length < MAX_BLOCK_SLOTS) {
      const created: PaperToothTileSlot = {
        key,
        bx,
        by,
        grainSeed,
        seedTerm,
        fineSeedTerm,
        gen: 1,
        lastTouch: ++this.clock,
        genStamp: new Uint16Array(PAPER_TOOTH_BLOCK_PIXELS),
        oneMinusTooth: new Float64Array(PAPER_TOOTH_BLOCK_PIXELS),
      };
      slots.push(created);
      this.slotByKey.set(key, created);
      this.mruSlot = created;
      return created;
    }
    // 8-way Tournament LRU sample avoids O(768) full scan while preserving recency eviction.
    let victim = slots[this.evictCursor]!;
    for (let k = 1; k < 8; k += 1) {
      const idx = (this.evictCursor + k * 97) % MAX_BLOCK_SLOTS;
      const cand = slots[idx]!;
      if (cand.lastTouch < victim.lastTouch) victim = cand;
    }
    this.evictCursor = (this.evictCursor + 1) % MAX_BLOCK_SLOTS;
    this.slotByKey.delete(victim.key);
    victim.key = key;
    victim.bx = bx;
    victim.by = by;
    victim.grainSeed = grainSeed;
    victim.seedTerm = seedTerm;
    victim.fineSeedTerm = fineSeedTerm;
    victim.lastTouch = ++this.clock;
    this.bumpGeneration(victim);
    this.slotByKey.set(key, victim);
    this.mruSlot = victim;
    return victim;
  }

  sampleOneMinusTooth(
    slot: PaperToothTileSlot,
    blockPixelIdx: number,
    px: number,
    py011: number,
    py024: number,
    fineRowTerm: number,
  ): number {
    const gen = slot.gen;
    if (slot.genStamp[blockPixelIdx] === gen) {
      return slot.oneMinusTooth[blockPixelIdx]!;
    }
    const rx = px * 0.24 + py011;
    const ry = -px * 0.11 + py024;
    const gIx = Math.floor(rx);
    const gIy = Math.floor(ry);
    let cA: number;
    let cBA: number;
    let cC: number;
    let cDC: number;
    if (gIx === this.lastIx && gIy === this.lastIy) {
      cA = this.lastCA;
      cBA = this.lastCBA;
      cC = this.lastCC;
      cDC = this.lastCDC;
    } else {
      const gIxI = gIx | 0;
      const gIyI = gIy | 0;
      const cSlot = ((gIxI & 7) << 3) | (gIyI & 7);
      const base = cSlot << 2;
      const pIx = this.cellIx;
      const pIy = this.cellIy;
      const pCoeff = this.cellCoeff;
      if (pIx[cSlot] === gIxI && pIy[cSlot] === gIyI) {
        cA = pCoeff[base]!;
        cBA = pCoeff[base + 1]!;
        cC = pCoeff[base + 2]!;
        cDC = pCoeff[base + 3]!;
      } else {
        const seedTerm = slot.seedTerm;
        cA = paperCoarseHashWithSeedTerm(gIx, gIy, seedTerm);
        cBA = paperCoarseHashWithSeedTerm(gIx + 1, gIy, seedTerm) - cA;
        cC = paperCoarseHashWithSeedTerm(gIx, gIy + 1, seedTerm);
        cDC = paperCoarseHashWithSeedTerm(gIx + 1, gIy + 1, seedTerm) - cC;
        pIx[cSlot] = gIxI;
        pIy[cSlot] = gIyI;
        pCoeff[base] = cA;
        pCoeff[base + 1] = cBA;
        pCoeff[base + 2] = cC;
        pCoeff[base + 3] = cDC;
      }
      this.lastIx = gIx;
      this.lastIy = gIy;
      this.lastCA = cA;
      this.lastCBA = cBA;
      this.lastCC = cC;
      this.lastCDC = cDC;
    }
    const gfx = rx - gIx;
    const gfy = ry - gIy;
    const ux = gfx * gfx * (3 - 2 * gfx);
    const uy = gfy * gfy * (3 - 2 * gfy);
    const tooth =
      ((cA + cBA * ux) * (1 - uy) + (cC + cDC * ux) * uy) * 0.68 +
      paperFineHashWithRowTerm(px | 0, fineRowTerm) * 0.32;
    const omt = 1 - tooth;
    slot.genStamp[blockPixelIdx] = gen;
    slot.oneMinusTooth[blockPixelIdx] = omt;
    return omt;
  }

  clear(): void {
    this.slots.length = 0;
    this.slotByKey.clear();
    this.mruSlot = null;
    this.cellReady = false;
    this.evictCursor = 0;
    this.lastIx = 0x7fffffff;
    this.lastIy = 0x7fffffff;
  }

  get tileHeight(): number {
    return CANONICAL_TILE_HEIGHT;
  }
}

interface ColdRleReadSlot {
  encoded: Uint32Array | null;
  readonly data: Uint8ClampedArray;
}

const COLD_RLE_RING_CAPACITY = 8;
const COLD_RLE_TILE_BYTES = 256 * 256 * 4;

/**
 * Zero-allocation 8-slot ring cache for read-only cold RLE tile inspection (`readRegion` /
 * `readPixel` / `composePreviewRegion`). Keying by immutable `encoded: Uint32Array` identity
 * prevents stale reads on tile invalidation or rebake while eliminating 256 KiB per-frame heap
 * churn and redundant RLE decompression during long multi-hour sessions.
 */
export class ColdRleReadRing {
  private readonly slots: ColdRleReadSlot[] = [];
  private cursor = 0;
  private mru: ColdRleReadSlot | null = null;

  read(
    encoded: Uint32Array,
    decompress: (src: Uint32Array, dst: Uint8ClampedArray) => void,
  ): Uint8ClampedArray {
    const mru = this.mru;
    if (mru !== null && mru.encoded === encoded) return mru.data;
    const slots = this.slots;
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i]!;
      if (slot.encoded === encoded) {
        this.mru = slot;
        return slot.data;
      }
    }
    let target: ColdRleReadSlot;
    if (slots.length < COLD_RLE_RING_CAPACITY) {
      target = { encoded, data: new Uint8ClampedArray(COLD_RLE_TILE_BYTES) };
      slots.push(target);
    } else {
      target = slots[this.cursor]!;
      this.cursor = (this.cursor + 1) % COLD_RLE_RING_CAPACITY;
      target.encoded = encoded;
    }
    decompress(encoded, target.data);
    this.mru = target;
    return target.data;
  }

  clear(): void {
    this.slots.length = 0;
    this.cursor = 0;
    this.mru = null;
  }
}
