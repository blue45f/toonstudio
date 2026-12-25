/**
 * Atlas slot layout, descriptor normalization, clear shader, and cleanup helpers for
 * `studio-engine-webgpu-tile-provider-atlas.ts`.
 */

import {
  DEFAULT_STUDIO_ENGINE_WEBGPU_TILE_PROVIDER_LIMITS,
  STUDIO_ENGINE_WEBGPU_TILE_SIZE,
  type StudioEngineWebGpuTileProviderLimits,
} from "./studio-engine-webgpu-tile-provider";

export const GPU_TEXTURE_COPY_SRC = 0x01;
export const GPU_TEXTURE_COPY_DST = 0x02;
export const GPU_TEXTURE_RENDER_ATTACHMENT = 0x10;
export const RGBA16FLOAT_BYTES_PER_PIXEL = 8;
export const DEFAULT_MAX_TEXTURE_DIMENSION = 8_192;

export const CLEAR_SHADER = /* wgsl */ `
@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f( 3.0, -1.0),
    vec2f(-1.0,  3.0),
  );
  return vec4f(positions[vertex_index], 0.0, 1.0);
}

@fragment
fn fs_main() -> @location(0) vec4f {
  return vec4f(0.0);
}
`;

export interface AtlasLayout {
  readonly columns: number;
  readonly rows: number;
  readonly capacity: number;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
}

export interface AtlasSlot {
  readonly index: number;
  readonly column: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
}

export interface AtlasTextureRecord {
  readonly slot: AtlasSlot;
  readonly texture: GPUTexture;
  released: boolean;
}

export interface AtlasViewRecord {
  readonly texture: AtlasTextureRecord;
}

export interface AtlasBoundaryStats {
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  readonly atlasCapacity: number;
  readonly atlasBytes: number;
  readonly logicalTextureAllocations: number;
  readonly logicalTextureReleases: number;
  readonly activeSlots: number;
  readonly peakActiveSlots: number;
}

export function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function normalizedLimits(
  input: Partial<StudioEngineWebGpuTileProviderLimits> | undefined,
): Readonly<StudioEngineWebGpuTileProviderLimits> | null {
  const limits = {
    ...DEFAULT_STUDIO_ENGINE_WEBGPU_TILE_PROVIDER_LIMITS,
    ...input,
  };
  return Object.values(limits).every(positiveSafeInteger)
    ? Object.freeze(limits)
    : null;
}

export function checkedProduct(...values: readonly number[]): number | null {
  let product = 1;
  for (const value of values) {
    if (!positiveSafeInteger(value)) return null;
    product *= value;
    if (!Number.isSafeInteger(product)) return null;
  }
  return product;
}

export function chooseAtlasLayout(
  capacity: number,
  maximumDimension: number,
  maximumBytes: number,
): AtlasLayout | null {
  if (
    !positiveSafeInteger(capacity)
    || !positiveSafeInteger(maximumDimension)
    || !positiveSafeInteger(maximumBytes)
  ) return null;
  const maximumAxisSlots = Math.floor(
    maximumDimension / STUDIO_ENGINE_WEBGPU_TILE_SIZE,
  );
  if (maximumAxisSlots <= 0) return null;
  let winner: AtlasLayout | null = null;
  for (
    let columns = 1;
    columns <= Math.min(capacity, maximumAxisSlots);
    columns += 1
  ) {
    const rows = Math.ceil(capacity / columns);
    if (rows > maximumAxisSlots) continue;
    const width = columns * STUDIO_ENGINE_WEBGPU_TILE_SIZE;
    const height = rows * STUDIO_ENGINE_WEBGPU_TILE_SIZE;
    const byteLength = checkedProduct(
      width,
      height,
      RGBA16FLOAT_BYTES_PER_PIXEL,
    );
    if (byteLength === null || byteLength > maximumBytes) continue;
    const candidate: AtlasLayout = {
      columns,
      rows,
      capacity,
      width,
      height,
      byteLength,
    };
    if (
      !winner
      || columns * rows < winner.columns * winner.rows
      || (
        columns * rows === winner.columns * winner.rows
        && Math.abs(columns - rows) < Math.abs(winner.columns - winner.rows)
      )
      || (
        columns * rows === winner.columns * winner.rows
        && Math.abs(columns - rows) === Math.abs(winner.columns - winner.rows)
        && columns > winner.columns
      )
    ) winner = candidate;
  }
  return winner ? Object.freeze(winner) : null;
}

export function extent3d(value: unknown): Readonly<{
  width: number;
  height: number;
  depthOrArrayLayers: number;
}> | null {
  if (Array.isArray(value)) {
    const width = Number(value[0]);
    const height = Number(value[1] ?? 1);
    const depthOrArrayLayers = Number(value[2] ?? 1);
    return [width, height, depthOrArrayLayers].every(positiveSafeInteger)
      ? { width, height, depthOrArrayLayers }
      : null;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const width = Number(record.width);
  const height = Number(record.height ?? 1);
  const depthOrArrayLayers = Number(record.depthOrArrayLayers ?? 1);
  return [width, height, depthOrArrayLayers].every(positiveSafeInteger)
    ? { width, height, depthOrArrayLayers }
    : null;
}

export function origin3d(value: unknown): Readonly<{ x: number; y: number; z: number }> | null {
  if (value === undefined) return { x: 0, y: 0, z: 0 };
  if (Array.isArray(value)) {
    const x = Number(value[0] ?? 0);
    const y = Number(value[1] ?? 0);
    const z = Number(value[2] ?? 0);
    return [x, y, z].every((part) => Number.isSafeInteger(part) && part >= 0)
      ? { x, y, z }
      : null;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const x = Number(record.x ?? 0);
  const y = Number(record.y ?? 0);
  const z = Number(record.z ?? 0);
  return [x, y, z].every((part) => Number.isSafeInteger(part) && part >= 0)
    ? { x, y, z }
    : null;
}

export function safeDestroyTexture(texture: GPUTexture | null): void {
  try {
    texture?.destroy();
  } catch {
    // A lost device may already have retired the atlas.
  }
}

export function safeDestroyDevice(device: GPUDevice, owned: boolean): void {
  if (!owned) return;
  try {
    device.destroy();
  } catch {
    // Best-effort release for an owned boundary.
  }
}
