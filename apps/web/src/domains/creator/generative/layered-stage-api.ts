import type { z } from "zod";

import {
  layeredStageCharacterSheetRequestSchema,
  layeredStageGenerationResponseSchema,
  layeredStageStatusSchema,
  regionGenerationRequestSchema,
  type LayeredStageCharacterSheetRequest,
  type LayeredStageGenerationResponse,
  type RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";

import { withCsrfProtection } from "@/shared/lib/csrf";
import { useApp } from "@/shared/lib/store";

export class LayeredStageApiError extends Error {
  constructor(message: string, readonly status: number | null, options?: ErrorOptions) {
    super(message, options);
    this.name = "LayeredStageApiError";
  }
}

function isAbortError(error: unknown): boolean {
  return error !== null && typeof error === "object" && "name" in error && error.name === "AbortError";
}

function messageFromError(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object" || !("message" in body)) return fallback;
  if (typeof body.message === "string") return body.message.slice(0, 2000);
  if (Array.isArray(body.message)) {
    return body.message.filter((part): part is string => typeof part === "string").join(" ").slice(0, 2000);
  }
  return fallback;
}

/** 인증 주체·플랜·차감 장수는 서버가 결정하며 클라이언트는 전달하지 않는다. */
export function createLayeredStageApiClient(fetchImpl: typeof fetch = globalThis.fetch) {
  async function request<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
    const sessionToken = useApp.getState().sessionToken?.trim();
    let response: Response;
    try {
      response = await fetchImpl("/api/studio-ai/layered-stage" + path, withCsrfProtection({
        ...init, credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(sessionToken ? { "x-user-id": sessionToken } : {}),
          ...init.headers,
        },
      }));
    } catch (error) {
      if (isAbortError(error)) throw error;
      throw new LayeredStageApiError("생성 서버에 연결하지 못했어요. 같은 요청 확인·재시도로 결과를 복구할 수 있어요.", null);
    }
    let body: unknown;
    try { body = await response.json(); }
    catch (error) {
      if (isAbortError(error)) throw error;
      throw new LayeredStageApiError("서버 응답 형식이 올바르지 않아요.", response.status);
    }
    if (!response.ok) {
      throw new LayeredStageApiError(messageFromError(body,
        response.status === 401 ? "로그인한 뒤 생성 기능을 사용할 수 있어요." : "생성 요청을 처리하지 못했어요."),
      response.status, { cause: body });
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new LayeredStageApiError("생성 서버 응답을 확인할 수 없어 결과를 적용하지 않았어요.", response.status);
    return parsed.data;
  }
  const generate = (
    path: string,
    body: RegionGenerationRequest | LayeredStageCharacterSheetRequest,
    signal?: AbortSignal,
  ): Promise<LayeredStageGenerationResponse> => request(path, layeredStageGenerationResponseSchema, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Idempotency-Key": body.requestId }, signal,
  });
  return {
    status: (signal?: AbortSignal) => request("/status", layeredStageStatusSchema, { signal }),
    region: (body: RegionGenerationRequest, signal?: AbortSignal) =>
      generate("/region-generate", regionGenerationRequestSchema.parse(body), signal),
    character: (body: LayeredStageCharacterSheetRequest, signal?: AbortSignal) =>
      generate("/character-sheet", layeredStageCharacterSheetRequestSchema.parse(body), signal),
    job: (jobId: string, signal?: AbortSignal) =>
      request("/jobs/" + encodeURIComponent(jobId), layeredStageGenerationResponseSchema, { signal }),
  };
}

export type LayeredStageApiClient = ReturnType<typeof createLayeredStageApiClient>;
