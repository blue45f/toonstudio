import { createHash } from "node:crypto";
import { customVoiceCreateSchema, customVoiceSchema, customVoiceSynthesizeSchema, customVoiceConvertSchema, customVoiceConvertedSchema, inspectCustomVoiceWave, type CustomVoice } from "@toonstudio/contracts/custom-voice";
import type { CreatorIntelligencePaidAdmission } from "./creator-intelligence-paid-admission";
import { CustomVoiceError, type CustomVoiceRecord, type CustomVoiceRepository } from "./custom-voice.repository";
import { validateCustomVoiceSample, type CustomVoiceProvider } from "./custom-voice-provider";

const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const publicVoice = (value: CustomVoiceRecord): CustomVoice => customVoiceSchema.parse(value);
function requestKey(value: string | undefined): string {
  if (!value || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u.test(value)) throw new CustomVoiceError(400, "custom_voice_key_required", "요청 식별자가 필요합니다.");
  return value;
}

export class CustomVoiceService {
  constructor(private readonly repository: CustomVoiceRepository, private readonly provider: CustomVoiceProvider, private readonly admission: Pick<CreatorIntelligencePaidAdmission, "execute">) {}
  private async owned(ownerId: string, id: string): Promise<CustomVoiceRecord> {
    const voice = await this.repository.get(ownerId, id);
    if (!voice) throw new CustomVoiceError(404, "custom_voice_missing", "현재 계정의 복제 음성을 찾을 수 없습니다.");
    return voice;
  }
  private async active(ownerId: string, id: string): Promise<CustomVoiceRecord & { providerVoiceId: string }> {
    const voice = await this.owned(ownerId, id);
    if (voice.state !== "ready" || voice.revokedAtIso || !voice.providerVoiceId) throw new CustomVoiceError(403, "custom_voice_unavailable", "동의와 공급자 확인이 유효한 음성만 생성에 사용할 수 있습니다.");
    return { ...voice, providerVoiceId: voice.providerVoiceId };
  }
  async list(ownerId: string) {
    // 공급자를 끈 동안에도 기존 동의를 조회·철회할 수 있도록 원장은 계속 제공한다.
    return { configured: this.provider.configured(), voices: (await this.repository.list(ownerId)).map(publicVoice), paidProvider: true, walletBilling: false } as const;
  }
  async create(ownerId: string, keyValue: string | undefined, value: unknown): Promise<CustomVoice> {
    const input = customVoiceCreateSchema.parse(value); const key = requestKey(keyValue);
    if (input.expectedOwnerId !== ownerId) throw new CustomVoiceError(403, "custom_voice_account_changed", "등록을 시작한 계정이 바뀌었습니다. 현재 계정에서 다시 확인하세요.");
    const sample = Buffer.from(input.sampleBase64, "base64");
    if (sample.toString("base64") !== input.sampleBase64) throw new CustomVoiceError(400, "custom_voice_sample_invalid", "녹음 파일 인코딩이 올바르지 않습니다.");
    try { validateCustomVoiceSample(sample); } catch (error) { throw new CustomVoiceError(400, "custom_voice_sample_invalid", error instanceof Error ? error.message : "녹음 파일이 올바르지 않습니다."); }
    const sampleHash = hash(sample); const requestHash = hash(JSON.stringify([input.name, sampleHash, input.consent]));
    const keyHash = hash(key);
    const previous = await this.repository.byKey(ownerId, keyHash);
    if (previous) {
      if (previous.requestHash !== requestHash) throw new CustomVoiceError(409, "custom_voice_key_reused", "요청 식별자가 다른 녹음에 재사용됐습니다.");
      return publicVoice(previous);
    }
    if (!this.provider.configured()) throw new CustomVoiceError(503, "custom_voice_not_configured", "복제 음성 공급자가 설정되지 않았습니다.");
    return this.admission.execute({ operation: "voice-clone", userId: ownerId, idempotencyKey: key, request: { requestId: input.requestId, requestHash }, run: async () => {
      const claimed = await this.repository.claim({ ownerId, keyHash, requestHash, sampleHash, name: input.name });
      if (!claimed.created) return publicVoice(claimed.record);
      const voice = claimed.record;
      try {
        const generated = await this.provider.create(voice, sample);
        const attached = await this.repository.attach(ownerId, voice.id, generated.id, generated.requiresVerification);
        // 생성 도중 철회했어도 새 결과를 ready로 되살리지 않는다.
        if (attached.revokedAtIso) return this.remove(ownerId, voice.id);
        return publicVoice(attached);
      } catch {
        await this.repository.ambiguous(ownerId, voice.id);
        return publicVoice(await this.owned(ownerId, voice.id));
      }
    } });
  }
  async refresh(ownerId: string, id: string): Promise<CustomVoice> {
    const voice = await this.owned(ownerId, id);
    if (voice.state === "deleted" || voice.state === "ready") return publicVoice(voice);
    if (voice.revokedAtIso) return this.remove(ownerId, id);
    // 조회로 공급자 결과를 복구하며 등록 요청을 다시 보내지 않는다.
    const found = await this.provider.find(voice);
    return found ? publicVoice(await this.repository.attach(ownerId, id, found.id, found.requiresVerification)) : publicVoice(voice);
  }
  async remove(ownerId: string, id: string): Promise<CustomVoice> {
    const voice = await this.repository.revoke(ownerId, id);
    if (!voice) throw new CustomVoiceError(404, "custom_voice_missing", "현재 계정의 복제 음성을 찾을 수 없습니다.");
    if (voice.state === "deleted") return publicVoice(voice);
    try {
      const providerId = voice.providerVoiceId ?? (await this.provider.find(voice))?.id;
      if (!providerId) return publicVoice(voice);
      await this.provider.remove(providerId);
      return publicVoice(await this.repository.deleted(ownerId, id));
    } catch { return publicVoice(await this.owned(ownerId, id)); }
  }
  async convert(ownerId: string, id: string, keyValue: string | undefined, value: unknown, signal?: AbortSignal) {
    const input = customVoiceConvertSchema.parse(value); const key = requestKey(keyValue); signal?.throwIfAborted();
    if (input.expectedOwnerId !== ownerId) throw new CustomVoiceError(403, "custom_voice_account_changed", "변환을 시작한 계정이 바뀌었습니다.");
    const sample = Buffer.from(input.audioBase64, "base64");
    if (sample.toString("base64") !== input.audioBase64) throw new CustomVoiceError(400, "custom_voice_audio_invalid", "변환할 녹음의 인코딩이 올바르지 않습니다.");
    try { inspectCustomVoiceWave(sample, { minSeconds: 1, maxSeconds: 60 }); }
    catch { throw new CustomVoiceError(400, "custom_voice_audio_invalid", "1~60초, 최대 6 MiB의 PCM16 WAV 녹음을 사용해 주세요."); }
    const original = await this.active(ownerId, id); const convert = this.provider.convert?.bind(this.provider);
    if (!this.provider.configured() || !convert) throw new CustomVoiceError(503, "custom_voice_not_configured", "등록 음성 변환 공급자가 설정되지 않았습니다.");
    const response = await this.admission.execute({ operation: "voice", userId: ownerId, idempotencyKey: key,
      request: { kind: "voice-conversion", voiceId: id, consentAt: original.consentAtIso, audioHash: hash(sample), consent: input.consent }, signal,
      run: async () => {
        signal?.throwIfAborted(); const current = await this.active(ownerId, id);
        const bytes = await convert(current.providerVoiceId, sample, signal); signal?.throwIfAborted();
        const audio = inspectCustomVoiceWave(bytes, { minSeconds: 0.1, maxSeconds: 65, requiredSampleRate: 24000 });
        await this.active(ownerId, id);
        return customVoiceConvertedSchema.parse({ status: "ready", provider: "elevenlabs", model: "eleven_multilingual_sts_v2", voice: id,
          mimeType: "audio/wav", audioBase64: Buffer.from(bytes).toString("base64"), sampleRate: audio.sampleRate, channels: audio.channels,
          durationSec: audio.durationSec, generatedAt: new Date().toISOString() });
      },
    });
    signal?.throwIfAborted(); await this.active(ownerId, id);
    return customVoiceConvertedSchema.parse(response);
  }
  async synthesize(ownerId: string, id: string, keyValue: string | undefined, value: unknown, signal?: AbortSignal) {
    const input = customVoiceSynthesizeSchema.parse(value); const key = requestKey(keyValue);
    const original = await this.active(ownerId, id);
    if (!this.provider.configured()) throw new CustomVoiceError(503, "custom_voice_not_configured", "복제 음성 공급자가 설정되지 않았습니다.");
    const response = await this.admission.execute({ operation: "voice", userId: ownerId, idempotencyKey: key, request: { voiceId: id, consentAt: original.consentAtIso, ...input }, signal, run: async () => {
      const current = await this.active(ownerId, id);
      const bytes = await this.provider.synthesize(current.providerVoiceId, input.text, signal);
      // 외부 요청이 이미 진행 중이어도 철회 뒤 결과를 반환하지 않는다.
      await this.active(ownerId, id);
      return { status: "ready", provider: "elevenlabs", model: "eleven_multilingual_v2", voice: id, mimeType: "audio/wav", audioBase64: Buffer.from(bytes).toString("base64"), generatedAt: new Date().toISOString() } as const;
    } });
    // 분산 영수증 저장을 기다리는 동안 철회된 경우에도 응답 직전에 다시 차단한다.
    await this.active(ownerId, id);
    return response;
  }
}
