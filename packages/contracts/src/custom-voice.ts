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
