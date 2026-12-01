import { createZodDto } from "nestjs-zod";
import { z } from "zod";

/** Workers AI FLUX.1-schnell의 프롬프트 상한(2,048자)보다 조금 짧게 받는다. */
export const STUDIO_AI_IMAGE_PROMPT_MAX_LENGTH = 2_000;
export const STUDIO_AI_IMAGE_SEED_MAX = 2_147_483_647;
/** FLUX.2 klein이 받는 참조 이미지 수(input_image_0..3). */
export const STUDIO_AI_IMAGE_MAX_REFERENCES = 4;
/** 공식 문서: 참조 이미지는 512x512보다 작아야 한다. 각 변 512 이하만 받는다(웹은 504로 줄여 보낸다). */
export const STUDIO_AI_IMAGE_REFERENCE_MAX_EDGE = 512;
/** 512² 참조 한 장의 넉넉한 상한. 무손실 PNG도 대부분 이 안에 든다. */
export const STUDIO_AI_IMAGE_REFERENCE_MAX_BYTES = 768 * 1_024;
const REFERENCE_BASE64_MAX_LENGTH = Math.ceil(STUDIO_AI_IMAGE_REFERENCE_MAX_BYTES / 3) * 4;

const StudioAiImageReferenceSchema = z
  .object({
    contentType: z.enum(["image/png", "image/jpeg"]),
    base64: z
      .string()
      .min(4)
      .max(REFERENCE_BASE64_MAX_LENGTH, "참조 이미지 한 장은 768KB 이하여야 해요.")
      .regex(/^[A-Za-z0-9+/]+={0,2}$/u, "참조 이미지는 base64로 보내야 해요."),
  })
  .strict();

export const StudioAiImageSchema = z
  .object({
    promptVersion: z.literal(1),
    prompt: z
      .string()
      .trim()
      .min(1, "이미지로 만들 장면 설명이 비어 있어요.")
      .max(STUDIO_AI_IMAGE_PROMPT_MAX_LENGTH, "이미지 설명은 2,000자 이하여야 해요."),
    seed: z.number().int().min(0).max(STUDIO_AI_IMAGE_SEED_MAX).optional(),
    /** 캐릭터 시트 등 같은 인물을 그리기 위한 참조(있으면 FLUX.2 klein으로 그린다). */
    references: z.array(StudioAiImageReferenceSchema).min(1).max(STUDIO_AI_IMAGE_MAX_REFERENCES).optional(),
  })
  .strict();

export class StudioAiImageDto extends createZodDto(StudioAiImageSchema) {}

export type StudioAiImageRequest = z.infer<typeof StudioAiImageSchema>;
export type StudioAiImageReferenceInput = NonNullable<StudioAiImageRequest["references"]>[number];
