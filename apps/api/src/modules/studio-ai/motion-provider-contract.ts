/**
 * PixVerse 공개 OpenAPI에서 확인한 요청 계약.
 * 근거: https://docs.platform.pixverse.ai/llms.txt 와 각 엔드포인트 문서.
 * 웹·CLI OAuth 모델명과 요청 형식을 이 계약에 섞지 않는다.
 */
export const MOTION_OPERATION_CONTRACTS = {
  "text-to-video": { path: "/openapi/v2/video/text/generate", resultKind: "video" },
  "image-to-video": { path: "/openapi/v2/video/img/generate", resultKind: "video" },
  "video-template": { path: "/openapi/v2/video/img/generate", resultKind: "video" },
  transition: { path: "/openapi/v2/video/transition/generate", resultKind: "video" },
  "reference-to-video": { path: "/openapi/v2/video/fusion/generate", resultKind: "video" },
  "multi-transition": { path: "/openapi/v2/video/multi_transition/generate", resultKind: "video" },
  extend: { path: "/openapi/v2/video/extend/generate", resultKind: "video" },
  expand: { path: "/openapi/v2/video/expand/generate", resultKind: "video" },
  "image-template": { path: "/openapi/v2/image/template/generate", resultKind: "image" },
  upscale: { path: "/openapi/v2/video/upscale/generate", resultKind: "video" },
  restyle: { path: "/openapi/v2/video/restyle/generate", resultKind: "video" },
  "lip-sync": { path: "/openapi/v2/video/lip_sync/generate", resultKind: "video" },
  avatar: { path: "/openapi/v2/video/avatar/generate", resultKind: "video" },
  "sound-effect": { path: "/openapi/v2/video/sound_effect/generate", resultKind: "video" },
  swap: { path: "/openapi/v2/video/swap/generate", resultKind: "video" },
  "motion-control": { path: "/openapi/v2/video/mimic/generate", resultKind: "video" },
  "select-mask": { path: "/openapi/v2/video/mask/selection", resultKind: "mask" },
  "verify-audio": { path: "/openapi/v2/audio/verification", resultKind: "verification" },
  "vibe-mv": { path: "/openapi/v2/video/music_mv_agent/generate", resultKind: "video" },
  "real-estate-agent": { path: "/openapi/v2/video/agent/generate", resultKind: "video" },
} as const;

export const MOTION_DISABLED_OPERATIONS = {
  modify: "공개 문서에 Modify의 완전한 요청 스키마가 없어 계약 확인이 필요해요.",
  "clone-voice": "공개 요청 스키마에 음성 입력 대신 응답 필드가 있어 계약 확인이 필요해요.",
} as const;

export type MotionOperation = keyof typeof MOTION_OPERATION_CONTRACTS;
export type MotionResultKind = (typeof MOTION_OPERATION_CONTRACTS)[MotionOperation]["resultKind"];
export interface ValidatedMotionRequest {
  operation: MotionOperation;
  path: string;
  payload: Record<string, unknown>;
  resultKind: MotionResultKind;
}

export class MotionValidationError extends Error {
  readonly code: "VALIDATION" | "UNSUPPORTED_OPERATION";
  readonly httpStatus = 400;
  readonly deliveryUnknown = false;
  constructor(message: string, readonly field = "payload", unsupported = false) {
    super(message);
    this.name = "MotionValidationError";
    this.code = unsupported ? "UNSUPPORTED_OPERATION" : "VALIDATION";
  }
}

const CORE_MODELS = ["v6-max", "c1", "v6", "v5.6", "v5"] as const;
const REFERENCE_MODELS = ["c1", "v6", "v5.6", "v5"] as const;
const QUALITIES = ["360p", "540p", "720p", "1080p"] as const;
const BASIC_RATIOS = ["16:9", "9:16", "4:3", "3:4", "1:1"] as const;
const MODERN_RATIOS = [...BASIC_RATIOS, "2:3", "3:2", "21:9"] as const;
const SOURCE_FIELDS = ["source_video_id", "video_media_id"] as const;
const GENERATION_FIELDS = ["model", "prompt", "duration", "quality", "seed", "webhook_id"] as const;
const AUDIO_FIELDS = ["audio_media_id", "lip_sync_tts_speaker_id", "lip_sync_tts_content"] as const;
const MUSIC_GENRES = [
  "Pop", "Rock", "Hip Hop", "R&B", "Jazz", "Reggae", "Country", "Folk", "Electronic", "Classical",
  "Soul", "Funk", "Metal", "Ambient", "Others",
];
const MUSIC_VIDEO_STYLES = [
  "Custom", "Cinematic", "Lo-fi", "Dreamscape", "Woolen Felt", "Candy", "Golden Age", "Voxel", "Retro Game",
  "Claymation", "Woodland Tale", "Impressionism", "Decadence", "Futuristic", "Chromatic Clash", "Holiday",
];

