import { z } from "zod";

export const STUDIO_FILTER_MASK_SURFACE_ID_PREFIX = "filter-mask:v1:" as const;
const STUDIO_FILTER_MASK_SURFACE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/**
 * Runtime validation is authoritative because IDs cross JSON/Yjs/network boundaries. Keep the TS
 * alias interoperable with those string-based APIs instead of relying on an unsound template cast.
 */
export type StudioFilterMaskSurfaceId = string;

/**
 * Immutable identity of one filter-mask raster surface.
 *
 * The prefix keeps the reference distinguishable from authored layer surfaces and the exact
 * lowercase UUID form prevents two spellings from addressing the same immutable CRDT root.
 */
export const StudioFilterMaskSurfaceIdSchema = z
  .string()
  .refine(
    (value) => (
      value.startsWith(STUDIO_FILTER_MASK_SURFACE_ID_PREFIX)
      && STUDIO_FILTER_MASK_SURFACE_UUID_PATTERN.test(
        value.slice(STUDIO_FILTER_MASK_SURFACE_ID_PREFIX.length)
      )
    ),
    "필터 마스크 surface ID가 올바르지 않아요."
  )
  .transform((value) => value as StudioFilterMaskSurfaceId);

export const STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS = [
  "filterMaskSurfaceId",
  "filterMaskEnabled",
] as const;

export const StudioFilterMaskReferencePropsSchema = z
  .object({
    filterMaskSurfaceId: StudioFilterMaskSurfaceIdSchema,
    filterMaskEnabled: z.boolean().optional(),
  })
  .strict();

export type StudioFilterMaskReferenceProps = z.infer<
  typeof StudioFilterMaskReferencePropsSchema
>;

export function isStudioFilterMaskSurfaceId(
  value: unknown
): value is StudioFilterMaskSurfaceId {
  return StudioFilterMaskSurfaceIdSchema.safeParse(value).success;
}

export function isStudioFilterMaskReferenceProps(
  value: unknown
): value is StudioFilterMaskReferenceProps {
  return StudioFilterMaskReferencePropsSchema.safeParse(value).success;
}
