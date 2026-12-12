import { createHmac } from "node:crypto";
import { CUSTOM_VOICE_MAX_SAMPLE_BYTES, inspectCustomVoiceWave } from "@toonstudio/contracts/custom-voice";
import { z } from "zod";

const voiceId = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/u);
const createdSchema = z.object({ voice_id: voiceId, requires_verification: z.boolean() });
const foundSchema = z.object({ voice_id: voiceId, name: z.string(), labels: z.record(z.string(), z.string()).nullish(), voice_verification: z.object({ requires_verification: z.boolean().optional(), is_verified: z.boolean().optional() }).nullish() });
const MAX_PROVIDER_BYTES = 12 * 1024 * 1024;
export interface CustomVoiceProviderIdentity { readonly id: string; readonly ownerId: string; readonly sampleHash: string }
export interface CustomVoiceProvider {
  configured(): boolean;
  create(identity: CustomVoiceProviderIdentity, sample: Uint8Array): Promise<{ id: string; requiresVerification: boolean }>;
  find(identity: CustomVoiceProviderIdentity): Promise<{ id: string; requiresVerification: boolean } | null>;
  remove(providerId: string): Promise<void>;
  synthesize(providerId: string, text: string, signal?: AbortSignal): Promise<Uint8Array>;
  convert?(providerId: string, audio: Uint8Array, signal?: AbortSignal): Promise<Uint8Array>;
}

/** 압축 포맷의 주장된 길이를 믿지 않고 5~60초 PCM16 WAV의 실제 청크·샘플 수를 검증한다. */
export function validateCustomVoiceSample(bytes: Uint8Array): void {
  const ascii = (offset: number, length: number) => Buffer.from(bytes.subarray(offset, offset + length)).toString("ascii");
  if (bytes.length < 44 || bytes.length > CUSTOM_VOICE_MAX_SAMPLE_BYTES || ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") throw new Error("PCM16 WAV 녹음 파일이 필요합니다.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) throw new Error("WAV 파일 크기가 맞지 않습니다.");
  let blockAlign = 0; let rate = 0; let dataLength = 0; let formats = 0; let chunks = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    const end = offset + 8 + size;
    if (end > bytes.length) throw new Error("WAV 청크가 손상됐습니다.");
    if (ascii(offset, 4) === "fmt ") {
      formats += 1;
      if (size < 16 || view.getUint16(offset + 8, true) !== 1 || view.getUint16(offset + 22, true) !== 16) throw new Error("16비트 PCM WAV만 지원합니다.");
      const channels = view.getUint16(offset + 10, true); rate = view.getUint32(offset + 12, true); blockAlign = view.getUint16(offset + 20, true);
      if (![1, 2].includes(channels) || rate < 8000 || rate > 48000 || blockAlign !== channels * 2 || view.getUint32(offset + 16, true) !== rate * blockAlign) throw new Error("WAV 샘플 형식이 맞지 않습니다.");
    }
    if (ascii(offset, 4) === "data") { dataLength = size; chunks += 1; }
    offset = end + (size % 2);
  }
  const seconds = dataLength / (rate * blockAlign);
  if (formats !== 1 || chunks !== 1 || dataLength % blockAlign !== 0 || !Number.isFinite(seconds) || seconds < 5 || seconds > 60) throw new Error("녹음 길이는 5~60초여야 합니다.");
}

async function readBounded(response: Response, maximum = MAX_PROVIDER_BYTES): Promise<Uint8Array> {
  if (!response.ok || !response.body) throw new Error("음성 공급자 응답을 확인하지 못했습니다.");
  const reader = response.body.getReader(); const parts: Uint8Array[] = []; let length = 0;
  try {
    for (;;) { const item = await reader.read(); if (item.done) break; length += item.value.length; if (length > maximum) throw new Error("음성 공급자 응답이 한도를 넘습니다."); parts.push(item.value); }
  } finally { await reader.cancel().catch(() => undefined); }
  return Buffer.concat(parts, length);
}
function pcmWave(pcm: Uint8Array): Uint8Array {
  if (!pcm.length || pcm.length % 2 !== 0) throw new Error("음성 공급자의 PCM 응답이 올바르지 않습니다.");
  const wave = Buffer.alloc(44 + pcm.length); wave.write("RIFF", 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22); wave.writeUInt32LE(24000, 24); wave.writeUInt32LE(48000, 28);
  wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write("data", 36); wave.writeUInt32LE(pcm.length, 40); wave.set(pcm, 44); return wave;
}

