import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  Studio3dGenerationProviderError,
  type Studio3dGenerationArtifact,
  type Studio3dGenerationArtifacts,
  type Studio3dGenerationCapabilities,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationJobProgress,
  type Studio3dGenerationProgress,
  type Studio3dGenerationProvider,
  type Studio3dGenerationRequest,
  type Studio3dGenerationSubmission,
} from "./studio-3d-generation-provider";
import {
  MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  MESHY_3D_DEFAULT_BASE_URL,
  MESHY_3D_MAX_INPUT_BYTES,
  MESHY_3D_PROVIDER_ID,
  MESHY_3D_RIGGING_MAX_FACES,
  MESHY_3D_UV_UNWRAP_MAX_FACES,
  MESHY_AI_MODELS,
  MESHY_CREATIVE_LAB_CREDIT_COSTS,
  MESHY_CREATIVE_LAB_TYPES,
  MESHY_POST_PROCESS_ENDPOINTS,
  MESHY_TASK_ID_REGEX,
  MESHY_TASKS_ENDPOINT,
  assertSafeMeshyUrl,
  assertValidGlbV2Bytes,
  boundedString,
  buildMeshyPostProcessRequest,
  extractMeshyTaskEndpoint,
  getMeshyCreativeLabCreditCost,
  isMeshy3dCreditsExhaustedError,
  mapMeshyFailure,
  mapMeshyTaskFailure,
  normalizeMeshyState,
  parseMeshyAiModel,
  parseMeshyRetryAfterMs,
  recordOf,
  resolveMeshyGeometryOptions,
  sanitizeMeshyBaseUrl,
  toMeshyDataUri,
  validateMeshyInputBinary,
  type JsonRecord,
  type MeshyAiModel,
  type MeshyBuiltPostProcess,
  type MeshyCreativeLabMerchType,
  type MeshyPostProcessKind,
  type MeshyPostProcessRequest,
} from "./studio-meshy-protocol";
import { readMeshyResponseBytes } from "./studio-meshy-http";

export {
  MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  MESHY_3D_DEFAULT_BASE_URL,
  MESHY_3D_MAX_INPUT_BYTES,
  MESHY_3D_PROVIDER_ID,
  MESHY_3D_RIGGING_MAX_FACES,
  MESHY_3D_UV_UNWRAP_MAX_FACES,
  MESHY_AI_MODELS,
  MESHY_CREATIVE_LAB_CREDIT_COSTS,
  MESHY_CREATIVE_LAB_TYPES,
  MESHY_POST_PROCESS_ENDPOINTS,
  assertValidGlbV2Bytes,
  buildMeshyPostProcessRequest,
  getMeshyCreativeLabCreditCost,
  isMeshy3dCreditsExhaustedError,
  type MeshyAiModel,
  type MeshyBuiltPostProcess,
  type MeshyCreativeLabMerchType,
  type MeshyPostProcessKind,
  type MeshyPostProcessRequest,
};

export type Meshy3dFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface Meshy3dProviderConfig {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly maxInputBytes?: number;
  readonly maxArtifactBytes?: number;
  readonly fetchImpl?: Meshy3dFetch;
  readonly now?: () => number;
}

