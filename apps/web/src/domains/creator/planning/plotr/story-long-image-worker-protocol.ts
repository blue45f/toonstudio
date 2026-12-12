import { z } from "zod";
import { assertStoryImageRect, assertStoryLongImageSize, STORY_LONG_IMAGE_LIMITS, storyAnalysisSize, type StoryImageRect } from "./story-long-image-plan";

const rectSchema = z.object({ left: z.number().int().nonnegative(), top: z.number().int().nonnegative(), width: z.number().int().positive(), height: z.number().int().positive() }).strict();
export const storyLongImageWorkerRequestSchema = z.object({ requestId: z.string().min(1).max(100), version: z.literal(1), mode: z.enum(["analysis", "crop"]), file: z.instanceof(Blob), width: z.number().int().positive(), height: z.number().int().positive(), rects: z.array(rectSchema).min(1).max(STORY_LONG_IMAGE_LIMITS.maxCrops) }).strict();
export type StoryLongImageWorkerRequest = z.infer<typeof storyLongImageWorkerRequestSchema>;
export interface StoryLongImageWorkerImage { readonly rect: StoryImageRect; readonly width: number; readonly height: number; readonly mime: "image/png" | "image/jpeg"; readonly bytes: ArrayBuffer }
const imageSchema = z.object({ rect: rectSchema, width: z.number().int().positive(), height: z.number().int().positive(), mime: z.enum(["image/png", "image/jpeg"]), bytes: z.instanceof(ArrayBuffer) }).strict();
export const storyLongImageWorkerResponseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("result"), requestId: z.string(), version: z.literal(1), images: z.array(imageSchema).min(1).max(STORY_LONG_IMAGE_LIMITS.maxCrops) }).strict(),
  z.object({ kind: z.literal("error"), requestId: z.string(), version: z.literal(1), message: z.string().max(500) }).strict(),
]);

export function validateStoryLongImageWorkerRequest(value: unknown): StoryLongImageWorkerRequest {
  const request = storyLongImageWorkerRequestSchema.parse(value);
  assertStoryLongImageSize(request.width, request.height);
  if (!request.file.size || request.file.size > STORY_LONG_IMAGE_LIMITS.maxFileBytes) throw new RangeError("Original image file is too large");
  if (request.mode === "crop" && request.rects.reduce((sum, rect) => sum + rect.width * rect.height, 0) > STORY_LONG_IMAGE_LIMITS.maxSourcePixels) throw new RangeError("Total crop pixels exceed the review limit");
  for (const rect of request.rects) {
    assertStoryImageRect(rect, request.width, request.height);
    if (request.mode === "crop" && (rect.width > STORY_LONG_IMAGE_LIMITS.maxCropSide || rect.height > STORY_LONG_IMAGE_LIMITS.maxCropSide || rect.width * rect.height > STORY_LONG_IMAGE_LIMITS.maxCropPixels)) throw new RangeError("Panel crop exceeds the image limit");
    if (request.mode === "analysis" && rect.height > STORY_LONG_IMAGE_LIMITS.windowHeight) throw new RangeError("Analysis window exceeds 6000 pixels");
  }
  return request;
}
export function validateStoryLongImageWorkerImages(images: readonly StoryLongImageWorkerImage[], request: StoryLongImageWorkerRequest): void {
  if (images.length !== request.rects.length) throw new Error("Worker crop count mismatch");
  let total = 0;
  images.forEach((image, index) => {
    const rect = request.rects[index];
    if (!rect || image.rect.left !== rect.left || image.rect.top !== rect.top || image.rect.width !== rect.width || image.rect.height !== rect.height) throw new Error("Worker crop coordinates mismatch");
    const dimensions = request.mode === "analysis" ? storyAnalysisSize(rect) : rect;
    const maximum = request.mode === "analysis" ? STORY_LONG_IMAGE_LIMITS.maxAnalysisBytes : STORY_LONG_IMAGE_LIMITS.maxCropBytes;
    if (image.width !== dimensions.width || image.height !== dimensions.height || image.mime !== (request.mode === "analysis" ? "image/jpeg" : "image/png") || !image.bytes.byteLength || image.bytes.byteLength > maximum) throw new Error("Worker crop format or size mismatch");
    total += image.bytes.byteLength;
  });
  if (total > STORY_LONG_IMAGE_LIMITS.maxTotalCropBytes) throw new RangeError("Cropped image bytes exceed the total limit");
}
