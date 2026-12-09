import {
  COMFY_WORKFLOW_TEMPLATE_IDS,
  inspectComfyObjectInfoForTemplates,
  type ComfyTemplateReadinessEntry,
  type ComfyWorkflowTemplateId,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { userAiAutomaticExternalConnectionsForCapability } from "@/shared/ai/user-ai-store";

import {
  isolatedRuntimeHeaders,
  readRuntimeBytes,
  readRuntimeJson,
  record,
  requireRuntimeSuccess,
  runtimeFailure,
  safeRuntimeMediaUrl,
  sanitizeEndpointUrl,
  SCENARIO_RUNTIME_LIMITS,
  withRuntimeResponse,
  type ScenarioFetchFn,
} from "./scenario-runtime-http";
import { validatedScenarioVideo } from "./scenario-runtime-media";
import { commitScenarioDeviceRecord, readScenarioDeviceRecord, readScenarioLegacyValue, scenarioDeviceKey, type ScenarioDeviceGuard } from "./scenario-device-store";

export {
  sanitizeEndpointUrl,
  type ScenarioFetchFn,
} from "./scenario-runtime-http";
export { executeLiveComfyContiRender } from "./scenario-runtime-comfy";
export {
  decodeScenarioImageDataUrl,
  uploadLiveComfyInputImage,
  type ScenarioComfyUploadResult,
  type ScenarioComfyUploadSource,
} from "./scenario-runtime-comfy-upload";

export type ScenarioRuntimeRole = "comfyui" | "llm" | "t2v";

export interface ScenarioRuntimeConfig {
  readonly comfyUiUrl: string;
  readonly comfyCheckpoint: string;
  readonly comfyTemplateId: ComfyWorkflowTemplateId;
  readonly comfyControlNetModel: string;
  readonly comfyGuideImageName: string;
  readonly comfyFaceRefImageName: string;
  readonly comfyWanUnetModel: string;
  readonly llmBaseUrl: string;
  readonly llmModel: string;
  readonly t2vBaseUrl: string;
}

export interface ScenarioRuntimeTokens {
  readonly comfyToken: string;
  readonly llmToken: string;
  readonly t2vToken: string;
}

export interface ScenarioEndpointProbeState {
  readonly status:
    | "idle"
    | "checking"
    | "online"
    | "offline"
    | "unauthorized"
    | "invalid_url";
  readonly latencyMs: number | null;
  readonly models: readonly string[];
  readonly controlNetModels?: readonly string[];
  readonly wanUnetModels?: readonly string[];
  readonly inputImages?: readonly string[];
  readonly templateReadiness?: Readonly<
    Record<ComfyWorkflowTemplateId, ComfyTemplateReadinessEntry>
  >;
  readonly messageKo: string;
}

export const DEFAULT_SCENARIO_RUNTIME_CONFIG: ScenarioRuntimeConfig =
  Object.freeze({
    comfyUiUrl: "http://localhost:8188",
    comfyCheckpoint: "",
    comfyTemplateId: "sdxl-base",
    comfyControlNetModel: "",
    comfyGuideImageName: "",
    comfyFaceRefImageName: "",
    comfyWanUnetModel: "",
    llmBaseUrl: "",
    llmModel: "",
    t2vBaseUrl: "",
  });

const storageKey = (actorId: string): string =>
  `ts_scenario_runtime_urls:${encodeURIComponent(actorId)}`;

function isComfyTemplateId(value: unknown): value is ComfyWorkflowTemplateId {
  return (
    typeof value === "string" &&
    (COMFY_WORKFLOW_TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

function cleanSafeAssetField(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().slice(0, 198);
  if (!trimmed) return "";
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,198}$/u.test(trimmed) &&
    !trimmed.includes("..")
    ? trimmed
    : "";
}

function cleanConfig(value: unknown): ScenarioRuntimeConfig {
  const data = record(value);
  const url = (field: string): string =>
    typeof data[field] === "string"
      ? sanitizeEndpointUrl(data[field]) ?? ""
      : "";
  const text = (field: string): string =>
    typeof data[field] === "string" ? data[field].trim().slice(0, 200) : "";
  return {
    comfyUiUrl: url("comfyUiUrl"),
    comfyCheckpoint: text("comfyCheckpoint"),
    comfyTemplateId: isComfyTemplateId(data.comfyTemplateId)
      ? data.comfyTemplateId
      : "sdxl-base",
    comfyControlNetModel: cleanSafeAssetField(data.comfyControlNetModel),
    comfyGuideImageName: cleanSafeAssetField(data.comfyGuideImageName),
    comfyFaceRefImageName: cleanSafeAssetField(data.comfyFaceRefImageName),
    comfyWanUnetModel: cleanSafeAssetField(data.comfyWanUnetModel),
    llmBaseUrl: url("llmBaseUrl"),
    llmModel: text("llmModel"),
    t2vBaseUrl: url("t2vBaseUrl"),
  };
}

function configRecord(actorId: string, current?: ScenarioDeviceGuard, importLegacy = false) {
  return readScenarioDeviceRecord({
    namespace: "studio-scenario-runtime-config", key: scenarioDeviceKey(actorId), maxBytes: 40_000, current,
    legacy: importLegacy ? () => readScenarioLegacyValue(storageKey(actorId), 10_000) : undefined,
  });
}

export async function importLegacyScenarioRuntimeConfig(actorId: string | null, current?: ScenarioDeviceGuard): Promise<boolean> {
  if (!actorId) throw new Error("이전 연결 설정을 가져오려면 해당 계정으로 로그인해 주세요.");
  return (await configRecord(actorId, current, true)).imported;
}

export async function loadSavedScenarioRuntimeConfig(actorId: string | null = null, current?: ScenarioDeviceGuard): Promise<ScenarioRuntimeConfig> {
  if (!actorId) return DEFAULT_SCENARIO_RUNTIME_CONFIG;
  const { raw } = await configRecord(actorId, current);
  if (raw === null) return DEFAULT_SCENARIO_RUNTIME_CONFIG;
  if (raw.length > 10_000) throw new Error("저장한 연결 설정이 크기 제한을 넘어요.");
  return cleanConfig(JSON.parse(raw));
}

export async function saveScenarioRuntimeConfig(
  config: ScenarioRuntimeConfig,
  actorId: string | null = null,
  current?: ScenarioDeviceGuard,
): Promise<boolean> {
  if (!actorId) return false;
  try {
    const record = await configRecord(actorId, current);
    const raw = JSON.stringify(cleanConfig(config));
    if (raw.length > 10_000) return false;
    return await commitScenarioDeviceRecord(record, raw);
  } catch {
    return false;
  }
}

export async function probeScenarioEndpoint(
  role: ScenarioRuntimeRole,
  rawUrl: string,
  bearerToken = "",
  fetchImpl: ScenarioFetchFn = (url, init) => fetch(url, init),
  signal?: AbortSignal
): Promise<ScenarioEndpointProbeState> {
  const base = sanitizeEndpointUrl(rawUrl);
  if (!base)
    return {
      status: "invalid_url",
      latencyMs: null,
      models: [],
      messageKo: "자격증명·쿼리 없는 HTTP(S) 서버 주소를 입력해 주세요.",
    };
  const started = Date.now();
  try {
    return await withRuntimeResponse<ScenarioEndpointProbeState>(
      fetchImpl,
      `${base}${
        role === "comfyui"
          ? "/object_info"
          : role === "llm"
          ? "/models"
          : "/health"
      }`,
      {
        headers: isolatedRuntimeHeaders(bearerToken),
      },
      async (response) => {
        const latencyMs = Date.now() - started;
        if (response.status === 401 || response.status === 403)
          return {
            status: "unauthorized",
            latencyMs,
            models: [],
            messageKo: "서버 인증을 확인해 주세요.",
          };
        requireRuntimeSuccess(response);
        const body =
          role === "t2v" &&
          !response.headers.get("content-type")?.includes("json")
            ? {}
            : record(await readRuntimeJson(response));

        if (role === "comfyui") {
          const inspection = inspectComfyObjectInfoForTemplates(body);
          return {
            status: "online",
            latencyMs,
            models: inspection.checkpoints,
            controlNetModels: inspection.controlNets,
            wanUnetModels: inspection.wanUnets,
            inputImages: inspection.inputImages,
            templateReadiness: inspection.templates,
            messageKo: `연결 확인됨 (${latencyMs}ms)`,
          };
        }

        const candidates: unknown[] =
          role === "llm" && Array.isArray(body.data)
            ? body.data.map((item) => record(item).id)
            : [];
        const models = candidates
          .filter(
            (value): value is string =>
              typeof value === "string" &&
              value.length > 0 &&
              value.length <= 200
          )
          .slice(0, 30);
        if (role === "t2v" && body.configured === false)
          return {
            status: "offline",
            latencyMs,
            models: [],
            messageKo: "추론 서버가 구성되지 않았어요.",
          };
        return {
          status: "online",
          latencyMs,
          models,
          messageKo: `연결 확인됨 (${latencyMs}ms)`,
        };
      },
      signal
    );
  } catch (error) {
    const failure = runtimeFailure(
      error,
      "서버에 연결하지 못했어요. 주소와 CORS 설정을 확인해 주세요."
    );
    return {
      status: "offline",
      latencyMs: null,
      models: [],
      messageKo: failure.reasonKo,
    };
  }
}

export async function executeLiveLlmCompletion(
  params: {
    readonly baseUrl: string;
    readonly model: string;
    readonly bearerToken: string;
    readonly systemPrompt: string;
    readonly userPrompt: string;
    readonly signal?: AbortSignal;
  },
  fetchImpl: ScenarioFetchFn = (url, init) => fetch(url, init)
): Promise<
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reasonKo: string }
> {
  const explicitBase = params.baseUrl.trim()
    ? sanitizeEndpointUrl(params.baseUrl)
    : null;
  if (params.baseUrl.trim() && !explicitBase)
    return { ok: false, reasonKo: "유효한 LLM 서버 주소를 입력해 주세요." };
  const eligible = userAiAutomaticExternalConnectionsForCapability("text");
  const vault = !params.bearerToken.trim()
    ? explicitBase
      ? eligible.find(
          (route) => sanitizeEndpointUrl(route.baseUrl) === explicitBase
        )
      : eligible[0]
    : undefined;
  const base =
    explicitBase ?? (vault ? sanitizeEndpointUrl(vault.baseUrl) : null);
  if (!base)
    return {
      ok: false,
      reasonKo:
        "LLM 서버를 입력하거나 통합 AI 설정에서 사용할 경로를 선택해 주세요.",
    };
  const model = params.model.trim() || vault?.textModel || "";
  if (
    !model ||
    model.length > 200 ||
    params.systemPrompt.length + params.userPrompt.length > 64_000
  )
    return {
      ok: false,
      reasonKo: "모델과 입력 길이(64,000자 이하)를 확인해 주세요.",
    };
  if (vault && model !== vault.textModel)
    return {
      ok: false,
      reasonKo: "보관함 모델은 통합 AI 설정에서 변경해 주세요.",
    };
  const body = {
    model,
    temperature: 0.55,
    max_tokens: 900,
    messages: [
      { role: "system", content: params.systemPrompt },
      { role: "user", content: params.userPrompt },
    ],
  };
  try {
    const consume = async (response: Response): Promise<string> => {
      requireRuntimeSuccess(response);
      const payload = record(await readRuntimeJson(response));
      const first = Array.isArray(payload.choices)
        ? record(payload.choices[0])
        : {};
      const content = record(first.message).content;
      if (
        typeof content !== "string" ||
        !content.trim() ||
        content.length > 50_000
      )
        throw new Error("LLM 본문 응답 형식이나 길이가 올바르지 않아요.");
      if (first.finish_reason === "length")
        throw new Error(
          "LLM 출력 상한으로 본문이 잘려 원고에 적용하지 않았어요. 씬을 나누거나 출력 설정을 바꿔 주세요."
        );
      const secret = vault?.apiKey || params.bearerToken.trim();
      return secret
        ? content.trim().replaceAll(secret, "[비밀정보 제거]")
        : content.trim();
    };
    let text: string;
    if (vault) {
      const { userAiFetch } = await import("@/shared/ai/user-ai-transport");
      params.signal?.throwIfAborted();
      text = await consume(
        await userAiFetch("text", vault.chatCompletionsPath, body, {
          connection: vault,
          connectionId: vault.id,
          maxBytes: SCENARIO_RUNTIME_LIMITS.jsonBytes,
          signal: params.signal,
        })
      );
    } else {
      text = await withRuntimeResponse(
        fetchImpl,
        `${base}/chat/completions`,
        {
          method: "POST",
          headers: isolatedRuntimeHeaders(params.bearerToken, true),
          body: JSON.stringify(body),
        },
        consume,
        params.signal
      );
    }
    params.signal?.throwIfAborted();
    return { ok: true, text };
  } catch (error) {
    params.signal?.throwIfAborted();
    return runtimeFailure(
      error,
      "LLM 요청에 실패했어요. 기존 원고는 보존했어요."
    );
  }
}

export async function executeLiveT2vShotRender(
  params: {
    readonly t2vBaseUrl: string;
    readonly bearerToken: string;
    readonly prompt: string;
    readonly seed: number;
    readonly durationSec: number;
    readonly signal?: AbortSignal;
  },
  fetchImpl: ScenarioFetchFn = (url, init) => fetch(url, init)
): Promise<
  | {
      readonly ok: true;
      readonly videoObjectUrl: string;
      readonly contentType: string;
      readonly byteLength: number;
    }
  | { readonly ok: false; readonly reasonKo: string }
> {
  const base = sanitizeEndpointUrl(params.t2vBaseUrl);
  if (
    !base ||
    !params.prompt.trim() ||
    params.prompt.length > 20_000 ||
    !Number.isSafeInteger(params.seed) ||
    params.seed < 0 ||
    !Number.isFinite(params.durationSec) ||
    params.durationSec < 1 ||
    params.durationSec > 30
  )
    return { ok: false, reasonKo: "외부 영상 서버와 샷 입력을 확인해 주세요." };
  try {
    const result = await withRuntimeResponse(
      fetchImpl,
      `${base}/videos/generations`,
      {
        method: "POST",
        headers: isolatedRuntimeHeaders(params.bearerToken, true),
        body: JSON.stringify({
          prompt: params.prompt,
          seed: params.seed,
          duration: params.durationSec,
        }),
      },
      async (
        response
      ): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string } | string> => {
        requireRuntimeSuccess(response);
        const mime =
          response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
        if (["video/mp4", "video/webm"].includes(mime))
          return {
            bytes: await readRuntimeBytes(
              response,
              SCENARIO_RUNTIME_LIMITS.videoBytes
            ),
            mime,
          };
        const body = record(await readRuntimeJson(response));
        const candidate =
          typeof body.video_url === "string"
            ? body.video_url
            : typeof body.url === "string"
            ? body.url
            : "";
        const safe = safeRuntimeMediaUrl(candidate);
        if (!safe)
          throw new Error(
            "영상 서버가 유효한 영상 파일이나 다운로드 URL을 반환하지 않았어요."
          );
        return safe;
      },
      params.signal
    );
    params.signal?.throwIfAborted();
    const media =
      typeof result === "string"
        ? await withRuntimeResponse(
            fetchImpl,
            result,
            {},
            async (response) => {
              requireRuntimeSuccess(response);
              const mime =
                response.headers.get("content-type")?.split(";")[0]?.trim() ??
                "";
              if (!["video/mp4", "video/webm"].includes(mime))
                throw new Error(
                  "영상 다운로드 응답이 MP4·WebM 형식이 아니에요."
                );
              return {
                bytes: await readRuntimeBytes(
                  response,
                  SCENARIO_RUNTIME_LIMITS.videoBytes
                ),
                mime,
              };
            },
            params.signal
          )
        : result;
    return {
      ok: true,
      videoObjectUrl: await validatedScenarioVideo(
        media.bytes,
        media.mime,
        params.signal
      ),
      contentType: media.mime,
      byteLength: media.bytes.length,
    };
  } catch (error) {
    return runtimeFailure(error, "영상 생성 요청에 실패했어요.");
  }
}
