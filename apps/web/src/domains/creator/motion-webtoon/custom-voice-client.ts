import { customVoiceCreateSchema, customVoiceListSchema, customVoiceSchema, customVoiceConvertSchema, customVoiceConvertedSchema,
  inspectCustomVoiceWave, type CustomVoiceCreate, type CustomVoiceConvert } from "@toonstudio/contracts/custom-voice";
import { api } from "@/platform/api";

const path = "/creator-intelligence/custom-voices";
const options = { retry: 0, timeout: 60_000 } as const;
export const customVoiceClient = {
  async list(signal?: AbortSignal) { return customVoiceListSchema.parse(await api.get<unknown>(path, { ...options, signal })); },
  async create(input: CustomVoiceCreate) {
    customVoiceCreateSchema.parse(input);
    return customVoiceSchema.parse(await api.post<unknown>(path, input, { ...options, headers: { "Idempotency-Key": `custom-voice-${input.requestId}` } }));
  },
  async refresh(id: string) { return customVoiceSchema.parse(await api.post<unknown>(`${path}/${encodeURIComponent(id)}/refresh`, {}, options)); },
  async remove(id: string) { return customVoiceSchema.parse(await api.delete<unknown>(`${path}/${encodeURIComponent(id)}`, options)); },
  async convert(id: string, input: CustomVoiceConvert, requestKey: string, signal?: AbortSignal) {
    customVoiceConvertSchema.parse(input);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u.test(requestKey)) throw new Error("Invalid voice conversion request key");
    signal?.throwIfAborted();
    const result = customVoiceConvertedSchema.parse(await api.post<unknown>(`${path}/${encodeURIComponent(id)}/convert`, input,
      { ...options, signal, headers: { "Idempotency-Key": requestKey } }));
    signal?.throwIfAborted();
    const binary = atob(result.audioBase64);
    if (btoa(binary) !== result.audioBase64 || result.voice !== id) throw new Error("Invalid voice conversion response");
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const audio = inspectCustomVoiceWave(bytes, { minSeconds: 0.1, maxSeconds: 65, requiredSampleRate: 24000 });
    if (audio.channels !== result.channels || Math.abs(audio.durationSec - result.durationSec) > 1 / 24000) throw new Error("Invalid voice conversion audio metadata");
    return { result, blob: new Blob([bytes], { type: "audio/wav" }) };
  },
};
