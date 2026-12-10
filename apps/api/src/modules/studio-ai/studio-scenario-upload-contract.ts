import { scenarioNodeDispatchRequestSchema } from "@toonstudio/contracts/scenario-node-pipeline";
import { z } from "zod";

// Base64로 인코딩한 뒤에도 Core API의 JSON 본문 한도인 16MiB 안에 들어온다.
export const SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

export const scenarioNodeComfyUploadRequestSchema = scenarioNodeDispatchRequestSchema
  .pick({ projectId: true, expectedRevision: true })
  .extend({
    fileName: z.string().min(1).max(240)
      .regex(/^[^/\\\p{Cc}]+$/u, "파일 이름에 경로나 제어 문자를 넣을 수 없어요."),
    imageBase64: z.string().min(4).max(Math.ceil(SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES / 3) * 4)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/u, "이미지는 base64로 보내야 해요.")
      .refine((value) => value.length % 4 === 0, "이미지 base64 길이가 올바르지 않아요."),
  }).strict();
