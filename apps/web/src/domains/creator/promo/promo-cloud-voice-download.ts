import { decodeBase64Audio } from "./promo-cloud-voice";
import type { PromoCloudVoiceOriginal } from "./promo-cloud-voice-cache";

/** 오디오 디코딩 실패도 받은 바이트 그대로 저장하고, 잘못된 base64는 원문 JSON으로 남긴다. */
export function promoCloudVoiceOriginalDownload(original: PromoCloudVoiceOriginal) {
  try {
    return {
      blob: new Blob([decodeBase64Audio(original.audioBase64)], { type: original.mimeType }),
      extension: original.mimeType === "audio/mpeg" ? "mp3" : "wav",
      audio: true,
    };
  } catch {
    return {
      blob: new Blob([JSON.stringify(original, null, 2)], { type: "application/json" }),
      extension: "json",
      audio: false,
    };
  }
}
