/**
 * Contracts, constants, token symbol, and WebGPU texture resource factory for
 * the retained viewport tile runtime scheduler.
 */

import type {
  StudioGpuTile,
  StudioGpuTileOperation,
  StudioGpuTileState,
  StudioGpuTileStrokeExtension,
  StudioGpuTileUpdateMode,
} from "./studio-webgpu-tile-plan";

export const STUDIO_GPU_DEFAULT_TILE_CACHE_BYTES = 128 * 1024 * 1024;
export const STUDIO_GPU_DEFAULT_TILE_CACHE_ENTRIES = 256;
export const STUDIO_GPU_TILE_TEXTURE_BYTES_PER_PIXEL = 4;

// COPY_SRC | COPY_DST | TEXTURE_BINDING | RENDER_ATTACHMENT. Numeric flags keep node-side tests
// independent of whether the test runtime exposes GPUTextureUsage on globalThis.
export const STUDIO_GPU_TILE_TEXTURE_USAGE = 0x01 | 0x02 | 0x04 | 0x10;

export interface StudioGpuTileDocumentContract {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly tileSize: number;
  readonly bleed: number;
}

export interface StudioGpuTileTextureDescriptor {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly contentX: number;
  readonly contentY: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly byteLength: number;
  /** Logical document rect rendered into the texture, including anti-aliasing bleed. */
  readonly renderX: number;
  readonly renderY: number;
  readonly renderWidth: number;
  readonly renderHeight: number;
}

export interface StudioGpuTileTextureLayoutOptions {
  readonly resolutionScale: number;
  readonly bytesPerPixel: number;
  readonly maxTextureDimension2D: number;
}

export interface StudioGpuTileResourceFactory<Resource> {
  /** Nominal texture payload cost; runtime budgets conservatively keep the larger factory/override. */
  readonly bytesPerPixel?: number;
  readonly create: (descriptor: StudioGpuTileTextureDescriptor) => Resource;
  readonly destroy: (resource: Resource) => void;
}

export type StudioGpuTileReleaseReason =
  | "abort"
  | "allocation-rollback"
  | "budget"
  | "contract-change"
  | "device-loss"
  | "device-reset"
  | "dispose";

export interface StudioGpuTileRuntimeOptions<Resource> {
  readonly resourceFactory: StudioGpuTileResourceFactory<Resource>;
  readonly maxBytes?: number;
  readonly maxEntries?: number;
  readonly resolutionScale?: number;
  readonly bytesPerPixel?: number;
  readonly maxTextureDimension2D?: number;
  readonly onRelease?: (tileId: string, reason: StudioGpuTileReleaseReason) => void;
}

export interface StudioGpuTileFrameInput {
  readonly contract: StudioGpuTileDocumentContract;
  /** Output from planVisibleStudioGpuTiles; only these tiles can become resident or presented. */
  readonly visibleTiles: readonly StudioGpuTile[];
  /** Full operation states may be supplied, but only visible non-empty states allocate resources. */
  readonly tileStates: readonly StudioGpuTileState[];
}

export interface StudioGpuTileRenderTask<Resource> {
  readonly id: string;
  readonly frameId: string;
  readonly deviceGeneration: number;
  readonly tile: StudioGpuTile;
  readonly descriptor: StudioGpuTileTextureDescriptor;
  readonly resource: Resource;
  readonly mode: Exclude<StudioGpuTileUpdateMode, "clean">;
  /** Full log for rebuild, immutable suffix for append. */
  readonly operations: readonly StudioGpuTileOperation[];
  readonly previousOperationCount: number;
  readonly nextOperationCount: number;
  readonly strokeExtension?: StudioGpuTileStrokeExtension;
}

export interface StudioGpuTilePreparedFrame<Resource> {
  readonly status: "prepared";
  readonly frameId: string;
  /** Opaque instance-bound lease; pass this exact object to completeFrame or abortFrame. */
  readonly token: StudioGpuTileFrameToken;
  readonly deviceGeneration: number;
  readonly tasks: readonly StudioGpuTileRenderTask<Resource>[];
  readonly residentBytes: number;
  readonly residentEntries: number;
}