export function createElevenLabsCustomVoiceProvider(options: { readonly env: () => NodeJS.ProcessEnv; readonly fetch: typeof fetch }): CustomVoiceProvider {
  const configured = () => options.env().CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED === "true" && Boolean(options.env().ELEVENLABS_API_KEY?.trim()) && (options.env().CREATOR_CUSTOM_VOICE_METADATA_SECRET?.length ?? 0) >= 32;
  const credentials = () => {
    if (!configured()) throw new Error("복제 음성 공급자가 설정되지 않았습니다.");
    return { "xi-api-key": options.env().ELEVENLABS_API_KEY?.trim() ?? "" };
  };
  const marker = (identity: CustomVoiceProviderIdentity) => ({ toonstudio_voice_id: identity.id, toonstudio_binding: createHmac("sha256", options.env().CREATOR_CUSTOM_VOICE_METADATA_SECRET ?? "").update(JSON.stringify([identity.ownerId, identity.id, identity.sampleHash])).digest("hex") });
  const call = (path: string, init: RequestInit, signal?: AbortSignal) => options.fetch(`https://api.elevenlabs.io${path}`, { ...init, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(50_000)]) : AbortSignal.timeout(50_000) });
  return {
    configured,
    async create(identity, sample) {
      validateCustomVoiceSample(sample);
      const headers = credentials(); const body = new FormData();
      body.set("name", `toonstudio-${identity.id}`); body.set("labels", JSON.stringify(marker(identity)));
      body.append("files", new Blob([sample.slice().buffer], { type: "audio/wav" }), "recording.wav");
      const response = await call("/v1/voices/add", { method: "POST", headers, body });
      const created = createdSchema.parse(JSON.parse(Buffer.from(await readBounded(response, 128_000)).toString("utf8")));
      return { id: created.voice_id, requiresVerification: created.requires_verification };
    },
    async find(identity) {
      const headers = credentials();
      const response = await call(`/v2/voices?page_size=100&search=${encodeURIComponent(`toonstudio-${identity.id}`)}`, { headers });
      const result = z.object({ voices: z.array(foundSchema).max(100) }).parse(JSON.parse(Buffer.from(await readBounded(response, 1_000_000)).toString("utf8")));
      const expected = marker(identity);
      const matches = result.voices.filter((voice) => voice.name === `toonstudio-${identity.id}` && voice.labels?.toonstudio_voice_id === expected.toonstudio_voice_id && voice.labels?.toonstudio_binding === expected.toonstudio_binding);
      if (matches.length > 1) throw new Error("복제 음성의 공급자 결과가 여러 개입니다.");
      const found = matches[0];
      return found ? { id: found.voice_id, requiresVerification: found.voice_verification?.requires_verification !== false || found.voice_verification?.is_verified === false } : null;
    },
    async remove(providerId) {
      const response = await call(`/v1/voices/${encodeURIComponent(voiceId.parse(providerId))}`, { method: "DELETE", headers: credentials() });
      if (response.status === 404) return;
      const result = z.object({ status: z.literal("ok") }).parse(JSON.parse(Buffer.from(await readBounded(response, 32_000)).toString("utf8")));
      if (result.status !== "ok") throw new Error("공급자 삭제를 확인하지 못했습니다.");
    },
    async convert(providerId, audio, signal) {
      signal?.throwIfAborted();
      inspectCustomVoiceWave(audio, { minSeconds: 1, maxSeconds: 60 });
      const body = new FormData(); body.set("model_id", "eleven_multilingual_sts_v2");
      body.append("audio", new Blob([audio.slice().buffer], { type: "audio/wav" }), "source.wav");
      const response = await call(`/v1/voice-changer/${encodeURIComponent(voiceId.parse(providerId))}?output_format=wav_24000`, {
        method: "POST", headers: credentials(), body,
      }, signal);
      const bytes = await readBounded(response); signal?.throwIfAborted();
      inspectCustomVoiceWave(bytes, { minSeconds: 0.1, maxSeconds: 65, requiredSampleRate: 24000 });
      return bytes;
    },
    async synthesize(providerId, text, signal) {
      const response = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId.parse(providerId))}?output_format=pcm_24000`, {
        method: "POST", headers: { ...credentials(), "Content-Type": "application/json" }, body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }),
      }, signal);
      return pcmWave(await readBounded(response));
    },
  };
}
