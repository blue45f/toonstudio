/**
 * 지연 로드 전용 서버 비전 OCR — 일본어·중국어·세로쓰기 원문 이미지 추출.
 *
 * 온디바이스 ONNX 인식기 사전(한글·영문)은 가나·한자를 담지 않고, 레이아웃 그룹화도
 * 높이/너비 2.5 이상 세로쓰기 상자를 건너뛴다. 따라서 ja/zh/세로쓰기는 사용자 동의 하에만
 * 이미지를 ≤1024px JPEG로 줄여 관리형 경로(POST /studio-ai/messages)로 한 번만 보낸다.
 * 401/429/거절/처리 여부 미확정/취소는 자동 재시도하지 않는다.
 */
import { z } from "zod";

import { assistMessageText } from "@/shared/ai/assist/assist-bridge";
import { ASSIST_DEFAULT_MODEL_ID } from "@/shared/ai/assist/assist-models";
import { managedAssistRoute } from "@/shared/ai/assist/assist-route";
import { assistCreate, type AssistCallRoute } from "@/shared/ai/assist/assist-transport";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";

import { prepareStudioFreeImageReference } from "../ai/studio-ai-free-image-reference";

import type { OcrTextBlock } from "./studio-dialogue-ocr-import";
import type { StudioServerFreeImageReference } from "../workspace/server-ai-client";

export const VISION_OCR_MAX_EDGE_PX = 1024;
export const VISION_OCR_MAX_BASE64_BYTES = 4 * 1024 * 1024;
const VISION_OCR_MAX_OUTPUT_TOKENS = 2048;

export const VISION_OCR_BLOCK_SCHEMA = z.object({
  id: z.string().min(1).max(120).optional(),
  text: z.string().min(1).max(2000),
  writingMode: z.enum(["horizontal-tb", "vertical-rl"]).optional(),
  kind: z.enum(["bubble-text", "free-text"]).optional(),
  confidence: z.number().finite().min(0).max(1).optional(),
  box: z
    .object({
      x: z.number().finite().min(0).max(1),
      y: z.number().finite().min(0).max(1),
      width: z.number().finite().positive().max(1),
      height: z.number().finite().positive().max(1),
    })
    .optional(),
});

export const VISION_OCR_RESPONSE_SCHEMA = z.object({
  blocks: z.array(VISION_OCR_BLOCK_SCHEMA).max(200),
});

export type VisionOcrBlock = z.infer<typeof VISION_OCR_BLOCK_SCHEMA>;
export type VisionOcrResponse = z.infer<typeof VISION_OCR_RESPONSE_SCHEMA>;

export type VisionOcrErrorCode =
  | "consent_required"
  | "invalid_image"
  | "image_too_large"
  | "login_required"
  | "rate_limited"
  | "refused"
  | "outcome_unknown"
  | "unavailable"
  | "cancelled"
  | "parse_error"
  | "request_failed";

export type VisionOcrResult =
  | {
      readonly ok: true;
      readonly blocks: readonly VisionOcrBlock[];
      readonly model: string;
    }
  | {
      readonly ok: false;
      readonly code: VisionOcrErrorCode;
      readonly retryable: false;
      readonly error: string;
    };

export interface VisionOcrRequest {
  readonly dataUrl: string;
  readonly sourceLocale: string;
  readonly verticalWriting?: boolean;
  readonly consentGranted: boolean;
  readonly signal?: AbortSignal;
}

export interface VisionOcrDependencies {
  readonly prepareImage?: (
    dataUrl: string,
    maxEdge: number,
  ) => Promise<StudioServerFreeImageReference | null>;
  readonly getRoute?: () => AssistCallRoute;
  readonly callAssist?: typeof assistCreate;
}

function isAbortLike(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!error || typeof error !== "object") return false;
  const name = Reflect.get(error, "name");
  return name === "AbortError" || name === "TimeoutError";
}

function extractJsonObject(raw: string): unknown | null {
  for (let from = 0; from < raw.length; ) {
    const start = raw.indexOf("{", from);
    if (start === -1) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < raw.length; i += 1) {
      const ch = raw[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') {
        inStr = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}" && --depth === 0) {
        const slice = raw.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch {
          break;
        }
      }
    }
    from = start + 1;
  }
  return null;
}

