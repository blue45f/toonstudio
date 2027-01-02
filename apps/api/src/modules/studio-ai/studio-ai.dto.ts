import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { isStudioAiCreditLimit } from "@toonstudio/contracts/studio-ai-credit-limit";

export const StudioAiTaskSchema = z.enum([
  "assistant",
  "composition",
  "scenario",
  "translation",
  "dialogue",
  "palette",
]);

export const StudioAiFreeProviderSchema = z.enum([
  "gemini",
  "qwen",
  "groq",
  "sambanova",
  "zai",
  "mistral",
  "cloudflare",
  "openrouter",
  "siliconflow",
]);

export const StudioAiProviderPreferenceSchema = z.enum([
  "auto",
  "gemini",
  "qwen",
  "groq",
  "sambanova",
  "zai",
  "mistral",
  "cloudflare",
  "openrouter",
  "siliconflow",
  "deepseek",
  "anthropic",
]);

export const StudioAiChatSchema = z
  .object({
    task: StudioAiTaskSchema,
    provider: StudioAiProviderPreferenceSchema.optional(),
    providerOrder: z.array(StudioAiFreeProviderSchema).max(9).optional(),
    allowTrainingProviders: z.boolean().optional(),
    maxCredits: z.number().refine(isStudioAiCreditLimit, "요청별 크레딧 상한은 0 이상의 안전한 정수여야 해요.").optional(),
    organizationId: z.string().trim().min(1).max(200).optional(),
    dataClass: z.enum(["public", "private", "personal", "sensitive", "unknown"]).optional(),
    openRouterPolicyVersion: z.string().max(32).optional(),
    promptVersion: z.literal(1),
    system: z.string().trim().min(1, "AI 작업 지시가 비어 있어요.").max(6_000),
    user: z.string().trim().min(1, "AI에 전달할 내용이 비어 있어요.").max(12_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.providerOrder && new Set(value.providerOrder).size !== value.providerOrder.length) {
      context.addIssue({
        code: "custom",
        path: ["providerOrder"],
        message: "AI 제공자 우선순위에 중복 항목이 있어요.",
      });
    }
    if (value.system.length + value.user.length > 18_000) {
      context.addIssue({
        code: "custom",
        path: ["user"],
        message: "AI 요청 내용은 총 18,000자 이하여야 해요.",
      });
    }
  });

export class StudioAiChatDto extends createZodDto(StudioAiChatSchema) {}

export type StudioAiTask = z.infer<typeof StudioAiTaskSchema>;
export type StudioAiProviderPreference = z.infer<typeof StudioAiProviderPreferenceSchema>;
