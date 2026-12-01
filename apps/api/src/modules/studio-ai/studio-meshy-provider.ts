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
  assertPositiveFiniteInt,
  assertSafeMeshyUrl,
  assertValidGlbV2Bytes,
  boundedString,
  buildMeshyPostProcessRequest,
  extractMeshyTaskEndpoint,
  getMeshyCreativeLabCreditCost,
  isMeshy3dCreditsExhaustedError,
  mapMeshyFailure,
  normalizeMeshyState,
  parseMeshyAiModel,
  recordOf,
  redactSensitiveMessage,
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
const MAX_REDIRECTS = 3;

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

  async #fetchWithSafeRedirects(
    initialUrl: string,
    init: RequestInit,
    signal: AbortSignal,
    options: { readonly restrictToApiHost: boolean; readonly stripAuthOnCrossOrigin: boolean },
  ): Promise<Response> {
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
          assertSafeMeshyUrl(response.url, {
            allowLocalhost: this.#allowLocalhost,
            allowedExactHost: options.restrictToApiHost ? this.#baseHost : undefined,
            label: "Meshy response URL",
          });
        }
        if (response.status >= 300 && response.status < 400) {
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
        return response;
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
        message: "Meshy 3D request failed before receiving a response.",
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
    const response = await this.#fetchWithSafeRedirects(
      `${this.#baseUrl}${endpoint}`,
      { ...init, headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json", ...init.headers } },
      signal,
      { restrictToApiHost: true, stripAuthOnCrossOrigin: true },
    );
    const text = await response.text();
    let payload: JsonRecord = {};
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as unknown;
        payload = recordOf(parsed) ?? { result: parsed };
      } catch {
        throw new Studio3dGenerationProviderError({
          code: "invalid-response",
          message: "Meshy 3D returned a non-JSON response.",
          responseStatus: response.status,
        });
      }
    }
    return { response, payload };
  }

  async submit(request: Studio3dGenerationRequest, signal: AbortSignal): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const ext = recordOf(request.options) ?? {};
    const aiModel = parseMeshyAiModel(ext.aiModel ?? ext.meshyAiModel);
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

    let endpoint = "/openapi/v2/text-to-3d";
    let body: Record<string, unknown> = {};

    if (request.mode === "text-to-3d") {
      const meshyMode = ext.meshyTextMode === "refine" || typeof ext.previewTaskId === "string" ? "refine" : "preview";
      if (meshyMode === "refine") {
        const previewTaskId = boundedString(ext.previewTaskId, 128);
        if (!previewTaskId || !MESHY_TASK_ID_REGEX.test(previewTaskId)) {
          throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy refine requires a valid previewTaskId." });
        }
        body = {
          mode: "refine",
          preview_task_id: previewTaskId,
          enable_pbr: request.options?.material !== "Shaded",
          remove_lighting: removeLighting,
          ...(boundedString(request.prompt, 600) ? { texture_prompt: boundedString(request.prompt, 600) } : {}),
        };
      } else {
        const prompt = boundedString(request.prompt, 600);
        if (!prompt) {
          throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy text-to-3d preview requires a prompt." });
        }
        body = {
          mode: "preview",
          prompt,
          ai_model: aiModel,
          topology,
          ...(poseMode ? { pose_mode: poseMode } : {}),
          ...(typeof request.options?.targetFaceCount === "number"
            ? { target_polycount: assertPositiveFiniteInt(request.options.targetFaceCount, "targetFaceCount", 300_000) }
            : {}),
        };
      }
    } else if (request.mode === "image-to-3d") {
      endpoint = "/openapi/v1/image-to-3d";
      const imageUrl = images[0]
        ? toMeshyDataUri(images[0])
        : typeof ext.imageUrl === "string"
          ? assertSafeMeshyUrl(ext.imageUrl, { allowLocalhost: this.#allowLocalhost, label: "imageUrl" }).toString()
          : null;
      if (!imageUrl) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy image-to-3d requires a reference image." });
      }
      const modelType = ext.modelType === "smart-topology" ? "smart-topology" : ext.modelType === "lowpoly" ? "lowpoly" : "standard";
      body = {
        image_url: imageUrl,
        ai_model: aiModel,
        model_type: modelType,
        topology,
        remove_lighting: removeLighting,
        enable_pbr: request.options?.material !== "Shaded" && request.options?.material !== "None",
        ...(poseMode ? { pose_mode: poseMode } : {}),
        ...(typeof request.options?.targetFaceCount === "number"
          ? { target_polycount: assertPositiveFiniteInt(request.options.targetFaceCount, "targetFaceCount", 300_000) }
          : {}),
      };
    } else if (request.mode === "multiview-to-3d") {
      endpoint = "/openapi/v1/multi-image-to-3d";
      if (images.length < 1 || images.length > 4) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Meshy multiview-to-3d requires between 1 and 4 view images.",
        });
      }
      body = {
        image_urls: images.map(toMeshyDataUri),
        ai_model: aiModel,
        topology,
        remove_lighting: removeLighting,
        enable_pbr: request.options?.material !== "Shaded" && request.options?.material !== "None",
        ...(poseMode ? { pose_mode: poseMode } : {}),
      };
    } else if (request.mode === "texture-only") {
      endpoint = "/openapi/v1/retexture";
      const inputTaskId = boundedString(ext.inputTaskId ?? ext.originalModelTaskId, 128);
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
      const textStylePrompt = boundedString(ext.textStylePrompt ?? request.prompt, 600);
      const hasExplicitImageUrl = typeof ext.imageStyleUrl === "string" && ext.imageStyleUrl.trim().length > 0;
      const hasExplicitMultiview = Array.isArray(ext.multiviewImageUrls) && ext.multiviewImageUrls.length > 0;
      const imageStyleUrl = hasExplicitImageUrl
        ? assertSafeMeshyUrl(String(ext.imageStyleUrl), { allowLocalhost: this.#allowLocalhost, label: "imageStyleUrl" }).toString()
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
          message: "Meshy retexture requires exactly one mutually exclusive style input (text_style_prompt, image_style_url, or multiview_image_urls).",
        });
      }
      if (multiviewUrls && (multiviewUrls.length < 1 || multiviewUrls.length > 4)) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy retexture multiview_image_urls supports 1..4 images." });
      }
      body = {
        ...(inputTaskId ? { input_task_id: inputTaskId } : { model_url: modelUrl }),
        ...(textStylePrompt ? { text_style_prompt: textStylePrompt } : {}),
        ...(imageStyleUrl ? { image_style_url: imageStyleUrl } : {}),
        ...(multiviewUrls ? { multiview_image_urls: multiviewUrls } : {}),
        remove_lighting: removeLighting,
        enable_original_uv: ext.enableOriginalUv !== undefined ? Boolean(ext.enableOriginalUv) : true,
        enable_pbr: request.options?.material !== "Shaded",
        ai_model: aiModel,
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
    const taskUuid = boundedString(payload.result, 128) ?? boundedString(payload.id, 128);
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
      consumedCredits,
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  async poll(job: Studio3dGenerationJobIdentity, signal: AbortSignal): Promise<Studio3dGenerationProgress> {
    this.#assertConfigured();
    const endpoint = extractMeshyTaskEndpoint(job);
    const { response, payload } = await this.#requestJson(`${endpoint}/${encodeURIComponent(job.taskUuid)}`, { method: "GET" }, signal);
    if (!response.ok) throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    const rawStatus = boundedString(payload.status, 64) ?? "IN_PROGRESS";
    const state = normalizeMeshyState(rawStatus);
    if (state === "failed") {
      const errDetail = recordOf(payload.task_error);
      throw new Studio3dGenerationProviderError({
        code: "generation-failed",
        message: redactSensitiveMessage(boundedString(errDetail?.message, 240) ?? `Meshy 3D task ended with status: ${rawStatus}.`, this.#apiKey),
        providerCode: rawStatus,
      });
    }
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
      retryAfterMs: null,
    };
  }

  async download(job: Studio3dGenerationJobIdentity, signal: AbortSignal): Promise<Meshy3dArtifactsWithBinary> {
    this.#assertConfigured();
    const endpoint = extractMeshyTaskEndpoint(job);
    const { response, payload } = await this.#requestJson(`${endpoint}/${encodeURIComponent(job.taskUuid)}`, { method: "GET" }, signal);
    if (!response.ok) throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    const modelUrls = recordOf(payload.model_urls) ?? recordOf(recordOf(payload.result)?.model_urls);
    const glbUrl =
      boundedString(modelUrls?.glb, 2048) ??
      boundedString(recordOf(payload.result)?.rigged_character_glb_url, 2048) ??
      boundedString(payload.model_url, 2048);
    if (!glbUrl) {
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy 3D task output did not include a GLB download URL." });
    }
    const safeGlbUrl = assertSafeMeshyUrl(glbUrl, { allowLocalhost: this.#allowLocalhost, label: "Meshy artifact URL" });
    const binaryResp = await this.#fetchWithSafeRedirects(
      safeGlbUrl.toString(),
      { method: "GET" },
      signal,
      { restrictToApiHost: false, stripAuthOnCrossOrigin: true },
    );
    if (!binaryResp.ok) {
      throw new Studio3dGenerationProviderError({
        code: "provider-unavailable",
        message: `Meshy 3D GLB binary download failed with HTTP ${binaryResp.status}.`,
        retryable: binaryResp.status >= 500,
        responseStatus: binaryResp.status,
      });
    }
    const bytes = new Uint8Array(await binaryResp.arrayBuffer());
    if (bytes.byteLength > this.#maxArtifactBytes) {
      throw new Studio3dGenerationProviderError({ code: "invalid-response", message: "Meshy 3D GLB artifact exceeds the configured byte limit." });
    }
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
    if (!response.ok && response.status !== 404) {
      throw mapMeshyFailure(response.status, payload, this.#apiKey, response.headers.get("retry-after"));
    }
  }
}

export function createMeshy3dProvider(config: Meshy3dProviderConfig): Meshy3dProvider {
  return new Meshy3dProvider(config);
}
