import type { z } from "zod";
import {
  SCENARIO_GRAPH_MAX_BYTES,
  scenarioNodeIdSchema,
  scenarioNodeProjectListResponseSchema,
  scenarioNodeProjectResponseSchema,
  scenarioNodeSaveProjectRequestSchema,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { withCsrfProtection } from "@/shared/lib/csrf";
import { useApp } from "@/shared/lib/store";

import { readRuntimeBytes, record } from "./scenario-runtime-http";

export class ScenarioNodeApiError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = "ScenarioNodeApiError";
  }
}

export function createScenarioNodeApiClient(
  fetchImpl: typeof fetch = globalThis.fetch
) {
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {}
  ): Promise<T> {
    const token = useApp.getState().sessionToken?.trim();
    const response = await fetchImpl(
      `/api/studio-ai/scenario-node${path}`,
      withCsrfProtection({
        ...init,
        credentials: "include",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "x-user-id": token } : {}),
        },
      })
    );
    let body: unknown;
    try {
      body = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await readRuntimeBytes(response, SCENARIO_GRAPH_MAX_BYTES + 128_000)
        )
      );
    } catch (cause) {
      if (
        (cause instanceof Error || cause instanceof DOMException) &&
        cause.name === "AbortError"
      )
        throw cause;
      throw new ScenarioNodeApiError(
        "저장 서버 응답을 읽을 수 없어요. 현재 원고는 보존했어요.",
        response.status
      );
    }
    if (!response.ok) {
      const message = record(body).message;
      const fallback =
        response.status === 409
          ? "서버에 더 새로운 수정본이 있어요. 현재 원고를 다운로드하거나 새 사본으로 저장한 뒤 다른 수정본을 불러와 주세요."
          : response.status === 401
          ? "로그인한 뒤 서버 저장을 사용할 수 있어요."
          : "원고 저장 요청을 처리하지 못했어요.";
      throw new ScenarioNodeApiError(
        response.status === 409
          ? fallback
          : typeof message === "string"
          ? message.slice(0, 500)
          : fallback,
        response.status
      );
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new ScenarioNodeApiError(
        "저장 서버 원고 형식을 확인할 수 없어 현재 원고를 유지했어요.",
        response.status
      );
    return parsed.data;
  }
  return {
    list: (signal?: AbortSignal) =>
      request("/projects", scenarioNodeProjectListResponseSchema, { signal }),
    load: async (projectId: string, signal?: AbortSignal) => {
      const id = scenarioNodeIdSchema.parse(projectId);
      const response = await request(
        `/projects/${encodeURIComponent(id)}`,
        scenarioNodeProjectResponseSchema,
        { signal }
      );
      if (response.graph.projectId !== id)
        throw new ScenarioNodeApiError(
          "요청한 작품과 다른 저장 응답을 받았어요.",
          200
        );
      return response;
    },
    save: async (
      graph: ScenarioNodeGraphDocument,
      expectedRevision: number,
      signal?: AbortSignal
    ) => {
      const body = scenarioNodeSaveProjectRequestSchema.parse({
        graph,
        expectedRevision,
      });
      const response = await request(
        `/projects/${encodeURIComponent(body.graph.projectId)}`,
        scenarioNodeProjectResponseSchema,
        { method: "PUT", body: JSON.stringify(body), signal }
      );
      if (
        response.graph.projectId !== body.graph.projectId ||
        response.revision <= expectedRevision
      )
        throw new ScenarioNodeApiError(
          "저장 응답의 작품 또는 수정 버전이 일치하지 않아요.",
          200
        );
      return response;
    },
  };
}
export type ScenarioNodeApiClient = ReturnType<
  typeof createScenarioNodeApiClient
>;