function mapVisionOcrError(error: unknown, signal?: AbortSignal): VisionOcrResult {
  if (isAbortLike(error, signal)) {
    return { ok: false, code: "cancelled", retryable: false, error: "비전 OCR 요청을 취소했어요." };
  }
  if (error instanceof UserAiTransportError) {
    if (error.code === "authentication" || error.status === 401) {
      return {
        ok: false,
        code: "login_required",
        retryable: false,
        error: "로그인해야 서버 비전 OCR을 쓸 수 있어요. 자동 재시도하지 않아요.",
      };
    }
    if (
      error.code === "quota-exhausted" ||
      error.code === "all-free-exhausted" ||
      error.status === 429
    ) {
      return {
        ok: false,
        code: "rate_limited",
        retryable: false,
        error: "서버 비전 OCR 요청 한도에 닿았어요. 잠시 뒤 직접 다시 실행해 주세요.",
      };
    }
    if (error.code === "outcome-unknown") {
      return {
        ok: false,
        code: "outcome_unknown",
        retryable: false,
        error: "서버 처리 여부를 확인하지 못해 중복 방지를 위해 다시 보내지 않았어요.",
      };
    }
    if (error.code === "not-configured") {
      return {
        ok: false,
        code: "unavailable",
        retryable: false,
        error: "서버 비전 OCR이 아직 준비되지 않았어요. 텍스트 붙여넣기 경로를 이용해 주세요.",
      };
    }
    if (/안전 정책|refusal/iu.test(error.message)) {
      return {
        ok: false,
        code: "refused",
        retryable: false,
        error: "안전 정책으로 이 이미지는 비전 OCR로 읽지 않았어요. 직접 입력을 이용해 주세요.",
      };
    }
    return {
      ok: false,
      code: "request_failed",
      retryable: false,
      error: error.message || "서버 비전 OCR 요청이 실패했어요.",
    };
  }
  return {
    ok: false,
    code: "request_failed",
    retryable: false,
    error: error instanceof Error ? error.message : "서버 비전 OCR 요청이 실패했어요.",
  };
}

function buildVisionOcrPrompt(sourceLocale: string, verticalWriting: boolean): string {
  const orientation = verticalWriting
    ? "세로쓰기(위→아래, 오른쪽→왼쪽 열 순서)"
    : "가로쓰기(위→아래, 왼쪽→오른쪽 순서)";
  return [
    `이 만화·웹툰 이미지에서 보이는 대사와 효과음 글자를 원문 언어(${sourceLocale}) 그대로 추출하세요.`,
    `읽기 순서는 ${orientation}를 우선하세요. 원문을 번역하지 말고 보이는 글자만 적으세요.`,
    "box는 이미지 전체 대비 0~1 정규화 좌표(x, y, width, height)로 추정해 넣으세요.",
    '반드시 다음 JSON 객체 하나만 출력하세요(설명·코드펜스 금지): {"blocks":[{"text":"...","writingMode":"vertical-rl","kind":"bubble-text","confidence":0.9,"box":{"x":0.1,"y":0.2,"width":0.3,"height":0.2}}]}',
    '글자가 없으면 {"blocks":[]} 만 출력하세요.',
  ].join("\n");
}

/** 정규화(0~1) 비전 OCR 블록을 페이지 좌표의 OcrTextBlock으로 변환한다. */
export function toOcrTextBlocksFromVisionOcr(
  blocks: readonly VisionOcrBlock[],
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): OcrTextBlock[] {
  return blocks.map((block, index) => ({
    id: block.id ?? `vision-${index + 1}`,
    text: block.text,
    ...(block.kind ? { kind: block.kind } : {}),
    ...(block.confidence !== undefined ? { confidence: block.confidence } : {}),
    ...(block.box
      ? {
          box: {
            x: Math.round(rect.x + block.box.x * rect.width),
            y: Math.round(rect.y + block.box.y * rect.height),
            width: Math.max(1, Math.round(block.box.width * rect.width)),
            height: Math.max(1, Math.round(block.box.height * rect.height)),
          },
        }
      : {}),
  }));
}

