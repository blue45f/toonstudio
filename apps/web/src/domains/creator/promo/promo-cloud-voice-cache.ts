import type { CreatorIntelligenceVoiceProvider, VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";

export interface PromoCloudVoiceIdentityInput {
  readonly text: string;
  readonly style?: string;
  readonly voice?: string;
  readonly language?: string;
}

export interface PromoCloudVoiceOriginal {
  readonly inputIdentity: string;
  readonly provider: VoiceSynthesizeResponse["provider"];
  readonly model?: string;
  readonly voice?: string;
  readonly generatedAt?: string;
  readonly audioBase64: string;
  readonly mimeType: "audio/wav" | "audio/mpeg";
  readonly durationSec?: number;
}

export type PromoCloudVoiceCache = Map<string, PromoCloudVoiceOriginal>;

const MAX_ORIGINALS = 96;
const MAX_ORIGINAL_BYTES = 64 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

export function createPromoCloudVoiceCache(): PromoCloudVoiceCache {
  return new Map();
}

/** 시간 조정은 같은 유료 결과를 재사용하며, 발화 내용과 생성 설정만 새 요청을 구분한다. */
export function promoCloudVoiceInputIdentity(
  provider: CreatorIntelligenceVoiceProvider,
  clip: PromoCloudVoiceIdentityInput,
): string {
  return JSON.stringify([provider, clip.text, clip.style || "", clip.voice || "", clip.language || ""]);
}

export function getPromoCloudVoiceOriginal(
  cache: PromoCloudVoiceCache,
  provider: CreatorIntelligenceVoiceProvider,
  clip: PromoCloudVoiceIdentityInput,
): PromoCloudVoiceOriginal | undefined {
  return cache.get(promoCloudVoiceInputIdentity(provider, clip));
}

export class PromoCloudVoiceCacheMissError extends Error {
  constructor(readonly clipIds: readonly string[]) {
    super("입력 내용이 바뀌었거나 아직 생성하지 않은 대사가 있어요. 보관한 음성만 적용할 수 있어요.");
    this.name = "PromoCloudVoiceCacheMissError";
  }
}

/** 원본을 자동 삭제하지 않고 다음 유료 요청 전에 보관 여유를 확인한다. */
export function ensurePromoCloudVoiceCacheCapacity(cache: PromoCloudVoiceCache): void {
  const bytes = [...cache.values()].reduce((sum, original) => sum + Math.ceil(original.audioBase64.length * 3 / 4), 0);
  if (cache.size >= MAX_ORIGINALS || bytes + MAX_RESPONSE_BYTES > MAX_ORIGINAL_BYTES) {
    throw new Error("음성 원본 보관 공간이 찼어요. 필요한 원본을 내려받고 보관 목록을 비운 뒤 새 음성을 생성해 주세요.");
  }
}

export function retainPromoCloudVoiceOriginal(
  cache: PromoCloudVoiceCache,
  inputIdentity: string,
  response: VoiceSynthesizeResponse,
): PromoCloudVoiceOriginal {
  if (response.status !== "ready" || !response.audioBase64 || !response.mimeType) {
    throw new Error(response.status === "not_configured"
      ? "선택한 클라우드 음성 제공처가 아직 연결되지 않았어요."
      : "선택한 클라우드 음성 제공처를 지금 사용할 수 없어요.");
  }
  const original: PromoCloudVoiceOriginal = {
    inputIdentity,
    provider: response.provider,
    audioBase64: response.audioBase64,
    mimeType: response.mimeType,
    ...(response.model === undefined ? {} : { model: response.model }),
    ...(response.voice === undefined ? {} : { voice: response.voice }),
    ...(response.generatedAt === undefined ? {} : { generatedAt: response.generatedAt }),
  };
  cache.set(inputIdentity, original);
  return original;
}
