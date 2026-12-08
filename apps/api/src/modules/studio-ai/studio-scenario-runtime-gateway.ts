import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";

import { fetchScenarioRuntime, readScenarioRuntimeJson, scenarioLoopbackHost, scenarioPublicHost } from "./studio-scenario-runtime-network";

export interface RuntimeEndpointStatus {
  readonly role: "comfyui" | "llm" | "t2v";
  readonly configured: boolean;
  readonly origin: string | null;
  readonly reachable: boolean;
  readonly latencyMs: number | null;
  readonly detailKo: string;
  readonly discoveredModels: readonly string[];
}

export type RuntimeFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export function validateScenarioRuntimeBaseUrl(
  rawUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  let parsed: URL;
  try {
    if (rawUrl.length > 2_048) throw new Error("too long");
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BadRequestException("추론 서버 URL 형식이 올바르지 않아요.");
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new BadRequestException("추론 서버 URL에는 계정 정보나 쿼리·해시를 포함할 수 없어요.");
  }

  const allowLocalLoopback =
    env.NODE_ENV !== "production" &&
    env.STUDIO_ALLOW_LOCAL_INFERENCE?.trim().toLowerCase() === "true";

  if (scenarioLoopbackHost(parsed.hostname)) {
    if (!allowLocalLoopback) {
      throw new BadRequestException(
        "로컬 루프백 추론 서버는 개발 환경에서 STUDIO_ALLOW_LOCAL_INFERENCE=true 설정 시에만 허용돼요.",
      );
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new BadRequestException("HTTP 또는 HTTPS 프로토콜만 지원해요.");
    }
  } else if (parsed.protocol !== "https:" || !scenarioPublicHost(parsed.hostname)) {
    throw new BadRequestException("원격 사내·클라우드 추론 서버는 HTTPS 주소만 바인딩할 수 있어요.");
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/u, "")}`;
}

@Injectable()
export class StudioScenarioRuntimeGateway {
  private fetchImpl: RuntimeFetchFn = fetchScenarioRuntime;

  setFetchForTesting(fn: RuntimeFetchFn): void {
    this.fetchImpl = fn;
  }

  private resolveConfiguredEndpoints(env: NodeJS.ProcessEnv = process.env): {
    readonly comfyui: string | null;
    readonly llm: string | null;
    readonly t2v: string | null;
  } {
    const safeResolve = (raw: string | undefined): string | null => {
      const trimmed = raw?.trim();
      if (!trimmed) return null;
      return validateScenarioRuntimeBaseUrl(trimmed, env);
    };
    return {
      comfyui: safeResolve(env.STUDIO_COMFYUI_API_URL),
      llm: safeResolve(env.STUDIO_INTERNAL_LLM_URL),
      t2v: safeResolve(env.STUDIO_INTERNAL_T2V_URL),
    };
  }

  async probeAllConfiguredRuntimes(
    env: NodeJS.ProcessEnv = process.env,
  ): Promise<readonly RuntimeEndpointStatus[]> {
    let endpoints: { comfyui: string | null; llm: string | null; t2v: string | null };
    try {
      endpoints = this.resolveConfiguredEndpoints(env);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "런타임 환경변수 검증 실패";
      return (["comfyui", "llm", "t2v"] as const).map((role) => ({
        role,
        configured: false,
        origin: null,
        reachable: false,
        latencyMs: null,
        detailKo: msg,
        discoveredModels: [],
      }));
    }

    return Promise.all([
      this.probeSingle("comfyui", endpoints.comfyui, "/object_info", env.STUDIO_COMFYUI_API_TOKEN),
      this.probeSingle("llm", endpoints.llm, "/models", env.STUDIO_INTERNAL_LLM_TOKEN),
      this.probeSingle("t2v", endpoints.t2v, "/system_stats", env.STUDIO_INTERNAL_T2V_TOKEN),
    ]);
  }

  private async probeSingle(
    role: "comfyui" | "llm" | "t2v",
    baseUrl: string | null,
    probePath: string,
    bearerToken?: string,
  ): Promise<RuntimeEndpointStatus> {
    if (!baseUrl) {
      return {
        role,
        configured: false,
        origin: null,
        reachable: false,
        latencyMs: null,
        detailKo: "서버 환경변수가 아직 지정되지 않았어요. 브라우저 직접 연결 바에서 즉시 바인딩할 수 있어요.",
        discoveredModels: [],
      };
    }

    const started = Date.now();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (bearerToken?.trim()) {
      headers.Authorization = `Bearer ${bearerToken.trim()}`;
    }

    try {
      const res = await this.fetchImpl(`${baseUrl}${probePath}`, {
        method: "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        await res.body?.cancel();
        return {
          role,
          configured: true,
          origin: baseUrl,
          reachable: false,
          latencyMs,
          detailKo: `추론 서버가 HTTP ${res.status} 상태를 반환했어요.`,
          discoveredModels: [],
        };
      }

      const data = await readScenarioRuntimeJson(res);
      const discoveredModels = extractModelListFromProbe(role, data);
      return {
        role,
        configured: true,
        origin: baseUrl,
        reachable: true,
        latencyMs,
        detailKo: `연결 정상 (${latencyMs}ms)`,
        discoveredModels,
      };
    } catch {
      return {
        role,
        configured: true,
        origin: baseUrl,
        reachable: false,
        latencyMs: null,
        detailKo: "추론 서버에 연결하지 못했어요. 서버 기동 여부와 포트를 확인해 주세요.",
        discoveredModels: [],
      };
    }
  }

  async submitComfyWorkflow(
    workflowGraph: Record<string, unknown>,
    clientId: string,
    env: NodeJS.ProcessEnv = process.env,
    signal?: AbortSignal,
  ): Promise<{ readonly promptId: string; readonly origin: string }> {
    const { comfyui } = this.resolveConfiguredEndpoints(env);
    if (!comfyui) {
      throw new ServiceUnavailableException(
        "서버에 STUDIO_COMFYUI_API_URL이 설정되지 않았어요. 웹 스튜디오의 로컬/사내 ComfyUI 직접 바인딩을 이용해 주세요.",
      );
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (env.STUDIO_COMFYUI_API_TOKEN?.trim()) {
      headers.Authorization = `Bearer ${env.STUDIO_COMFYUI_API_TOKEN.trim()}`;
    }
    const combinedSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000);
    const metadata = await this.fetchImpl(`${comfyui}/object_info`, { method: "GET", headers, redirect: "error", signal: combinedSignal });
    if (!metadata.ok) { await metadata.body?.cancel(); throw new ServiceUnavailableException("ComfyUI 체크포인트 목록을 확인하지 못했어요."); }
    const models = extractModelListFromProbe("comfyui", await readScenarioRuntimeJson(metadata), 1_000);
    const configured = env.STUDIO_COMFYUI_CHECKPOINT?.trim();
    const checkpoint = configured ?? models[0];
    if (!checkpoint || !models.includes(checkpoint)) throw new ServiceUnavailableException("사용 가능한 ComfyUI 체크포인트를 찾지 못했어요.");
    const workflow = structuredClone(workflowGraph);
    const loader = workflow["1"];
    if (!loader || typeof loader !== "object" || !("inputs" in loader) || !loader.inputs || typeof loader.inputs !== "object") throw new BadRequestException("지원하는 체크포인트 로더가 없는 워크플로예요.");
    Object.assign(loader.inputs, { ckpt_name: checkpoint });
    const res = await this.fetchImpl(`${comfyui}/prompt`, {
      method: "POST",
      headers,
      redirect: "error",
      body: JSON.stringify({ client_id: clientId, prompt: workflow }),
      signal: combinedSignal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new ServiceUnavailableException(`ComfyUI 워크플로 제출이 거절됐어요 (HTTP ${res.status}).`);
    }
    const payload = (await readScenarioRuntimeJson(res)) as { prompt_id?: unknown };
    if (typeof payload?.prompt_id !== "string" || !/^[A-Za-z0-9_-]{1,200}$/u.test(payload.prompt_id)) {
      throw new ServiceUnavailableException("ComfyUI 응답에서 prompt_id를 확인하지 못했어요.");
    }
    return { promptId: payload.prompt_id, origin: comfyui };
  }
}

function extractModelListFromProbe(
  role: "comfyui" | "llm" | "t2v",
  body: unknown,
  maxModels = 20,
): readonly string[] {
  if (!body || typeof body !== "object") return [];
  const obj = body as Record<string, unknown>;
  if (role === "llm" && Array.isArray(obj.data)) {
    return obj.data
      .map((item) => (item && typeof item === "object" ? (item as { id?: unknown }).id : null))
      .filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 200)
      .slice(0, maxModels);
  }
  if (role === "comfyui") {
    const loader = obj.CheckpointLoaderSimple as
      | { input?: { required?: { ckpt_name?: unknown[] } } }
      | undefined;
    const ckpts = loader?.input?.required?.ckpt_name?.[0];
    if (Array.isArray(ckpts)) {
      return ckpts.filter((c): c is string => typeof c === "string" && c.length > 0 && c.length <= 200).slice(0, maxModels);
    }
  }
  return [];
}
