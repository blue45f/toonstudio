import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import {
  inspectComfyInputRasterBytes,
  inspectComfyObjectInfoForTemplates,
  normalizeComfyUploadFileName,
  parseComfyUploadResponsePayload,
  type ComfyInputRasterMime,
  type ComfyTemplateReadinessEntry,
  type ComfyWorkflowTemplateId,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { fetchScenarioRuntime, readScenarioRuntimeJson, scenarioLoopbackHost, scenarioPublicHost } from "./studio-scenario-runtime-network";

const CUSTOM_EXTENSION_NODE_CLASSES = new Set([
  "ControlNetLoader",
  "LineArtPreprocessor",
  "ControlNetApplyAdvanced",
  "IPAdapterUnifiedLoaderFaceID",
  "IPAdapterFaceID",
  "UNETLoader",
  "Wan22ImageToVideoLatent",
  "SaveWEBM",
]);

export interface RuntimeEndpointStatus {
  readonly role: "comfyui" | "llm" | "t2v";
  readonly configured: boolean;
  readonly origin: string | null;
  readonly reachable: boolean;
  readonly latencyMs: number | null;
  readonly detailKo: string;
  readonly discoveredModels: readonly string[];
  readonly controlNetModels?: readonly string[];
  readonly wanUnetModels?: readonly string[];
  readonly comfyTemplates?: Readonly<Record<ComfyWorkflowTemplateId, ComfyTemplateReadinessEntry>>;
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
      if (role === "comfyui") {
        const inspection = inspectComfyObjectInfoForTemplates(data);
        return {
          role,
          configured: true,
          origin: baseUrl,
          reachable: true,
          latencyMs,
          detailKo: `연결 정상 (${latencyMs}ms)`,
          discoveredModels,
          controlNetModels: inspection.controlNets,
          wanUnetModels: inspection.wanUnets,
          comfyTemplates: inspection.templates,
        };
      }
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
    const objectInfo = await readScenarioRuntimeJson(metadata);
    const infoObj = objectInfo && typeof objectInfo === "object" ? (objectInfo as Record<string, unknown>) : {};

    for (const rawNode of Object.values(workflowGraph)) {
      const node = rawNode && typeof rawNode === "object" ? (rawNode as { class_type?: unknown }) : {};
      if (typeof node.class_type === "string" && CUSTOM_EXTENSION_NODE_CLASSES.has(node.class_type)) {
        if (!(node.class_type in infoObj)) {
          throw new ServiceUnavailableException(`ComfyUI 서버에 필수 커스텀 노드(${node.class_type})가 설치되지 않았어요.`);
        }
      }
    }

    const workflow = structuredClone(workflowGraph);
    const loader = workflow["1"] as { class_type?: unknown; inputs?: Record<string, unknown> } | undefined;
    if (!loader || typeof loader !== "object" || !loader.inputs || typeof loader.inputs !== "object") {
      throw new BadRequestException("지원하는 체크포인트 로더가 없는 워크플로예요.");
    }

    const inspection = inspectComfyObjectInfoForTemplates(objectInfo);
    if (loader.class_type === "UNETLoader") {
      const requestedUnet = typeof loader.inputs.unet_name === "string" ? loader.inputs.unet_name.trim() : "";
      const configuredUnet = env.STUDIO_COMFYUI_WAN_UNET?.trim();
      const unet =
        configuredUnet ??
        (requestedUnet && inspection.wanUnets.includes(requestedUnet)
          ? requestedUnet
          : inspection.wanUnets[0]);
      if (!unet || !inspection.wanUnets.includes(unet)) {
        throw new ServiceUnavailableException("사용 가능한 WanVideo UNET 모델을 찾지 못했어요.");
      }
      Object.assign(loader.inputs, { unet_name: unet });
    } else {
      const models = extractModelListFromProbe("comfyui", objectInfo, 1_000);
      const requestedCkpt = typeof loader.inputs.ckpt_name === "string" ? loader.inputs.ckpt_name.trim() : "";
      const configured = env.STUDIO_COMFYUI_CHECKPOINT?.trim();
      const checkpoint =
        configured ??
        (requestedCkpt && models.includes(requestedCkpt) ? requestedCkpt : models[0]);
      if (!checkpoint || !models.includes(checkpoint)) {
        throw new ServiceUnavailableException("사용 가능한 ComfyUI 체크포인트를 찾지 못했어요.");
      }
      Object.assign(loader.inputs, { ckpt_name: checkpoint });
    }

    const cnLoader = workflow["5"] as { class_type?: unknown; inputs?: Record<string, unknown> } | undefined;
    if (cnLoader?.class_type === "ControlNetLoader" && cnLoader.inputs && typeof cnLoader.inputs === "object") {
      const requestedCn = typeof cnLoader.inputs.control_net_name === "string" ? cnLoader.inputs.control_net_name.trim() : "";
      const configuredCn = env.STUDIO_COMFYUI_CONTROLNET?.trim();
      const controlNet =
        configuredCn ??
        (requestedCn && inspection.controlNets.includes(requestedCn)
          ? requestedCn
          : inspection.controlNets[0]);
      if (!controlNet || !inspection.controlNets.includes(controlNet)) {
        throw new ServiceUnavailableException("사용 가능한 ControlNet Lineart 모델을 찾지 못했어요.");
      }
      Object.assign(cnLoader.inputs, { control_net_name: controlNet });
    }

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

  async uploadComfyInputImage(
    params: {
      readonly bytes: Uint8Array;
      readonly rawFileName: string;
      readonly overwrite?: boolean;
      readonly uniqueTag?: string;
    },
    env: NodeJS.ProcessEnv = process.env,
    signal?: AbortSignal,
  ): Promise<{
    readonly savedName: string;
    readonly mime: ComfyInputRasterMime;
    readonly width: number;
    readonly height: number;
    readonly origin: string;
  }> {
    const { comfyui } = this.resolveConfiguredEndpoints(env);
    if (!comfyui) {
      throw new ServiceUnavailableException(
        "서버에 STUDIO_COMFYUI_API_URL이 설정되지 않았어요. 웹 스튜디오의 로컬/사내 ComfyUI 직접 바인딩을 이용해 주세요.",
      );
    }
    let inspected: { readonly mime: ComfyInputRasterMime; readonly width: number; readonly height: number };
    let uploadFileName: string;
    try {
      inspected = inspectComfyInputRasterBytes(params.bytes);
      uploadFileName = normalizeComfyUploadFileName(
        params.rawFileName || "studio_input.png",
        inspected.mime,
        params.uniqueTag ?? randomUUID().slice(0, 8),
      );
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "업로드 이미지 형식을 확인해 주세요.",
      );
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (env.STUDIO_COMFYUI_API_TOKEN?.trim()) {
      headers.Authorization = `Bearer ${env.STUDIO_COMFYUI_API_TOKEN.trim()}`;
    }
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    const form = new FormData();
    form.append("image", new Blob([copy], { type: inspected.mime }), uploadFileName);
    form.append("type", "input");
    form.append("overwrite", params.overwrite ? "true" : "false");

    const combinedSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000);
    let res: Response;
    try {
      res = await this.fetchImpl(`${comfyui}/upload/image`, {
        method: "POST", headers, redirect: "error", body: form, signal: combinedSignal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ServiceUnavailableException("ComfyUI에 이미지를 전송하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.");
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new ServiceUnavailableException(`ComfyUI 이미지 업로드가 거절됐어요 (HTTP ${res.status}).`);
    }
    try {
      const payload = await readScenarioRuntimeJson(res);
      const savedName = parseComfyUploadResponsePayload(payload);
      return {
        savedName,
        mime: inspected.mime,
        width: inspected.width,
        height: inspected.height,
        origin: comfyui,
      };
    } catch (err) {
      throw new ServiceUnavailableException(
        err instanceof Error ? err.message : "ComfyUI 업로드 응답 파일명을 검증하지 못했어요.",
      );
    }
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
