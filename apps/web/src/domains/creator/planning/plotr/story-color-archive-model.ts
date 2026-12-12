import { z } from "zod";
import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { studioMediaProvenanceSchema } from "../../media-provenance/studio-media-provenance";
import { STORY_COLOR_LABELS, STORY_COLOR_LIMITS, storyColorMarkSchema, storyColorSettingsSchema } from "./story-color-model";
import { storyColorAiOutput, storyColorAiOutputSchema, storyColorDepthReceiptSchema, storyColorLayerViewsSchema, hasStoryColorLayerContract } from "./story-color-output";
import { storyColorAiReceiptSchema } from "./story-color-worker-protocol";
import { storyColorSourceOriginSchema, validateStoryColorSourceOrigin } from "./story-color-source-origin";

const imageMimeSchema = z.enum(["image/png", "image/jpeg", "image/webp"]);
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const dimension = z.number().int().min(1).max(STORY_COLOR_LIMITS.maxDimension);
export const storyColorArchiveRefSchema = z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(STORY_COLOR_LIMITS.maxResultBytes), mime: imageMimeSchema }).strict();
export type StoryColorArchiveRef = Readonly<z.infer<typeof storyColorArchiveRefSchema>>;
const sourceSchema = z.object({ id: z.string().uuid(), name: z.string().min(1).max(150), blob: storyColorArchiveRefSchema, sha256: hashSchema, width: dimension, height: dimension, mime: imageMimeSchema, provenance: studioMediaProvenanceSchema.optional(), origin: storyColorSourceOriginSchema.optional() }).strict().superRefine((value, context) => {
  if (value.blob.hash !== "sha256:" + value.sha256 || value.blob.mime !== value.mime || value.blob.bytes > STORY_COLOR_LIMITS.maxSourceBytes || value.width * value.height > STORY_COLOR_LIMITS.maxPixels || value.provenance?.sourceSha256 !== undefined && value.provenance.sourceSha256 !== value.sha256) context.addIssue({ code: "custom", message: "보관 원본의 해시·크기·출처가 서로 달라요." });
  try { validateStoryColorSourceOrigin(value); } catch { context.addIssue({ code: "custom", message: "보관 원본의 입력 출처·권리·실제 해시가 일치하지 않아요." }); }
});
const rgb = z.tuple([z.number().int().min(0).max(255), z.number().int().min(0).max(255), z.number().int().min(0).max(255)]);
const paletteSchema = z.object({ label: z.enum(STORY_COLOR_LABELS), name: z.string().max(80), baseRgb: rgb, shadowRgb: rgb, highlightRgb: rgb, reference: sourceSchema.optional() }).strict();
const artifactSchema = z.object({ blob: storyColorArchiveRefSchema, sha256: hashSchema, width: dimension, height: dimension, receipt: storyColorAiReceiptSchema }).strict().superRefine((value, context) => {
  if (value.blob.hash !== "sha256:" + value.sha256 || value.blob.bytes > STORY_COLOR_LIMITS.maxSourceBytes || value.width * value.height > STORY_COLOR_LIMITS.maxPixels || value.receipt.settlement.deliveredSheets !== 1) context.addIssue({ code: "custom", message: "완료 AI 원본과 출처 영수증이 일치하지 않아요." });
});
const layerSchema = z.object({ role: z.enum(["lineart", "base", "shadow", "highlight", "ai-color", "disclosure"]), name: z.string().min(1).max(100), blendMode: z.enum(["normal", "multiply", "screen"]), opacity: z.number().min(0).max(1), locked: z.boolean(), clipping: z.boolean(), png: storyColorArchiveRefSchema }).strict();
const resultSchema = z.object({ sourceSha256: hashSchema, width: dimension, height: dimension, mode: z.enum(["local", "ai"]), composite: storyColorArchiveRefSchema, layers: z.array(layerSchema).min(2).max(5), bytes: z.number().int().positive().max(STORY_COLOR_LIMITS.maxResultBytes), provenance: studioMediaProvenanceSchema, statistics: z.object({ painted: z.number().int().positive(), shadow: z.number().int().nonnegative(), highlight: z.number().int().nonnegative(), tiles: z.number().int().positive() }).strict().nullable(), alignment: z.enum(["native-source", "provider-reference-crop-to-source"]), aiOutput: storyColorAiOutputSchema.optional(), depth: storyColorDepthReceiptSchema.optional(), view: z.object({ layers: storyColorLayerViewsSchema, composite: storyColorArchiveRefSchema }).strict().optional() }).strict();
const transformSchema = z.object({ sourceRect: z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative(), width: dimension, height: dimension }).strict(), referenceWidth: dimension, referenceHeight: dimension }).strict();
export const completedStoryColorRecordSchema = z.object({ id: z.string().uuid(), createdAtIso: z.string().datetime(), source: sourceSchema, marks: z.array(storyColorMarkSchema).max(STORY_COLOR_LIMITS.maxMarks), palettes: z.array(paletteSchema).length(6), settings: storyColorSettingsSchema, firstAiReference: sourceSchema.optional(), artifact: artifactSchema.nullable(), result: resultSchema, referenceTransform: transformSchema.nullable() }).strict().superRefine((value, context) => {
  const { source, result, artifact, settings, referenceTransform: transform } = value;
  const ai = settings.mode === "ai", knownAi = ai || source.provenance?.origin === "ai-generated";
  if (value.firstAiReference && (!ai || !settings.carryFirstAi || value.firstAiReference.provenance?.origin !== "ai-generated")) context.addIssue({ code: "custom", message: "완료 이미지의 첫 AI 참조 연결이 올바르지 않아요." });
  const wrongRoles = !hasStoryColorLayerContract(result);
  if (ai && (result.aiOutput ?? "composite") !== storyColorAiOutput(settings) || result.depth && result.depth.artifactSha256 !== artifact?.sha256 || !value.marks.length && (!ai || !settings.instruction.trim())) context.addIssue({ code: "custom", message: STORY_COLOR_ERROR_KEYS.archiveContract });
  if (new Set(value.palettes.map(palette => palette.label)).size !== 6 || value.palettes.some(palette => palette.reference && (!ai || value.marks.length > 0) && !value.marks.some(mark => mark.label === palette.label))) context.addIssue({ code: "custom", message: "A–F 참조와 원고 마킹의 대응이 달라요." });
  if (result.sourceSha256 !== source.sha256 || result.width !== source.width || result.height !== source.height || result.mode !== settings.mode || result.provenance.origin !== (knownAi ? "ai-generated" : "unknown") || result.provenance.sourceSha256 !== (ai ? artifact?.sha256 : source.sha256) || result.width * result.height > STORY_COLOR_LIMITS.maxPixels || knownAi && (result.width < 160 || result.height < 48) || result.composite.mime !== "image/png" || result.view && result.view.composite.mime !== "image/png" || result.layers.some(layer => layer.png.mime !== "image/png") || result.bytes !== result.composite.bytes + result.layers.reduce((sum, layer) => sum + layer.png.bytes, 0) + (result.view?.composite.bytes ?? 0) || wrongRoles) context.addIssue({ code: "custom", message: "완료 채색의 원본·해상도·레이어·출처 정합성이 달라요." });
  if (ai ? !artifact || !transform || result.statistics !== null || result.alignment !== "provider-reference-crop-to-source" : artifact !== null || transform !== null || result.statistics === null || result.alignment !== "native-source") context.addIssue({ code: "custom", message: "로컬/AI 처리 방식과 실제 완료 산출물이 달라요." });
  if (transform && (transform.sourceRect.x + transform.sourceRect.width > transform.referenceWidth || transform.sourceRect.y + transform.sourceRect.height > transform.referenceHeight || !artifact || Math.abs(artifact.width / artifact.height - transform.referenceWidth / transform.referenceHeight) > .005)) context.addIssue({ code: "custom", message: "보관된 AI 참조 정합 영역이 원본 출력 밖이에요." });
});
export type CompletedStoryColorRecord = Readonly<z.infer<typeof completedStoryColorRecordSchema>>;
export const storyColorArchiveManifestSchema = z.object({ schemaVersion: z.literal(1), records: z.array(completedStoryColorRecordSchema).max(STORY_COLOR_LIMITS.maxJobs) }).strict().superRefine((value, context) => {
  if (new Set(value.records.map(record => record.id)).size !== value.records.length) context.addIssue({ code: "custom", message: "완료 채색 기록 ID가 중복돼요." });
});
export type StoryColorArchiveManifest = Readonly<z.infer<typeof storyColorArchiveManifestSchema>>;

