import { customVoiceCreateSchema, customVoiceListSchema, customVoiceSchema, type CustomVoiceCreate } from "@toonstudio/contracts/custom-voice";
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
};