function invalid(field: string, message: string): never {
  throw new MotionValidationError(message, field);
}
function own(object: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, field);
}
function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return invalid(field, "Expected a plain object.");
  }
  return value as Record<string, unknown>;
}
function fields(value: unknown, allowed: readonly string[], required: readonly string[] = []): Record<string, unknown> {
  const object = record(value, "payload");
  if (Object.keys(object).some((key) => !allowed.includes(key))) invalid("payload", "Unsupported request field.");
  for (const key of required) if (!own(object, key)) invalid(key, "A required field is missing.");
  return object;
}
function text(value: unknown, field: string, max: number, allowEmpty = false): string {
  if (typeof value !== "string" || Array.from(value).length > max ||
      (!allowEmpty && !value.trim()) || value.includes("\u0000")) invalid(field, "Invalid text length or content.");
  return value as string;
}
function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    invalid(field, "Expected an integer within the supported range.");
  }
  return value as number;
}
/** JSON 숫자 요청 필드 이외에서는 리소스 식별자를 문자열로 유지한다. */
export function motionResourceId(value: unknown, field = "id"): string {
  const candidate = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof candidate !== "string" || !/^[1-9][0-9]{0,19}$/.test(candidate) ||
      BigInt(candidate) > 18446744073709551615n) invalid(field, "Invalid resource identifier.");
  return candidate as string;
}
function numericId(value: unknown, field: string): number {
  return integer(Number(motionResourceId(value, field)), field, 1, Number.MAX_SAFE_INTEGER);
}
function opaqueId(value: unknown, field: string): string {
  const candidate = text(value, field, 128);
  if (!/^[A-Za-z0-9_-]+$/.test(candidate)) invalid(field, "Invalid identifier.");
  return candidate;
}
function enumeration(value: unknown, field: string, choices: readonly string[]): string {
  if (typeof value !== "string" || !choices.includes(value)) invalid(field, "Unsupported option.");
  return value as string;
}
function optionalBoolean(p: Record<string, unknown>, out: Record<string, unknown>, key: string): void {
  if (!own(p, key)) return;
  if (typeof p[key] !== "boolean") invalid(key, "Expected a boolean.");
  out[key] = p[key];
}
function optionalSeedAndWebhook(p: Record<string, unknown>, out: Record<string, unknown>): void {
  if (own(p, "seed")) out.seed = integer(p.seed, "seed", 0, 2147483647);
  if (own(p, "webhook_id")) out.webhook_id = opaqueId(p.webhook_id, "webhook_id");
}
function source(p: Record<string, unknown>): Record<string, number> {
  const names = SOURCE_FIELDS.filter((key) => own(p, key));
  if (names.length !== 1) invalid("source_video_id", "Provide exactly one generated or uploaded video source.");
  return { [names[0]]: numericId(p[names[0]], names[0]) };
}
function generation(
  p: Record<string, unknown>,
  models: readonly string[],
  options: { promptMax?: number; allowZeroDuration?: boolean; template?: boolean } = {},
): Record<string, unknown> {
  const model = enumeration(p.model, "model", models);
  const duration = integer(p.duration, "duration", options.allowZeroDuration ? 0 : 1, 15);
  const quality = enumeration(p.quality, "quality", QUALITIES);
  // 템플릿 조합은 해당 템플릿의 실시간 메타데이터와 공급자가 판정한다.
  if (!options.template && model === "v5.6" && ![5, 8, 10].includes(duration)) invalid("duration", "This model supports 5, 8, or 10 seconds.");
  if (!options.template && model === "v5" && ![5, 8].includes(duration)) invalid("duration", "This model supports 5 or 8 seconds.");
  if (!options.template && model === "v5.6" && duration === 10 && quality === "1080p") invalid("quality", "This model does not support 10 seconds at 1080p.");
  const out: Record<string, unknown> = { model, prompt: text(p.prompt, "prompt", options.promptMax ?? 5000, options.template), duration, quality };
  optionalSeedAndWebhook(p, out);
  return out;
}
function ratio(p: Record<string, unknown>, model: unknown, allowAuto = false): string {
  const choices: string[] = [...(["v6-max", "v6", "c1"].includes(String(model)) ? MODERN_RATIOS : BASIC_RATIOS)];
  if (allowAuto && model === "v6") choices.push("auto");
  return enumeration(p.aspect_ratio, "aspect_ratio", choices);
}
function generatedAudio(p: Record<string, unknown>, out: Record<string, unknown>): void {
  optionalBoolean(p, out, "generate_audio_switch");
  if (out.generate_audio_switch === true && out.model === "v5") invalid("generate_audio_switch", "Native audio is not enabled for this model contract.");
}
function array(value: unknown, field: string, max: number, min = 1): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) invalid(field, "Unsupported number of inputs.");
  return value as unknown[];
}
function speech(p: Record<string, unknown>, avatar: boolean): Record<string, unknown> {
  if (own(p, "audio_media_id")) {
    if (own(p, "lip_sync_tts_speaker_id") || own(p, "lip_sync_tts_content")) invalid("audio_media_id", "Choose uploaded audio or TTS, not both.");
    return { audio_media_id: numericId(p.audio_media_id, "audio_media_id") };
  }
  const content = text(p.lip_sync_tts_content, "lip_sync_tts_content", avatar ? 200 : 5000);
  if (avatar && Array.from(content.trim()).length < 30) invalid("lip_sync_tts_content", "Avatar speech requires at least 30 Unicode characters after trimming.");
  return { lip_sync_tts_speaker_id: opaqueId(p.lip_sync_tts_speaker_id, "lip_sync_tts_speaker_id"), lip_sync_tts_content: content };
}
function referenceName(p: Record<string, unknown>, seen: Set<string>): Record<string, string> {
  if (!own(p, "ref_name")) return {};
  const name = text(p.ref_name, "ref_name", 64);
  if (/[\s@]/u.test(name) || seen.has(name)) invalid("ref_name", "Reference names must be unique and contain no whitespace or @.");
  seen.add(name);
  return { ref_name: name };
}

