import type { CreativeOperation, CreativeReference, CreativeRequest } from "./creative-provider-schema";

export const CREATIVE_PROMPT_LIMIT = 2000;

export interface CreativeFormOptions {
  readonly seed: string;
  readonly frameRate: number;
  readonly numFrames: number;
  readonly videoStrength: number;
  readonly count: number;
  readonly size: "square_hd" | "portrait_16_9" | "landscape_16_9" | "auto_2K";
  readonly durationSec: number;
  readonly aspect: "16:9" | "9:16" | "1:1";
  readonly resolution: "480p" | "720p" | "1080p";
  readonly generateAudio: boolean;
  readonly upscaleFactor: number;
  readonly layers: number;
  readonly expand: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
}
export const DEFAULT_CREATIVE_OPTIONS: CreativeFormOptions = {
  seed: "",
  frameRate: 24, numFrames: 120, videoStrength: 1,
  count: 1, size: "square_hd", durationSec: 6, aspect: "16:9", resolution: "720p", generateAudio: false,
  upscaleFactor: 2, layers: 4, expand: { left: 128, right: 128, top: 0, bottom: 0 },
};

/** 공급자가 받지 않는 옵션을 다른 도구의 폼 상태에서 유출하지 않는다. */
export function creativeOptionsForOperation(operation: CreativeOperation, form: CreativeFormOptions): NonNullable<CreativeRequest["options"]> {
  const seed = form.seed.trim() ? { seed: Number(form.seed) } : {};
  switch (operation) {
    case "image-generate": case "image-edit": return { count: form.count, size: form.size, ...seed };
    case "image-inpaint": return { count: Math.min(4, form.count), ...seed };
    case "image-expand": return { count: Math.min(4, form.count), expand: { ...form.expand }, ...seed };
    case "image-upscale": return { upscaleFactor: form.upscaleFactor, ...seed };
    case "image-layers": return { layers: form.layers, ...seed };
    case "video-reference": return { durationSec: form.durationSec, aspect: form.aspect, resolution: form.resolution === "1080p" ? "720p" : form.resolution, generateAudio: form.generateAudio };
    case "video-frames": return { durationSec: [4, 6, 8].includes(form.durationSec) ? form.durationSec : 6, aspect: form.aspect === "1:1" ? "16:9" : form.aspect, resolution: form.resolution === "480p" ? "720p" : form.resolution, generateAudio: form.generateAudio, ...seed };
    case "video-extend": return { durationSec: form.durationSec };
    case "video-inpaint": return { frameRate: form.frameRate, numFrames: form.numFrames, videoStrength: form.videoStrength, generateAudio: form.generateAudio, ...seed };
    case "image-remove-background": case "avatar": case "video-lipsync": case "visual-prompt": return {};
  }
}

export function creativeReferenceAccept(operation: CreativeOperation | "resize"): string {
  if (operation === "video-reference") return "image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/mpeg,audio/wav,audio/x-wav";
  if (operation === "avatar") return "image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/x-wav";
  if (operation === "video-lipsync") return "video/mp4,video/webm,audio/mpeg,audio/wav,audio/x-wav";
  if (operation === "video-extend" || operation === "video-inpaint") return "video/mp4,video/webm";
  return "image/png,image/jpeg,image/webp";
}

export function creativeReferenceRole(operation: CreativeOperation | "resize", kind: CreativeReference["kind"], index: number): CreativeReference["role"] {
  if (operation === "video-frames") return index === 0 ? "first-frame" : "last-frame";
  if (operation === "video-inpaint") return index === 0 ? "source" : "mask";
  if (operation === "image-edit") return index === 0 ? "source" : "reference";
  if (operation === "avatar" || operation === "video-lipsync") return "source";
  if (operation === "video-reference") return "reference";
  return kind === "audio" ? "reference" : "source";
}

export function creativeReferenceLimit(operation: CreativeOperation | "resize"): number {
  if (operation === "image-generate") return 0;
  if (operation === "image-edit") return 10;
  if (operation === "video-reference") return 12;
  if (["video-frames", "video-inpaint", "avatar", "video-lipsync"].includes(operation)) return 2;
  return 1;
}