export type StudioGpuTileFrameFailureReason =
  | "allocation-failed"
  | "budget-exceeded"
  | "busy"
  | "device-unavailable"
  | "disposed"
  | "invalid-input";

export interface StudioGpuTileRejectedFrame {
  readonly status: "rejected";
  readonly reason: StudioGpuTileFrameFailureReason;
  readonly activeFrameId?: string;
  readonly residentBytes: number;
  readonly residentEntries: number;
}

export type StudioGpuTileFramePreparation<Resource> =
  | StudioGpuTilePreparedFrame<Resource>
  | StudioGpuTileRejectedFrame;

export interface StudioGpuTileCompositeItem<Resource> {
  readonly tile: StudioGpuTile;
  /** Null means the tile is intentionally transparent and requires no texture. */
  readonly resource: Resource | null;
  readonly descriptor: StudioGpuTileTextureDescriptor | null;
}

/**
 * A resource-ready tile set after the caller confirms GPU submission completion. This deliberately
 * is not a StudioGpuFrameReceipt and must never hide the authoritative Canvas2D/Konva surface.
 * The compositor still has to sample every item, submit the presentation pass, await completion,
 * and issue the engine's normal request-scoped receipt.
 */
export interface StudioGpuTileCompositeFrame<Resource> {
  readonly kind: "tile-resource-frame";
  readonly frameId: string;
  /** Release only after the presentation pass has completed; resources stay pinned until then. */
  readonly token: StudioGpuTileFrameToken;
  readonly deviceGeneration: number;
  readonly items: readonly StudioGpuTileCompositeItem<Resource>[];
  readonly residentBytes: number;
  readonly residentEntries: number;
}

export interface StudioGpuTileRuntimeStats {
  readonly activeFrameId: string | null;
  readonly deviceAvailable: boolean;
  readonly deviceGeneration: number;
  readonly disposed: boolean;
  readonly residentBytes: number;
  readonly residentEntries: number;
}

export const STUDIO_GPU_TILE_FRAME_TOKEN: unique symbol = Symbol("StudioGpuTileFrameToken");

export interface StudioGpuTileFrameToken {
  readonly frameId: string;
  readonly deviceGeneration: number;
  readonly [STUDIO_GPU_TILE_FRAME_TOKEN]: true;
}

export type StudioGpuTileTextureFormat = "bgra8unorm" | "rgba8unorm" | "rgba16float";

export interface StudioGpuTextureResourceFactoryOptions {
  readonly format?: StudioGpuTileTextureFormat;
  readonly usage?: GPUTextureUsageFlags;
}

/** Actual GPUTexture allocator for the scheduler; presentation sampling is a separate pass. */
export function createStudioGpuTileTextureFactory(
  device: GPUDevice,
  options: StudioGpuTextureResourceFactoryOptions = {}
): StudioGpuTileResourceFactory<GPUTexture> {
  const format = options.format ?? "rgba8unorm";
  const usage = options.usage ?? STUDIO_GPU_TILE_TEXTURE_USAGE;
  const bytesPerPixel = format === "rgba16float"
    ? 8
    : format === "rgba8unorm" || format === "bgra8unorm"
      ? 4
      : null;
  if (bytesPerPixel === null) throw new Error(`Unsupported Studio tile texture format: ${format}`);
  return {
    bytesPerPixel,
    create: (descriptor) => {
      if (descriptor.byteLength < descriptor.width * descriptor.height * bytesPerPixel) {
        throw new Error(`Tile ${descriptor.id} byte budget undercounts ${format}`);
      }
      return device.createTexture({
        label: descriptor.label,
        size: {
          width: descriptor.width,
          height: descriptor.height,
          depthOrArrayLayers: 1,
        },
        dimension: "2d",
        format,
        mipLevelCount: 1,
        sampleCount: 1,
        usage,
      });
    },
    destroy: (texture) => texture.destroy(),
  };
}