function lyricTimestamps(value: unknown) {
  const input = fields(value, ["words"], ["words"]);
  let previousEnd = 0;
  let characters = 0;
  const words = array(input.words, "words", 5000).map((entry) => {
    const { word, start, end } = fields(entry, ["word", "start", "end"], ["word", "start", "end"]);
    // 실제 음원 길이는 공급자만 확인할 수 있으므로 여기서는 공개 상한 6분까지 검증한다.
    if (typeof start !== "number" || typeof end !== "number" || !Number.isFinite(start) || !Number.isFinite(end)
      || start < previousEnd || start >= end || end > 360) {
      invalid("lyric_timestamp", "Expected sequential, non-overlapping intervals within 360 seconds.");
    }
    previousEnd = end;
    const content = text(word, "word", 4999);
    characters += Array.from(content).length;
    if (characters >= 5000) invalid("lyric_timestamp", "Timed lyrics must contain fewer than 5000 characters.");
    return { word: content, start, end };
  });
  return { words };
}

/** https://docs.platform.pixverse.ai/one-click-vibemv-44144151e0 의 권장 워크플로만 허용한다. */
function musicVideo(value: unknown): Record<string, unknown> {
  const p = fields(value, [
    "mv_agent_type", "audio_media_id", "image_references", "style_img_references", "music_style", "mv_style",
    "aspect_ratio", "quality", "lyric_text", "caption_switch", "lip_sync_switch", "lyric_timestamp",
  ], ["audio_media_id"]);
  const agentType = "vibe_mv_v3_custom";
  if (own(p, "mv_agent_type")) enumeration(p.mv_agent_type, "mv_agent_type", [agentType]);
  const out: Record<string, unknown> = { mv_agent_type: agentType, audio_media_id: numericId(p.audio_media_id, "audio_media_id") };
  for (const [field, choices] of [["music_style", MUSIC_GENRES], ["mv_style", MUSIC_VIDEO_STYLES]] as const) {
    if (!own(p, field)) continue;
    const input = text(p[field], field, 64, true).trim().toLowerCase();
    if (!input) continue;
    const match = choices.find((choice) => choice.toLowerCase() === input);
    if (!match) invalid(field, "Unsupported music video option.");
    out[field] = match;
  }
  if (out.mv_style === "Custom" && !own(p, "image_references") && !own(p, "style_img_references")) {
    invalid("image_references", "Custom style requires a character or style image.");
  }
  if (out.mv_style !== "Custom" && own(p, "style_img_references")) {
    invalid("style_img_references", "Style references require the Custom style.");
  }
  for (const field of ["image_references", "style_img_references"]) {
    if (!own(p, field)) continue;
    const item = fields(array(p[field], field, 1)[0], ["img_id", "ref_name"], ["img_id"]);
    const reference: Record<string, unknown> = { img_id: numericId(item.img_id, "img_id") };
    if (own(item, "ref_name")) reference.ref_name = text(item.ref_name, "ref_name", 64);
    out[field] = [reference];
  }
  if (own(p, "aspect_ratio")) out.aspect_ratio = enumeration(p.aspect_ratio, "aspect_ratio", BASIC_RATIOS);
  if (own(p, "quality")) out.quality = enumeration(p.quality, "quality", ["720p", "1080p"]);
  if (own(p, "lyric_text")) out.lyric_text = text(p.lyric_text, "lyric_text", 5000);
  if (own(p, "lyric_timestamp")) out.lyric_timestamp = lyricTimestamps(p.lyric_timestamp);
  optionalBoolean(p, out, "caption_switch");
  optionalBoolean(p, out, "lip_sync_switch");
  return out;
}

