import { z } from "zod";

import { isStudioNormalLightingDocument, isStudioNormalLightingAttachment } from "./studio-normal-lighting";

import type { StudioNormalLightingDocument, StudioNormalLightingAttachment } from "./studio-normal-lighting";

/** 저장·협업은 같은 작은 계약을 검사하고 호출자의 가변 객체를 분리한다. */
export const StudioNormalLightingDocumentSchema = z.custom<StudioNormalLightingDocument>(
  isStudioNormalLightingDocument, "노멀맵 조명 설정이 올바르지 않아요.",
).transform((value) => structuredClone(value));
export const StudioNormalLightingAttachmentSchema = z.custom<StudioNormalLightingAttachment>(
  isStudioNormalLightingAttachment, "노멀맵 조명 참조가 올바르지 않아요.",
).transform((value) => structuredClone(value));
