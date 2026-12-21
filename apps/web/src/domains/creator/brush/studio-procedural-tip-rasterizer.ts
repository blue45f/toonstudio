/**
 * Area-sampled, bounded procedural tip compiler.
 *
 * Work belongs at brush selection time, never in the pointer/dab loop. The result is the same
 * document-safe R8 alpha payload consumed by Canvas, SVG, WebGPU and collaboration replay.
 * No DOM, image downloads, clock, global random stream or native dependency is involved.
 */
export type StudioTipCoverageField = (x: number, y: number) => number;

export const STUDIO_PROCEDURAL_TIP_MAX_SIZE = 64;
export const STUDIO_PROCEDURAL_TIP_CACHE_BYTES = 1024 * 1024;
export const STUDIO_PROCEDURAL_TIP_RASTER_VERSION = "area-r8-v1";

type SampleGrid = 1 | 2 | 4;

const COORDS_64_X2 = (() => {
  const arr = new Float64Array(128);
  const scale = 2 / 64;
  for (let p = 0; p < 64; p += 1) {
    arr[p * 2] = (p + 0.25) * scale - 1;
    arr[p * 2 + 1] = (p + 0.75) * scale - 1;
  }
  return arr;
})();

function validateSize(size: number, samples: number): void {
  if (!Number.isInteger(size) || size < 1 || size > STUDIO_PROCEDURAL_TIP_MAX_SIZE) {
    throw new RangeError("Procedural tip size must be an integer in [1, 64].");
  }
  if (samples !== 1 && samples !== 2 && samples !== 4) {
    throw new RangeError("Procedural tip sample grid must be 1, 2 or 4.");
  }
}

function clampSample(alpha: number): number {
  return alpha > 0 ? (alpha < 1 ? alpha : alpha === Number.POSITIVE_INFINITY ? 0 : 1) : 0;
}

/** Integrate coverage over each texel instead of point-sampling thin fibres and cut edges. */
export function rasterizeStudioProceduralTip(
  size: number,
  field: StudioTipCoverageField,
  samples: SampleGrid = 2,
): Uint8Array {
  validateSize(size, samples);
  const bytes = new Uint8Array(size * size);
  const weight = 255 / (samples * samples);
  let coords: Float64Array;
  if (size === 64 && samples === 2) {
    coords = COORDS_64_X2;
  } else {
    const scale = 2 / size;
    coords = new Float64Array(size * samples);
    for (let p = 0; p < size; p++) {
      for (let s = 0; s < samples; s++) {
        coords[p * samples + s] = (p + (s + 0.5) / samples) * scale - 1;
      }
    }
  }
  if (samples === 2) {
    for (let py = 0; py < size; py++) {
      const y0 = coords[py * 2]!, y1 = coords[py * 2 + 1]!;
      const row = py * size;
      for (let px = 0; px < size; px++) {
        const x0 = coords[px * 2]!, x1 = coords[px * 2 + 1]!;
        const a00 = field(x0, y0);
        const c00 = a00 > 0 ? (a00 < 1 ? a00 : a00 === Number.POSITIVE_INFINITY ? 0 : 1) : 0;
        const a10 = field(x1, y0);
        const c10 = a10 > 0 ? (a10 < 1 ? a10 : a10 === Number.POSITIVE_INFINITY ? 0 : 1) : 0;
        const a01 = field(x0, y1);
        const c01 = a01 > 0 ? (a01 < 1 ? a01 : a01 === Number.POSITIVE_INFINITY ? 0 : 1) : 0;
        const a11 = field(x1, y1);
        const c11 = a11 > 0 ? (a11 < 1 ? a11 : a11 === Number.POSITIVE_INFINITY ? 0 : 1) : 0;
        bytes[row + px] = Math.round((c00 + c10 + c01 + c11) * weight);
      }
    }
    return bytes;
  }
  for (let py = 0; py < size; py++) {
    const row = py * size;
    for (let px = 0; px < size; px++) {
      let coverage = 0;
      for (let sy = 0; sy < samples; sy++) {
        const y = coords[py * samples + sy]!;
        for (let sx = 0; sx < samples; sx++) {
          coverage += clampSample(field(coords[px * samples + sx]!, y));
        }
      }
      bytes[row + px] = Math.round(coverage * weight);
    }
  }
  return bytes;
}

export interface StudioProceduralTipCacheStats {
  readonly entries: number;
  readonly bytes: number;
  readonly hits: number;
  readonly misses: number;
}

/** Byte-budgeted LRU; external `get()` callers receive detached bytes while internal codecs can read directly. */
export class StudioProceduralTipCache {
  private readonly entries = new Map<string, Uint8Array>();
  private retainedBytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(private readonly byteBudget = STUDIO_PROCEDURAL_TIP_CACHE_BYTES) {
    if (!Number.isSafeInteger(byteBudget) || byteBudget < 0 || byteBudget > 16 * 1024 * 1024) {
      throw new RangeError("Procedural tip cache budget must be between zero and 16 MiB.");
    }
  }

  getReadonly(
    identity: string,
    size: number,
    field: StudioTipCoverageField,
    samples: SampleGrid = 2,
  ): Uint8Array {
    validateSize(size, samples);
    if (!identity || identity.length > 256) {
      throw new RangeError("Procedural tip identity must contain 1 to 256 characters.");
    }
    const key = `${STUDIO_PROCEDURAL_TIP_RASTER_VERSION}:${samples}:${size}:${identity}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.hits++;
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }
    this.misses++;
    const bytes = rasterizeStudioProceduralTip(size, field, samples);
    if (bytes.byteLength <= this.byteBudget) {
      while (this.retainedBytes + bytes.byteLength > this.byteBudget) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        this.retainedBytes -= this.entries.get(oldest)!.byteLength;
        this.entries.delete(oldest);
      }
      this.entries.set(key, bytes);
      this.retainedBytes += bytes.byteLength;
    }
    return bytes;
  }

  get(
    identity: string,
    size: number,
    field: StudioTipCoverageField,
    samples: SampleGrid = 2,
  ): Uint8Array {
    return this.getReadonly(identity, size, field, samples).slice();
  }

  stats(): StudioProceduralTipCacheStats {
    return {
      entries: this.entries.size,
      bytes: this.retainedBytes,
      hits: this.hits,
      misses: this.misses,
    };
  }

  clear(): void {
    this.entries.clear();
    this.retainedBytes = 0;
    this.hits = 0;
    this.misses = 0;
  }
}

export const studioProceduralTipCache = new StudioProceduralTipCache();

/** Stable identity seed. Reordering/adding catalogue rows cannot alter an existing material. */
export function studioMaterialIdentitySeed(identity: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < identity.length; i++) {
    hash = Math.imul(hash ^ identity.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}
