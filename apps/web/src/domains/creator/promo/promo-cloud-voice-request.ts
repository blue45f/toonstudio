import { normalizeNaturalSpeechText } from "../../../shared/lib/natural-browser-speech";
import type { CreatorIntelligenceVoiceProvider } from "../creator-intelligence/studio-creator-intelligence-client";
import type { PromoCloudVoiceRenderRequest } from "./promo-cloud-voice";
import type { PromoProject } from "./promo-model";
import { PROMO_VOICE_PRESETS } from "./promo-voice-director";
import { buildPromoVoiceSequence, createPromoVoiceStudio } from "./promo-voice-studio";
import type { PromoVoiceSpeaker } from "./promo-voice-studio-model";

export type PromoCloudVoiceGenerationRequest = PromoCloudVoiceRenderRequest;

export function promoCloudVoiceLanguage(text: string): "ko" | "ja" | "en" {
  if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/u.test(text)) return "ko";
  if (/[ぁ-んァ-ヶ一-龯]/u.test(text)) return "ja";
  return "en";
}

function cloudStyle(speaker: PromoVoiceSpeaker): string {
  const preset = PROMO_VOICE_PRESETS.find((candidate) => candidate.id === speaker.presetId)
    ?? PROMO_VOICE_PRESETS[0];
  const gender = speaker.gender === "female"
    ? "여성적인 음색"
    : speaker.gender === "male" ? "남성적인 음색" : "중성적인 음색";
  return `${preset.description}. ${gender}. 자연스럽고 명확하게 말하며 대본에 없는 내용은 읽지 않는다.`;
}

/** 새 생성과 보관 원본 적용이 현재 발음·화자 설정·배치 시간을 같은 방식으로 읽는다. */
export function buildPromoCloudVoiceRequest(
  project: PromoProject,
  provider: CreatorIntelligenceVoiceProvider,
  geminiVoice = "Kore",
): PromoCloudVoiceGenerationRequest {
  const studio = project.voiceStudio ?? createPromoVoiceStudio(project);
  const sequence = buildPromoVoiceSequence({ ...project, voiceStudio: studio }, []);
  const pronunciations = studio.pronunciations.map(({ source, spoken }) => ({ source, spoken }));
  return {
    provider,
    durationSec: project.seconds,
    clips: sequence.clips.map(({ clip, speaker }) => ({
      id: clip.id,
      text: normalizeNaturalSpeechText(clip.text, pronunciations),
      startSec: clip.startSec,
      durationSec: clip.durationSec,
      style: cloudStyle(speaker),
      language: promoCloudVoiceLanguage(clip.text),
      ...(provider === "gemini" ? { voice: geminiVoice } : {}),
    })),
  };
}

export function promoCloudVoiceRequestMatchesProject(
  request: PromoCloudVoiceGenerationRequest,
  project: PromoProject,
): boolean {
  const current = buildPromoCloudVoiceRequest(project, request.provider, request.clips[0]?.voice);
  return current.durationSec === request.durationSec && current.clips.length === request.clips.length
    && current.clips.every((clip, index) => {
      const requested = request.clips[index];
      return requested !== undefined && clip.id === requested.id && clip.text === requested.text
        && clip.style === requested.style && clip.voice === requested.voice && clip.language === requested.language
        && clip.startSec === requested.startSec && clip.durationSec === requested.durationSec;
    });
}
