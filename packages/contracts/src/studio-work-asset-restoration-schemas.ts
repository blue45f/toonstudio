import { z } from "zod";

export const StudioWorkAssetLineCleanupSchema = z
  .object({
    threshold: z.number().finite().min(0).max(1),
    strength: z.number().finite().min(0).max(1),
  })
  .strict();

export const StudioWorkAssetScreentoneRemovalSchema = z
  .object({
    radius: z.number().finite().int().min(1).max(3),
    strength: z.number().finite().min(0).max(1),
    inkLumaThreshold: z.number().finite().min(0).max(160),
  })
  .strict();

export const StudioWorkAssetJpegArtifactReductionSchema = z
  .object({
    deblockStrength: z.number().finite().min(0).max(1),
    deringStrength: z.number().finite().min(0).max(1),
    boundaryThreshold: z.number().finite().min(1).max(64),
    protectedEdgeThreshold: z.number().finite().min(32).max(224),
    ringingThreshold: z.number().finite().min(1).max(96),
    inkLumaThreshold: z.number().finite().min(0).max(160),
  })
  .strict();

export const StudioWorkAssetEdgeAwareDenoiseSchema = z
  .object({
    radius: z.number().finite().int().min(1).max(3),
    strength: z.number().finite().min(0).max(1),
    rangeThreshold: z.number().finite().min(4).max(192),
  })
  .strict();

