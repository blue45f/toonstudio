import { creatorIntelligenceClient, type VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";
import type { PromoCloudVoiceRenderRequest } from "../promo/promo-cloud-voice";
import type { MotionDialogueScope, MotionStoredDialogue } from "./motion-dialogue-device-store";
import { MotionDialogueError } from "./motion-dialogue-cloud-model";
import { decodeMotionDialogueWave } from "./motion-dialogue-wave";

const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const cache = new Map<string, VoiceSynthesizeResponse>();
let cacheBytes = 0;
function remember(key: string, response: VoiceSynthesizeResponse) {
  if (response.status !== "ready" || !response.audioBase64 || !response.mimeType || response.audioBase64.length > MAX_CACHE_BYTES) return;
  cacheBytes -= cache.get(key)?.audioBase64?.length ?? 0;
  cache.set(key, response);
  cacheBytes += response.audioBase64.length;
  while (cacheBytes > MAX_CACHE_BYTES || cache.size > 96) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cacheBytes -= cache.get(oldest)?.audioBase64?.length ?? 0;
    cache.delete(oldest);
  }
}

/** 성공한 대사는 계정·회차·동일 음성 입력에 한해서만 재시도에 재사용한다. 자동 재호출은 하지 않는다. */
export async function renderMotionCloudDialogue(scope: MotionDialogueScope, fingerprint: string, request: PromoCloudVoiceRenderRequest,
  options: { readonly signal: AbortSignal; readonly isCurrent: () => boolean; readonly onProgress: (completed: number, total: number) => void },
): Promise<MotionStoredDialogue> {
  const { renderPromoCloudVoiceTimeline, createPromoCloudVoiceCache } = await import("../promo/promo-cloud-voice");
  const ensureCurrent = () => { if (options.signal.aborted || !options.isCurrent()) throw new DOMException("Cancelled", "AbortError"); };
  ensureCurrent();
  // 원본 cue 식별자와 저장 지문은 유지하고 공용 음성 렌더러의 식별자 계약만 변환한다.
  const promoRequest = { ...request, clips: request.clips.map((clip, index) => ({ ...clip, id: `motion-dialogue-${index + 1}` })) };
  const result = await renderPromoCloudVoiceTimeline(promoRequest, {
    cache: createPromoCloudVoiceCache(), signal: options.signal, onProgress: options.onProgress,
    synthesize: async (input, signal) => {
      ensureCurrent();
      const key = JSON.stringify([scope.ownerId, scope.episodeId, input]);
      const existing = cache.get(key);
      if (existing) return existing;
      const response = input.voice?.startsWith("custom:")
        ? await creatorIntelligenceClient.customVoiceSynthesize(input.voice.slice(7), input.text, signal)
        : await creatorIntelligenceClient.voiceSynthesize(input, signal);
      // 이미 과금된 응답은 취소 후에도 원래 계정·입력의 재시도 캐시로 남긴다.
      remember(key, response);
      ensureCurrent();
      return response;
    },
  });
  ensureCurrent();
  if (result.status === "needs_timing") throw new MotionDialogueError("generated-timing");
  return { fingerprint, blob: result.blob, pcm: decodeMotionDialogueWave(new Uint8Array(await result.blob.arrayBuffer())),
    generatedClipCount: result.generatedClipCount, overrunClipIds: [] };
}
