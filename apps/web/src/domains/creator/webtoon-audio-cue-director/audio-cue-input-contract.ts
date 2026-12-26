import type { EpisodeAudioCueSheetInput, KoreanLipSyncInput } from "./audio-cue-director-engine";

export const SPEECH_EMOTION_TONES = ["calm", "urgent", "whisper", "shout"] as const;
export const BGM_MOOD_IDS = [
  "calm-daily", "mystery-pulse", "action-surge", "emotional-piano", "horror-drone", "silence-breath",
] as const;
export const SFX_CATEGORY_IDS = [
  "impact-hit", "whoosh-slash", "heartbeat-pulse", "door-creak",
  "spark-chime", "crowd-murmur", "footstep-echo", "silence-drop",
] as const;

export const MAX_AUDIO_CUTS = 64;
export const MAX_DIALOGUE_LENGTH = 512;
export const MAX_SFX_PER_CUT = 32;
export const MAX_LIP_SYNC_FRAMES = 30000;
export const MAX_AUDIO_INPUT_TEXT = 1048576;

function checkNumber(value: number | undefined, maximum = 86400000): void {
  if (value !== undefined && (!Number.isFinite(value) || Math.abs(value) > maximum)) throw new RangeError("오디오 큐 수치가 예제에서 쓸 수 있는 범위를 벗어났어요.");
}
function checkText(value: string, maximum = 2048): void {
  if (typeof value !== "string" || value.length > maximum) throw new RangeError("오디오 큐 원문이 길이 한도를 넘었어요.");
}
function checkId(value: string, ids: Set<string>): void {
  checkText(value, 256);
  if (!value.trim() || /[\r\n]/u.test(value) || ids.has(value)) throw new RangeError("오디오 큐 ID는 비어 있지 않은 고유한 한 줄이어야 해요.");
  ids.add(value);
}
export function assertKoreanLipSyncInput(input: KoreanLipSyncInput): void {
  checkText(input.text, MAX_DIALOGUE_LENGTH);
  checkText(input.speaker ?? "");
  checkNumber(input.startTimeMs); checkNumber(input.fps, 10000); checkNumber(input.syllablesPerSecond, 10000);
  if ((input.startTimeMs ?? 0) < 0) throw new RangeError("시작 시간은 음수일 수 없어요.");
  if (input.emotionTone !== undefined && !SPEECH_EMOTION_TONES.includes(input.emotionTone)) throw new RangeError("지원하지 않는 감정 톤이에요.");
}
export function assertAudioCueInput(input: EpisodeAudioCueSheetInput): void {
  let inputTextLength = 0;
  function includeText(value: string): void {
    inputTextLength += value.length;
    if (inputTextLength > MAX_AUDIO_INPUT_TEXT) throw new RangeError("오디오 큐 전체 원문이 길이 한도(1048576자)를 넘었어요. 이전 입력과 초안은 그대로 있어요.");
  }
  checkText(input.episodeTitle);
  includeText(input.episodeTitle);
  for (const value of [input.episodeNumber, input.fps, input.targetLufs, input.dialogueDuckingDb, input.duckingAttackMs, input.duckingReleaseMs, input.defaultSyllablesPerSecond]) checkNumber(value, 1000000);
  if (!Array.isArray(input.cuts) || input.cuts.length > MAX_AUDIO_CUTS) throw new RangeError("컷 상한은 64개예요.");
  const cutIds = new Set<string>(); const sfxIds = new Set<string>(); let totalText = 0;
  for (const cut of input.cuts) {
    checkId(cut.id, cutIds); checkText(cut.label);
    assertKoreanLipSyncInput({ text: cut.dialogue, speaker: cut.speaker, emotionTone: cut.emotionTone, syllablesPerSecond: cut.syllablesPerSecond });
    totalText += cut.dialogue.length;
    if (totalText > 4096) throw new RangeError("에피소드 대사 상한은 4096자예요.");
    checkNumber(cut.panelHeightPx, 100000); checkNumber(cut.minCutDurationMs, 600000); checkNumber(cut.crossfadeMs, 1000000);
    if (!BGM_MOOD_IDS.includes(cut.bgmMood)) throw new RangeError("지원하지 않는 BGM 무드예요.");
    for (const value of [cut.id, cut.label, cut.speaker ?? "", cut.dialogue, cut.emotionTone ?? "", cut.bgmMood]) includeText(value);
    if ((cut.sfxMarkers?.length ?? 0) > MAX_SFX_PER_CUT) throw new RangeError("컷별 SFX 상한은 32개예요.");
    for (const marker of cut.sfxMarkers ?? []) {
      checkId(marker.id, sfxIds); checkText(marker.label);
      if (!SFX_CATEGORY_IDS.includes(marker.category)) throw new RangeError("지원하지 않는 SFX 분류예요.");
      for (const value of [marker.id, marker.label, marker.category]) includeText(value);
      for (const value of [marker.offsetRatio01, marker.gainDb, marker.pan, marker.durationMs]) checkNumber(value, 1000000);
    }
  }
}