export interface Meshy3dArtifactsWithBinary extends Studio3dGenerationArtifacts {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly filename: string;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_FIRST_POLL_DELAY_MS = 2_000;
const DEFAULT_MAX_POLL_DELAY_MS = 10_000;
const DEFAULT_DEADLINE_MS = 15 * 60_000;
const DEFAULT_MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MODEL_FORMATS = ["glb", "usdz", "fbx", "obj", "stl"] as const;

function textureModel(value: unknown, legacyModel: MeshyAiModel = "latest"): string {
  const model = value ?? (legacyModel === "latest" || legacyModel === "meshy-6" ? "meshy-7" : legacyModel);
  if (model === "meshy-7" || model === "meshy-n1" || model === "meshy-6-lite") return model;
  throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Unsupported Meshy texture_model option." });
}

function textureOptions(value: unknown, request: Studio3dGenerationRequest, legacyModel: MeshyAiModel = "latest") {
  const model = textureModel(value, legacyModel);
  const material = request.options?.material;
  const imageGeneration = request.mode === "image-to-3d" || request.mode === "multiview-to-3d";
  if (request.mode === "multiview-to-3d" && model === "meshy-6-lite") {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy multi-image textures require meshy-7 or meshy-n1." });
  }
  if (model === "meshy-n1") {
    if (material === "PBR" || material === "Hybrid" || material === "All") {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy N1 does not support PBR materials." });
    }
    if (request.mode !== "texture-only" && request.options?.meshMode === "Quad") {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy N1 textures require triangle geometry." });
    }
  }
  return {
    texture_model: model,
    enable_pbr: model !== "meshy-n1" && material !== "Shaded" && (!imageGeneration || material !== "None"),
  };
}

export class Meshy3dProvider implements Studio3dGenerationProvider {
  readonly providerId = MESHY_3D_PROVIDER_ID;
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #baseHost: string;
  readonly #allowLocalhost: boolean;
  readonly #timeoutMs: number;
  readonly #maxInputBytes: number;
  readonly #maxArtifactBytes: number;
  readonly #fetch: Meshy3dFetch;
  readonly #now: () => number;

  constructor(config: Meshy3dProviderConfig) {
    const rawKey = config.apiKey.trim();
    this.#apiKey = rawKey.startsWith("meshy:") ? rawKey.slice("meshy:".length).trim() : rawKey;
    const base = sanitizeMeshyBaseUrl(config.baseUrl);
    this.#baseUrl = base.baseUrl;
    this.#baseHost = base.host;
    this.#allowLocalhost = base.allowLocalhost;
    this.#timeoutMs =
      typeof config.timeoutMs === "number" && Number.isFinite(config.timeoutMs) && config.timeoutMs >= 1_000
        ? Math.round(config.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    this.#maxInputBytes = config.maxInputBytes ?? MESHY_3D_MAX_INPUT_BYTES;
    this.#maxArtifactBytes = config.maxArtifactBytes ?? DEFAULT_MAX_ARTIFACT_BYTES;
    this.#fetch = config.fetchImpl ?? fetch;
    this.#now = config.now ?? Date.now;
  }

  async capabilities(): Promise<Studio3dGenerationCapabilities> {
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      modes: ["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"],
      maxImages: 4,
      supportedFormats: ["glb", "usdz", "fbx", "obj", "stl"],
      supportsCancellation: true,
      firstPollDelayMs: DEFAULT_FIRST_POLL_DELAY_MS,
      maxPollDelayMs: DEFAULT_MAX_POLL_DELAY_MS,
      deadlineMs: DEFAULT_DEADLINE_MS,
    };
  }

  #assertConfigured(): void {
    if (!this.#apiKey) {
      throw new Studio3dGenerationProviderError({ code: "not-configured", message: "Meshy 3D API key is not configured." });
    }
  }

