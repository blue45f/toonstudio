/** 필터 마스크로 쓸 화면을 만드는 명세. 마스크를 가리키는 값은 `studio-filter-mask-surface-contract.ts`에 있다. */

import { z } from "zod";

import { STUDIO_RASTER_CRDT_VERSION, type StudioRasterSurfaceSpec } from "./studio-crdt-raster-ops";
import { STUDIO_FILTER_MASK_SURFACE_ID_PREFIX, type StudioFilterMaskSurfaceId, StudioFilterMaskSurfaceIdSchema } from "./studio-filter-mask-surface-contract";

export const STUDIO_FILTER_MASK_SURFACE_TILE_SIZE = 1_024 as const;
export const STUDIO_FILTER_MASK_SURFACE_MAX_EDGE = 4_096 as const;

const StudioFilterMaskSurfaceSpecSchema = z
  .object({
    version: z.literal(STUDIO_RASTER_CRDT_VERSION),
    surfaceId: StudioFilterMaskSurfaceIdSchema,
    width: z.number().int().min(1).max(STUDIO_FILTER_MASK_SURFACE_MAX_EDGE),
    height: z.number().int().min(1).max(STUDIO_FILTER_MASK_SURFACE_MAX_EDGE),
    tileSize: z.literal(STUDIO_FILTER_MASK_SURFACE_TILE_SIZE),
  })
  .strict();

export type StudioFilterMaskSurfaceSpec = StudioRasterSurfaceSpec & {
  readonly surfaceId: StudioFilterMaskSurfaceId;
  readonly tileSize: typeof STUDIO_FILTER_MASK_SURFACE_TILE_SIZE;
};

export function createStudioFilterMaskSurfaceId(
  uuid = globalThis.crypto.randomUUID()
): StudioFilterMaskSurfaceId {
  return StudioFilterMaskSurfaceIdSchema.parse(
    `${STUDIO_FILTER_MASK_SURFACE_ID_PREFIX}${uuid}`
  );
}

export function createStudioFilterMaskSurfaceSpec(input: {
  readonly surfaceId?: StudioFilterMaskSurfaceId;
  readonly width: number;
  readonly height: number;
}): StudioFilterMaskSurfaceSpec {
  return StudioFilterMaskSurfaceSpecSchema.parse({
    version: STUDIO_RASTER_CRDT_VERSION,
    surfaceId: input.surfaceId ?? createStudioFilterMaskSurfaceId(),
    width: input.width,
    height: input.height,
    tileSize: STUDIO_FILTER_MASK_SURFACE_TILE_SIZE,
  }) as StudioFilterMaskSurfaceSpec;
}

export function isStudioFilterMaskSurfaceSpec(
  value: unknown
): value is StudioFilterMaskSurfaceSpec {
  return StudioFilterMaskSurfaceSpecSchema.safeParse(value).success;
}
