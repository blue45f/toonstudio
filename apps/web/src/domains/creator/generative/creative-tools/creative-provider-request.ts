import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { CREATIVE_INPUT_LIMITS } from "./creative-input";
import {
  CREATIVE_LIMITS, creativeOperationSchema, parseCreativeRequest,
  type CreativeModel, type CreativeOperation, type CreativeOptions,
  type CreativeReference, type CreativeRequest,
} from "./creative-provider-schema";
import { creativeImageMime } from "./creative-provider-transport";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeProvider", ko, en);
type Payload = Record<string, string | number | boolean | readonly string[]>;
// 공개 Fal API 계약을 사용한다. 서비스의 모델·품질과 동일하다는 의미는 아니다.
const MODELS = {
  "image-generate": ["fal-ai/bytedance/seedream/v4.5/text-to-image", "Seedream 4.5"],
  "image-edit": ["fal-ai/bytedance/seedream/v4.5/edit", "Seedream 4.5 Edit"],
  "image-inpaint": ["fal-ai/flux-pro/v1/fill", "FLUX.1 Fill Pro"],
  "image-expand": ["fal-ai/image-apps-v2/outpaint", "Image Outpaint"],
  "image-remove-background": ["fal-ai/bria/background/remove", "Bria RMBG"],
  "image-upscale": ["fal-ai/clarity-upscaler", "Clarity Upscaler"],
  "image-layers": ["fal-ai/qwen-image-layered", "Qwen Image Layered"],
  "video-reference": ["bytedance/seedance-2.0/fast/reference-to-video", "Seedance 2.0 Fast"],
  "video-frames": ["fal-ai/veo3.1/fast/first-last-frame-to-video", "Veo 3.1 Fast"],
  "video-extend": ["fal-ai/ltx-2.3/extend-video", "LTX 2.3 Extend"],
  avatar: ["fal-ai/kling-video/ai-avatar/v2/pro", "Kling Avatar Pro"],
  "video-lipsync": ["fal-ai/sync-lipsync/v2/pro", "Sync LipSync Pro"],
  "visual-prompt": ["fal-ai/florence-2-large/more-detailed-caption", "Florence-2 Detailed Caption"],
  "video-inpaint": ["fal-ai/ltx-2.3-quality/inpaint", "LTX 2.3 Video Inpaint"],
} as const satisfies Record<CreativeOperation, readonly [string, string]>;
const ALLOWED_OPTIONS: Record<CreativeOperation, readonly string[]> = {
  "image-generate": ["count", "size", "seed"],
  "image-edit": ["count", "size", "seed"],
  "image-inpaint": ["count", "seed"],
  "image-expand": ["count", "seed", "expand"],
  "image-remove-background": [],
  "image-upscale": ["seed", "upscaleFactor"],
  "image-layers": ["seed", "layers"],
  "video-reference": ["durationSec", "aspect", "resolution", "generateAudio"],
  "video-frames": ["durationSec", "aspect", "resolution", "generateAudio", "seed"],
  "video-extend": ["durationSec"],
  "avatar": [],
  "video-lipsync": [],
  "visual-prompt": [],
  "video-inpaint": ["frameRate", "numFrames", "videoStrength", "generateAudio", "seed"],
};
export function creativeModel(operation: CreativeOperation): CreativeModel {
  const [id, label] = MODELS[creativeOperationSchema.parse(operation)];
  return { id, label, docs: "https://fal.ai/models/" + id + "/api" };
}
function invalid(ko: string, en: string): never { throw new RangeError(t(ko, en)); }
function requireOptions(operation: CreativeOperation, options: CreativeOptions): void {
  for (const [name, value] of Object.entries(options)) {
    if (value !== undefined && !ALLOWED_OPTIONS[operation].includes(name)) {
      invalid("선택한 작업이 지원하는 옵션만 사용해 주세요.", "Use only options supported by this operation.");
    }
  }
}
/** 원본 전달은 데이터 URL만 허용한다. 외부 URL을 참조로 가장해 전달하지 않는다. */
export function creativeReferenceBytes(reference: CreativeReference): number {
  const match = /^data:(image\/(?:png|jpeg|webp)|video\/(?:mp4|webm)|audio\/(?:wav|mpeg));base64,/u.exec(reference.dataUrl);
  if (!match || !match[1] || !match[1].startsWith(reference.kind + "/")) {
    invalid("참조 파일의 종류와 형식이 일치하지 않아요.", "The reference type and format do not match.");
  }
  const encoded = reference.dataUrl.slice(match[0].length);
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) {
    invalid("참조 파일의 인코딩이 올바르지 않아요.", "The reference encoding is invalid.");
  }
  const bytes = encoded.length / 4 * 3 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  const limit = reference.kind === "image" ? CREATIVE_LIMITS.imageInputBytes
    : reference.kind === "video" ? CREATIVE_LIMITS.videoInputBytesExclusive - 1 : CREATIVE_LIMITS.audioInputBytes;
  if (bytes < 1 || bytes > limit) invalid("참조 파일이 툰스튜디오의 용량 한도를 넘었어요.", "The reference exceeds ToonStudio's file size limit.");
  // 문자·패딩 검사를 선형으로 유지하고 서명에 필요한 앞부분만 해제한다.
  // 큰 base64를 반복 그룹으로 검사하면 유효한 8MiB 원본도 V8 스택을 넘을 수 있다.
  const head = atob(encoded.slice(0, 80));
  const mime = match[1];
  if (reference.kind === "image") {
    const headerBytes = Uint8Array.from(head, (character) => character.charCodeAt(0));
    if (creativeImageMime(headerBytes) !== mime) {
      invalid("참조 파일의 실제 서명이 형식과 일치하지 않아요.", "The reference file signature does not match its format.");
    }
    return bytes;
  }
  const mp4 = head.length >= 12 && head.slice(4, 8) === "ftyp";
  const webm = head.startsWith("\x1a\x45\xdf\xa3");
  const wav = head.startsWith("RIFF") && head.slice(8, 12) === "WAVE";
  const mp3 = head.startsWith("ID3") || (head.charCodeAt(0) === 255
    && (head.charCodeAt(1) & 0xe0) === 0xe0
    && (head.charCodeAt(1) & 0x18) !== 0x08 && (head.charCodeAt(1) & 0x06) !== 0);
  if (!(mime === "video/mp4" ? mp4 : mime === "video/webm" ? webm : mime === "audio/wav" ? wav : mp3)) {
    invalid("참조 파일의 실제 서명이 형식과 일치하지 않아요.", "The reference file signature does not match its format.");
  }
  if (!reference.durationSec || !Number.isFinite(reference.durationSec) || reference.durationSec <= 0 || reference.durationSec > CREATIVE_LIMITS.inputDurationSec) {
    invalid("실제 길이를 확인한 120초 이하 영상·음성을 선택해 주세요.", "Choose video or audio with a verified duration of no more than 120 seconds.");
  }
  return bytes;
}
function oneReference(references: readonly CreativeReference[], kind: CreativeReference["kind"], role: CreativeReference["role"]): CreativeReference {
  const matches = references.filter((reference) => reference.kind === kind && reference.role === role);
  const first = matches[0];
  if (matches.length !== 1 || !first) invalid("필요한 원본·참조 역할을 각각 한 번씩 지정해 주세요.", "Provide exactly one reference for each required role.");
  return first;
}
function singleImage(references: readonly CreativeReference[]): CreativeReference {
  if (references.length !== 1) invalid("이미지 원본 한 장을 선택해 주세요.", "Select one source image.");
  return oneReference(references, "image", "source");
}
function sourceImageDimensions(source: CreativeReference): { width: number; height: number } {
  const { width, height } = source;
  if (width === undefined || height === undefined) {
    invalid("실제 가로·세로 크기를 확인한 이미지 원본이 필요해요.", "A source image with verified dimensions is required.");
  }
  return { width, height };
}
/** 생성 후 미리보기와 다음 입력이 감당할 수 있는 한계를 예상 출력에도 적용한다. */
function assertExpectedImageSize(width: number, height: number): void {
  if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0 && value <= CREATIVE_INPUT_LIMITS.maxEdge)
    || width * height > CREATIVE_INPUT_LIMITS.maxPixels) {
    invalid("예상 결과는 한 변 8192픽셀, 전체 16,777,216픽셀 이하여야 해요. 배율이나 확장 여백을 줄여 주세요.", "The predicted result must stay within 8192 pixels per edge and 16,777,216 pixels in total. Reduce the scale or margins.");
  }
}
function exactPair(references: readonly CreativeReference[], firstKind: CreativeReference["kind"], firstRole: CreativeReference["role"], secondKind: CreativeReference["kind"], secondRole: CreativeReference["role"]): readonly [CreativeReference, CreativeReference] {
  if (references.length !== 2) invalid("이 작업에 필요한 참조 두 개를 선택해 주세요.", "Select the two references required for this operation.");
  return [oneReference(references, firstKind, firstRole), oneReference(references, secondKind, secondRole)];
}
function seedOption(options: CreativeOptions): Record<string, number> {
  return options.seed === undefined ? {} : { seed: options.seed };
}
function multiReferenceVideo(request: CreativeRequest, prompt: string, options: CreativeOptions): Payload {
  const images = request.references.filter((reference) => reference.kind === "image");
  const videos = request.references.filter((reference) => reference.kind === "video");
  const audio = request.references.filter((reference) => reference.kind === "audio");
  if (!request.references.length || images.length > 9 || videos.length > 3 || audio.length > 3
    || request.references.some((reference) => !["source", "reference"].includes(reference.role))) {
    invalid("이미지 9개·영상 3개·음성 3개 이내, 전체 12개 이내의 참조를 선택해 주세요.", "Select up to 9 images, 3 videos and 3 audio references, with at most 12 in total.");
  }
  if (audio.length && images.length + videos.length === 0) {
    invalid("음성 참조에는 이미지 또는 영상 참조도 필요해요.", "Audio references also require an image or video reference.");
  }
  const videoSeconds = videos.reduce((sum, reference) => sum + (reference.durationSec ?? 0), 0);
  const audioSeconds = audio.reduce((sum, reference) => sum + (reference.durationSec ?? 0), 0);
  if ((videos.length && (videoSeconds < 2 || videoSeconds > 15)) || audioSeconds > 15) {
    invalid("이 모델의 참조 영상 합계는 2~15초, 음성 합계는 15초 이하여야 해요.", "This model accepts 2–15 seconds of video references and up to 15 seconds of audio references in total.");
  }
  const videoBytes = videos.reduce((sum, reference) => sum + creativeReferenceBytes(reference), 0);
  if (videoBytes >= 50_000_000) invalid("참조 영상의 합계는 50MB 미만이어야 해요.", "The combined video references must be smaller than 50 MB.");
  const duration = options.durationSec ?? 6;
  if (!Number.isInteger(duration) || duration < 4 || duration > 15 || options.resolution === "1080p") {
    invalid("참조 영상 생성은 4~15초와 480p 또는 720p를 선택해 주세요.", "Choose 4–15 seconds and 480p or 720p for reference video generation.");
  }
  return {
    prompt, duration: String(duration), aspect_ratio: options.aspect ?? "16:9",
    resolution: options.resolution ?? "720p", generate_audio: options.generateAudio ?? false,
    ...(images.length ? { image_urls: images.map((reference) => reference.dataUrl) } : {}),
    ...(videos.length ? { video_urls: videos.map((reference) => reference.dataUrl) } : {}),
    ...(audio.length ? { audio_urls: audio.map((reference) => reference.dataUrl) } : {}),
  };
}
/** 과금 동의는 제출 직전에 확인한다. 이 함수는 저장된 작업의 재검증에도 사용한다. */
export function creativeProviderRequest(input: CreativeRequest): Payload {
  const request = parseCreativeRequest(input);
  const options = request.options ?? {};
  requireOptions(request.operation, options);
  const totalBytes = request.references.reduce((sum, reference) => sum + creativeReferenceBytes(reference), 0);
  if (totalBytes > CREATIVE_LIMITS.totalInputBytes) invalid("참조 원본의 합계는 64MiB 이하여야 해요.", "The combined reference files must not exceed 64 MiB.");
  const prompt = request.prompt.trim();
  if (["image-generate", "image-edit", "image-inpaint", "video-reference", "video-frames", "video-inpaint"].includes(request.operation) && !prompt) {
    invalid("생성하거나 수정할 내용을 입력해 주세요.", "Describe what to generate or edit.");
  }
  const count = options.count ?? 1;
  switch (request.operation) {
    case "image-generate":
      if (request.references.length) invalid("텍스트 생성 대신 참조 이미지 편집을 선택해 주세요.", "Choose reference image editing when using source images.");
      return { prompt, image_size: options.size ?? "auto_2K", num_images: count, max_images: 1, enable_safety_checker: true, ...seedOption(options) };
    case "image-edit": {
      const source = oneReference(request.references, "image", "source");
      if (request.references.length > 10 || request.references.some((reference) => reference.kind !== "image" || !["source", "reference"].includes(reference.role))
        || request.references.length + count > 15) {
        invalid("원본을 포함해 참조 이미지는 10장, 입력과 출력의 합계는 15장 이하여야 해요.", "Use up to 10 reference images, including the source, and at most 15 inputs plus outputs.");
      }
      const references = [source, ...request.references.filter((reference) => reference !== source)];
      return { prompt, image_urls: references.map((reference) => reference.dataUrl), image_size: options.size ?? "auto_2K", num_images: count, max_images: 1, enable_safety_checker: true, ...seedOption(options) };
    }
    case "image-inpaint": {
      const [source, mask] = exactPair(request.references, "image", "source", "image", "mask");
      if (!source.width || !source.height || source.width !== mask.width || source.height !== mask.height) {
        invalid("영역 마스크와 원본의 실제 가로·세로 크기가 같아야 해요.", "The mask and source must have identical verified dimensions.");
      }
      if (count > 4) invalid("영역 편집은 한 번에 4장까지 만들 수 있어요.", "Inpainting supports at most 4 outputs per request.");
      return { prompt, image_url: source.dataUrl, mask_url: mask.dataUrl, num_images: count, output_format: "png", ...seedOption(options) };
    }
    case "image-expand": {
      const source = singleImage(request.references);
      const expand = options.expand ?? { left: 256, right: 256, top: 256, bottom: 256 };
      if (prompt.length > 500 || count > 4 || expand.left + expand.right + expand.top + expand.bottom === 0) {
        invalid("확장할 여백, 500자 이하 지시와 4장 이하 출력 수를 확인해 주세요.", "Set nonzero margins, a prompt of up to 500 characters and at most 4 outputs.");
      }
      const { width, height } = sourceImageDimensions(source);
      assertExpectedImageSize(width + expand.left + expand.right, height + expand.top + expand.bottom);
      return { image_url: source.dataUrl, prompt, expand_left: expand.left, expand_right: expand.right, expand_top: expand.top, expand_bottom: expand.bottom, zoom_out_percentage: 0, num_images: count, output_format: "png", enable_safety_checker: true, ...seedOption(options) };
    }
    case "image-remove-background":
      return { image_url: singleImage(request.references).dataUrl, ...(prompt ? { prompt } : {}) };
    case "image-upscale": {
      const source = singleImage(request.references);
      const { width, height } = sourceImageDimensions(source);
      const factor = options.upscaleFactor ?? 2;
      assertExpectedImageSize(Math.ceil(width * factor), Math.ceil(height * factor));
      return { image_url: source.dataUrl, upscale_factor: factor, enable_safety_checker: true, ...(prompt ? { prompt } : {}), ...seedOption(options) };
    }
    case "image-layers":
      return { image_url: singleImage(request.references).dataUrl, num_layers: options.layers ?? 4, output_format: "png", enable_safety_checker: true, ...(prompt ? { prompt } : {}), ...seedOption(options) };
    case "visual-prompt":
      if (prompt) invalid("이미지 설명 추출은 원본 이미지 한 장을 사용해요. 지시문은 비워 주세요.", "Image captioning uses one source image. Leave the prompt empty.");
      return { image_url: singleImage(request.references).dataUrl };
    case "video-reference":
      return multiReferenceVideo(request, prompt, options);
    case "video-frames": {
      const [first, last] = exactPair(request.references, "image", "first-frame", "image", "last-frame");
      const duration = options.durationSec ?? 6;
      if (![4, 6, 8].includes(duration) || options.aspect === "1:1" || options.resolution === "480p") {
        invalid("프레임 영상은 4·6·8초, 16:9 또는 9:16, 720p 또는 1080p를 선택해 주세요.", "Choose 4, 6 or 8 seconds, 16:9 or 9:16, and 720p or 1080p for frame video generation.");
      }
      return { prompt, first_frame_url: first.dataUrl, last_frame_url: last.dataUrl, duration: String(duration) + "s", aspect_ratio: options.aspect ?? "16:9", resolution: options.resolution ?? "720p", generate_audio: options.generateAudio ?? false, ...seedOption(options) };
    }
    case "video-extend": {
      if (request.references.length !== 1) invalid("연장할 원본 영상 하나를 선택해 주세요.", "Select one source video to extend.");
      const source = oneReference(request.references, "video", "source");
      const duration = options.durationSec ?? 5;
      if (duration < 2 || duration > 20 || prompt.length > 5000) invalid("연장 길이는 2~20초, 지시는 5000자 이하여야 해요.", "The extension must be 2–20 seconds with a prompt of up to 5000 characters.");
      return { video_url: source.dataUrl, duration, mode: "end", enable_safety_checker: true, ...(prompt ? { prompt } : {}) };
    }
    case "avatar": {
      const [source, audio] = exactPair(request.references, "image", "source", "audio", "source");
      return { image_url: source.dataUrl, audio_url: audio.dataUrl, enable_safety_checker: true, ...(prompt ? { prompt } : {}) };
    }
    case "video-lipsync": {
      const [source, audio] = exactPair(request.references, "video", "source", "audio", "source");
      if (prompt) invalid("입 모양 동기화는 영상과 음성을 사용해요. 지시문은 비워 주세요.", "Lip sync uses video and audio references. Leave the prompt empty.");
      return { video_url: source.dataUrl, audio_url: audio.dataUrl, sync_mode: "cut_off", enable_safety_checker: true };
    }
    case "video-inpaint": {
      const [source, mask] = exactPair(request.references, "video", "source", "video", "mask");
      const duration = source.durationSec;
      const maskDuration = mask.durationSec;
      if (!duration || !maskDuration || duration > 20 || maskDuration > 20
        || Math.abs(duration - maskDuration) > 0.05 + 1e-9
        || !source.width || !source.height || source.width !== mask.width || source.height !== mask.height) {
        invalid("원본과 영상 마스크는 같은 가로·세로, 길이 차이 0.05초 이내의 20초 이하 영상이어야 해요.", "The source and mask must have the same dimensions, durations within 0.05 seconds, and be no longer than 20 seconds.");
      }
      const frameRate = options.frameRate ?? 24;
      const numFrames = options.numFrames ?? Math.round(duration * frameRate);
      if (numFrames < 9 || numFrames > 481) {
        invalid("원본 길이와 FPS에 맞는 출력 프레임 수가 9~481 범위를 넘어섰어요. 자동으로 자르지 않았어요.", "The output frame count for the source duration and FPS is outside 9–481. The source was not automatically trimmed.");
      }
      return {
        prompt, video_url: source.dataUrl, mask_video_url: mask.dataUrl,
        num_frames: numFrames, frames_per_second: frameRate, video_strength: options.videoStrength ?? 1,
        generate_audio: options.generateAudio ?? false, enable_prompt_expansion: false,
        enable_safety_checker: true, ...seedOption(options),
      };
    }
  }
}
export function creativeRequestFingerprint(input: CreativeRequest): string {
  const body = creativeProviderRequest(input);
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([input.operation, creativeModel(input.operation).id, body])));
}