  async #withResponse<T>(
    initialUrl: string,
    init: RequestInit,
    signal: AbortSignal,
    options: { readonly restrictToApiHost: boolean; readonly stripAuthOnCrossOrigin: boolean },
    consume: (response: Response, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (signal.aborted) {
      throw new Studio3dGenerationProviderError({ code: "cancelled", message: "Meshy 3D request was cancelled." });
    }
    let currentUrl = assertSafeMeshyUrl(initialUrl, {
      allowLocalhost: this.#allowLocalhost,
      allowedExactHost: options.restrictToApiHost ? this.#baseHost : undefined,
      label: "Meshy request URL",
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    timer.unref?.();
    const onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    let currentInit: RequestInit = { ...init, redirect: "manual", signal: controller.signal };

    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const response = await this.#fetch(currentUrl.toString(), currentInit);
        if (response.url) {
          try {
            assertSafeMeshyUrl(response.url, {
              allowLocalhost: this.#allowLocalhost,
              allowedExactHost: options.restrictToApiHost ? this.#baseHost : undefined,
              label: "Meshy response URL",
            });
          } catch (error) {
            void response.body?.cancel().catch(() => undefined);
            throw error;
          }
        }
        if (response.status >= 300 && response.status < 400) {
          void response.body?.cancel().catch(() => undefined);
          if (options.restrictToApiHost && currentInit.method === "POST") {
            throw new Studio3dGenerationProviderError({
              code: "invalid-response",
              message: "Meshy task creation returned a redirect; the paid request was not replayed.",
              responseStatus: response.status,
            });
          }
          const location = response.headers.get("location");
          if (!location || hop === MAX_REDIRECTS) {
            throw new Studio3dGenerationProviderError({
              code: "invalid-response",
              message: "Meshy 3D returned an invalid or excessive redirect.",
              responseStatus: response.status,
            });
          }
          const nextUrl = assertSafeMeshyUrl(new URL(location, currentUrl).toString(), {
            allowLocalhost: this.#allowLocalhost,
            allowedExactHost: options.restrictToApiHost ? this.#baseHost : undefined,
            label: "Meshy redirect URL",
          });
          if (options.stripAuthOnCrossOrigin && nextUrl.origin !== currentUrl.origin) {
            const headers = new Headers(currentInit.headers);
            headers.delete("authorization");
            currentInit = { ...currentInit, headers };
          }
          currentUrl = nextUrl;
          continue;
        }
        // JSON·GLB 본문을 모두 읽을 때까지 제한 시간과 호출자의 중단을 유지한다.
        return await consume(response, controller.signal);
      }
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy 3D redirect limit exceeded." });
    } catch (error) {
      if (signal.aborted) {
        throw new Studio3dGenerationProviderError({ code: "cancelled", message: "Meshy 3D request was cancelled." });
      }
      if (controller.signal.aborted) {
        throw new Studio3dGenerationProviderError({ code: "timeout", message: "Meshy 3D request timed out.", retryable: true });
      }
      if (error instanceof Studio3dGenerationProviderError) throw error;
      throw new Studio3dGenerationProviderError({
        code: "provider-unavailable",
        message: "Meshy 3D request or response body could not be received.",
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  }

  async #requestJson(
    endpoint: string,
    init: RequestInit,
    signal: AbortSignal,
  ): Promise<{ readonly response: Response; readonly payload: JsonRecord }> {
    return this.#withResponse(
      `${this.#baseUrl}${endpoint}`,
      { ...init, headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json", ...init.headers } },
      signal,
      { restrictToApiHost: true, stripAuthOnCrossOrigin: true },
      async (response, responseSignal) => {
        const bytes = await readMeshyResponseBytes(response, MAX_JSON_RESPONSE_BYTES, responseSignal);
        const text = new TextDecoder().decode(bytes);
        let payload: JsonRecord = {};
        if (text.trim()) {
          try {
            const parsed = JSON.parse(text) as unknown;
            payload = recordOf(parsed) ?? { result: parsed };
          } catch {
            // 프록시의 HTML 오류도 HTTP 상태로 분류하되 본문은 노출하지 않는다.
            if (!response.ok) return { response, payload: {} };
            throw new Studio3dGenerationProviderError({
              code: "invalid-response",
              message: "Meshy 3D returned a non-JSON response.",
              responseStatus: response.status,
            });
          }
        }
        return { response, payload };
      },
    );
  }

  #prompt(value: unknown): string | null {
    if (typeof value === "string" && value.trim().length > 800) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request", message: "Meshy prompts must be at most 800 characters.",
      });
    }
    return boundedString(value, 800);
  }

  async submit(request: Studio3dGenerationRequest, signal: AbortSignal): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const ext = recordOf(request.options) ?? {};
    const requestedModel = ext.aiModel ?? ext.meshyAiModel;
    const aiModel = parseMeshyAiModel(requestedModel);
    const useStableGeometry = requestedModel === undefined || requestedModel === null || requestedModel === "";
    const images = request.images ?? [];
    const totalBytes = images.reduce((acc, img) => acc + (img.bytes?.byteLength ?? 0), 0) + (request.model?.bytes?.byteLength ?? 0);
    if (totalBytes > this.#maxInputBytes) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Total Meshy 3D input payload exceeds the 10 MiB limit." });
    }
    images.forEach((img, idx) => validateMeshyInputBinary(img, `images[${idx}]`, this.#maxInputBytes, "image"));
    if (request.model) validateMeshyInputBinary(request.model, "model", this.#maxInputBytes, "model");

    const poseMode =
      ext.poseMode === "t-pose" || ext.pose === "T-Pose" || request.options?.taPose === true
        ? "t-pose"
        : ext.poseMode === "a-pose" || ext.pose === "A-Pose"
          ? "a-pose"
          : undefined;
    const removeLighting = ext.removeLighting !== undefined ? Boolean(ext.removeLighting) : (request.options?.textureDelight ?? true);
    const topology = request.options?.meshMode === "Quad" ? "quad" : "triangle";
    if (ext.shouldTexture !== undefined && typeof ext.shouldTexture !== "boolean") {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy shouldTexture must be a boolean." });
    }

    const isRefine = request.mode === "text-to-3d" && (ext.meshyTextMode === "refine" || typeof ext.previewTaskId === "string");
    const shouldTexture = request.mode === "texture-only" || isRefine ||
      (request.mode === "text-to-3d" ? ext.shouldTexture === true : ext.shouldTexture !== false);
    const texture = shouldTexture
      ? textureOptions(ext.textureModel, request, request.mode === "texture-only" ? aiModel : "latest")
      : undefined;
    if (texture?.texture_model === "meshy-n1" && request.mode === "text-to-3d" &&
      (isRefine || aiModel === "meshy-6")) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request", message: "Meshy N1 needs image-guided texture-only input for refine or legacy text geometry models.",
      });
    }

    let endpoint = "/openapi/v2/text-to-3d";
    let body: Record<string, unknown> = {};

    if (request.mode === "text-to-3d") {
      if (isRefine) {
        const previewTaskId = typeof ext.previewTaskId === "string" ? ext.previewTaskId.trim() : null;
        if (!previewTaskId || !MESHY_TASK_ID_REGEX.test(previewTaskId)) {
          throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy refine requires a valid previewTaskId." });
        }
        // 기존 refine 요청은 같은 모델에 Retexture 한 번만 제출한다.
        let prompt = this.#prompt(ext.texturePrompt ?? request.prompt);
        if (!prompt) {
          const source = await this.#readTask({
            providerId: this.providerId, requestId: request.requestId, taskUuid: previewTaskId,
            subscriptionKey: "/openapi/v2/text-to-3d", jobUuids: [previewTaskId],
          }, signal);
          if (source.state !== "succeeded") {
            throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy refine requires a succeeded source task." });
          }
          prompt = this.#prompt(recordOf(source.payload.input)?.prompt);
        }
        if (!prompt) {
          throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy refine requires a texture prompt when the source task has no saved prompt." });
        }
        endpoint = "/openapi/v2/retexture";
        body = {
          input_task_id: previewTaskId,
          texture_prompt: prompt,
          ...texture,
          uv_mode: "auto",
          target_formats: MODEL_FORMATS,
          remove_lighting: removeLighting,
        };
      } else {
        const prompt = this.#prompt(request.prompt);
        if (!prompt) {
          throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy text-to-3d preview requires a prompt." });
        }
        // 기존 텍스트 미리보기는 메시만 생성한다. 텍스처 생성은 명시적으로 선택한다.
        body = {
          prompt,
          should_texture: shouldTexture,
          ...texture,
          target_formats: MODEL_FORMATS,
          ...resolveMeshyGeometryOptions({ aiModel, useStableGeometry, modelType: ext.modelType, topology, targetFaceCount: request.options?.targetFaceCount }),
          ...(poseMode ? { pose_mode: poseMode } : {}),
        };
      }
    } else if (request.mode === "image-to-3d") {
      endpoint = "/openapi/v2/image-to-3d";
      const imageUrl = images[0]
        ? toMeshyDataUri(images[0])
        : typeof ext.imageUrl === "string"
          ? assertSafeMeshyUrl(ext.imageUrl, { allowLocalhost: this.#allowLocalhost, label: "imageUrl" }).toString()
          : null;
      if (!imageUrl) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy image-to-3d requires a reference image." });
      }
      body = {
        image_url: imageUrl,
        should_texture: shouldTexture,
        ...texture,
        target_formats: MODEL_FORMATS,
        ...resolveMeshyGeometryOptions({ aiModel, useStableGeometry, modelType: ext.modelType, topology, targetFaceCount: request.options?.targetFaceCount }),
        remove_lighting: removeLighting,
        ...(poseMode ? { pose_mode: poseMode } : {}),
      };
    } else if (request.mode === "multiview-to-3d") {
      endpoint = "/openapi/v2/multi-image-to-3d";
      if (images.length < 1 || images.length > 4) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Meshy multiview-to-3d requires between 1 and 4 view images.",
        });
      }
      body = {
        image_urls: images.map(toMeshyDataUri),
        should_texture: shouldTexture,
        ...texture,
        target_formats: MODEL_FORMATS,
        ...resolveMeshyGeometryOptions({ aiModel, useStableGeometry, modelType: ext.modelType, topology, targetFaceCount: undefined, multiview: true }),
        remove_lighting: removeLighting,
        ...(poseMode ? { pose_mode: poseMode } : {}),
      };
    } else if (request.mode === "texture-only") {
      endpoint = "/openapi/v2/retexture";
      const sourceId = ext.inputTaskId ?? ext.originalModelTaskId;
      const inputTaskId = typeof sourceId === "string" ? sourceId.trim() : null;
      const modelUrl = request.model
        ? toMeshyDataUri(request.model)
        : typeof ext.modelUrl === "string"
          ? assertSafeMeshyUrl(ext.modelUrl, { allowLocalhost: this.#allowLocalhost, label: "retexture modelUrl" }).toString()
          : null;
      if (!inputTaskId && !modelUrl) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Meshy retexture requires inputTaskId, modelUrl, or model binary.",
        });
      }
      if (inputTaskId && !MESHY_TASK_ID_REGEX.test(inputTaskId)) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Invalid Meshy inputTaskId." });
      }
      const textStylePrompt = this.#prompt(ext.texturePrompt ?? ext.textStylePrompt ?? request.prompt);
      const imageStyleInput = ext.textureImageUrl ?? ext.imageStyleUrl;
      const hasExplicitImageUrl = typeof imageStyleInput === "string" && imageStyleInput.trim().length > 0;
      const hasExplicitMultiview = Array.isArray(ext.multiviewImageUrls) && ext.multiviewImageUrls.length > 0;
      const imageStyleUrl = hasExplicitImageUrl
        ? assertSafeMeshyUrl(String(imageStyleInput), { allowLocalhost: this.#allowLocalhost, label: "textureImageUrl" }).toString()
        : images.length === 1 && !hasExplicitMultiview
          ? toMeshyDataUri(images[0]!)
          : null;
      const multiviewUrls = hasExplicitMultiview
        ? (ext.multiviewImageUrls as unknown[]).map((u) =>
            assertSafeMeshyUrl(String(u), { allowLocalhost: this.#allowLocalhost, label: "multiviewImageUrls" }).toString(),
          )
        : images.length >= 2
          ? images.map(toMeshyDataUri)
          : null;
      const ambiguousImageOverride = (hasExplicitImageUrl || hasExplicitMultiview) && images.length > 0;
      const styleCount = [Boolean(textStylePrompt), Boolean(imageStyleUrl), Boolean(multiviewUrls)].filter(Boolean).length;
      if (ambiguousImageOverride || styleCount !== 1) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Meshy retexture requires exactly one mutually exclusive style input (texture_prompt, texture_image_url, or multiview_image_urls).",
        });
      }
      if (multiviewUrls && (multiviewUrls.length < 1 || multiviewUrls.length > 4)) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy retexture multiview_image_urls supports 1..4 images." });
      }
      if (texture?.texture_model === "meshy-n1" && textStylePrompt) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy N1 retexture requires image input, not a texture prompt." });
      }
      if (texture?.texture_model === "meshy-6-lite" && multiviewUrls) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy multi-view retexture requires meshy-7 or meshy-n1." });
      }
      body = {
        ...(inputTaskId ? { input_task_id: inputTaskId } : { model_url: modelUrl }),
        ...(textStylePrompt ? { texture_prompt: textStylePrompt } : {}),
        ...(imageStyleUrl ? { texture_image_url: imageStyleUrl } : {}),
        ...(multiviewUrls ? { multiview_image_urls: multiviewUrls } : {}),
        remove_lighting: removeLighting,
        uv_mode: ext.enableOriginalUv === false ? "regenerate" : "preserve",
        ...texture,
        target_formats: MODEL_FORMATS,
      };
    }

    return this.#dispatchTask(endpoint, request.requestId, body, null, signal);
  }

  async submitPostProcess(spec: MeshyPostProcessRequest, signal: AbortSignal): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const built = buildMeshyPostProcessRequest(spec, this.#allowLocalhost);
    return this.#dispatchTask(built.endpoint, spec.requestId, built.body, built.estimatedCredits, signal);
  }

  async #dispatchTask(
    endpoint: string,
    requestId: string,
    body: Readonly<Record<string, unknown>>,
    consumedCredits: number | null,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationSubmission> {
    const { response, payload } = await this.#requestJson(
      endpoint,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      signal,
    );
    if (!response.ok) throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    const legacyIdAllowed = endpoint === "/openapi/v2/text-to-3d" || endpoint === MESHY_POST_PROCESS_ENDPOINTS["creative-lab"];
    const rawId = payload.id ?? (legacyIdAllowed ? payload.result : null);
    const taskUuid = typeof rawId === "string" ? rawId.trim() : null;
    if (!taskUuid || !MESHY_TASK_ID_REGEX.test(taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Meshy 3D submission did not return a valid task id.",
        responseStatus: response.status,
      });
    }
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId,
      taskUuid,
      subscriptionKey: endpoint,
      jobUuids: [taskUuid],
      consumedCredits: typeof payload.consumed_credits === "number" && Number.isFinite(payload.consumed_credits) && payload.consumed_credits >= 0
        ? payload.consumed_credits
        : endpoint === MESHY_POST_PROCESS_ENDPOINTS["creative-lab"] ? consumedCredits : null,
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  async #readTask(job: Studio3dGenerationJobIdentity, signal: AbortSignal) {
    const endpoint = extractMeshyTaskEndpoint(job);
    const { response, payload } = await this.#requestJson(`${endpoint}/${encodeURIComponent(job.taskUuid)}`, { method: "GET" }, signal);
    if (!response.ok) throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    if (endpoint === MESHY_TASKS_ENDPOINT && (payload.id !== job.taskUuid || typeof payload.status !== "string" ||
      !["PENDING", "IN_PROGRESS", "SUCCEEDED", "FAILED", "CANCELED"].includes(payload.status))) {
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy returned an invalid task identity or status." });
    }
    const rawStatus = boundedString(payload.status, 64) ?? "IN_PROGRESS";
    if (rawStatus === "CANCELED" || rawStatus === "CANCELLED") {
      throw new Studio3dGenerationProviderError({ code: "cancelled", message: "Meshy 3D task was cancelled.", providerCode: rawStatus });
    }
    const state = normalizeMeshyState(rawStatus);
    if (state === "failed") throw mapMeshyTaskFailure(payload.task_error, this.#apiKey, rawStatus);
    return { response, payload, endpoint, rawStatus, state };
  }

  async poll(job: Studio3dGenerationJobIdentity, signal: AbortSignal): Promise<Studio3dGenerationProgress> {
    this.#assertConfigured();
    const { response, payload, rawStatus, state } = await this.#readTask(job, signal);
    const progressPercent =
      typeof payload.progress === "number" && Number.isFinite(payload.progress)
        ? Math.max(0, Math.min(100, Math.round(payload.progress)))
        : state === "succeeded" ? 100 : null;
    const jobs: Studio3dGenerationJobProgress[] = [
      { jobUuid: job.taskUuid, status: state === "succeeded" ? "Completed" : rawStatus, progressPercent },
    ];
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: job.requestId,
      state,
      jobs,
      retryAfterMs: state === "queued" || state === "running"
        ? parseMeshyRetryAfterMs(response.headers.get("retry-after")) ?? 5_000
        : null,
    };
  }

  async download(job: Studio3dGenerationJobIdentity, signal: AbortSignal): Promise<Meshy3dArtifactsWithBinary> {
    this.#assertConfigured();
    const { payload, endpoint, state } = await this.#readTask(job, signal);
    if (state !== "succeeded") {
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy 3D task has not succeeded yet." });
    }
    // Creative Lab만 기존 응답을 사용하고, v2 결과는 output 밖에서 찾지 않는다.
    const output = endpoint === MESHY_TASKS_ENDPOINT ? recordOf(payload.output) : recordOf(payload.result) ?? payload;
    const modelUrls = recordOf(output?.model_urls);
    const glbUrl =
      boundedString(modelUrls?.glb, 2048) ??
      boundedString(output?.rigged_character_glb_url, 2048) ??
      boundedString(output?.animation_glb_url, 2048) ??
      (endpoint === MESHY_TASKS_ENDPOINT ? null : boundedString(output?.model_url, 2048));
    if (!glbUrl) {
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy 3D task output did not include a GLB download URL." });
    }
    const safeGlbUrl = assertSafeMeshyUrl(glbUrl, { allowLocalhost: this.#allowLocalhost, label: "Meshy artifact URL" });
    const bytes = await this.#withResponse(
      safeGlbUrl.toString(),
      { method: "GET" },
      signal,
      { restrictToApiHost: false, stripAuthOnCrossOrigin: true },
      async (response, responseSignal) => {
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw new Studio3dGenerationProviderError({
            code: "provider-unavailable",
            message: `Meshy 3D GLB binary download failed with HTTP ${response.status}.`,
            retryable: response.status >= 500,
            responseStatus: response.status,
          });
        }
        return readMeshyResponseBytes(response, this.#maxArtifactBytes, responseSignal);
      },
    );
    assertValidGlbV2Bytes(bytes);
    const filename = `${job.taskUuid}.glb`;
    const artifacts: Studio3dGenerationArtifact[] = [{ name: filename, url: safeGlbUrl.toString() }];
    const usdzUrl = boundedString(modelUrls?.usdz, 2048);
    if (usdzUrl) {
      const safeUsdz = assertSafeMeshyUrl(usdzUrl, { allowLocalhost: this.#allowLocalhost, label: "Meshy USDZ URL" });
      artifacts.push({ name: `${job.taskUuid}.usdz`, url: safeUsdz.toString() });
    }
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: job.requestId,
      taskUuid: job.taskUuid,
      artifacts,
      bytes,
      mimeType: "model/gltf-binary",
      filename,
    };
  }

  async cancel(job: Studio3dGenerationJobIdentity, signal: AbortSignal = new AbortController().signal): Promise<void> {
    this.#assertConfigured();
    const endpoint = extractMeshyTaskEndpoint(job);
    const { response, payload } = await this.#requestJson(`${endpoint}/${encodeURIComponent(job.taskUuid)}`, { method: "DELETE" }, signal);
    if (!response.ok && !(response.status === 404 &&
      (endpoint !== MESHY_TASKS_ENDPOINT || payload.code === "task_not_found"))) {
      throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    }
  }
}

export function createMeshy3dProvider(config: Meshy3dProviderConfig): Meshy3dProvider {
  return new Meshy3dProvider(config);
}
