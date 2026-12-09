import { getUserAiSnapshot, subscribeUserAi } from "@/shared/ai/user-ai-store";
import { userAiJson } from "@/shared/ai/user-ai-transport";
import { isOpenAiGptImageModel, normalizeOpenAiLegacyImageBody, normalizeOpenAiLegacyImageForm } from "@/shared/ai/openai-model-compat";
import type { UserAiConfiguration, UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { studioPersonalImageRoutes } from "../../ai/studio-ai-personal-image-route";
import { compileStudioAiImageReferencePromptContexts } from "../../ai/studio-ai-image-reference-roles";
import {
  dataUrlToBlob, inspectStudioAiReferenceImageDataUrl, matchesStudioAiReferenceImageSignature,
  prepareStudioAiRoleReferences, STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS,
  type StudioAiResolvedImageReference,
} from "../../ai/studio-ai-reference-images";
import { CREATIVE_LIMITS } from "./creative-workspace-model";

const text = (ko: string, en: string) => translateBilingualPair("CreativeGeneration", ko, en);
export const CREATIVE_REFERENCE_LIMIT = 6;
export const CREATIVE_PROMPT_LIMIT = CREATIVE_LIMITS.promptCharacters;
// 과금 후 받은 원본은 보관함 상한보다 커도 안전한 디코드 범위에서 내려받을 수 있게 유지한다.
const IMAGE_PIXEL_LIMIT = 32 * 1024 * 1024;
const IMAGE_EDGE_LIMIT = 8192;
const IMAGE_WAIT_MS = 20_000;

export type CreativeImageAspect = "auto" | "square" | "portrait" | "landscape";
export interface CreativeGeneratedAsset {
  readonly dataUrl: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly prompt: string;
  readonly provider: string;
  readonly model: string;
}
export interface CreativeGenerationCandidate extends CreativeGeneratedAsset {
  readonly id: string;
  readonly ordinal: number;
}
/** 생성 원본을 축소하거나 버리지 않고 보관함에 저장 가능한 크기만 구분한다. */
export function creativeCandidateFitsBoard(image: Pick<CreativeGeneratedAsset, "width" | "height">): boolean {
  return Number.isSafeInteger(image.width) && Number.isSafeInteger(image.height)
    && image.width > 0 && image.height > 0
    && image.width <= CREATIVE_LIMITS.imageEdge && image.height <= CREATIVE_LIMITS.imageEdge
    && image.width * image.height <= CREATIVE_LIMITS.pixels;
}
export interface CreativeGenerationRequest {
  readonly routeId: string;
  readonly prompt: string;
  readonly count: number;
  readonly aspect: CreativeImageAspect;
  readonly references: readonly StudioAiResolvedImageReference[];
  /** 현재 연결의 시드 제어는 확인되지 않아 값이 있으면 전송 전에 거절한다. */
  readonly seed?: number;
}
export interface CreativeGenerationOutcome {
  readonly status: "completed" | "failed" | "cancelled";
  readonly candidates: readonly CreativeGenerationCandidate[];
  readonly error?: string;
}
export interface CreativeImageCapabilities {
  readonly referenceLimit: number;
  readonly sizes: Readonly<Partial<Record<CreativeImageAspect, string>>>;
  readonly seed: false;
}

/** 설정에서 사용을 허용한 이미지 경로만 노출한다. 새 키나 별도 설정 저장소는 만들지 않는다. */
export function creativeGenerationRoutes(configuration?: UserAiConfiguration): UserAiResolvedConnection[] {
  return studioPersonalImageRoutes(configuration);
}

export function creativeImageCapabilities(model: string): CreativeImageCapabilities {
  if (isOpenAiGptImageModel(model)) return {
    referenceLimit: CREATIVE_REFERENCE_LIMIT, seed: false,
    sizes: { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" },
  };
  if (model.trim().toLowerCase() === "dall-e-3") return {
    referenceLimit: 0, seed: false,
    sizes: { square: "1024x1024", portrait: "1024x1792", landscape: "1792x1024" },
  };
  if (model.trim().toLowerCase() === "dall-e-2") return {
    referenceLimit: 0, seed: false, sizes: { square: "1024x1024" },
  };
  return { referenceLimit: 0, sizes: {}, seed: false };
}

function cancelled(): DOMException { return new DOMException("Cancelled", "AbortError"); }
function assertNotAborted(signal?: AbortSignal): void { if (signal?.aborted) throw cancelled(); }

function validateRaster(dataUrl: string): { blob: Blob; mimeType: "image/png" | "image/jpeg" | "image/webp" } {
  const inspected = inspectStudioAiReferenceImageDataUrl(dataUrl);
  if (!inspected.ok) throw new Error(inspected.error);
  const blob = dataUrlToBlob(dataUrl);
  if (blob.size !== inspected.data.decodedBytes || blob.type !== inspected.data.mimeType) {
    throw new Error(text("이미지의 파일 형식이나 크기가 올바르지 않아요.", "The image format or size is invalid."));
  }
  return { blob, mimeType: inspected.data.mimeType };
}

/** 출력도 실제 디코딩해 크기를 읽는다. 요청 크기를 출력의 실제 크기처럼 기록하지 않는다. */
export async function decodeCreativeImage(dataUrl: string, signal?: AbortSignal): Promise<{ width: number; height: number }> {
  assertNotAborted(signal);
  const { blob, mimeType } = validateRaster(dataUrl);
  if (!await matchesStudioAiReferenceImageSignature(blob, mimeType)) {
    throw new Error(text("이미지 파일 내용이 형식과 일치하지 않아요.", "Image bytes do not match their declared format."));
  }
  assertNotAborted(signal);
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      image.onload = null;
      image.onerror = null;
      if (error) { image.src = ""; reject(error); return; }
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
        || width > IMAGE_EDGE_LIMIT || height > IMAGE_EDGE_LIMIT || width * height > IMAGE_PIXEL_LIMIT) {
        reject(new Error(text("이미지 해상도가 지원 범위를 벗어났어요.", "The image resolution exceeds supported limits.")));
        return;
      }
      resolve({ width, height });
    };
    const abort = () => finish(cancelled());
    image.onload = () => finish();
    image.onerror = () => finish(new Error(text("이미지를 열 수 없어요. 다른 파일로 다시 시도하세요.", "The image could not be decoded. Try another file.")));
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => finish(new Error(text("이미지를 읽는 시간이 초과됐어요.", "Reading the image timed out."))), IMAGE_WAIT_MS);
    if (signal?.aborted) { abort(); return; }
    image.src = dataUrl;
  });
}

