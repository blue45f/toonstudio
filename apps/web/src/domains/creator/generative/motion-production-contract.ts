import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { resolveJosa } from "@/shared/lib/resolve-josa";

export const motionOperationIds = [
  "text-to-video", "image-to-video", "video-template", "transition", "reference-to-video",
  "multi-transition", "extend", "expand", "image-template", "upscale", "restyle", "lip-sync",
  "avatar", "sound-effect", "vibe-mv", "real-estate-agent", "swap", "motion-control", "select-mask", "verify-audio",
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
const multiClip: MotionField = { name: "generate_multi_clip_switch", ko: "여러 컷으로 생성", en: "Generate multiple clips", type: "boolean", initial: "" };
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
// 음악 영상의 스타일·가사 형식은 일반 참조 영상과 다르다. 공개 VibeMV 문서 5.2~5.5 기준.
const musicVideoFields: readonly MotionField[] = [
  { ...audioId, ko: "음악 ID", en: "Music ID", required: true, hint: ["10초에서 6분 사이의 음악을 업로드하거나 이 계정의 오디오 ID를 입력하세요.", "Upload 10 seconds to 6 minutes of music or enter an audio ID from this account."] },
  { name: "music_style", ko: "음악 장르", en: "Music genre", type: "select", choices: ["Pop", "Rock", "Hip Hop", "R&B", "Jazz", "Reggae", "Country", "Folk", "Electronic", "Classical", "Soul", "Funk", "Metal", "Ambient", "Others"] },
  { name: "mv_style", ko: "영상 스타일", en: "Visual style", type: "select", choices: ["Custom", "Cinematic", "Lo-fi", "Dreamscape", "Woolen Felt", "Candy", "Golden Age", "Voxel", "Retro Game", "Claymation", "Woodland Tale", "Impressionism", "Decadence", "Futuristic", "Chromatic Clash", "Holiday"],
    hint: ["Custom을 선택하면 인물 또는 스타일 이미지 한 장 이상이 필요해요.", "Custom requires a character or style image."] },
  { ...aspect, choices: ["16:9", "9:16", "1:1", "4:3", "3:4"] }, { ...quality, choices: ["720p", "1080p"] },
  { name: "image_references", ko: "인물 이미지", en: "Character image", type: "json" },
  { name: "style_img_references", ko: "스타일 이미지", en: "Style image", type: "json", hint: ["스타일 이미지를 추가하면 Custom으로 전환해요.", "Adding a style image selects Custom."] },
  { name: "lyric_text", ko: "가사", en: "Lyrics", type: "text", maxLength: 5000 },
  { name: "lyric_timestamp", ko: "단어별 가사 시간 (JSON)", en: "Timed lyrics (JSON)", type: "json", maxLength: 65_536,
    hint: ['일반 가사보다 우선합니다. 초 단위 예시 {"words":[{"word":"안녕","start":0,"end":1.5}]}', 'Overrides plain lyrics. Example in seconds {"words":[{"word":"Hello","start":0,"end":1.5}]}'] },
  { name: "caption_switch", ko: "가사 자막 표시", en: "Show lyric captions", type: "boolean" },
  { name: "lip_sync_switch", ko: "노래에 입 모양 맞추기", en: "Lip sync to vocals", type: "boolean", hint: ["보컬이 있는 음악에만 사용하세요.", "Use only with vocal tracks."] },
];
export const MOTION_OPERATIONS: readonly MotionOperationDefinition[] = [
  { id: "text-to-video", ko: "글로 영상", en: "Text to video", result: "video", fields: [prompt, model, duration, quality, aspect, audio, multiClip] },
  { id: "image-to-video", ko: "이미지 움직이기", en: "Animate image", result: "video", fields: [image, { ...prompt, maxLength: 2048 }, model, duration, quality, audio, multiClip] },
  { id: "video-template", ko: "영상 효과", en: "Video effect", result: "video", fields: [templateId, { ...image, required: false },
    { name: "img_ids", ko: "이미지 ID 목록", en: "Image ID list", type: "json", hint: ["템플릿에 맞게 단일 ID 또는 숫자 목록 [12, 34] 중 하나만 사용하세요. 목록에는 최대 16장까지 추가할 수 있어요.", "Use a single ID or a list [12, 34] to match your template. Lists support up to 16 images."] },
    { ...prompt, required: false, maxLength: 2048 }, { ...model, choices: ["v6", "c1", "v5.6", "v5"] }, duration, quality] },
  { id: "transition", ko: "시작·끝 장면", en: "First and last frame", result: "video", fields: [
    { ...image, name: "first_frame_img", ko: "시작 이미지 ID", en: "First image ID" },
    { ...image, name: "last_frame_img", ko: "끝 이미지 ID", en: "Last image ID" }, prompt, modernModel, duration, quality, audio,
  ] },
  { id: "reference-to-video", ko: "참조로 영상", en: "Reference video", result: "video", fields: [
    { name: "image_references", ko: "참조 이미지 목록", en: "Reference images", type: "json", hint: ['이미지 최대 10장 또는 영상을 추가하세요. 예시 [{"img_id":12,"ref_name":"주인공"}]', 'Add up to 10 images or a video. Example [{"img_id":12,"ref_name":"hero"}]'] },
    { name: "video_references", ko: "참조 영상 목록", en: "Reference videos", type: "json", hint: ['최대 2개까지 추가하면 V6 Omni와 길이 0이 적용돼요. 예시 [{"source_video_id":34},{"video_media_id":56}]', 'Up to 2 videos. Sets V6 Omni and duration 0. Example [{"source_video_id":34},{"video_media_id":56}]'] },
    prompt, { ...model, choices: ["v6"] }, { name: "reference_mode", ko: "참조 방식", en: "Reference mode", type: "select", choices: ["omni"] },
    duration, quality, { ...aspect, choices: [...(aspect.choices ?? []), "auto"] }, { ...audio, initial: "" },
  ] },
  { id: "multi-transition", ko: "여러 장면 전환", en: "Multiple transitions", result: "video", fields: [
    { name: "multi_transition", ko: "전환 프레임 목록", en: "Transition frames", type: "json", required: true, hint: ["각 구간에 실제 img_id, duration, prompt를 입력하세요. 마지막 duration은 0입니다.", "Use actual img_id, duration and prompt per segment; final duration is 0."] },
    { ...model, choices: ["v5"], initial: "v5" }, quality, { name: "motion_mode", ko: "움직임 모드", en: "Motion mode", type: "select", choices: ["normal", "fast"], initial: "normal", required: true },
  ] },
  { id: "extend", ko: "영상 이어 만들기", en: "Extend video", result: "video", fields: [...sources, prompt, { ...model, choices: ["v6"] }, duration, quality] },
  { id: "expand", ko: "영상 화면 확장", en: "Expand video", result: "video", fields: [...sources, { ...aspect, choices: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] }, { ...quality, choices: ["720p", "1080p"] }] },
  { id: "image-template", ko: "이미지 효과", en: "Image effect", result: "image", fields: [templateId, { name: "img_ids", ko: "이미지 ID 목록", en: "Image ID list", type: "json", required: true, hint: ['["실제 숫자 ID"]', '["actual numeric ID"]'] }] },
  { id: "upscale", ko: "영상 선명하게", en: "Upscale video", result: "video", fields: sources },
  { id: "restyle", ko: "영상 화풍", en: "Video style", result: "video", fields: [
    ...sources, { name: "restyle_id", ko: "선택한 화풍 ID", en: "Selected style ID", type: "number" },
    { name: "restyle_prompt", ko: "직접 설명할 화풍", en: "Describe a custom style", type: "text" },
  ] },
  { id: "lip-sync", ko: "입 모양 맞추기", en: "Lip sync", result: "video", fields: [...sources, ...tts] },
  { id: "avatar", ko: "말하는 인물", en: "Talking portrait", result: "video", fields: [image, quality, ...tts] },
  { id: "vibe-mv", ko: "뮤직비디오", en: "Music video", result: "video", fields: musicVideoFields },
  { id: "real-estate-agent", ko: "부동산 투어", en: "Property tour", result: "video", fields: [
    { ...prompt, ko: "매물 소개", en: "Property description", maxLength: 2048, hint: ["주소 링크를 제외하고 매물 특징을 직접 작성하세요.", "Describe the property without listing URLs."] },
    { name: "img_references", ko: "매물 사진 목록", en: "Property photos", type: "json", required: true,
      hint: ['사진을 한 장씩 추가하거나 [{"img_id":12}] 형식으로 총 5장을 입력하세요.', 'Upload one photo at a time or enter exactly five photos in the format [{"img_id":12}].'] },
    { name: "lip_sync_tts_speaker_id", ko: "TTS 화자 ID", en: "TTS speaker ID", type: "text", required: true,
      hint: ["아래 화자 목록에서 영어 음성을 선택하세요.", "Choose an English voice from the speaker catalog below."] },
  ] },
  { id: "sound-effect", ko: "영상 효과음", en: "Video sound", result: "video", fields: [
    ...sources, { name: "sound_effect_content", ko: "효과음 설명", en: "Sound description", type: "text", maxLength: 2048, hint: ["비워 두면 영상에 맞는 효과음을 생성해요.", "Leave blank to generate sound from the video."] },
    { name: "original_sound_switch", ko: "원본 소리 유지", en: "Keep original sound", type: "boolean", initial: "true" },
  ] },
  { id: "swap", ko: "영상 피사체 교체", en: "Replace subject", result: "video", fields: [
    ...sources, image,
    { name: "keyframe_id", ko: "확인한 키프레임 ID", en: "Confirmed keyframe ID", type: "number", required: true },
    { name: "mask_id", ko: "확인한 마스크 ID", en: "Confirmed mask ID", type: "text", required: true }, { ...quality, choices: ["360p", "540p", "720p"] },
  ] },
  { id: "motion-control", ko: "동작 옮기기", en: "Transfer motion", result: "video", fields: [...sources, image, { ...quality, choices: ["360p", "540p", "720p"] }] },
  { id: "select-mask", ko: "교체 영역 찾기", en: "Find subject mask", result: "data", fields: [
    ...sources, { name: "keyframe_id", ko: "키프레임 ID (0: 자동)", en: "Keyframe ID (0: automatic)", type: "number", initial: "0", required: true },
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
const safeId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const referenceName = z.string().regex(/^[^\s@]+$/u).refine((name) => !name.includes("\u0000") && Array.from(name).length <= 64).optional();
const imageList = z.array(z.object({ img_id: safeId, ref_name: referenceName, type: z.enum(["subject", "background"]).optional() }).strict()).min(1).max(10);
const videoList = z.array(z.object({ video_media_id: safeId.optional(), source_video_id: safeId.optional(), ref_name: referenceName }).strict()
  .refine((item) => Boolean(item.video_media_id) !== Boolean(item.source_video_id))).min(1).max(2);
const musicImageList = z.array(z.object({
  img_id: safeId, ref_name: z.string().refine((name) => Boolean(name.trim()) && !name.includes("\u0000") && Array.from(name).length <= 64).optional(),
}).strict()).length(1);
const lyricTime = z.number().finite().min(0).max(360);
const timedLyrics = z.object({ words: z.array(z.object({
  word: z.string().refine((word) => Boolean(word.trim()) && !word.includes("\u0000")), start: lyricTime, end: lyricTime,
}).strict()).min(1).max(5000) }).strict().refine(({ words }) => {
  let count = 0; let lastEnd = 0;
  for (const { word, start, end } of words) {
    count += Array.from(word).length;
    if (count >= 5000 || start < lastEnd || end <= start) return false;
    lastEnd = end;
  }
  return true;
});
/** 미리듣기와 전송이 같은 단어 시간 규칙을 사용한다. 미완성 입력은 로컬에서만 처리한다. */
export function motionMusicCaptions(plain: string, timing: string) {
  const time = (second: number) => new Date(Math.round(second * 1000)).toISOString().slice(11, 23);
  const escapeCue = (text: string) => text.replace(/\s+/gu, " ").trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  let words: z.infer<typeof timedLyrics>["words"] = [];
  if (timing.trim() && timing.length <= 65_536) {
    try { words = timedLyrics.parse(JSON.parse(timing)).words; }
    catch { /* 입력 중에는 일반 가사를 표시하고 제출 전에 다시 검사한다. */ }
  }
  if (!words.length && plain.trim()) words = [{ word: plain, start: 0, end: 360 }];
  const cues = words.map(({ word, start, end }) => time(start) + " --> " + time(end) + "\n" + escapeCue(word));
  const text = words.map(({ word }) => word).join(" ");
  const vtt = "WEBVTT\n\n" + cues.join("\n\n") + "\n";
  return { text, src: "data:text/vtt;charset=utf-8," + encodeURIComponent(new TextDecoder().decode(new TextEncoder().encode(vtt))) };
}
function parseUploadList(operation: MotionOperation, name: string, parsed: unknown) {
  if (name === "img_ids") return z.array(operation === "image-template" ? motionResourceIdSchema : safeId).min(1).max(16).parse(parsed);
  if (operation === "vibe-mv") return musicImageList.parse(parsed);
  if (operation === "real-estate-agent") return z.array(z.object({ img_id: safeId }).strict()).min(1).max(5).parse(parsed);
  if (name === "video_references") return videoList.parse(parsed);
  return imageList.parse(parsed);
}
/** 업로드 전 기존 목록을 검증한다. 원본을 덮거나 큰 ID를 반올림한 뒤 저장하지 않는다. */
export function prepareMotionUpload(operation: MotionOperation, name: string, value: string): (id: string) => string {
  const stringId = operation === "image-template" && name === "img_ids";
  if (!["img_ids", "img_references", "image_references", "style_img_references", "video_references"].includes(name)) {
    return (id) => String(safeId.parse(Number(motionResourceIdSchema.parse(id))));
  }
  const previous = value.trim() ? parseUploadList(operation, name, JSON.parse(value)) : [];
  const limit = name === "img_ids" ? 16 : name === "img_references" ? 5 : operation === "vibe-mv" ? 1 : name === "video_references" ? 2 : 10;
  if (previous.length >= limit) throw new Error("목록이 가득 찼어요.");
  return (id) => {
    motionResourceIdSchema.parse(id);
    const item = stringId ? id : safeId.parse(Number(id));
    const entry = name === "img_ids" ? item : name === "video_references" ? { video_media_id: item } : { img_id: item };
    return JSON.stringify([...previous, entry]);
  };
}
export function supportsMotionMultiClip(operation: MotionOperation, model: string | undefined) {
  return operation === "text-to-video" ? model === "v6" || model === "v6-max" : operation === "image-to-video" && model === "v6";
}
export function buildMotionPayload(id: MotionOperation, fields: Readonly<Record<string, string>>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const referenceNames = new Set<string>();
  for (const field of motionOperation(id).fields) {
    const value = fields[field.name]?.trim() ?? "";
    if (!value) {
      if (field.required) throw new Error(resolveJosa(field.ko + "을(를) 입력해 주세요."));
      if (id === "video-template" && field.name === "prompt") result.prompt = "";
      continue;
    }
    if (field.type === "number") {
      if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(field.ko + "에 올바른 정수를 입력해 주세요.");
      const zeroAllowed = field.name === "keyframe_id" || id === "reference-to-video" && field.name === "duration" && result.video_references !== undefined;
      if (Number(value) < (zeroAllowed ? 0 : 1) || field.name === "duration" && Number(value) > 15) throw new Error(field.ko + "의 허용 범위를 확인해 주세요.");
      result[field.name] = Number(value);
    } else if (field.type === "boolean") {
      if (!["true", "false"].includes(value)) throw new Error("설정 값이 올바르지 않아요.");
      result[field.name] = value === "true";
    } else if (field.type === "select") {
      if (!field.choices?.includes(value)) throw new Error("지원되는 설정을 골라 주세요.");
      result[field.name] = value;
    } else if (field.type === "json") {
      if (value.length > (field.maxLength ?? 12_000)) throw new Error("입력한 JSON이 너무 길어요.");
      const parsed: unknown = JSON.parse(value);
      if (field.name === "lyric_timestamp") {
        result[field.name] = timedLyrics.parse(parsed);
      } else if (field.name === "multi_transition") {
        const frames = z.array(z.object({ img_id: safeId, duration: z.number().int().min(0).max(15).optional(), prompt: z.string().max(2048).optional() }).strict()).min(2).max(16).parse(parsed);
        if (frames.some((frame, index) => index === frames.length - 1 ? (frame.duration ?? 0) !== 0 : (frame.duration ?? 0) <= 0)
          || frames.reduce((sum, frame) => sum + (frame.duration ?? 0), 0) > 120) throw new Error("전환 구간 합계는 120초 이내이며 마지막 프레임의 길이는 0이어야 해요.");
        if (frames.slice(0, -1).some((frame) => frame.prompt !== undefined && !frame.prompt.trim())) throw new Error("중간 프레임의 설명은 빈 값으로 보낼 수 없어요.");
        result[field.name] = frames;
      } else {
        const entries = parseUploadList(id, field.name, parsed);
        if (id === "reference-to-video") for (const entry of entries) {
          if (typeof entry !== "object" || !("ref_name" in entry) || !entry.ref_name) continue;
          if (referenceNames.has(entry.ref_name)) throw new Error("이미지와 영상의 참조 이름은 서로 달라야 해요.");
          referenceNames.add(entry.ref_name);
        }
        result[field.name] = entries;
      }
    } else {
      if (Array.from(value).length > (field.maxLength ?? 5000) || value.includes("\u0000")) throw new Error(field.ko + "의 길이와 내용을 확인해 주세요.");
      if (["mask_id", "lip_sync_tts_speaker_id"].includes(field.name) && !/^[A-Za-z0-9_-]{1,128}$/u.test(value)) throw new Error(field.ko + "의 ID 형식을 확인해 주세요.");
      result[field.name] = value;
    }
  }
  if (result.generate_multi_clip_switch && !supportsMotionMultiClip(id, fields.model)) throw new Error("이 모델에서는 여러 컷을 생성할 수 없어요.");
  if (motionOperation(id).fields.includes(generatedVideo) && Boolean(result.video_media_id) === Boolean(result.source_video_id)) throw new Error("업로드한 영상 ID와 생성 결과 ID 중 하나만 입력해 주세요.");
  if (id === "video-template" && Boolean(result.img_id) === Boolean(result.img_ids)) throw new Error("단일 이미지 ID 또는 이미지 ID 목록 중 하나만 입력해 주세요.");
  if (id === "real-estate-agent") {
    if (!Array.isArray(result.img_references) || result.img_references.length !== 5) throw new Error("매물 사진 5장이 필요해요.");
    if (typeof result.prompt !== "string" || /https?:\/\/|\bwww\./iu.test(result.prompt)) throw new Error("매물 정보에는 웹 주소를 제외해 주세요.");
  }
  if (id === "reference-to-video") {
    if (!result.image_references && !result.video_references) throw new Error("참조 이미지 또는 영상이 필요해요.");
    if (result.video_references && (result.model !== "v6" || result.duration !== 0 || result.reference_mode !== "omni")) throw new Error("영상 참조에는 V6 Omni와 길이 0이 필요해요.");
  }
  if (id === "vibe-mv") {
    if (result.mv_style === "Custom" && !result.image_references && !result.style_img_references) throw new Error("Custom에는 인물 또는 스타일 이미지가 필요해요.");
    if (result.style_img_references && result.mv_style !== "Custom") throw new Error("스타일 이미지는 Custom에서만 사용할 수 있어요.");
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 65_536) throw new Error("뮤직비디오 입력은 64KiB 이하여야 해요.");
  }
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
      || ["text", "select"].includes(field.type) && typeof value !== "string"
      || field.type === "json" && (name === "lyric_timestamp" ? !value || typeof value !== "object" || Array.isArray(value) : !Array.isArray(value))) throw new Error("제작 설정의 형식이 올바르지 않아요.");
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
  if (JSON.stringify(value.payload).length > (value.operation === "vibe-mv" ? 65_536 : 24_000)) context.addIssue({ code: "custom", message: "요청 기록이 너무 커요." });
  try { validatedMotionPayload(value.operation, value.payload); } catch { context.addIssue({ code: "custom", message: "기록의 제작 입력 형식이 올바르지 않아요." }); }
});
export type MotionJob = z.infer<typeof motionJobSchema>;

