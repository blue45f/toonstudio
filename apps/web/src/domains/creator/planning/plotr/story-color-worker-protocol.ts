import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { z } from "zod";
import { regionGenerationRequestSchema, layeredStageCommercialRightsSchema } from "@toonstudio/contracts/layered-stage-pipeline";
import { STORY_COLOR_LABELS, STORY_COLOR_LIMITS, storyColorMarkSchema, storyColorSettingsSchema, type StoryColorAiArtifact, type StoryColorAiPrepared, type StoryColorResult, type StoryColorSnapshot } from "./story-color-model";
import { studioMediaProvenanceSchema } from "../../media-provenance/studio-media-provenance";
import { storyColorSourceOriginSchema } from "./story-color-source-origin";
import { storyColorLineartMethodSchema } from "./story-color-lineart";
import { storyColorAiOutputSchema, storyColorDepthReceiptSchema, storyColorLayerViewsSchema, hasStoryColorLayerContract, storyColorResultBytes } from "./story-color-output";

const size = z.number().int().min(1).max(STORY_COLOR_LIMITS.maxDimension);
const blob = z.instanceof(Blob).refine(value => value.size > 0 && value.size <= STORY_COLOR_LIMITS.maxResultBytes);
const rgb = z.tuple([z.number().int().min(0).max(255), z.number().int().min(0).max(255), z.number().int().min(0).max(255)]);
export const storyColorSourceSchema = z.object({ id: z.string().uuid(), name: z.string().min(1).max(150), blob, sha256: z.string().regex(/^[a-f0-9]{64}$/u), width: size, height: size, mime: z.enum(["image/png", "image/jpeg", "image/webp"]), provenance: studioMediaProvenanceSchema.optional(), origin: storyColorSourceOriginSchema.optional() }).strict();
export const storyColorScopeSchema = z.object({ ownerId: z.string().trim().min(1).max(256).nullable(), projectId: z.string().min(1).max(256) }).strict();
export const storyColorPaletteSchema = z.object({ label: z.enum(STORY_COLOR_LABELS), name: z.string().max(80), baseRgb: rgb, shadowRgb: rgb, highlightRgb: rgb, reference: storyColorSourceSchema.optional() }).strict();
export const storyColorSnapshotSchema: z.ZodType<StoryColorSnapshot> = z.object({ id: z.string().uuid(), scope: storyColorScopeSchema, createdAtIso: z.string().datetime(), source: storyColorSourceSchema, marks: z.array(storyColorMarkSchema).max(STORY_COLOR_LIMITS.maxMarks), palettes: z.array(storyColorPaletteSchema).length(6), settings: storyColorSettingsSchema, firstAiJobId: z.string().uuid().optional(), firstAiReference: storyColorSourceSchema.optional() }).strict().superRefine((value, context) => {
  if (!value.marks.length && (value.settings.mode === "local" || !value.settings.instruction.trim())) context.addIssue({ code: "custom", message: STORY_COLOR_ERROR_KEYS.inputInstruction });
  if ((value.firstAiJobId || value.firstAiReference) && (value.settings.mode !== "ai" || !value.settings.carryFirstAi) || value.firstAiJobId === value.id || value.firstAiReference && value.firstAiReference.provenance?.origin !== "ai-generated") context.addIssue({ code: "custom", message: "첫 AI 완성 참조와 현재 요청의 연결이 올바르지 않아요." });
});
export const storyColorReferenceTransformSchema = z.object({ sourceRect: z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative(), width: size, height: size }).strict(), referenceWidth: size, referenceHeight: size }).strict();
export const storyColorPreparedSchema: z.ZodType<StoryColorAiPrepared> = storyColorReferenceTransformSchema.extend({ body: regionGenerationRequestSchema, firstAiReferenceSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional() });
export const storyColorAiReceiptSchema = z.object({ jobId: z.string().min(1).max(256), requestId: z.string().uuid(), assetId: z.string().min(1).max(256), provider: z.string().min(1).max(120), model: z.string().min(1).max(240), commercialRights: layeredStageCommercialRightsSchema,
  settlement: z.object({ billingMode: z.literal("free-pool"), quotedCredits: z.literal(0), reservedCredits: z.literal(0), committedCredits: z.literal(0), releasedCredits: z.literal(0), deliveredSheets: z.number().int().nonnegative() }).strict(),
  quality: z.object({ requested: z.enum(["standard", "high", "xhigh", "max"]), applied: z.literal("provider-default"), selectable: z.literal(false) }).strict(),
}).strict();
export const storyColorArtifactSchema: z.ZodType<StoryColorAiArtifact> = z.object({ blob, sha256: z.string().regex(/^[a-f0-9]{64}$/u), width: size, height: size, receipt: storyColorAiReceiptSchema }).strict();
export const storyColorResultSchema: z.ZodType<StoryColorResult> = z.object({ sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u), width: size, height: size, mode: z.enum(["local", "ai"]), composite: blob, provenance: studioMediaProvenanceSchema, layers: z.array(z.object({ role: z.enum(["lineart", "base", "shadow", "highlight", "ai-color", "disclosure"]), name: z.string().min(1).max(100), blendMode: z.enum(["normal", "multiply", "screen"]), opacity: z.number().min(0).max(1), locked: z.boolean(), clipping: z.boolean(), png: blob }).strict()).min(2).max(5), bytes: z.number().int().positive().max(STORY_COLOR_LIMITS.maxResultBytes), statistics: z.object({ painted: z.number().int().nonnegative(), shadow: z.number().int().nonnegative(), highlight: z.number().int().nonnegative(), tiles: z.number().int().positive() }).strict().nullable(), alignment: z.enum(["native-source", "provider-reference-crop-to-source"]), aiOutput: storyColorAiOutputSchema.optional(), depth: storyColorDepthReceiptSchema.optional(), view: z.object({ layers: storyColorLayerViewsSchema, composite: blob }).strict().optional() }).strict().superRefine((value, context) => {
  if (value.width * value.height > STORY_COLOR_LIMITS.maxPixels || value.composite.type !== "image/png" || value.view && value.view.composite.type !== "image/png" || value.layers.some(layer => layer.png.type !== "image/png") || value.bytes !== storyColorResultBytes(value) || !hasStoryColorLayerContract(value)) context.addIssue({ code: "custom", message: "실제 채색 결과의 형식·크기·레이어 구성이 달라요." });
});
export const storyColorDepthSchema = z.object({ size: z.literal(392), data: z.instanceof(Float32Array).refine(value => value.length === 392 * 392 && value.every(Number.isFinite)), receipt: storyColorDepthReceiptSchema }).strict();
const retained = z.number().int().nonnegative().max(STORY_COLOR_LIMITS.maxWorkingBytes);
export const storyColorTaskSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("local"), snapshot: storyColorSnapshotSchema, retainedBytes: retained }).strict(),
  z.object({ type: z.literal("palette"), source: storyColorSourceSchema, retainedBytes: retained }).strict(),
  z.object({ type: z.literal("lineart"), source: storyColorSourceSchema, method: storyColorLineartMethodSchema, threshold: z.number().int().min(16).max(245), retainedBytes: retained }).strict(),
  z.object({ type: z.literal("ai-result"), snapshot: storyColorSnapshotSchema, artifact: storyColorArtifactSchema, prepared: storyColorPreparedSchema, depth: storyColorDepthSchema.optional(), retainedBytes: retained }).strict(),
  z.object({ type: z.literal("ai-depth-input"), snapshot: storyColorSnapshotSchema, artifact: storyColorArtifactSchema, prepared: storyColorPreparedSchema, retainedBytes: retained }).strict(),
  z.object({ type: z.literal("view"), result: storyColorResultSchema, layers: storyColorLayerViewsSchema, retainedBytes: retained }).strict(),
  z.object({ type: z.literal("psd"), result: storyColorResultSchema, retainedBytes: retained }).strict(),
  z.object({ type: z.literal("zip"), files: z.array(z.object({ name: z.string().min(1).max(240), blob }).strict()).min(1).max(256), retainedBytes: retained }).strict(),
]);
export type StoryColorDepth = z.infer<typeof storyColorDepthSchema>;
export type StoryColorWorkerTask = z.infer<typeof storyColorTaskSchema>;
export const storyColorWorkerRequestSchema = z.object({ id: z.string().uuid(), task: storyColorTaskSchema }).strict();
export type StoryColorWorkerRequest = z.infer<typeof storyColorWorkerRequestSchema>;
export const storyColorWorkerReplySchema = z.discriminatedUnion("type", [
  z.object({ id: z.string().uuid(), type: z.literal("depth-input"), size: z.literal(392), rgba: z.instanceof(Uint8ClampedArray).refine(value => value.length === 392 * 392 * 4) }).strict(),
  z.object({ id: z.string().uuid(), type: z.literal("result"), result: storyColorResultSchema }).strict(),
  z.object({ id: z.string().uuid(), type: z.literal("palette"), baseRgb: rgb, shadowRgb: rgb, highlightRgb: rgb }).strict(),
  z.object({ id: z.string().uuid(), type: z.literal("file"), blob }).strict(),
  z.object({ id: z.string().uuid(), type: z.literal("error"), message: z.string().min(1).max(2000) }).strict(),
]);
export type StoryColorWorkerReply = z.infer<typeof storyColorWorkerReplySchema>;
