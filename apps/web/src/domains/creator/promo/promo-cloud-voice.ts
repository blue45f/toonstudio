import {
  creatorIntelligenceClient,
  type CreatorIntelligenceVoiceProvider,
  type VoiceSynthesizeResponse,
} from "../creator-intelligence/studio-creator-intelligence-client";
import {
  ensurePromoCloudVoiceCacheCapacity,
  PromoCloudVoiceCacheMissError,
  promoCloudVoiceInputIdentity,
  retainPromoCloudVoiceOriginal,
  type PromoCloudVoiceCache,
  type PromoCloudVoiceOriginal,
} from "./promo-cloud-voice-cache";
import { parsePromoVoiceGeneration, type PromoVoiceGeneration, type PromoVoiceGenerationClip } from "./promo-voice-generation";

export {
  createPromoCloudVoiceCache,
  getPromoCloudVoiceOriginal,
  PromoCloudVoiceCacheMissError,
  promoCloudVoiceInputIdentity,
  type PromoCloudVoiceCache,
  type PromoCloudVoiceOriginal,
} from "./promo-cloud-voice-cache";

export interface PromoCloudVoiceClipInput {
  readonly id: string;
  readonly text: string;
  readonly startSec: number;
  readonly durationSec: number;
  readonly style?: string;
  readonly voice?: string;
  readonly language?: string;
}

export interface PromoCloudVoiceRenderRequest {
  readonly provider: CreatorIntelligenceVoiceProvider;
  readonly clips: readonly PromoCloudVoiceClipInput[];
  readonly durationSec: number;
}

export interface PromoCloudVoiceOverrun {
  readonly clipId: string;
  readonly durationSec: number;
  readonly availableSec: number;
  readonly overrunSec: number;
}

interface PromoCloudVoiceResultBase {
  readonly provider: CreatorIntelligenceVoiceProvider;
  readonly generatedClipCount: number;
}

export type PromoCloudVoiceRenderResult =
  | (PromoCloudVoiceResultBase & {
    readonly status: "ready";
    readonly blob: Blob;
    readonly generation: PromoVoiceGeneration;
  })
  | (PromoCloudVoiceResultBase & {
    readonly status: "needs_timing";
    readonly overruns: readonly PromoCloudVoiceOverrun[];
  });

type VoiceSynthesizer = (
  input: {
    readonly provider: CreatorIntelligenceVoiceProvider;
    readonly text: string;
    readonly style?: string;
    readonly voice?: string;
    readonly language?: string;
  },
  signal?: AbortSignal,
) => Promise<VoiceSynthesizeResponse>;

const OUTPUT_SAMPLE_RATE = 24_000;
const MAX_TIMELINE_SECONDS = 60;
const SAMPLE_TOLERANCE = 1 / OUTPUT_SAMPLE_RATE;

function ensureActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("취소했어요.", "AbortError");
}

