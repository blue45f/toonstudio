import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import { z } from "zod";
import type { RegionGenerationRequest, LayeredStageGenerationResponse } from "@toonstudio/contracts/layered-stage-pipeline";
import type { UnderpaintingCharacterPalette, UnderpaintingImageLike, UnderpaintingOutputLayer } from "../../fill/studio-underpainting-three-layer-engine";
import type { StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { storyImageText as t } from "./story-image-copy";
import { validateStoryColorSourceOrigin, type StoryColorSourceOrigin } from "./story-color-source-origin";
import { storyColorAiOutputSchema, storyColorAiOutput, storyColorNeedsDepth, type StoryColorAiOutput, type StoryColorDepthReceipt, type StoryColorLayerView } from "./story-color-output";

export const STORY_COLOR_LABELS = ["A", "B", "C", "D", "E", "F"] as const;
export type StoryColorLabel = typeof STORY_COLOR_LABELS[number];
export const STORY_COLOR_LIMITS = Object.freeze({ maxSources: 24, maxJobs: 24, maxMarks: 64, maxDimension: 8192, maxPixels: 4_194_304, maxSourceBytes: 12 * 1024 * 1024, maxSourceTotalBytes: 128 * 1024 * 1024, maxResultBytes: 128 * 1024 * 1024, maxArchiveBytes: 128 * 1024 * 1024, maxWorkingBytes: 512 * 1024 * 1024, maxRegions: 8192, maxRequestBytes: 3 * 1024 * 1024 });
export const storyColorMarkSchema = z.object({ label: z.enum(STORY_COLOR_LABELS), x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) }).strict();
export type StoryColorMark = z.infer<typeof storyColorMarkSchema>;
export const storyColorSettingsSchema = z.object({ mode: z.enum(["local", "ai"]), shading: z.enum(["flat", "cel_1", "cel_2", "cel_highlight"]), inkThreshold: z.number().int().min(16).max(245), instruction: z.string().max(800), carryFirstAi: z.boolean().optional(), aiOutput: storyColorAiOutputSchema.optional() }).strict();
export type StoryColorSettings = z.infer<typeof storyColorSettingsSchema>;
export const DEFAULT_STORY_COLOR_SETTINGS: StoryColorSettings = { mode: "local", shading: "cel_highlight", inkThreshold: 185, instruction: "", carryFirstAi: false, aiOutput: "composite" };
export interface StoryColorSource { readonly id: string; readonly name: string; readonly blob: Blob; readonly sha256: string; readonly width: number; readonly height: number; readonly mime: "image/png" | "image/jpeg" | "image/webp"; readonly provenance?: StudioMediaProvenance; readonly origin?: StoryColorSourceOrigin }
export interface StoryColorPalette extends UnderpaintingCharacterPalette { readonly reference?: StoryColorSource }
export interface StoryColorScope { readonly ownerId: string | null; readonly projectId: string }
export interface StoryColorInput { readonly source: StoryColorSource; readonly marks: readonly StoryColorMark[]; readonly palettes: readonly StoryColorPalette[]; readonly settings: StoryColorSettings }
export interface StoryColorSnapshot extends StoryColorInput { readonly id: string; readonly scope: StoryColorScope; readonly createdAtIso: string; readonly firstAiJobId?: string; readonly firstAiReference?: StoryColorSource }
export interface StoryColorLayer { readonly role: "lineart" | "base" | "shadow" | "highlight" | "ai-color" | "disclosure"; readonly name: string; readonly blendMode: "normal" | "multiply" | "screen"; readonly opacity: number; readonly locked: boolean; readonly clipping: boolean; readonly png: Blob }
export interface StoryColorReferenceTransform { readonly sourceRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }; readonly referenceWidth: number; readonly referenceHeight: number }
export interface StoryColorAiPrepared extends StoryColorReferenceTransform { readonly body: RegionGenerationRequest; readonly firstAiReferenceSha256?: string }
export interface StoryColorAiReceipt extends Pick<LayeredStageGenerationResponse, "jobId" | "requestId" | "commercialRights" | "settlement" | "quality"> { readonly assetId: string; readonly provider: string; readonly model: string }
export interface StoryColorAiArtifact { readonly blob: Blob; readonly sha256: string; readonly width: number; readonly height: number; readonly receipt: StoryColorAiReceipt }
export interface StoryColorResult {
  readonly sourceSha256: string; readonly width: number; readonly height: number; readonly mode: "local" | "ai";
  readonly composite: Blob; readonly layers: readonly StoryColorLayer[]; readonly bytes: number;
  readonly provenance: StudioMediaProvenance;
  readonly statistics: { readonly painted: number; readonly shadow: number; readonly highlight: number; readonly tiles: number } | null;
  readonly alignment: "native-source" | "provider-reference-crop-to-source";
  readonly aiOutput?: StoryColorAiOutput;
  readonly depth?: StoryColorDepthReceipt;
  /** 최초 합성·층 PNG는 불변이며 표시 조절 합성만 별도로 보관한다. */
  readonly view?: { readonly layers: readonly StoryColorLayerView[]; readonly composite: Blob };
}
export interface StoryColorJob {
  readonly snapshot: StoryColorSnapshot;
  readonly phase: "prepared" | "working" | "uncertain" | "paused" | "failed" | "complete";
  readonly error: string | null; readonly request: StoryColorAiPrepared | null; readonly remoteJobId: string | null;
  readonly artifact: StoryColorAiArtifact | null; readonly result: StoryColorResult | null; readonly revision: number; readonly persisted: boolean;
  /** 복원된 완료 기록은 요청·조회 권한을 갖지 않는다. 원래 공급자 ID는 출처 영수증에만 남긴다. */
  readonly detachedComplete?: true;
  readonly archivedReferenceTransform?: StoryColorReferenceTransform;
}
export interface StoryColorRgbaResult { readonly layers: readonly UnderpaintingOutputLayer[]; readonly composite: UnderpaintingImageLike; readonly statistics: NonNullable<StoryColorResult["statistics"]> }
export function assertStoryColorActive(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException(t("채색 작업을 중단했어요.", "Coloring was stopped."), "AbortError"); }
export function assertStoryColorSize(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > STORY_COLOR_LIMITS.maxDimension || height > STORY_COLOR_LIMITS.maxDimension || width * height > STORY_COLOR_LIMITS.maxPixels) throw new RangeError(t("원본 크기가 채색 한도를 넘어요. 한 변 8192px·총 4,194,304픽셀 이하 파일이 필요하며 자동 축소하지 않아요.", "Coloring requires sources up to 8192 px per edge and 4,194,304 pixels. Oversized originals are not resized automatically."));
}
export function storyColorResultReservation(source: Pick<StoryColorSource, "width" | "height" | "provenance">, mode: StoryColorSettings["mode"], output: StoryColorAiOutput = "composite"): number {
  assertStoryColorSize(source.width, source.height);
  const layers = mode === "ai" ? output === "composite" || output === "base" ? 3 : output === "base-shadow" ? 4 : 5 : source.provenance?.origin === "ai-generated" ? 5 : 4;
  // 원본 합성, 선택 층, 별도 표시 조절 합성까지 PNG 최악 크기로 예약한다.
  return Math.ceil(source.width * source.height * ((layers + 2) * 4 + 1) + 1_048_576);
}
export function storyColorSourcesBytes(sources: readonly StoryColorSource[]): number {
  const blobs = new Map<string, number>();
  for (const source of sources) { const prior = blobs.get(source.sha256); if (prior !== undefined && prior !== source.blob.size) throw new Error(t("같은 원본 해시의 파일 길이가 달라요.", "The same source hash has conflicting lengths.")); blobs.set(source.sha256, source.blob.size); }
  return [...blobs.values()].reduce((total, value) => total + value, 0);
}
export function validateStoryColorInput(input: StoryColorInput): void {
  storyColorSettingsSchema.parse(input.settings); assertStoryColorSize(input.source.width, input.source.height);
  if (!input.source.blob.size || input.source.blob.size > STORY_COLOR_LIMITS.maxSourceBytes || input.source.blob.type !== input.source.mime || input.source.provenance?.sourceSha256 !== undefined && input.source.provenance.sourceSha256 !== input.source.sha256) throw new Error(t("채색 원본의 형식·용량·출처 해시를 확인해 주세요.", "Check the source format, size and provenance hash."));
  validateStoryColorSourceOrigin(input.source);
  z.array(storyColorMarkSchema).min(input.settings.mode === "local" ? 1 : 0).max(STORY_COLOR_LIMITS.maxMarks).parse(input.marks);
  if (input.settings.mode === "ai" && !input.marks.length && !input.settings.instruction.trim()) throw new Error(STORY_COLOR_ERROR_KEYS.instruction);
  if (input.palettes.length !== 6 || new Set(input.palettes.map(item => item.label)).size !== 6) throw new Error(t("A–F 팔레트 여섯 개를 확인해 주세요.", "Check all six A–F palettes."));
  for (const palette of input.palettes) {
    z.enum(STORY_COLOR_LABELS).parse(palette.label);
    for (const color of [palette.baseRgb, palette.shadowRgb, palette.highlightRgb]) z.tuple([z.number().int().min(0).max(255), z.number().int().min(0).max(255), z.number().int().min(0).max(255)]).parse(color);
    if (palette.reference && (input.settings.mode === "local" || input.marks.length > 0) && !input.marks.some(mark => mark.label === palette.label)) throw new Error(t(`${palette.label} 참조에 해당하는 위치를 원고에 표시해 주세요.`, `Mark the source position for reference ${palette.label}.`));
    if (palette.reference) validateStoryColorSourceOrigin(palette.reference);
  }
}
export function storyColorJobInputSources(snapshot: StoryColorSnapshot): readonly StoryColorSource[] { return [snapshot.source, ...snapshot.palettes.flatMap(palette => palette.reference ? [palette.reference] : []), ...(snapshot.firstAiReference ? [snapshot.firstAiReference] : [])]; }
export function assertStoryColorResultSource(result: StoryColorResult, snapshot: StoryColorSnapshot, artifactSha256?: string): void {
  const ai = snapshot.settings.mode === "ai";
  const origin = ai || snapshot.source.provenance?.origin === "ai-generated" ? "ai-generated" : "unknown";
  const output = storyColorAiOutput(snapshot.settings);
  if (ai && (result.aiOutput ?? "composite") !== output || !ai && (result.aiOutput !== undefined || result.depth !== undefined) || ai && (storyColorNeedsDepth(output) !== Boolean(result.depth) || result.depth && result.depth.artifactSha256 !== artifactSha256)) throw new Error(STORY_COLOR_ERROR_KEYS.receiptMismatch);
  if (result.sourceSha256 !== snapshot.source.sha256 || result.width !== snapshot.source.width || result.height !== snapshot.source.height || result.mode !== snapshot.settings.mode || result.provenance.origin !== origin || result.provenance.sourceSha256 !== (ai ? artifactSha256 : snapshot.source.sha256) || ai && !artifactSha256 || result.alignment !== (ai ? "provider-reference-crop-to-source" : "native-source") || (ai ? result.statistics !== null : !result.statistics?.painted)) throw new Error(t("실제 채색 결과의 원본·해상도·출처가 일치하지 않아요.", "The actual coloring result does not match the source, resolution or provenance."));
}
