import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

export const motionOperationIds = [
  "text-to-video", "image-to-video", "video-template", "transition", "reference-to-video",
  "multi-transition", "extend", "expand", "image-template", "upscale", "restyle", "lip-sync",
  "avatar", "sound-effect", "swap", "motion-control", "select-mask", "verify-audio",
] as const;
export type MotionOperation = typeof motionOperationIds[number];
export type MotionAssetKind = "video" | "image";
export interface MotionField {
  readonly name: string; readonly ko: string; readonly en: string;
  readonly type: "text" | "number" | "boolean" | "json" | "select";
  readonly required?: boolean; readonly choices?: readonly string[];
  readonly initial?: string; readonly hint?: readonly [string, string]; readonly maxLength?: number;
}
export interface MotionOperationDefinition {
  readonly id: MotionOperation; readonly ko: string; readonly en: string;
  readonly fields: readonly MotionField[]; readonly result: MotionAssetKind | "data";
}
const prompt: MotionField = { name: "prompt", ko: "장면·움직임 설명", en: "Scene and motion", type: "text", required: true };
const model: MotionField = { name: "model", ko: "생성 모델", en: "Generation model", type: "select", choices: ["v6", "c1", "v6-max"], initial: "v6", required: true };
const quality: MotionField = { name: "quality", ko: "생성 해상도", en: "Generation resolution", type: "select", choices: ["360p", "540p", "720p", "1080p"], initial: "720p", required: true };
const duration: MotionField = { name: "duration", ko: "영상 길이 (초)", en: "Duration (seconds)", type: "number", initial: "5", required: true };
const aspect: MotionField = { name: "aspect_ratio", ko: "화면 비율", en: "Aspect ratio", type: "select", choices: ["16:9", "9:16", "1:1", "4:3", "3:4", "2:3", "3:2", "21:9"], initial: "16:9", required: true };
const audio: MotionField = { name: "generate_audio_switch", ko: "소리 함께 생성", en: "Generate native audio", type: "boolean" };
const image: MotionField = { name: "img_id", ko: "이미지 ID", en: "Image ID", type: "number", required: true };
const uploadedVideo: MotionField = { name: "video_media_id", ko: "업로드한 영상 ID", en: "Uploaded video ID", type: "number" };
const generatedVideo: MotionField = { name: "source_video_id", ko: "생성 결과 영상 ID", en: "Generated video ID", type: "number" };
const sources = [uploadedVideo, generatedVideo] as const;
const audioId: MotionField = { name: "audio_media_id", ko: "음성 ID", en: "Audio ID", type: "number" };
const tts: readonly MotionField[] = [
  audioId,
  { name: "lip_sync_tts_speaker_id", ko: "TTS 화자 ID", en: "TTS speaker ID", type: "text" },
  { name: "lip_sync_tts_content", ko: "읽을 대사", en: "Text to speak", type: "text" },
];
const templateId: MotionField = { name: "template_id", ko: "템플릿 ID", en: "Template ID", type: "number", required: true };
const modernModel = { ...model, choices: ["v6", "c1"] };
export const MOTION_OPERATIONS: readonly MotionOperationDefinition[] = [
  { id: "text-to-video", ko: "글로 영상", en: "Text to video", result: "video", fields: [prompt, model, duration, quality, aspect, audio] },
  { id: "image-to-video", ko: "이미지 움직이기", en: "Animate image", result: "video", fields: [image, { ...prompt, maxLength: 2048 }, model, duration, quality, audio] },
  { id: "video-template", ko: "영상 효과", en: "Video effect", result: "video", fields: [templateId, image, { ...prompt, required: false, maxLength: 2048 }, { ...model, choices: ["v6"] }, duration, quality] },
  { id: "transition", ko: "시작·끝 장면", en: "First and last frame", result: "video", fields: [
    { ...image, name: "first_frame_img", ko: "시작 이미지 ID", en: "First image ID" },
    { ...image, name: "last_frame_img", ko: "끝 이미지 ID", en: "Last image ID" }, prompt, modernModel, duration, quality, audio,
  ] },
  { id: "reference-to-video", ko: "참조로 영상", en: "Reference video", result: "video", fields: [
    { name: "image_references", ko: "참조 이미지 목록", en: "Reference images", type: "json", required: true, hint: ['[{"img_id":실제 이미지 ID}]', '[{"img_id":an actual image ID}]'] },
    prompt, { ...model, choices: ["v6"] }, duration, quality, aspect,
  ] },
  { id: "multi-transition", ko: "여러 장면 전환", en: "Multiple transitions", result: "video", fields: [
    { name: "multi_transition", ko: "전환 프레임 목록", en: "Transition frames", type: "json", required: true, hint: ["각 구간에 실제 img_id, duration, prompt를 입력하세요. 마지막 duration은 0입니다.", "Use actual img_id, duration and prompt per segment; final duration is 0."] },
    { ...model, choices: ["v5"], initial: "v5" }, quality, { name: "motion_mode", ko: "움직임 모드", en: "Motion mode", type: "select", choices: ["normal"], initial: "normal", required: true },
  ] },
  { id: "extend", ko: "영상 이어 만들기", en: "Extend video", result: "video", fields: [...sources, prompt, { ...model, choices: ["v6"] }, duration, quality] },
  { id: "expand", ko: "영상 화면 확장", en: "Expand video", result: "video", fields: [...sources, { ...aspect, choices: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] }, { ...quality, choices: ["720p", "1080p"] }] },
  { id: "image-template", ko: "이미지 효과", en: "Image effect", result: "image", fields: [templateId, { name: "img_ids", ko: "이미지 ID 목록", en: "Image ID list", type: "json", required: true, hint: ['["실제 숫자 ID"]', '["actual numeric ID"]'] }] },
  { id: "upscale", ko: "영상 선명하게", en: "Upscale video", result: "video", fields: sources },
  { id: "restyle", ko: "영상 화풍", en: "Video style", result: "video", fields: [
    { ...uploadedVideo, required: true }, { name: "restyle_id", ko: "선택한 화풍 ID", en: "Selected style ID", type: "number" },
    { name: "restyle_prompt", ko: "직접 설명할 화풍", en: "Describe a custom style", type: "text" },
  ] },
  { id: "lip-sync", ko: "입 모양 맞추기", en: "Lip sync", result: "video", fields: [{ ...uploadedVideo, required: true }, ...tts] },
  { id: "avatar", ko: "말하는 인물", en: "Talking portrait", result: "video", fields: [image, { ...quality, choices: ["540p", "720p", "1080p"] }, ...tts] },
  { id: "sound-effect", ko: "영상 효과음", en: "Video sound", result: "video", fields: [
    { ...uploadedVideo, required: true }, { name: "sound_effect_content", ko: "효과음 설명", en: "Sound description", type: "text", required: true, maxLength: 2048 },
    { name: "original_sound_switch", ko: "원본 소리 유지", en: "Keep original sound", type: "boolean", initial: "true" },
  ] },
  { id: "swap", ko: "영상 피사체 교체", en: "Replace subject", result: "video", fields: [
    { ...uploadedVideo, required: true }, image,
    { name: "keyframe_id", ko: "확인한 키프레임 ID", en: "Confirmed keyframe ID", type: "number", required: true },
    { name: "mask_id", ko: "확인한 마스크 ID", en: "Confirmed mask ID", type: "text", required: true }, { ...quality, choices: ["360p", "540p", "720p"] },
  ] },
  { id: "motion-control", ko: "동작 옮기기", en: "Transfer motion", result: "video", fields: [{ ...uploadedVideo, required: true }, image, { ...quality, choices: ["360p", "540p", "720p"] }] },
  { id: "select-mask", ko: "교체 영역 찾기", en: "Find subject mask", result: "data", fields: [
    { ...uploadedVideo, required: true }, { name: "keyframe_id", ko: "키프레임 ID (0: 자동)", en: "Keyframe ID (0: automatic)", type: "number", initial: "0", required: true },
  ] },
  { id: "verify-audio", ko: "음성 입력 확인", en: "Verify audio", result: "data", fields: [{ ...audioId, required: true }] },
];
export function motionOperation(id: MotionOperation): MotionOperationDefinition {
  const result = MOTION_OPERATIONS.find((item) => item.id === id);
  if (!result) throw new Error("지원하지 않는 제작 방식이에요.");
  return result;
}
export function initialMotionFields(id: MotionOperation): Record<string, string> {
  return Object.fromEntries(motionOperation(id).fields.map((field) => [field.name, field.initial ?? (field.type === "boolean" ? "false" : "")]));
}
export function buildMotionPayload(id: MotionOperation, fields: Readonly<Record<string, string>>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const field of motionOperation(id).fields) {
    const value = fields[field.name]?.trim() ?? "";
    if (!value) {
      if (field.required) throw new Error(field.ko + "을(를) 입력해 주세요.");
      if (id === "video-template" && field.name === "prompt") result.prompt = "";
      continue;
    }
    if (field.type === "number") {
      if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(field.ko + "에 올바른 정수를 입력해 주세요.");
      if (Number(value) < (field.name === "keyframe_id" ? 0 : 1) || field.name === "duration" && Number(value) > 15) throw new Error(field.ko + "의 허용 범위를 확인해 주세요.");
      result[field.name] = Number(value);
    } else if (field.type === "boolean") {
      if (!["true", "false"].includes(value)) throw new Error("설정 값이 올바르지 않아요.");
      result[field.name] = value === "true";
    } else if (field.type === "select") {
      if (!field.choices?.includes(value)) throw new Error("지원되는 설정을 골라 주세요.");
      result[field.name] = value;
    } else if (field.type === "json") {
      if (value.length > 12_000) throw new Error("참조 목록이 너무 길어요.");
      const parsed: unknown = JSON.parse(value);
      const safeId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
      if (field.name === "image_references") {
        const references = z.array(z.object({ img_id: safeId, ref_name: z.string().min(1).max(64).regex(/^[^\s@]+$/u).optional(), type: z.enum(["subject", "background"]).optional() }).strict()).min(1).max(10).parse(parsed);
        const names = references.flatMap((reference) => reference.ref_name ? [reference.ref_name] : []);
        if (new Set(names).size !== names.length) throw new Error("참조 이름은 서로 달라야 해요.");
        result[field.name] = references;
      } else if (field.name === "img_ids") {
        result[field.name] = z.array(motionResourceIdSchema).min(1).max(16).parse(parsed);
      } else {
        const frames = z.array(z.object({ img_id: safeId, duration: z.number().int().min(0).max(15).optional(), prompt: z.string().max(2048).optional() }).strict()).min(2).max(16).parse(parsed);
        if (frames.some((frame, index) => index === frames.length - 1 ? (frame.duration ?? 0) !== 0 : (frame.duration ?? 0) <= 0)
          || frames.reduce((sum, frame) => sum + (frame.duration ?? 0), 0) > 30) throw new Error("전환 구간 합계는 30초 이내이며 마지막 프레임의 길이는 0이어야 해요.");
        if (frames.slice(0, -1).some((frame) => frame.prompt !== undefined && !frame.prompt.trim())) throw new Error("중간 프레임의 설명은 빈 값으로 보낼 수 없어요.");
        result[field.name] = frames;
      }
    } else {
      if (value.length > (field.maxLength ?? 5000) || value.includes("\u0000")) throw new Error(field.ko + "의 길이와 내용을 확인해 주세요.");
      if (["mask_id", "lip_sync_tts_speaker_id"].includes(field.name) && !/^[A-Za-z0-9_-]{1,128}$/u.test(value)) throw new Error(field.ko + "의 ID 형식을 확인해 주세요.");
      result[field.name] = value;
    }
  }
  if (["extend", "expand", "upscale"].includes(id) && Boolean(result.video_media_id) === Boolean(result.source_video_id)) throw new Error("업로드한 영상 ID와 생성 결과 ID 중 하나만 입력해 주세요.");
  if (id === "restyle" && Boolean(result.restyle_id) === Boolean(result.restyle_prompt)) throw new Error("목록의 화풍 ID 또는 직접 쓴 화풍 설명 중 하나를 사용해 주세요.");
  if (["lip-sync", "avatar"].includes(id)) {
    const uploaded = result.audio_media_id !== undefined;
    const speaker = result.lip_sync_tts_speaker_id !== undefined;
    const speech = result.lip_sync_tts_content !== undefined;
    if (uploaded ? speaker || speech : !speaker || !speech) throw new Error("음성 ID 또는 TTS 화자와 대사 중 한 방식을 사용해 주세요.");
    if (id === "avatar" && speech && typeof result.lip_sync_tts_content === "string" && (Array.from(result.lip_sync_tts_content).length < 30 || Array.from(result.lip_sync_tts_content).length > 200)) throw new Error("말하는 인물의 대사는 30자 이상, 200자 이하여야 해요.");
  }
  return result;
}
export function validatedMotionPayload(operation: MotionOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const definition = motionOperation(operation);
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(payload)) {
    const field = definition.fields.find((item) => item.name === name);
    if (!field || field.type === "number" && typeof value !== "number" || field.type === "boolean" && typeof value !== "boolean"
      || ["text", "select"].includes(field.type) && typeof value !== "string" || field.type === "json" && !Array.isArray(value)) throw new Error("제작 설정의 형식이 올바르지 않아요.");
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    if (serialized === undefined) throw new Error("제작 설정의 형식이 올바르지 않아요.");
    values[name] = serialized;
  }
  return buildMotionPayload(operation, values);
}
const scopeIdentity = z.string().min(1).max(200).refine((value) => value === value.trim() && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value));
const scopeParts = z.tuple([scopeIdentity.refine((value) => value !== "local"), scopeIdentity, z.string().regex(/^[a-f0-9]{64}$/u)]);
export function motionScopeParts(scope: string): z.infer<typeof scopeParts> {
  const parts = scopeParts.parse(JSON.parse(scope));
  if (scope !== JSON.stringify(parts)) throw new Error("제작 기록의 범위가 올바르지 않아요.");
  return parts;
}
export const motionScopeSchema = z.string().max(1024).refine((value) => { try { motionScopeParts(value); return true; } catch { return false; } }, "로그인한 계정·작품·키의 제작 범위가 필요해요.");
export const motionResourceIdSchema = z.string().regex(/^[1-9]\d{0,19}$/u).refine((value) => /^[1-9]\d{0,19}$/u.test(value) && BigInt(value) <= BigInt("18446744073709551615"));
export function motionScope(ownerId: string, projectId: string, key: string): string {
  if (!key.trim() || key.length > 512 || /[\r\n]/u.test(key)) throw new Error("API 키를 확인해 주세요.");
  return JSON.stringify(scopeParts.parse([ownerId, projectId, sha256HexPortable(new TextEncoder().encode(key.trim()))]));
}
export function motionInputFingerprint(operation: MotionOperation, payload: Record<string, unknown>): string {
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([operation, payload])));
}
export const motionArtifactSchema = z.object({
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(64 * 1024 * 1024),
  mime: z.enum(["video/mp4", "video/webm", "image/png", "image/jpeg", "image/webp"]), name: z.string().regex(/^[A-Za-z0-9_.-]{1,180}$/u),
}).strict();
export const motionJobSchema = z.object({
  id: z.string().uuid(), scope: motionScopeSchema, operation: z.enum(motionOperationIds),
  kind: z.enum(["video", "image"]), payload: z.record(z.string(), z.unknown()),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  state: z.enum(["submission-unknown", "rejected", "queued", "running", "ready", "completed", "failed", "blocked"]),
  providerId: motionResourceIdSchema.optional(), recovered: z.boolean().optional(),
  artifact: motionArtifactSchema.optional(),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (motionOperation(value.operation).result !== value.kind) context.addIssue({ code: "custom", message: "제작 방식과 결과 종류가 달라요." });
  if (value.fingerprint !== motionInputFingerprint(value.operation, value.payload)) context.addIssue({ code: "custom", message: "저장된 입력 지문이 달라요." });
  if (value.state === "completed" && !value.artifact) context.addIssue({ code: "custom", message: "저장한 원본 없는 완료 기록이에요." });
  if (value.artifact && !value.artifact.mime.startsWith(value.kind + "/")) context.addIssue({ code: "custom", message: "원본의 미디어 종류가 달라요." });
  if (!["submission-unknown", "rejected"].includes(value.state) && !value.providerId) context.addIssue({ code: "custom", message: "공급자 작업 ID가 없어요." });
  if (Object.keys(value.payload).some((key) => !motionOperation(value.operation).fields.some((field) => field.name === key))) context.addIssue({ code: "custom", message: "기록에 알 수 없는 입력 항목이 있어요." });
  if (JSON.stringify(value.payload).length > 24_000) context.addIssue({ code: "custom", message: "요청 기록이 너무 커요." });
  try { validatedMotionPayload(value.operation, value.payload); } catch { context.addIssue({ code: "custom", message: "기록의 제작 입력 형식이 올바르지 않아요." }); }
});
export type MotionJob = z.infer<typeof motionJobSchema>;