export async function readCreativeReferenceFile(file: File, signal?: AbortSignal): Promise<string> {
  assertNotAborted(signal);
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size < 1
    || file.size > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxDecodedBytesPerImage) {
    throw new Error(text("12MB 이하 PNG·JPEG·WebP 파일을 선택하세요.", "Choose a PNG, JPEG or WebP file up to 12 MB."));
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      reader.onload = null; reader.onerror = null; reader.onabort = null;
      if (error) { if (reader.readyState === FileReader.LOADING) reader.abort(); reject(error); return; }
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error(text("파일을 읽을 수 없어요.", "The file could not be read.")));
    };
    const abort = () => finish(cancelled());
    reader.onload = () => finish();
    reader.onerror = () => finish(new Error(text("파일을 읽을 수 없어요.", "The file could not be read.")));
    reader.onabort = abort;
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => finish(new Error(text("파일을 읽는 시간이 초과됐어요.", "Reading the file timed out."))), IMAGE_WAIT_MS);
    if (signal?.aborted) { abort(); return; }
    reader.readAsDataURL(file);
  });
  await decodeCreativeImage(dataUrl, signal);
  return dataUrl;
}

async function referenceForm(
  request: CreativeGenerationRequest,
  model: string,
  signal: AbortSignal,
): Promise<FormData> {
  const prepared = prepareStudioAiRoleReferences(request.references);
  if (!prepared.ok) throw new Error(prepared.error);
  if (prepared.data.length !== request.references.length) {
    throw new Error(text("중복된 참조가 있어요. 참조와 역할을 확인하세요.", "Duplicate references were found. Check their roles."));
  }
  const contexts = compileStudioAiImageReferencePromptContexts({
    version: 1, references: prepared.data.map(item => item.reference),
  });
  const ordered = [contexts.character, contexts.method, contexts.style, contexts.prop, contexts.location]
    .flatMap(context => context.bindings.map(binding => ({ ...binding, role: context.role })));
  const referencesById = new Map(prepared.data.map(item => [item.reference.id, item]));
  const bindings = ordered.map((binding, index) => ({ image: index + 1, token: binding.token, role: binding.role }));
  const prompt = [
    request.prompt.trim(),
    "Each image[] attachment matches the corresponding 1-based image number below. Use each reference only for its assigned role.",
    JSON.stringify({ bindings }),
    contexts.combinedPrompt,
  ].join("\n\n");
  if (prompt.length > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxPromptCharacters) {
    throw new Error(text("참조 설명을 포함한 지시문이 너무 길어요.", "The prompt and reference instructions are too long."));
  }
  let totalBytes = 0;
  for (const reference of prepared.data) {
    const inspected = inspectStudioAiReferenceImageDataUrl(reference.dataUrl);
    if (!inspected.ok) throw new Error(inspected.error);
    totalBytes += inspected.data.decodedBytes;
  }
  if (totalBytes > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxTotalDecodedBytes) {
    throw new Error(text("참조 이미지의 합계는 50MB를 넘을 수 없어요.", "Reference images must total no more than 50 MB."));
  }
  const form = new FormData();
  for (const [index, binding] of ordered.entries()) {
    assertNotAborted(signal);
    const reference = referencesById.get(binding.referenceId);
    if (!reference) throw new Error(text("참조 연결을 확인할 수 없어요.", "A reference binding is missing."));
    await decodeCreativeImage(reference.dataUrl, signal);
    assertNotAborted(signal);
    const { blob } = validateRaster(reference.dataUrl);
    const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    form.append("image[]", blob, String(index + 1) + "-" + binding.role + "." + extension);
  }
  form.set("model", model);
  form.set("prompt", prompt);
  form.set("n", "1");
  const size = creativeImageCapabilities(model).sizes[request.aspect];
  if (size) form.set("size", size);
  normalizeOpenAiLegacyImageForm(model, form);
  return form;
}

