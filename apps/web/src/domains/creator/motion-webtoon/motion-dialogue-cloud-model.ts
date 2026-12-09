import { getVoiceCharacterPreset, type VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";
import type { PromoCloudVoiceRenderRequest } from "../promo/promo-cloud-voice";
import { buildCaptionTrack } from "./motion-webtoon-captions";
import type { MotionCharacter, MotionEpisode } from "./motion-webtoon-model";

export const MOTION_CLOUD_VOICES = ["Charon", "Aoede", "Gacrux", "Puck", "Kore", "Orus", "Leda", "Sulafat"] as const;
export type MotionCloudVoice = (typeof MOTION_CLOUD_VOICES)[number] | `custom:${string}`;
export type MotionCloudVoiceSettings = Readonly<Record<string, MotionCloudVoice>>;
export type MotionDialogueIssue = "no-dialogue" | "duration" | "clips" | "text" | "timing" | "generated-timing" | "character" | "custom-voice" | "storage" | "generation" | "cancelled";
export class MotionDialogueError extends Error {
  constructor(readonly issue: MotionDialogueIssue) { super(issue); this.name = "MotionDialogueError"; }
}
const PRESET_VOICE: Readonly<Record<VoiceCharacterPresetId, MotionCloudVoice>> = {
  narrator: "Charon", friendly: "Aoede", mystic: "Gacrux", passionate: "Puck", dramatic: "Kore", artisan: "Orus",
};
export function isMotionCloudVoice(value: unknown): value is MotionCloudVoice {
  return MOTION_CLOUD_VOICES.some((voice) => voice === value) || (typeof value === "string" && /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value));
}
export function motionCloudVoiceFor(character: MotionCharacter, settings: MotionCloudVoiceSettings): MotionCloudVoice {
  const selected = settings[character.id];
  return isMotionCloudVoice(selected) ? selected : PRESET_VOICE[character.presetId] ?? "Charon";
}

/** 자막과 같은 원본 컷 타이밍을 사용하고 유료 호출 전에 입력 한도를 검사한다. */
export function buildMotionCloudDialogueRequest(episode: MotionEpisode, settings: MotionCloudVoiceSettings): PromoCloudVoiceRenderRequest {
  const track = buildCaptionTrack(episode);
  if (!Number.isFinite(track.totalDurationSeconds) || track.totalDurationSeconds > 60) throw new MotionDialogueError("duration");
  if (!track.cues.length) throw new MotionDialogueError("no-dialogue");
  if (track.cues.length > 48) throw new MotionDialogueError("clips");
  const clips = track.cues.map((cue) => {
    if (!cue.text.trim() || cue.text.length > 1500) throw new MotionDialogueError("text");
    const durationSec = cue.endSeconds - cue.startSeconds;
    if (!Number.isFinite(cue.startSeconds) || !Number.isFinite(durationSec) || cue.startSeconds < 0 || durationSec <= 0 || cue.endSeconds > track.totalDurationSeconds + 0.001) throw new MotionDialogueError("timing");
    const line = episode.cuts[cue.cutIndex]?.dialogues.find((entry) => entry.id === cue.dialogueId);
    const character = episode.characters.find((entry) => entry.id === line?.characterId);
    if (!character) throw new MotionDialogueError("character");
    const voice = motionCloudVoiceFor(character, settings);
    return { id: cue.id, text: cue.text, startSec: cue.startSeconds, durationSec,
      voice, style: voice.startsWith("custom:") ? undefined : getVoiceCharacterPreset(character.presetId).descriptionEn.slice(0, 240),
      language: /[가-힣ㄱ-ㅎㅏ-ㅣ]/u.test(cue.text) ? "ko" : /[ぁ-んァ-ヶ]/u.test(cue.text) ? "ja" : "en" };
  });
  return { provider: "gemini", clips, durationSec: track.totalDurationSeconds };
}
export function motionDialogueInputKey(episodeId: string, request: PromoCloudVoiceRenderRequest): string {
  return JSON.stringify({ schemaVersion: 1, episodeId, request });
}
export async function motionDialogueFingerprint(input: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
  return `sha256:${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