/**
 * https://docs.platform.pixverse.ai/one-click-real-estate-video-43051226e0
 * 수동 이미지 5장을 쓰는 영어 Pro 투어 예시로 한정한다. 별도 에이전트·매물 URL·복제용 음원은 받지 않는다.
 * 사진 수와 소개문 길이는 이 작업 공간이 정한 입력 범위다.
 */
function propertyTour(value: unknown): Record<string, unknown> {
  const keys = ["prompt", "img_references", "lip_sync_tts_speaker_id"];
  const p = fields(value, keys, keys);
  const prompt = text(p.prompt, "prompt", 2048);
  if (/https?:\/\/|\bwww\./iu.test(prompt)) invalid("prompt", "Enter a property description without a listing URL.");
  const references = array(p.img_references, "img_references", 5, 5).map((input) => {
    const image = fields(input, ["img_id"], ["img_id"]);
    return { img_id: numericId(image.img_id, "img_id") };
  });
  return {
    agent_id: 419629433597950, model: "pro", mode: "property_tour", prompt, img_references: references,
    language_code: "en-US", avatar_presence_level: "high", avatar: "Auto", lip_sync_switch: true,
    lip_sync_tts_speaker_id: opaqueId(p.lip_sync_tts_speaker_id, "lip_sync_tts_speaker_id"),
    aspect_ratio: "9:16", quality: "720p", bgm_switch: true, caption_switch: true,
  };
}