/** 출처 ID는 metadata로만 보존한다. 이 JSON에는 소유자·프로젝트·요청 body·조회/취소 권한이 없다. */
export function storyColorArchiveRefs(manifest: StoryColorArchiveManifest): readonly StoryColorArchiveRef[] {
  const parsed = storyColorArchiveManifestSchema.parse(manifest), unique = new Map<string, StoryColorArchiveRef>(), inputs = new Map<string, number>(); let resultBytes = 0;
  for (const record of parsed.records) {
    const sources = [record.source.blob, ...record.palettes.flatMap(palette => palette.reference ? [palette.reference.blob] : []), ...(record.firstAiReference ? [record.firstAiReference.blob] : [])];
    for (const source of sources) inputs.set(source.hash, source.bytes);
    resultBytes += record.result.bytes + (record.artifact?.blob.bytes ?? 0);
    const refs = [...sources, ...(record.artifact ? [record.artifact.blob] : []), record.result.composite, ...record.result.layers.map(layer => layer.png), ...(record.result.view ? [record.result.view.composite] : [])];
    for (const ref of refs) {
      const prior = unique.get(ref.hash); if (prior && (prior.bytes !== ref.bytes || prior.mime !== ref.mime)) throw new Error("같은 채색 파일 해시의 형식·길이가 서로 달라요."); unique.set(ref.hash, ref);
    }
  }
  if ([...inputs.values()].reduce((sum, bytes) => sum + bytes, 0) > STORY_COLOR_LIMITS.maxSourceTotalBytes || resultBytes > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("완료 채색의 원본 또는 결과 보관 한도 128MiB를 넘어요.");
  const refs = [...unique.values()]; if (refs.reduce((sum, ref) => sum + ref.bytes, 0) > 384 * 1024 * 1024) throw new Error("완료 채색 원본과 레이어의 합계가 384MiB를 넘어요."); return refs;
}
