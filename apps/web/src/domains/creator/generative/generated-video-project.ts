import { z } from "zod";
import { studioMediaProvenanceSchema } from "../media-provenance/studio-media-provenance";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { validateLipSyncAudio } from "../animation/lip-sync-model";
import { GENERATED_VIDEO_AUDIO_LIMITS, generatedVideoAudioSourcePcmBytes, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import type { GeneratedVideoCaption } from "./generated-video-captions";
import { COMPATIBLE_GENERATED_VIDEO_OUTPUT, DEFAULT_GENERATED_VIDEO_OUTPUT, normalizeGeneratedVideoOutput, type GeneratedVideoOutputSettings } from "./generated-video-output";
import { GENERATED_VIDEO_LIMITS, validateGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";

export const videoProjectText = (ko: string, en: string): string => translateBilingualPair("studio.videoProject", ko, en);
export const GENERATED_VIDEO_PROJECT_LIMITS = Object.freeze({ maxMetadataChars: 256 * 1024, maxMediaBytes: 608 * 1024 * 1024 });
export interface GeneratedVideoProjectScope { readonly ownerId: string; readonly projectId: string }
export interface GeneratedVideoProject {
  readonly clips: readonly EditableGeneratedClip[];
  readonly audioTracks: readonly GeneratedVideoAudioTrack[];
  readonly captions: readonly GeneratedVideoCaption[];
  readonly includeAudio: boolean;
  readonly includeSourceAudio: boolean;
  readonly sourceAudioVolumes?: Readonly<Record<string, number>>;
  /** 생략된 이전 호출은 832×480으로 정규화한다. 새 프로젝트는 명시적으로 720p를 선택한다. */
  readonly outputSettings?: GeneratedVideoOutputSettings;
}
export interface GeneratedVideoProjectReceipt {
  readonly revision: string;
  readonly savedAtIso: string;
  readonly cleanupPending?: boolean;
}
export interface LoadedGeneratedVideoProject extends GeneratedVideoProjectReceipt { readonly value: GeneratedVideoProject }
export type GeneratedVideoProjectErrorCode = "invalid" | "corrupt" | "missing-media" | "conflict" | "write-unverified";
export class GeneratedVideoProjectError extends Error {
  constructor(readonly code: GeneratedVideoProjectErrorCode, message: string, options?: ErrorOptions) { super(message, options); this.name = "GeneratedVideoProjectError"; }
}

const identity = z.string().min(1).max(240).refine((value) => value.trim().length > 0);
export const generatedVideoProjectScopeSchema = z.object({ ownerId: identity, projectId: identity }).strict();
export const generatedVideoProjectAssetSchema = z.object({
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().min(1).max(GENERATED_VIDEO_LIMITS.maxSourceBytes), mime: z.string().min(1).max(128),
}).strict();
const source = z.object({ durationSec: z.number().finite().positive().max(30.001), width: z.number().int().min(1).max(8192), height: z.number().int().min(1).max(8192), mimeType: z.enum(["video/mp4", "video/webm"]) }).strict()
  .refine((value) => value.width * value.height <= 16_777_216);
const edit = z.object({
  startSec: z.number().finite().min(0), endSec: z.number().finite().positive(), speed: z.number().finite().min(0.25).max(4),
  reverse: z.boolean(), fadeInSec: z.number().finite().min(0), fadeOutSec: z.number().finite().min(0),
  transitionIn: z.enum(["cut", "crossfade"]).optional(), transitionSec: z.number().finite().min(0).optional(),
  gapBeforeSec: z.number().finite().min(0).max(240).optional(),
}).strict();
const clipFields = { id: identity, name: z.string().min(1).max(1024), caption: z.string().max(100), source, edit, provenance: studioMediaProvenanceSchema.optional() };
const audioFields = {
  id: identity, name: z.string().min(1).max(1024), durationSec: z.number().finite().positive().max(180),
  timelineStartSec: z.number().finite().min(0).max(240), sourceStartSec: z.number().finite().min(0).max(180),
  sourceEndSec: z.number().finite().positive().max(180), volume: z.number().finite().min(0).max(2), provenance: studioMediaProvenanceSchema.optional(),
};
const caption = z.object({ id: identity, startSec: z.number().finite().min(0).max(240), endSec: z.number().finite().positive().max(240), text: z.string().refine((text) => !!text.trim() && [...text].length <= 100) }).strict();
const optionsFields = {
  captions: z.array(caption).max(32), includeAudio: z.boolean(), includeSourceAudio: z.boolean(),
  sourceAudioVolumes: z.record(identity, z.number().finite().min(0).max(2)).refine((value) => Object.keys(value).length <= 64).optional(),
};
const clip = z.object({ ...clipFields, blob: z.instanceof(Blob) }).strict();
const audio = z.object({ ...audioFields, blob: z.instanceof(Blob), sampleRate: z.number().int().min(8000).max(192000), channels: z.array(z.instanceof(Float32Array)).min(1).max(2) }).strict();
const outputSettingsSchema = z.union([
  z.object({ mode: z.literal("compatibility") }).strict(),
  z.object({ mode: z.literal("preset"), aspectRatio: z.enum(["16:9", "9:16", "1:1"]), resolution: z.enum(["720p", "1080p"]) }).strict(),
]);
const liveSchema = z.object({ clips: z.array(clip).max(8), audioTracks: z.array(audio).max(4), ...optionsFields,
  outputSettings: outputSettingsSchema.optional().transform(normalizeGeneratedVideoOutput),
}).strict();
const storedFields = {
  scope: generatedVideoProjectScopeSchema, revision: z.string().min(1).max(96), savedAtIso: z.string().datetime(),
  clips: z.array(z.object({ ...clipFields, asset: generatedVideoProjectAssetSchema }).strict()).max(8),
  audioTracks: z.array(z.object({ ...audioFields, asset: generatedVideoProjectAssetSchema }).strict()).max(4), ...optionsFields,
};
/** 이전 문서는 읽을 때만 명시적으로 이관한다. 원본 저장 바이트는 다음 사용자 저장 전까지 바꾸지 않는다. */
export const generatedVideoStoredProjectSchema = z.union([
  z.object({ schemaVersion: z.literal(2), ...storedFields, outputSettings: outputSettingsSchema }).strict(),
  z.object({ schemaVersion: z.literal(1), ...storedFields }).strict(),
]).transform((record) => record.schemaVersion === 1
  ? { ...record, schemaVersion: 2 as const, outputSettings: COMPATIBLE_GENERATED_VIDEO_OUTPUT }
  : record);
export type GeneratedVideoProjectAsset = z.infer<typeof generatedVideoProjectAssetSchema>;
export type StoredGeneratedVideoProject = z.infer<typeof generatedVideoStoredProjectSchema>;

/** 구분자를 포함한 ID도 다른 계정·프로젝트 키와 충돌하지 않는다. */
export function generatedVideoProjectScopeKey(scope: GeneratedVideoProjectScope): string {
  const parsed = generatedVideoProjectScopeSchema.parse(scope);
  return JSON.stringify([parsed.ownerId, parsed.projectId]);
}
export function emptyGeneratedVideoProject(): GeneratedVideoProject {
  return { clips: [], audioTracks: [], captions: [], includeAudio: false, includeSourceAudio: false, outputSettings: DEFAULT_GENERATED_VIDEO_OUTPUT };
}
export function isEmptyGeneratedVideoProject(value: GeneratedVideoProject): boolean {
  const unchangedOutput = value.outputSettings === undefined || JSON.stringify(normalizeGeneratedVideoOutput(value.outputSettings)) === JSON.stringify(DEFAULT_GENERATED_VIDEO_OUTPUT);
  return unchangedOutput && !value.clips.length && !value.audioTracks.length && !value.captions.length && !value.includeAudio && !value.includeSourceAudio && !Object.keys(value.sourceAudioVolumes ?? {}).length;
}
function uniqueIds(values: readonly { readonly id: string }[]): void {
  if (new Set(values.map((value) => value.id)).size !== values.length) throw new GeneratedVideoProjectError("invalid", videoProjectText("저장할 편집 항목 ID가 중복됐어요.", "The editing items contain duplicate IDs."));
}
function validateMetadata(value: Pick<StoredGeneratedVideoProject, "clips" | "audioTracks" | "captions"> | GeneratedVideoProject): void {
  uniqueIds(value.clips); uniqueIds(value.audioTracks); uniqueIds(value.captions);
  for (const item of value.clips) validateGeneratedVideoEdit(item.edit, item.source.durationSec);
  for (const item of value.audioTracks) if (item.sourceEndSec <= item.sourceStartSec || item.sourceEndSec > item.durationSec + 1e-9) throw new GeneratedVideoProjectError("invalid", videoProjectText("오디오 원본 구간이 올바르지 않아 저장할 수 없어요.", "The audio source range is invalid and cannot be saved."));
  for (const item of value.captions) if (item.endSec <= item.startSec) throw new GeneratedVideoProjectError("invalid", videoProjectText("자막 끝은 시작보다 늦어야 해요.", "A caption must end after it starts."));
}
/** 미완성 전체 배치도 보관한다. 인접 전환·출력 끝·자막 겹침 검증은 출력 시 수행한다. */
export function snapshotGeneratedVideoProject(input: GeneratedVideoProject): GeneratedVideoProject {
  const value = liveSchema.parse(input); validateMetadata(value);
  let bytes = 0; const blobs = new Set<Blob>();
  for (const item of [...value.clips, ...value.audioTracks]) {
    const limit = "edit" in item ? GENERATED_VIDEO_LIMITS.maxSourceBytes : GENERATED_VIDEO_AUDIO_LIMITS.maxFileBytes;
    if (!item.blob.size || item.blob.size > limit) throw new GeneratedVideoProjectError("invalid", videoProjectText("원본 미디어 파일이 저장 한도를 넘거나 비어 있어요.", "An original media file is empty or exceeds its storage limit."));
    if (!blobs.has(item.blob)) { blobs.add(item.blob); bytes += item.blob.size; }
  }
  if (bytes > GENERATED_VIDEO_PROJECT_LIMITS.maxMediaBytes) throw new GeneratedVideoProjectError("invalid", videoProjectText("프로젝트 원본 합계가 608MiB를 넘어요.", "The project's original media exceed 608 MiB."));
  for (const item of value.audioTracks) validateLipSyncAudio(item);
  if (generatedVideoAudioSourcePcmBytes(value.audioTracks) > GENERATED_VIDEO_AUDIO_LIMITS.maxSourcePcmBytes) throw new GeneratedVideoProjectError("invalid", videoProjectText("해독한 오디오 합계가 128MiB를 넘어요.", "The decoded audio exceed 128 MiB."));
  return value;
}
export function parseStoredGeneratedVideoProject(input: unknown): StoredGeneratedVideoProject {
  const value = generatedVideoStoredProjectSchema.parse(input); validateMetadata(value);
  const assets = new Map<string, GeneratedVideoProjectAsset>();
  for (const item of [...value.clips, ...value.audioTracks]) {
    const prior = assets.get(item.asset.hash);
    if (prior && prior.bytes !== item.asset.bytes) throw new GeneratedVideoProjectError("corrupt", videoProjectText("동일 원본의 저장 크기가 서로 달라요.", "Stored sizes for the same source do not match."));
    if (item.provenance?.sourceSha256 && item.provenance.sourceSha256 !== item.asset.hash.slice(7)) throw new GeneratedVideoProjectError("corrupt", videoProjectText("원본 해시와 생성 출처 기록이 서로 달라요.", "The source hash differs from its generation record."));
    assets.set(item.asset.hash, item.asset);
  }
  for (const item of value.clips) if (item.asset.mime !== item.source.mimeType) throw new GeneratedVideoProjectError("corrupt", videoProjectText("영상 원본 형식이 저장 정보와 달라요.", "The video source format does not match its stored metadata."));
  if (value.audioTracks.some((item) => item.asset.bytes > GENERATED_VIDEO_AUDIO_LIMITS.maxFileBytes) || [...assets.values()].reduce((sum, item) => sum + item.bytes, 0) > GENERATED_VIDEO_PROJECT_LIMITS.maxMediaBytes) throw new GeneratedVideoProjectError("corrupt", videoProjectText("저장한 미디어 크기가 프로젝트 한도를 넘어요.", "Stored media exceed the project size limit."));
  return value;
}
const blobIds = new WeakMap<Blob, number>(); let nextBlobId = 0;
function blobId(blob: Blob): number { const known = blobIds.get(blob); if (known !== undefined) return known; const id = ++nextBlobId; blobIds.set(blob, id); return id; }
/** 비동기 결과를 현재 편집과 대조하는 토큰이며 파일의 암호학적 해시는 CAS가 계산한다. */
export function generatedVideoProjectFingerprint(value: GeneratedVideoProject): string {
  return JSON.stringify({ clips: value.clips.map(({ blob, ...item }) => ({ ...item, blob: blobId(blob) })), audioTracks: value.audioTracks.map(({ blob, channels: _channels, ...item }) => ({ ...item, blob: blobId(blob) })),
    outputSettings: normalizeGeneratedVideoOutput(value.outputSettings), captions: value.captions, includeAudio: value.includeAudio, includeSourceAudio: value.includeSourceAudio, sourceAudioVolumes: Object.entries(value.sourceAudioVolumes ?? {}).sort(([a], [b]) => a.localeCompare(b)) }, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
    return item;
  });
}