export function validateMotionRequest(operation: unknown, value: unknown): ValidatedMotionRequest {
  if (typeof operation !== "string" || !Object.prototype.hasOwnProperty.call(MOTION_OPERATION_CONTRACTS, operation)) {
    throw new MotionValidationError("This operation has no enabled, verified provider contract.", "operation", true);
  }
  let encoded: string | undefined;
  try { encoded = JSON.stringify(value); } catch { invalid("payload", "The request must be JSON serializable."); }
  if (!encoded || new TextEncoder().encode(encoded).byteLength > 65536) invalid("payload", "The request exceeds the 64 KiB limit.");
  const op = operation as MotionOperation;
  const contract = MOTION_OPERATION_CONTRACTS[op];
  let out: Record<string, unknown>;
  switch (op) {
    case "text-to-video":
    case "image-to-video":
    case "video-template": {
      const template = op === "video-template";
      const p = fields(value, [...GENERATION_FIELDS, ...(op === "text-to-video" ? ["aspect_ratio"] : ["img_id"]),
        ...(template ? ["template_id", "img_ids"] : []), "generate_audio_switch", "generate_multi_clip_switch"]);
      out = generation(p, template ? REFERENCE_MODELS : CORE_MODELS, { promptMax: op === "text-to-video" ? 5000 : 2048, template });
      if (op === "text-to-video") out.aspect_ratio = ratio(p, out.model);
      else if (template) {
        out.template_id = numericId(p.template_id, "template_id");
        if (own(p, "img_id") === own(p, "img_ids")) invalid("img_id", "Provide the one image field required by the live template metadata.");
        if (own(p, "img_id")) out.img_id = numericId(p.img_id, "img_id");
        else out.img_ids = array(p.img_ids, "img_ids", 16).map((id) => numericId(id, "img_ids"));
      } else out.img_id = numericId(p.img_id, "img_id");
      generatedAudio(p, out);
      optionalBoolean(p, out, "generate_multi_clip_switch");
      if (out.generate_multi_clip_switch === true &&
          (template || !(op === "text-to-video" ? ["v6", "v6-max"] : ["v6"]).includes(String(out.model)))) {
        invalid("generate_multi_clip_switch", "Multi-clip generation is unavailable for this verified mode and model.");
      }
      break;
    }
    case "transition": {
      const p = fields(value, [...GENERATION_FIELDS, "first_frame_img", "last_frame_img", "generate_audio_switch"]);
      out = { ...generation(p, REFERENCE_MODELS), first_frame_img: numericId(p.first_frame_img, "first_frame_img"),
        last_frame_img: numericId(p.last_frame_img, "last_frame_img") };
      generatedAudio(p, out);
      break;
    }
    case "reference-to-video": {
      const p = fields(value, [...GENERATION_FIELDS, "aspect_ratio", "image_references", "video_references", "reference_mode", "generate_audio_switch"]);
      const videos = own(p, "video_references") ? array(p.video_references, "video_references", 2) : [];
      const images = own(p, "image_references") ? array(p.image_references, "image_references", 10) : [];
      if (!videos.length && !images.length) invalid("image_references", "At least one reference is required.");
      out = generation(p, REFERENCE_MODELS, { allowZeroDuration: videos.length > 0 });
      if (videos.length && (out.model !== "v6" || out.duration !== 0 || p.reference_mode !== "omni")) {
        invalid("video_references", "Video references require v6, reference_mode=omni, and duration=0.");
      }
      if (own(p, "reference_mode")) {
        if (out.model !== "v6") invalid("reference_mode", "Omni references require v6.");
        out.reference_mode = enumeration(p.reference_mode, "reference_mode", ["omni"]);
      }
      const seen = new Set<string>();
      if (images.length) out.image_references = images.map((input) => {
        const item = fields(input, ["img_id", "type", "ref_name"], ["img_id"]);
        const result: Record<string, unknown> = { img_id: numericId(item.img_id, "img_id"), ...referenceName(item, seen) };
        if (own(item, "type")) result.type = enumeration(item.type, "type", ["subject", "background"]);
        return result;
      });
      if (videos.length) out.video_references = videos.map((input) => {
        const item = fields(input, [...SOURCE_FIELDS, "ref_name"]);
        return { ...source(item), ...referenceName(item, seen) };
      });
      out.aspect_ratio = ratio(p, out.model, true);
      generatedAudio(p, out);
      break;
    }
    case "multi-transition": {
      const p = fields(value, ["model", "quality", "multi_transition", "motion_mode"]);
      const frames = array(p.multi_transition, "multi_transition", 16, 2);
      let total = 0;
      const transitions = frames.map((input, index) => {
        const item = fields(input, ["img_id", "duration", "prompt"], ["img_id"]);
        const last = index === frames.length - 1;
        const duration = last && !own(item, "duration") ? 0 : integer(item.duration, "duration", last ? 0 : 1, last ? 0 : 15);
        total += duration;
        const result: Record<string, unknown> = { img_id: numericId(item.img_id, "img_id"), duration };
        if (own(item, "prompt")) result.prompt = text(item.prompt, "prompt", 2048, last);
        return result;
      });
      // 작업 공간의 허용 한도이며 공급자의 최대값을 뜻하지 않는다.
      if (total > 120) invalid("multi_transition", "This workspace admits at most 120 seconds in one multi-transition request.");
      out = { model: enumeration(p.model, "model", ["v5"]), quality: enumeration(p.quality, "quality", QUALITIES), multi_transition: transitions };
      if (own(p, "motion_mode")) out.motion_mode = enumeration(p.motion_mode, "motion_mode", ["normal", "fast"]);
      break;
    }
    case "extend": {
      const p = fields(value, [...SOURCE_FIELDS, ...GENERATION_FIELDS]);
      out = { ...source(p), ...generation(p, ["v6"]) };
      break;
    }
    case "expand": {
      const p = fields(value, [...SOURCE_FIELDS, "aspect_ratio", "quality"]);
      out = { ...source(p), aspect_ratio: enumeration(p.aspect_ratio, "aspect_ratio", [...BASIC_RATIOS, "21:9"]),
        quality: enumeration(p.quality, "quality", ["720p", "1080p"]) };
      break;
    }
    case "image-template": {
      const p = fields(value, ["img_ids", "template_id"]);
      out = { template_id: numericId(p.template_id, "template_id"), img_ids: array(p.img_ids, "img_ids", 16).map((id) => motionResourceId(id, "img_ids")) };
      break;
    }
    case "upscale": out = source(fields(value, SOURCE_FIELDS)); break;
    case "restyle": {
      const p = fields(value, [...SOURCE_FIELDS, "restyle_id", "restyle_prompt", "seed", "webhook_id"]);
      if (own(p, "restyle_id") === own(p, "restyle_prompt")) invalid("restyle_id", "Provide exactly one preset or custom style.");
      out = source(p);
      if (own(p, "restyle_id")) out.restyle_id = numericId(p.restyle_id, "restyle_id");
      else out.restyle_prompt = text(p.restyle_prompt, "restyle_prompt", 5000);
      optionalSeedAndWebhook(p, out);
      break;
    }
    case "lip-sync": {
      const p = fields(value, [...SOURCE_FIELDS, ...AUDIO_FIELDS, "webhook_id"]);
      out = { ...source(p), ...speech(p, false) };
      optionalSeedAndWebhook(p, out);
      break;
    }
    case "avatar": {
      const p = fields(value, ["img_id", "quality", "prompt", ...AUDIO_FIELDS, "webhook_id"]);
      out = { img_id: numericId(p.img_id, "img_id"), quality: enumeration(p.quality, "quality", QUALITIES), ...speech(p, true) };
      if (own(p, "prompt")) out.prompt = text(p.prompt, "prompt", 5000);
      optionalSeedAndWebhook(p, out);
      break;
    }
    case "sound-effect": {
      const p = fields(value, [...SOURCE_FIELDS, "sound_effect_content", "original_sound_switch"]);
      out = source(p);
      if (own(p, "sound_effect_content")) out.sound_effect_content = text(p.sound_effect_content, "sound_effect_content", 2048, true);
      optionalBoolean(p, out, "original_sound_switch");
      break;
    }
    case "select-mask": {
      const p = fields(value, [...SOURCE_FIELDS, "keyframe_id"]);
      out = source(p);
      if (own(p, "keyframe_id")) out.keyframe_id = integer(p.keyframe_id, "keyframe_id", 0, Number.MAX_SAFE_INTEGER);
      break;
    }
    case "swap":
    case "motion-control": {
      const p = fields(value, [...SOURCE_FIELDS, "img_id", "quality", ...(op === "swap" ? ["keyframe_id", "mask_id"] : [])]);
      out = { ...source(p), img_id: numericId(p.img_id, "img_id"), quality: enumeration(p.quality, "quality", ["360p", "540p", "720p"]) };
      if (op === "swap") {
        out.keyframe_id = integer(p.keyframe_id, "keyframe_id", 0, Number.MAX_SAFE_INTEGER);
        out.mask_id = opaqueId(p.mask_id, "mask_id");
      }
      break;
    }
    case "verify-audio": {
      const p = fields(value, ["audio_media_id"], ["audio_media_id"]);
      out = { audio_media_id: numericId(p.audio_media_id, "audio_media_id") };
      break;
    }
    case "vibe-mv": out = musicVideo(value); break;
    case "real-estate-agent": out = propertyTour(value); break;
  }
  return { operation: op, path: contract.path, resultKind: contract.resultKind, payload: out };
}
