import { z } from "zod";

export const CUSTOM_VOICE_CONSENT_POLICY = "own-voice-synthesis-consent" as const;
export const CUSTOM_VOICE_MAX_SAMPLE_BYTES = 6 * 1024 * 1024;
export const CUSTOM_VOICE_STATES = ["creating", "ready", "verification-required", "ambiguous", "delete-pending", "deleted"] as const;
export const customVoiceCreateSchema = z.object({
  expectedOwnerId: z.string().trim().min(1).max(240),
  requestId: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  sampleBase64: z.string().min(64).max(Math.ceil(CUSTOM_VOICE_MAX_SAMPLE_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/u),
  consent: z.object({
    policy: z.literal(CUSTOM_VOICE_CONSENT_POLICY),
    ownVoice: z.literal(true),
    allowSynthesis: z.literal(true),
    allowProviderProcessing: z.literal(true),
  }).strict(),
}).strict();
export type CustomVoiceCreate = z.infer<typeof customVoiceCreateSchema>;
export const customVoiceSchema = z.object({
  id: z.string().uuid(), name: z.string(), provider: z.literal("elevenlabs"),
  state: z.enum(CUSTOM_VOICE_STATES),
  consentPolicy: z.literal(CUSTOM_VOICE_CONSENT_POLICY),
  consentAtIso: z.string().datetime(), revokedAtIso: z.string().datetime().nullable(),
  createdAtIso: z.string().datetime(), updatedAtIso: z.string().datetime(),
});
export type CustomVoice = z.infer<typeof customVoiceSchema>;
export const customVoiceListSchema = z.object({
  configured: z.boolean(), voices: z.array(customVoiceSchema).max(100),
  paidProvider: z.literal(true), walletBilling: z.literal(false),
});
export type CustomVoiceList = z.infer<typeof customVoiceListSchema>;
export const customVoiceSynthesizeSchema = z.object({ text: z.string().trim().min(1).max(1500) }).strict();

export const customVoiceConvertSchema = z.object({
  expectedOwnerId: z.string().trim().min(1).max(240),
  audioBase64: z.string().min(64).max(Math.ceil(CUSTOM_VOICE_MAX_SAMPLE_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/u),
  consent: z.object({ ownOrAuthorizedSource: z.literal(true), allowVoiceConversion: z.literal(true), allowProviderProcessing: z.literal(true) }).strict(),
}).strict();
export type CustomVoiceConvert = z.infer<typeof customVoiceConvertSchema>;
export const customVoiceConvertedSchema = z.object({
  status: z.literal("ready"), provider: z.literal("elevenlabs"), model: z.literal("eleven_multilingual_sts_v2"), voice: z.string().uuid(),
  mimeType: z.literal("audio/wav"), audioBase64: z.string().min(64).max(Math.ceil(CUSTOM_VOICE_MAX_SAMPLE_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/u),
  sampleRate: z.literal(24000), channels: z.union([z.literal(1), z.literal(2)]), durationSec: z.number().finite().min(0.1).max(65),
  generatedAt: z.string().datetime(),
}).strict();
export type CustomVoiceConverted = z.infer<typeof customVoiceConvertedSchema>;

/** 업로드·공급자·브라우저 출력 경계에서 공유하는 실제 PCM16 WAV 바이트 검증. */
export function inspectCustomVoiceWave(bytes: Uint8Array, options: {
  readonly minSeconds: number; readonly maxSeconds: number; readonly requiredSampleRate?: number;
}): { readonly sampleRate: number; readonly channels: 1 | 2; readonly frameCount: number; readonly durationSec: number } {
  const invalid = () => new Error("Invalid PCM16 WAV");
  const ascii = (offset: number, count: number) => String.fromCharCode(...bytes.subarray(offset, offset + count));
  if (bytes.length < 44 || bytes.length > CUSTOM_VOICE_MAX_SAMPLE_BYTES || ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) throw invalid();
  let offset = 12; let formats = 0; let chunks = 0; let sampleRate = 0; let channels = 0; let blockAlign = 0; let dataLength = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) throw invalid();
    const size = view.getUint32(offset + 4, true); const end = offset + 8 + size; const next = end + size % 2;
    if (end > bytes.length || next > bytes.length) throw invalid();
    if (ascii(offset, 4) === "fmt ") {
      formats += 1;
      if (size < 16 || view.getUint16(offset + 8, true) !== 1 || view.getUint16(offset + 22, true) !== 16) throw invalid();
      channels = view.getUint16(offset + 10, true); sampleRate = view.getUint32(offset + 12, true); blockAlign = view.getUint16(offset + 20, true);
      if ((channels !== 1 && channels !== 2) || sampleRate < 8000 || sampleRate > 48000 || blockAlign !== channels * 2 || view.getUint32(offset + 16, true) !== sampleRate * blockAlign) throw invalid();
    }
    if (ascii(offset, 4) === "data") { chunks += 1; dataLength = size; }
    offset = next;
  }
  if (channels !== 1 && channels !== 2) throw invalid();
  const frameCount = dataLength / blockAlign; const durationSec = frameCount / sampleRate;
  if (formats !== 1 || chunks !== 1 || !Number.isSafeInteger(frameCount) || frameCount < 1
    || !Number.isFinite(durationSec) || durationSec < options.minSeconds || durationSec > options.maxSeconds
    || (options.requiredSampleRate !== undefined && sampleRate !== options.requiredSampleRate)) throw invalid();
  return { sampleRate, channels, frameCount, durationSec };
}