function imageResponse(response: unknown, fallbackModel: string): { dataUrl: string; model: string } {
  if (!response || typeof response !== "object" || !("data" in response) || !Array.isArray(response.data)) {
    throw new Error(text("응답에 이미지가 없어요.", "The response contains no image."));
  }
  const first: unknown = response.data[0];
  if (!first || typeof first !== "object" || !("b64_json" in first) || typeof first.b64_json !== "string") {
    throw new Error(text("이 연결에서 이미지 데이터를 받지 못했어요. 이미지 API 설정을 확인하세요.", "No image bytes were returned. Check the image API configuration."));
  }
  const b64 = first.b64_json;
  if (b64.length > 16 * 1024 * 1024) throw new Error(text("응답 이미지가 너무 커요.", "The returned image is too large."));
  let prefix: string;
  try { prefix = atob(b64.slice(0, 24)); }
  catch { throw new Error(text("응답 이미지의 인코딩이 잘못됐어요.", "The returned image encoding is invalid.")); }
  const mime = prefix.startsWith("\x89PNG\r\n\x1a\n") ? "image/png"
    : prefix.startsWith("\xff\xd8\xff") ? "image/jpeg"
      : prefix.startsWith("RIFF") && prefix.slice(8, 12) === "WEBP" ? "image/webp" : null;
  if (!mime) throw new Error(text("지원하지 않는 이미지 응답이에요.", "The returned image format is unsupported."));
  const model = "model" in response && typeof response.model === "string" && response.model.trim()
    ? response.model.trim().slice(0, 200) : fallbackModel;
  return { dataUrl: "data:" + mime + ";base64," + b64, model };
}

