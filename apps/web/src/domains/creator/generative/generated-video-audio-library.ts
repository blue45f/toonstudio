import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { assertLipSyncActive } from "../animation/lip-sync-audio";
import { creatorIntelligenceClient, type VoiceSynthesizeResponse } from "../creator-intelligence/studio-creator-intelligence-client";
import { bindStudioMediaOriginal, withStudioMediaSourceHash } from "../media-provenance/studio-media-provenance";
import { readGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.audioLibrary", ko, en);
const ASSET_ROOT = "/assets/virtual-studio/ambient-audio/";
export const GENERATED_VIDEO_CC0_SOUNDS = [
  { id: "window-rain", file: "window-rain.ogg", titleKo: "창가의 빗소리", titleEn: "Rain at the window", durationSec: 27, bytes: 550049,
    sha256: "4f659f68cf5219007d0bb0969a1862491ceee4057fda4c491c6001e8608fa2cb" },
  { id: "gentle-window-rain", file: "gentle-window-rain.ogg", titleKo: "잔잔한 빗소리", titleEn: "Gentle rain", durationSec: 45, bytes: 913769,
    sha256: "73a0f5ef19ed9f64599c0425b1fb52d857acfc42c0fd5eab85c4577ace18f0ed" },
] as const;
export const GENERATED_VIDEO_CC0_PROVENANCE = Object.freeze({
  author: "Ylmir", sourceUrl: "https://opengameart.org/content/rain-loopable", license: "CC0-1.0",
  licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", manifestUrl: `${ASSET_ROOT}provenance.json`,
});
export const GENERATED_VIDEO_VOICES = ["Charon", "Aoede", "Gacrux", "Puck", "Kore", "Orus", "Leda", "Sulafat"] as const;
export type GeneratedVideoVoice = (typeof GENERATED_VIDEO_VOICES)[number];
export type GeneratedVideoLibraryRequest =
  | { readonly kind: "cc0"; readonly id: string; readonly startSec: number; readonly sourceStartSec: number; readonly durationSec: number }
  | { readonly kind: "saved-music"; readonly id: string; readonly startSec: number }
  | { readonly kind: "voice"; readonly text: string; readonly voice: GeneratedVideoVoice; readonly startSec: number };
export interface GeneratedVideoLibraryScope { readonly ownerId: string; readonly projectId: string }
export interface GeneratedVideoLibraryDependencies {
  readonly fetch: typeof fetch;
  readonly decode: typeof readGeneratedVideoAudio;
  readonly synthesize: typeof creatorIntelligenceClient.voiceSynthesize;
  readonly isCurrent?: () => boolean;
}

/** 유료 응답은 같은 계정·프로젝트·입력의 재시도에만 재사용한다. 원본 응답을 잘라 저장하지 않는다. */
export function createGeneratedVideoVoiceCache(maxBytes = 24 * 1024 * 1024) {
  const entries = new Map<string, VoiceSynthesizeResponse>(); let bytes = 0;
  return {
    get: (key: string) => entries.get(key),
    put(key: string, value: VoiceSynthesizeResponse) {
      const size = value.audioBase64?.length ?? 0;
      if (!size || size > maxBytes || value.status !== "ready") return;
      bytes -= entries.get(key)?.audioBase64?.length ?? 0;
      entries.delete(key); entries.set(key, value); bytes += size;
      while (bytes > maxBytes || entries.size > 32) {
        const oldest = entries.keys().next().value; if (oldest === undefined) break;
        bytes -= entries.get(oldest)?.audioBase64?.length ?? 0; entries.delete(oldest);
      }
    },
  };
}
const voiceCache = createGeneratedVideoVoiceCache();

async function readExactAsset(response: Response, expectedBytes: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body) throw new Error(t("효과음 파일을 가져오지 못했어요. 연결을 확인하고 다시 시도해 주세요.", "Could not load the sound. Check your connection and retry."));
  const declared = response.headers.get("content-length");
  if (declared && Number(declared) !== expectedBytes) { await response.body.cancel(); throw new Error(t("효과음 원본의 길이가 출처 기록과 달라요.", "The sound length differs from its provenance record.")); }
  const bytes = new Uint8Array(new ArrayBuffer(expectedBytes)); const reader = response.body.getReader(); let offset = 0;
  try {
    for (;;) {
      assertLipSyncActive(signal); const chunk = await reader.read(); assertLipSyncActive(signal);
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > expectedBytes) throw new Error(t("효과음 원본의 길이가 출처 기록과 달라요.", "The sound length differs from its provenance record."));
      bytes.set(chunk.value, offset); offset += chunk.value.byteLength;
    }
    if (offset !== expectedBytes) throw new Error(t("효과음 파일이 끝까지 전송되지 않았어요.", "The sound download is incomplete."));
    return bytes;
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
  finally { reader.releaseLock(); }
}