export function decodeBase64Audio(value: string): ArrayBuffer {
  const clean = value.replace(/\s+/gu, "");
  if (!clean) throw new Error("음성 제공처가 빈 오디오를 반환했어요.");
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    throw new Error("음성 제공처의 오디오 형식을 해석하지 못했어요.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

/** 모노 신호를 표준 16-bit little-endian PCM WAV로 저장한다. */
export function encodeMonoPcm16Wave(samples: Float32Array, sampleRate: number): Blob {
  if (!Number.isFinite(sampleRate) || sampleRate < 8_000 || sampleRate > 192_000) {
    throw new Error("오디오 샘플 레이트가 올바르지 않아요.");
  }
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    const pcm = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
    view.setInt16(44 + index * 2, pcm, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function validateRequest(request: PromoCloudVoiceRenderRequest): void {
  if (!Number.isFinite(request.durationSec) || request.durationSec <= 0 || request.durationSec > MAX_TIMELINE_SECONDS) {
    throw new Error("클라우드 음성 타임라인은 60초 이하로 준비해 주세요.");
  }
  if (request.clips.length === 0 || request.clips.length > 48) throw new Error("생성할 대사 클립 수가 올바르지 않아요.");
  const ids = new Set<string>();
  let previousEnd = 0;
  for (const clip of [...request.clips].sort((a, b) => a.startSec - b.startSec)) {
    if (!/^[A-Za-z0-9_-]{1,80}$/u.test(clip.id) || ids.has(clip.id)) throw new Error("대사 클립 식별자가 올바르지 않아요.");
    ids.add(clip.id);
    if (!clip.text.trim() || clip.text.length > 1_500) throw new Error("각 대사는 1,500자 이하로 입력해 주세요.");
    if (!Number.isFinite(clip.startSec) || !Number.isFinite(clip.durationSec)
      || clip.startSec < 0 || clip.durationSec <= 0
      || clip.startSec + clip.durationSec > request.durationSec + SAMPLE_TOLERANCE) {
      throw new Error("대사 타임라인이 영상 길이를 벗어났어요.");
    }
    if (clip.startSec < previousEnd - SAMPLE_TOLERANCE) throw new Error("대사 구간이 겹쳐 있어요. 시작 시간과 길이를 조정해 주세요.");
    previousEnd = clip.startSec + clip.durationSec;
  }
}

async function sha256(bytes: ArrayBuffer): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export async function renderPromoCloudVoiceTimeline(
  request: PromoCloudVoiceRenderRequest,
  options: {
    readonly cache: PromoCloudVoiceCache;
    readonly cacheOnly?: boolean;
    readonly signal?: AbortSignal;
    readonly onProgress?: (completed: number, total: number) => void;
    readonly onOriginal?: (original: PromoCloudVoiceOriginal) => void;
    readonly synthesize?: VoiceSynthesizer;
  },
): Promise<PromoCloudVoiceRenderResult> {
  validateRequest(request);
  ensureActive(options.signal);
  if (options.cacheOnly) {
    const missing = request.clips.filter((clip) => !options.cache.has(promoCloudVoiceInputIdentity(request.provider, clip)));
    if (missing.length > 0) throw new PromoCloudVoiceCacheMissError(missing.map((clip) => clip.id));
  }
  if (typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") {
    throw new Error("이 브라우저는 클라우드 음성 합성을 위한 오디오 렌더링을 지원하지 않아요.");
  }
  const synthesize = options.synthesize ?? creatorIntelligenceClient.voiceSynthesize;
  const decoder = new AudioContext();
  const decoded: Array<{ readonly clip: PromoCloudVoiceClipInput; readonly buffer: AudioBuffer }> = [];
  const generationClips: PromoVoiceGenerationClip[] = [];
  const overruns: PromoCloudVoiceOverrun[] = [];
  try {
    for (const clip of request.clips) {
      ensureActive(options.signal);
      const inputIdentity = promoCloudVoiceInputIdentity(request.provider, clip);
      let original = options.cache.get(inputIdentity);
      if (!original) {
        if (options.cacheOnly) throw new PromoCloudVoiceCacheMissError([clip.id]);
        ensurePromoCloudVoiceCacheCapacity(options.cache);
        const response = await synthesize({
          provider: request.provider,
          text: clip.text,
          ...(clip.style ? { style: clip.style } : {}),
          ...(clip.voice ? { voice: clip.voice } : {}),
          ...(clip.language ? { language: clip.language } : {}),
        }, options.signal);
        original = retainPromoCloudVoiceOriginal(options.cache, inputIdentity, response);
        options.onOriginal?.(original);
      }
      // 취소 직전에 도착한 유료 결과도 먼저 보관한 뒤 작업을 멈춘다.
      ensureActive(options.signal);
      const audio = decodeBase64Audio(original.audioBase64);
      const buffer = await decoder.decodeAudioData(audio.slice(0));
      if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error("생성된 음성의 길이를 확인하지 못했어요.");
      original = { ...original, durationSec: buffer.duration };
      options.cache.set(inputIdentity, original);
      options.onOriginal?.(original);
      ensureActive(options.signal);
      const availableSec = Math.min(clip.durationSec, request.durationSec - clip.startSec);
      if (buffer.duration > availableSec + SAMPLE_TOLERANCE) {
        overruns.push({ clipId: clip.id, durationSec: buffer.duration, availableSec, overrunSec: buffer.duration - availableSec });
      }
      const [inputHash, outputHash] = await Promise.all([
        sha256(new TextEncoder().encode(inputIdentity).buffer), sha256(audio),
      ]);
      generationClips.push({
        clipId: clip.id,
        provider: original.provider,
        ...(original.model === undefined ? {} : { model: original.model }),
        ...(original.voice === undefined ? {} : { voice: original.voice }),
        ...(original.generatedAt === undefined ? {} : { generatedAt: original.generatedAt }),
        durationSec: buffer.duration,
        startSec: clip.startSec,
        ...(inputHash ? { inputHash } : {}),
        ...(outputHash ? { outputHash } : {}),
      });
      decoded.push({ clip, buffer });
      options.onProgress?.(decoded.length, request.clips.length);
    }
  } finally {
    await decoder.close().catch(() => undefined);
  }
  ensureActive(options.signal);
  const base = { provider: request.provider, generatedClipCount: decoded.length };
  if (overruns.length > 0) return { ...base, status: "needs_timing", overruns };
  const generation = parsePromoVoiceGeneration({ version: 1, clips: generationClips });

  const frameCount = Math.max(1, Math.ceil(request.durationSec * OUTPUT_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, frameCount, OUTPUT_SAMPLE_RATE);
  for (const { clip, buffer } of decoded) {
    const source = offline.createBufferSource();
    const gain = offline.createGain();
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(offline.destination);
    gain.gain.setValueAtTime(0.96, clip.startSec);
    // 길이 제한·페이드로 말끝을 지우지 않고 원본 버퍼 전체를 배치한다.
    source.start(clip.startSec);
  }
  const rendered = await offline.startRendering();
  ensureActive(options.signal);
  return {
    ...base,
    status: "ready",
    blob: encodeMonoPcm16Wave(rendered.getChannelData(0), rendered.sampleRate),
    generation,
  };
}
