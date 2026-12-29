import { z } from "zod";
import { comfyWorkflowTemplateIdSchema } from "@toonstudio/contracts/scenario-node-pipeline";
import { VOICE_CHARACTER_PRESET_IDS } from "@/shared/voice/voice-character-presets";
import { MOTION_EASING_PRESETS } from "./motion-webtoon-easing";
import { CAMERA_MOVES, CUT_TRANSITIONS, MOTION_SCENE_MOODS, type MotionEpisode } from "./motion-webtoon-model";
import { SAMPLE_CUT_IMAGE_URIS } from "./motion-webtoon-sample-art";

export const MOTION_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
export const MOTION_EPISODE_MAX_MEDIA_BYTES = 128 * 1024 * 1024;
export const MOTION_EPISODE_MAX_CUTS = 500;
const identity = z.string().min(1).max(240).refine((value) => value.trim() === value);
const text = z.string().max(20_000);
const focus = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const motionProvenanceSchema = z.object({
  templateId: comfyWorkflowTemplateIdSchema, seed: z.number().finite().int().min(0), checkpointName: z.string().max(200),
  controlNetName: z.string().max(200).optional(), imageContentHash: z.string().max(128).optional(), commercialRightsVerified: z.boolean().optional(),
});
export const motionBalloonSafeZoneSchema = z.object({
  layout: z.enum(["none", "top-right-lead", "top-left-lead", "dual-diagonal"]),
  boxes: z.array(z.object({ xNorm: z.number().min(0).max(1), yNorm: z.number().min(0).max(1), widthNorm: z.number().min(0).max(1), heightNorm: z.number().min(0).max(1), roleKo: text })).max(64),
  subjectFocus: focus,
});

/** 저장 원고의 이미지 주소는 실행 가능한 URL과 임의 SVG를 받지 않는다. 내장 샘플은 원문으로 식별한다. */
export function isMotionEpisodeImageUrl(value: string): boolean {
  if (!value) return true;
  if (SAMPLE_CUT_IMAGE_URIS.includes(value)) return true;
  if (/^data:image\/(?:png|jpeg|webp);base64,/u.test(value)) return value.length <= Math.ceil(MOTION_IMAGE_MAX_BYTES / 3) * 4 + 50;
  if (value.length > 16_000 || value.includes("\\") || [...value].some((character) => character.charCodeAt(0) <= 32)) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "https:" && !parsed.username && !parsed.password) || parsed.protocol === "blob:";
  } catch { return false; }
}

export const motionEpisodeSchema = z.object({
  id: identity,
  titleKo: text,
  titleEn: text,
  baselineProvenance: motionProvenanceSchema.optional(),
  characters: z.array(z.object({ id: identity, nameKo: text, nameEn: text, presetId: z.enum(VOICE_CHARACTER_PRESET_IDS) })).max(200),
  cuts: z.array(z.object({
    id: identity,
    imageUrl: z.string().refine(isMotionEpisodeImageUrl),
    altKo: text,
    altEn: text,
    direction: z.object({
      cameraMove: z.enum(CAMERA_MOVES), durationSeconds: z.number().min(2).max(30), intensity: z.number().min(0).max(1),
      easing: z.enum(MOTION_EASING_PRESETS.map((preset) => preset.id)).optional(),
      focusStart: focus.optional(), focusEnd: focus.optional(),
      livingPreset: z.enum(["subtle-breath", "eye-blink", "hair-breeze", "parallax-dolly-in", "rain-drift"]).optional(),
    }),
    transitionIn: z.enum(CUT_TRANSITIONS),
    bgm: z.object({ sceneMood: z.enum(MOTION_SCENE_MOODS), crossfadeSeconds: z.number().min(0).max(30), duckingDb: z.number().min(-60).max(0).optional() }),
    dialogues: z.array(z.object({ id: identity, text, characterId: identity, startOffsetSeconds: z.number().min(0).max(30) })).max(200),
    sfxCues: z.array(z.object({ kind: z.string().min(1).max(100), atSeconds: z.number().min(0).max(30) })).max(200).optional(),
    provenance: motionProvenanceSchema.optional(),
    balloonSafeZone: motionBalloonSafeZoneSchema.optional(),
  })).max(MOTION_EPISODE_MAX_CUTS),
}).superRefine((episode, context) => {
  const unique = (ids: readonly string[], path: string) => {
    if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "중복 식별자", path: [path] });
  };
  unique(episode.characters.map((character) => character.id), "characters");
  unique(episode.cuts.map((cut) => cut.id), "cuts");
  for (const cut of episode.cuts) unique(cut.dialogues.map((line) => line.id), "cuts");
});

export function parseMotionEpisode(value: unknown): MotionEpisode { return motionEpisodeSchema.parse(value); }

export function validateMotionRasterBytes(bytes: Uint8Array, mime: string): void {
  const png = mime === "image/png" && bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const jpeg = mime === "image/jpeg" && bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = mime === "image/webp" && bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  if (bytes.length > MOTION_IMAGE_MAX_BYTES || !(png || jpeg || webp)) throw new Error("지원하지 않거나 손상된 컷 이미지입니다.");
}

export function decodeMotionRasterDataUrl(value: string): { bytes: Uint8Array; mime: string } {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/u.exec(value);
  if (!match?.[1] || !match[2] || match[2].length % 4 !== 0 || match[2].length > Math.ceil(MOTION_IMAGE_MAX_BYTES / 3) * 4) throw new Error("잘못된 컷 이미지 데이터입니다.");
  const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
  validateMotionRasterBytes(bytes, match[1]);
  return { bytes, mime: match[1] };
}

export function encodeMotionRasterDataUrl(bytes: Uint8Array, mime: string): string {
  validateMotionRasterBytes(bytes, mime);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return `data:${mime};base64,${btoa(binary)}`;
}
