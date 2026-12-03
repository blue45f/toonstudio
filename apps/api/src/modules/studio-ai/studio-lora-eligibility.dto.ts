import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const LoraRightsBomSchema = z
  .object({
    artistOwnsTrainingSamples: z.boolean(),
    thirdPartyUnauthorizedMaterialExcluded: z.boolean(),
    licenseId: z.string().trim().min(1).max(120),
    sampleCount: z.number().int().nonnegative().max(1_000),
    manifestSha256: z.string().trim().min(1).max(128),
  })
  .strict();

const LoraEnvelopeEncryptionSchema = z
  .object({
    algorithm: z.string().trim().min(1).max(64),
    kmsKeyId: z.string().trim().min(1).max(128),
    wrappedDekPresent: z.boolean(),
    perArtistIsolatedKey: z.boolean(),
  })
  .strict();

const LoraZdrPolicySchema = z
  .object({
    zeroDataRetentionConfirmed: z.boolean(),
    gpuVramWipeOnExit: z.boolean(),
    ephemeralDiskPurgeOnExit: z.boolean(),
    providerTrainingOptOut: z.boolean(),
  })
  .strict();

/**
 * LoRA 학습·추론·표준 GPU 큐 자격 심사 요청 스키마.
 * 사용자 식별자·멤버십 등급·승격 시각은 클라이언트 본문을 신뢰하지 않고 서버 인증 경계에서 주입한다.
 */
export const StudioLoraEligibilitySchema = z
  .object({
    workloadKind: z.enum(["lora_training", "lora_inference", "standard_gpu_queue"]),
    idempotencyKey: z.string().trim().min(1).max(128),
    baseModelId: z.string().trim().max(120).optional(),
    estimatedCostUsdCents: z.number().int().nonnegative().max(100_000),
    estimatedCostKrw: z.number().int().nonnegative().max(1_500_000),
    creditQuote: z.number().int().nonnegative().max(100_000).optional(),
    userConfirmedCreditQuote: z.boolean().optional(),
    lowSpecStandaloneDevice: z.boolean().optional(),
    rightsBom: LoraRightsBomSchema.optional(),
    encryption: LoraEnvelopeEncryptionSchema.optional(),
    zdrPolicy: LoraZdrPolicySchema.optional(),
  })
  .strict();

export class StudioLoraEligibilityDto extends createZodDto(StudioLoraEligibilitySchema) {}

export type StudioLoraEligibilityRequest = z.infer<typeof StudioLoraEligibilitySchema>;