/**
 * 명시적 외부 전송 동의 하에 이미지 1장을 축소(≤1024px)해 POST /studio-ai/messages로 전송한다.
 * 자동 재시도 없이 1회만 호출하며, 응답은 Zod 스키마로 엄격 검증한다.
 */
export async function recognizeDialogueImageWithVisionOcr(
  request: VisionOcrRequest,
  deps: VisionOcrDependencies = {},
): Promise<VisionOcrResult> {
  if (request.consentGranted !== true) {
    return {
      ok: false,
      code: "consent_required",
      retryable: false,
      error: "외부 서버 전송에 동의해야 서버 비전 OCR을 실행할 수 있어요.",
    };
  }
  if (request.signal?.aborted) {
    return { ok: false, code: "cancelled", retryable: false, error: "비전 OCR 요청을 취소했어요." };
  }
  if (!request.dataUrl.startsWith("data:image/")) {
    return {
      ok: false,
      code: "invalid_image",
      retryable: false,
      error: "서버 비전 OCR에는 로컬 이미지 데이터 URL만 보낼 수 있어요.",
    };
  }

  const prepareImage = deps.prepareImage ?? prepareStudioFreeImageReference;
  const prepared = await prepareImage(request.dataUrl, VISION_OCR_MAX_EDGE_PX);
  if (request.signal?.aborted) {
    return { ok: false, code: "cancelled", retryable: false, error: "비전 OCR 요청을 취소했어요." };
  }
  if (!prepared || prepared.contentType !== "image/jpeg" || prepared.base64.length === 0) {
    return {
      ok: false,
      code: "invalid_image",
      retryable: false,
      error: "이미지를 전송용 JPEG(1024px 이하)로 줄이지 못했어요.",
    };
  }
  if (prepared.base64.length > VISION_OCR_MAX_BASE64_BYTES) {
    return {
      ok: false,
      code: "image_too_large",
      retryable: false,
      error: "압축한 이미지가 4MiB 제한을 넘어 보내지 않았어요. 컷을 나눈 뒤 다시 시도해 주세요.",
    };
  }

  const route = (deps.getRoute ?? managedAssistRoute)();
  const model = "model" in route && typeof route.model === "string" && route.model.trim().length > 0
    ? route.model
    : ASSIST_DEFAULT_MODEL_ID;
  const callAssist = deps.callAssist ?? assistCreate;

  let message;
  try {
    message = await callAssist(
      route,
      {
        model,
        max_tokens: VISION_OCR_MAX_OUTPUT_TOKENS,
        system: "당신은 웹툰·만화 이미지에서 보이는 원문 글자만 JSON으로 옮기는 OCR 도구입니다. 추측하거나 번역하지 마세요.",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/jpeg",
                  data: prepared.base64,
                },
              },
              {
                type: "text",
                text: buildVisionOcrPrompt(request.sourceLocale, Boolean(request.verticalWriting)),
              },
            ],
          },
        ],
      },
      { signal: request.signal },
    );
  } catch (error) {
    return mapVisionOcrError(error, request.signal);
  }

  if (message.stop_reason === "refusal") {
    return {
      ok: false,
      code: "refused",
      retryable: false,
      error: "안전 정책으로 이 이미지는 비전 OCR로 읽지 않았어요. 직접 입력을 이용해 주세요.",
    };
  }

  const rawText = assistMessageText(message);
  const candidate = extractJsonObject(rawText);
  if (candidate === null) {
    return {
      ok: false,
      code: "parse_error",
      retryable: false,
      error: "비전 OCR 응답에서 JSON 결과를 찾지 못했어요.",
    };
  }
  const parsed = VISION_OCR_RESPONSE_SCHEMA.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      code: "parse_error",
      retryable: false,
      error: "비전 OCR 응답 형식이 올바르지 않아요.",
    };
  }
  return {
    ok: true,
    blocks: parsed.data.blocks,
    model: message.model,
  };
}