/** 한 후보당 현재 경로를 한 번만 호출한다. 실패·취소 뒤 후보나 다른 공급자를 자동 호출하지 않는다. */
export async function generateCreativeCandidates(
  request: CreativeGenerationRequest,
  options: { readonly signal?: AbortSignal; readonly onCandidate?: (candidate: CreativeGenerationCandidate) => void } = {},
): Promise<CreativeGenerationOutcome> {
  const candidates: CreativeGenerationCandidate[] = [];
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  const auth = captureStudioComicAuthScope();
  const snapshot = getUserAiSnapshot();
  const stopAuthWatch = abortOnStudioComicAuthScopeChange(auth, controller);
  const stopSettingsWatch = subscribeUserAi(() => { if (getUserAiSnapshot().revision !== snapshot.revision) abort(); });
  const current = () => {
    if (!studioComicAuthScopeIsCurrent(auth) || getUserAiSnapshot().revision !== snapshot.revision) abort();
    assertNotAborted(controller.signal);
  };
  try {
    current();
    if (!request.prompt.trim() || request.prompt.length > CREATIVE_PROMPT_LIMIT
      || !Number.isSafeInteger(request.count) || request.count < 1 || request.count > 4) {
      throw new Error(text("지시문과 후보 수(1~4개)를 확인하세요.", "Check the prompt and candidate count (1–4)."));
    }
    if (!["auto", "square", "portrait", "landscape"].includes(request.aspect) || request.seed !== undefined) {
      throw new Error(text("현재 연결은 이 비율 또는 시드 설정을 지원하지 않아요.", "This aspect ratio or seed setting is not supported."));
    }
    const selected = creativeGenerationRoutes(snapshot.configuration).find(route => route.routeId === request.routeId);
    if (!selected) throw new Error(text("사용 가능한 이미지 AI가 없어요. AI 설정을 확인하세요.", "No image AI is available. Check AI settings."));
    const connection = structuredClone(selected);
    const capabilities = creativeImageCapabilities(connection.imageModel);
    if (!Array.isArray(request.references) || request.references.length > capabilities.referenceLimit) {
      throw new Error(text("현재 모델은 이 참조 구성을 지원하지 않아요. 이미지 모델이나 참조를 바꾸세요.", "This model does not support these references. Change the model or references."));
    }
    if (request.aspect !== "auto" && !capabilities.sizes[request.aspect]) {
      throw new Error(text("현재 모델에서 확인된 이미지 크기가 아니에요.", "This image size has not been verified for the selected model."));
    }
    const references = request.references.map(reference => ({ ...reference }));
    const captured = { ...request, prompt: request.prompt.trim(), references };
    const body = references.length
      ? await referenceForm(captured, connection.imageModel, controller.signal)
      : normalizeOpenAiLegacyImageBody(connection.imageModel, {
        model: connection.imageModel, prompt: captured.prompt, n: 1, response_format: "b64_json",
        ...(capabilities.sizes[captured.aspect] ? { size: capabilities.sizes[captured.aspect] } : {}),
      });
    current();
    const provider = new URL(connection.baseUrl).hostname;
    const batchId = crypto.randomUUID();
    for (let index = 0; index < captured.count; index += 1) {
      current();
      const response = await userAiJson("image", references.length ? connection.imageEditPath : connection.imageGenerationPath,
        body, { connection, connectionId: connection.id, revision: snapshot.revision, signal: controller.signal });
      current();
      const result = imageResponse(response, connection.imageModel);
      const dimensions = await decodeCreativeImage(result.dataUrl, controller.signal);
      current();
      const candidate: CreativeGenerationCandidate = {
        id: batchId + "-" + String(index + 1), ordinal: index + 1,
        dataUrl: result.dataUrl, ...dimensions, provider, model: result.model, prompt: captured.prompt,
        name: captured.prompt.slice(0, 60) + " · " + String(index + 1),
      };
      candidates.push(candidate);
      options.onCandidate?.(candidate);
    }
    return { status: "completed", candidates };
  } catch (error) {
    if (controller.signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return { status: "cancelled", candidates };
    return { status: "failed", candidates, error: error instanceof Error
      ? error.message : text("이미지 생성에 실패했어요. 설정을 확인하고 다시 시도하세요.", "Image generation failed. Check settings and try again.") };
  } finally {
    options.signal?.removeEventListener("abort", abort);
    stopAuthWatch();
    stopSettingsWatch();
  }
}