function voiceFile(response: VoiceSynthesizeResponse, voice: string): File {
  const encoded = response.audioBase64;
  if (response.status !== "ready" || !encoded || !["audio/wav", "audio/mpeg"].includes(response.mimeType ?? "")) throw new Error(t("음성 생성이 준비되지 않았어요. 음성 공급자 설정을 확인해 주세요.", "Voice generation is unavailable. Check your voice provider configuration."));
  const paddingStart = encoded.indexOf("=");
  if (encoded.length > 32 * 1024 * 1024 || encoded.length % 4 !== 0 || /[^A-Za-z0-9+/=]/u.test(encoded) || (paddingStart !== -1 && (paddingStart < encoded.length - 2 || !/^={1,2}$/u.test(encoded.slice(paddingStart))))) throw new Error(t("음성 응답의 파일 형식이나 용량이 올바르지 않아요.", "The voice response has an invalid file format or size."));
  const raw = atob(encoded); const bytes = Uint8Array.from(raw, (character) => character.charCodeAt(0));
  return new File([bytes], `dialogue-${voice}.${response.mimeType === "audio/wav" ? "wav" : "mp3"}`, { type: response.mimeType });
}

/** 실제 배포 자산 또는 실제 합성 응답만 해독한다. 미지원·취소는 빈 오디오로 바꾸지 않는다. */
export async function loadGeneratedVideoLibraryAudio(request: GeneratedVideoLibraryRequest, scope: GeneratedVideoLibraryScope, signal: AbortSignal,
  dependencies: Partial<GeneratedVideoLibraryDependencies> = {}, cache = voiceCache,
): Promise<GeneratedVideoAudioTrack> {
  const active = () => { assertLipSyncActive(signal); if (dependencies.isCurrent?.() === false) throw new DOMException(t("계정 또는 프로젝트가 바뀌어 오디오 작업을 중단했어요.", "The account or project changed. The audio operation stopped."), "AbortError"); };
  active();
  if (!Number.isFinite(request.startSec) || request.startSec < 0 || request.startSec >= 240) throw new RangeError(t("오디오 시작 위치는 0초 이상, 240초 미만이어야 해요.", "Audio must start between zero and 240 seconds."));
  const decode = dependencies.decode ?? readGeneratedVideoAudio;
  if (request.kind === "saved-music") {
    if (!scope.projectId) throw new RangeError(t("음악을 추가할 프로젝트를 선택해 주세요.", "Select the project for this music."));
    const { loadGeneratedVideoSavedMusic } = await import("./generated-video-saved-music"); active();
    const track = await loadGeneratedVideoSavedMusic(scope.ownerId, request.id, request.startSec, signal, { decode }); active(); return track;
  }
  if (request.kind === "cc0") {
    const sound = GENERATED_VIDEO_CC0_SOUNDS.find((item) => item.id === request.id);
    if (!sound || !Number.isFinite(request.sourceStartSec) || !Number.isFinite(request.durationSec) || request.sourceStartSec < 0 || request.durationSec <= 0 || request.sourceStartSec + request.durationSec > sound.durationSec) throw new RangeError(t("효과음 원본 안에서 시작과 길이를 선택해 주세요.", "Choose a start and duration within the sound."));
    const response = await (dependencies.fetch ?? fetch)(`${ASSET_ROOT}${sound.file}`, { signal, credentials: "same-origin" });
    const bytes = await readExactAsset(response, sound.bytes, signal); active();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)); active();
    if (Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("") !== sound.sha256) throw new Error(t("효과음 원본이 출처 기록과 일치하지 않아요. 추가하지 않았어요.", "The sound does not match its provenance record and was not added."));
    const track = await decode(new File([bytes], sound.file, { type: "audio/ogg" }), signal); active();
    if (request.sourceStartSec + request.durationSec > track.durationSec + 1 / track.sampleRate) throw new RangeError(t("효과음의 실제 길이보다 긴 구간이에요.", "The range exceeds the sound's decoded duration."));
    return { ...track, timelineStartSec: request.startSec, sourceStartSec: request.sourceStartSec, sourceEndSec: request.sourceStartSec + request.durationSec, provenance: withStudioMediaSourceHash(undefined, sound.sha256) };
  }
  if (!scope.ownerId || !scope.projectId || !request.text.trim() || request.text.length > 1500 || !GENERATED_VIDEO_VOICES.some((voice) => voice === request.voice)) throw new RangeError(t("프로젝트와 음성을 선택하고 1~1,500자의 대사를 입력해 주세요.", "Select a project and voice, then enter 1–1,500 characters."));
  const input = { provider: "gemini" as const, text: request.text.trim(), voice: request.voice, language: /[가-힣ㄱ-ㅎㅏ-ㅣ]/u.test(request.text) ? "ko" : /[ぁ-んァ-ヶ]/u.test(request.text) ? "ja" : "en" };
  const key = JSON.stringify([scope.ownerId, scope.projectId, input]);
  const existing = cache.get(key);
  active();
  const response = existing ?? await (dependencies.synthesize ?? creatorIntelligenceClient.voiceSynthesize)(input, signal);
  // 완료된 공급자 응답은 취소 이후에도 원래 범위의 수동 재시도에서만 재사용한다.
  const file = voiceFile(response, request.voice); cache.put(key, response); active();
  const provenance = await bindStudioMediaOriginal(file, { schemaVersion: 1, origin: "ai-generated", provider: response.provider, ...(response.model === undefined ? {} : { model: response.model }), ...(response.generatedAt === undefined ? {} : { generatedAtIso: response.generatedAt }) }, signal); active();
  const track = await decode(file, signal); active();
  return { ...track, timelineStartSec: request.startSec, provenance };
}
