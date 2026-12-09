import { z } from "zod";

export const CREATIVE_OPERATIONS = [
  "image-generate", "image-edit", "image-inpaint", "image-expand",
  "image-remove-background", "image-upscale", "image-layers",
  "video-reference", "video-frames", "video-extend", "avatar", "video-lipsync",
  "visual-prompt", "video-inpaint",
] as const;
export type CreativeOperation = (typeof CREATIVE_OPERATIONS)[number];
export interface CreativeReference {
  readonly id: string;
  readonly name: string;
  readonly kind: "image" | "video" | "audio";
  readonly role: "source" | "reference" | "mask" | "first-frame" | "last-frame";
  readonly dataUrl: string;
  readonly durationSec?: number | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}
export interface CreativeOptions {
  readonly count?: number | undefined;
  readonly size?: "square_hd" | "portrait_16_9" | "landscape_16_9" | "auto_2K" | undefined;
  readonly seed?: number | undefined;
  readonly durationSec?: number | undefined;
  readonly aspect?: "16:9" | "9:16" | "1:1" | undefined;
  readonly resolution?: "480p" | "720p" | "1080p" | undefined;
  readonly generateAudio?: boolean | undefined;
  readonly upscaleFactor?: number | undefined;
  readonly expand?: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } | undefined;
  readonly layers?: number | undefined;
  readonly frameRate?: number | undefined;
  readonly numFrames?: number | undefined;
  readonly videoStrength?: number | undefined;
}
export interface CreativeRequest {
  readonly operation: CreativeOperation;
  readonly prompt: string;
  readonly references: readonly CreativeReference[];
  readonly options?: CreativeOptions | undefined;
  readonly costConfirmed: boolean;
}
export interface CreativeArtifact {
  readonly blob: Blob;
  readonly name: string;
  readonly kind: "image" | "video" | "text";
  readonly layerIndex?: number | undefined;
}
export interface CreativeProviderDependencies {
  readonly signal: AbortSignal;
  readonly fetch?: typeof fetch | undefined;
}
export interface CreativeModel {
  readonly id: string;
  readonly label: string;
  readonly docs: string;
}

export const CREATIVE_LIMITS = {
  imageInputBytes: 8 * 1024 * 1024,
  videoInputBytesExclusive: 50_000_000,
  audioInputBytes: 15_000_000,
  totalInputBytes: 64 * 1024 * 1024,
  inputDurationSec: 120,
  imageOutputBytes: 32 * 1024 * 1024,
  videoOutputBytes: 64 * 1024 * 1024,
  textOutputBytes: 64 * 1024,
  totalOutputBytes: 128 * 1024 * 1024,
  jsonBytes: 256 * 1024,
  maxOutputs: 10,
} as const;

export const creativeOperationSchema = z.enum(CREATIVE_OPERATIONS);
const positiveDimension = z.number().int().min(1).max(16384);
export const creativeReferenceSchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(240),
  kind: z.enum(["image", "video", "audio"]),
  role: z.enum(["source", "reference", "mask", "first-frame", "last-frame"]),
  dataUrl: z.string().min(16).max(66_667_000),
  durationSec: z.number().finite().positive().max(CREATIVE_LIMITS.inputDurationSec).optional(),
  width: positiveDimension.optional(),
  height: positiveDimension.optional(),
}).strict();
export const creativeOptionsSchema = z.object({
  count: z.number().int().min(1).max(6).optional(),
  size: z.enum(["square_hd", "portrait_16_9", "landscape_16_9", "auto_2K"]).optional(),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
  durationSec: z.number().finite().positive().max(20).optional(),
  aspect: z.enum(["16:9", "9:16", "1:1"]).optional(),
  resolution: z.enum(["480p", "720p", "1080p"]).optional(),
  generateAudio: z.boolean().optional(),
  upscaleFactor: z.number().finite().min(1).max(4).optional(),
  expand: z.object({
    left: z.number().int().min(0).max(700),
    right: z.number().int().min(0).max(700),
    top: z.number().int().min(0).max(700),
    bottom: z.number().int().min(0).max(700),
  }).strict().optional(),
  layers: z.number().int().min(1).max(10).optional(),
  frameRate: z.number().int().min(1).max(60).optional(),
  numFrames: z.number().int().min(9).max(481).optional(),
  videoStrength: z.number().finite().min(0).max(1).optional(),
}).strict();
export const creativeRequestSchema = z.object({
  operation: creativeOperationSchema,
  prompt: z.string().max(20000),
  references: z.array(creativeReferenceSchema).max(12),
  options: creativeOptionsSchema.optional(),
  costConfirmed: z.boolean(),
}).strict().superRefine((value, context) => {
  if (new Set(value.references.map((reference) => reference.id)).size !== value.references.length) {
    context.addIssue({ code: "custom", message: "참조 식별자가 중복됐어요." });
  }
});
/** 저장 시에는 동의를 제거한다. 작업별 입력·원본 검증은 요청 구성 함수에서 수행한다. */
export function parseCreativeRequest(value: unknown): CreativeRequest {
  return creativeRequestSchema.parse(value);
}
