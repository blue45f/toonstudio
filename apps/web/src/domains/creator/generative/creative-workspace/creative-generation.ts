import { getUserAiSnapshot, subscribeUserAi } from "@/shared/ai/user-ai-store";
import { userAiJson } from "@/shared/ai/user-ai-transport";
import { protectUserAiTransmission } from "@/shared/ai/ai-data-transfer-policy";
import { assertFreeAiConnection } from "@/shared/ai/free-ai-policy";
import { isOpenAiGptImageModel, normalizeOpenAiLegacyImageBody, normalizeOpenAiLegacyImageForm } from "@/shared/ai/openai-model-compat";
import { validateUserAiBaseUrl, validateUserAiPath, type UserAiConfiguration, type UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { studioPersonalImageRoutes } from "../../ai/studio-ai-personal-image-route";
import { compileStudioAiImageReferencePromptContexts } from "../../ai/studio-ai-image-reference-roles";
import {
  dataUrlToBlob, inspectStudioAiReferenceImageDataUrl, matchesStudioAiReferenceImageSignature,
  prepareStudioAiRoleReferences, STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS,
  type StudioAiResolvedImageReference,
} from "../../ai/studio-ai-reference-images";
import { CREATIVE_GENERATION_METADATA_LIMITS, CREATIVE_LIMITS } from "./creative-workspace-model";

const text = (ko: string, en: string) => translateBilingualPair("CreativeGeneration", ko, en);
export const CREATIVE_REFERENCE_LIMIT = 6;
export const CREATIVE_COMPARISON_LIMIT = 4;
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
  /** 한도를 넘은 응답 모델 ID는 잘라서 출처처럼 기록하지 않고 비워 둔다. */
  readonly modelMetadataOmitted?: true;
  readonly comparison?: {
    readonly routeId: string;
    readonly routeLabel: string;
    readonly requestedModel: string;
  };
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
export interface CreativeComparisonRequest extends Omit<CreativeGenerationRequest, "routeId" | "count"> {
  readonly routeIds: readonly string[];
}
export interface CreativeComparisonRoute {
  readonly routeId: string;
  readonly label: string;
  readonly model: string;
  readonly status: "pending" | "running" | "completed" | "failed" | "cancelled" | "not-run";
  readonly candidateId?: string;
  readonly error?: string;
}
export interface CreativeComparisonOutcome extends CreativeGenerationOutcome {
  readonly routes: readonly CreativeComparisonRoute[];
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

interface DecodedCreativeRaster { readonly blob: Blob; readonly width: number; readonly height: number }
/** 서명·실제 크기를 확인한 같은 Blob을 참조 전송에서도 사용한다. */
async function decodeCreativeRaster(dataUrl: string, signal?: AbortSignal): Promise<DecodedCreativeRaster> {
  assertNotAborted(signal);
  const { blob, mimeType } = validateRaster(dataUrl);
  if (!await matchesStudioAiReferenceImageSignature(blob, mimeType)) {
    throw new Error(text("이미지 파일 내용이 형식과 일치하지 않아요.", "Image bytes do not match their declared format."));
  }
  assertNotAborted(signal);
  const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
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
  return { blob, ...dimensions };
}

/** 출력도 실제 디코딩해 크기를 읽는다. 요청 크기를 출력의 실제 크기처럼 기록하지 않는다. */
export async function decodeCreativeImage(dataUrl: string, signal?: AbortSignal): Promise<{ width: number; height: number }> {
  const { width, height } = await decodeCreativeRaster(dataUrl, signal);
  return { width, height };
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

interface PreparedCreativeReferences {
  readonly prompt: string;
  readonly images: readonly { readonly blob: Blob; readonly filename: string }[];
}
async function prepareReferencePayload(
  request: CreativeGenerationRequest,
  signal: AbortSignal,
): Promise<PreparedCreativeReferences> {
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
  const images: { readonly blob: Blob; readonly filename: string }[] = [];
  for (const [index, binding] of ordered.entries()) {
    assertNotAborted(signal);
    const reference = referencesById.get(binding.referenceId);
    if (!reference) throw new Error(text("참조 연결을 확인할 수 없어요.", "A reference binding is missing."));
    const { blob } = await decodeCreativeRaster(reference.dataUrl, signal);
    assertNotAborted(signal);
    const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    images.push(Object.freeze({ blob, filename: String(index + 1) + "-" + binding.role + "." + extension }));
  }
  return Object.freeze({ prompt, images: Object.freeze(images) });
}

function referenceForm(prepared: PreparedCreativeReferences, model: string, aspect: CreativeImageAspect): FormData {
  const form = new FormData();
  for (const { blob, filename } of prepared.images) form.append("image[]", blob, filename);
  form.set("model", model);
  form.set("prompt", prepared.prompt);
  form.set("n", "1");
  const size = creativeImageCapabilities(model).sizes[aspect];
  if (size) form.set("size", size);
  normalizeOpenAiLegacyImageForm(model, form);
  return form;
}

function imageResponse(response: unknown, fallbackModel: string): { dataUrl: string; model: string; modelMetadataOmitted?: true } {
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
    ? response.model.trim() : fallbackModel.trim();
  const dataUrl = "data:" + mime + ";base64," + b64;
  return model.length <= CREATIVE_GENERATION_METADATA_LIMITS.model
    ? { dataUrl, model } : { dataUrl, model: "", modelMetadataOmitted: true };
}

/** 여러 요청도 같은 계정과 설정에서 시작하고 끝내며 호출 사이의 변경을 허용하지 않는다. */
function createGenerationScope(signal?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  const auth = captureStudioComicAuthScope();
  const snapshot = getUserAiSnapshot();
  const stopAuthWatch = abortOnStudioComicAuthScopeChange(auth, controller);
  const stopSettingsWatch = subscribeUserAi(() => { if (getUserAiSnapshot().revision !== snapshot.revision) abort(); });
  const isCancelled = () => controller.signal.aborted || !studioComicAuthScopeIsCurrent(auth)
    || getUserAiSnapshot().revision !== snapshot.revision;
  const current = () => {
    if (isCancelled()) abort();
    assertNotAborted(controller.signal);
  };
  let references: Promise<PreparedCreativeReferences> | null = null;
  return {
    snapshot, signal: controller.signal, current, isCancelled,
    // 한 작업의 입력은 고정되어 있다. 모델별 FormData는 불변 Blob을 공유하며 다시 디코딩하지 않는다.
    references: (request: CreativeGenerationRequest) => {
      current(); references ??= prepareReferencePayload(request, controller.signal); return references;
    },
    dispose: () => { references = null; signal?.removeEventListener("abort", abort); stopAuthWatch(); stopSettingsWatch(); },
  };
}
type GenerationScope = ReturnType<typeof createGenerationScope>;
interface PreparedGeneration {
  readonly connection: UserAiResolvedConnection;
  readonly path: string;
  readonly body: unknown;
  readonly provider: string;
  readonly prompt: string;
  readonly count: number;
}

/** 실제 전송과 같은 입력·경로·비용·개인정보 검증을 요청을 보내기 전에 마친다. */
async function prepareGeneration(
  request: CreativeGenerationRequest,
  connection: UserAiResolvedConnection,
  scope: GenerationScope,
): Promise<PreparedGeneration> {
  scope.current();
  if (!request.prompt.trim() || request.prompt.length > CREATIVE_PROMPT_LIMIT
    || !Number.isSafeInteger(request.count) || request.count < 1 || request.count > 4) {
    throw new Error(text("지시문과 후보 수(1~4개)를 확인하세요.", "Check the prompt and candidate count (1–4)."));
  }
  if (!["auto", "square", "portrait", "landscape"].includes(request.aspect) || request.seed !== undefined) {
    throw new Error(text("현재 연결은 이 비율 또는 시드 설정을 지원하지 않아요.", "This aspect ratio or seed setting is not supported."));
  }
  if (!connection.imageModel.trim() || connection.imageModel.trim().length > CREATIVE_GENERATION_METADATA_LIMITS.model) {
    throw new Error(text("이미지 모델 ID가 저장 가능한 길이를 넘었어요. AI 설정의 모델을 확인하세요.", "The image model ID exceeds the supported metadata limit. Check the model in AI settings."));
  }
  const capabilities = creativeImageCapabilities(connection.imageModel);
  if (!Array.isArray(request.references) || request.references.length > capabilities.referenceLimit) {
    throw new Error(text("현재 모델은 이 참조 구성을 지원하지 않아요. 이미지 모델이나 참조를 바꾸세요.", "This model does not support these references. Change the model or references."));
  }
  if (request.aspect !== "auto" && !capabilities.sizes[request.aspect]) {
    throw new Error(text("현재 모델에서 확인된 이미지 크기가 아니에요.", "This image size has not been verified for the selected model."));
  }
  const provider = new URL(validateUserAiBaseUrl(connection.baseUrl)).hostname;
  if (provider.length > CREATIVE_GENERATION_METADATA_LIMITS.provider) {
    throw new Error(text("이미지 제공자 주소가 저장 가능한 길이를 넘었어요. AI 설정을 확인하세요.", "The image provider hostname exceeds the supported metadata limit. Check AI settings."));
  }
  const path = validateUserAiPath(request.references.length ? connection.imageEditPath : connection.imageGenerationPath);
  assertFreeAiConnection(connection, "image");
  const captured = { ...request, prompt: request.prompt.trim(), references: request.references.map(reference => ({ ...reference })) };
  const body = captured.references.length
    ? referenceForm(await scope.references(captured), connection.imageModel, captured.aspect)
    : normalizeOpenAiLegacyImageBody(connection.imageModel, {
      model: connection.imageModel, prompt: captured.prompt, n: 1, response_format: "b64_json",
      ...(capabilities.sizes[captured.aspect] ? { size: capabilities.sizes[captured.aspect] } : {}),
    });
  scope.current();
  return { connection, path, body: protectUserAiTransmission(connection, path, "POST", body, {}), provider, prompt: captured.prompt, count: captured.count };
}

async function requestCandidate(
  prepared: PreparedGeneration,
  scope: GenerationScope,
  batchId: string,
  ordinal: number,
): Promise<CreativeGenerationCandidate> {
  scope.current();
  const { connection } = prepared;
  const response = await userAiJson("image", prepared.path, prepared.body,
    { connection, connectionId: connection.id, revision: scope.snapshot.revision, signal: scope.signal });
  scope.current();
  const result = imageResponse(response, connection.imageModel);
  const dimensions = await decodeCreativeImage(result.dataUrl, scope.signal);
  scope.current();
  return {
    id: batchId + "-" + String(ordinal), ordinal,
    dataUrl: result.dataUrl, ...dimensions, provider: prepared.provider, model: result.model, prompt: prepared.prompt,
    ...(result.modelMetadataOmitted ? { modelMetadataOmitted: true as const } : {}),
    name: prepared.prompt.slice(0, 60) + " · " + String(ordinal),
  };
}
function generationError(error: unknown): string {
  return error instanceof Error ? error.message
    : text("이미지 생성에 실패했어요. 설정을 확인하고 다시 시도하세요.", "Image generation failed. Check settings and try again.");
}
class CreativeComparisonProgressError extends Error {
  constructor(cause: unknown) { super(generationError(cause), { cause }); this.name = "CreativeComparisonProgressError"; }
}

/** 한 후보당 현재 경로를 한 번만 호출한다. 실패·취소 뒤 후보나 다른 공급자를 자동 호출하지 않는다. */
export async function generateCreativeCandidates(
  request: CreativeGenerationRequest,
  options: { readonly signal?: AbortSignal; readonly onCandidate?: (candidate: CreativeGenerationCandidate) => void } = {},
): Promise<CreativeGenerationOutcome> {
  const candidates: CreativeGenerationCandidate[] = [];
  const scope = createGenerationScope(options.signal);
  try {
    scope.current();
    const selected = creativeGenerationRoutes(scope.snapshot.configuration).find(route => route.routeId === request.routeId);
    if (!selected) throw new Error(text("사용 가능한 이미지 AI가 없어요. AI 설정을 확인하세요.", "No image AI is available. Check AI settings."));
    const prepared = await prepareGeneration(request, structuredClone(selected), scope);
    const batchId = crypto.randomUUID();
    for (let index = 0; index < prepared.count; index += 1) {
      const candidate = await requestCandidate(prepared, scope, batchId, index + 1);
      candidates.push(candidate);
      options.onCandidate?.(candidate);
    }
    return { status: "completed", candidates };
  } catch (error) {
    if (scope.isCancelled()) return { status: "cancelled", candidates };
    return { status: "failed", candidates, error: generationError(error) };
  } finally {
    scope.dispose();
  }
}

/** 사용자가 고른 경로만 모두 검증한 뒤 하나씩 호출한다. 실패한 다음 경로는 실행하지 않는다. */
export async function compareCreativeCandidates(
  request: CreativeComparisonRequest,
  options: {
    readonly signal?: AbortSignal;
    readonly onCandidate?: (candidate: CreativeGenerationCandidate) => void;
    readonly onProgress?: (routes: readonly CreativeComparisonRoute[]) => void;
  } = {},
): Promise<CreativeComparisonOutcome> {
  const candidates: CreativeGenerationCandidate[] = [];
  const scope = createGenerationScope(options.signal);
  let routes: CreativeComparisonRoute[] = [];
  let activeIndex: number | null = null;
  let observer = options.onProgress;
  const publish = (): CreativeComparisonProgressError | null => {
    if (!observer) return null;
    try { observer(routes.map(route => ({ ...route }))); return null; }
    catch (cause) { observer = undefined; return new CreativeComparisonProgressError(cause); }
  };
  const requireProgress = () => { const error = publish(); if (error) throw error; };
  try {
    if (!Array.isArray(request.routeIds) || request.routeIds.length < 2 || request.routeIds.length > CREATIVE_COMPARISON_LIMIT
      || request.routeIds.some(routeId => typeof routeId !== "string" || !routeId.trim() || routeId.length > 512)
      || new Set(request.routeIds).size !== request.routeIds.length) {
      throw new Error(text("비교할 모델을 중복 없이 2~4개 선택하세요.", "Select 2–4 different model routes to compare."));
    }
    const routeIds = [...request.routeIds];
    const available = creativeGenerationRoutes(scope.snapshot.configuration);
    const connections = routeIds.map(routeId => {
      const selected = available.find(route => route.routeId === routeId);
      return selected ? structuredClone(selected) : undefined;
    });
    routes = routeIds.map((routeId, index) => ({
      routeId, label: connections[index]?.label ?? text("사용할 수 없는 모델", "Unavailable model"),
      model: connections[index]?.imageModel ?? "", status: "pending",
    }));
    // 콜백이나 디코딩 대기 중 원본 요청이 바뀌어도 비교 입력은 달라지지 않는다.
    const captured = { ...request, references: Array.isArray(request.references) ? request.references.map(reference => ({ ...reference })) : request.references };
    requireProgress(); scope.current();
    const prepared: PreparedGeneration[] = [];
    for (const [index, routeId] of routeIds.entries()) {
      activeIndex = index;
      scope.current();
      const connection = connections[index];
      if (!connection) throw new Error(text("선택한 이미지 모델을 사용할 수 없어요. AI 설정을 확인하세요.", "A selected image model is unavailable. Check AI settings."));
      prepared.push(await prepareGeneration({ ...captured, routeId, count: 1 }, connection, scope));
    }
    activeIndex = null;
    const batchId = crypto.randomUUID();
    for (const [index, item] of prepared.entries()) {
      scope.current(); activeIndex = index;
      routes = routes.map((route, position) => position === index ? { ...route, status: "running" } : route);
      requireProgress(); scope.current();
      const result = await requestCandidate(item, scope, batchId, index + 1);
      const candidate: CreativeGenerationCandidate = { ...result, comparison: {
        routeId: item.connection.routeId, routeLabel: item.connection.label, requestedModel: item.connection.imageModel,
      } };
      candidates.push(candidate);
      routes = routes.map((route, position) => position === index ? { ...route, status: "completed", candidateId: candidate.id } : route);
      options.onCandidate?.(candidate);
      requireProgress(); activeIndex = null;
    }
    scope.current();
    return { status: "completed", candidates, routes };
  } catch (error) {
    const stopped = !(error instanceof CreativeComparisonProgressError) && scope.isCancelled();
    const message = generationError(error);
    routes = routes.map((route, index) => route.status === "completed" ? route : index === activeIndex
      ? { ...route, status: stopped ? "cancelled" : "failed", ...(stopped ? {} : { error: message }) }
      : { ...route, status: "not-run" });
    // 실패한 관찰자는 다시 부르지 않는다. 오류 상태 알림에서 처음 실패해도 결과는 반환한다.
    const observerError = publish();
    return { status: observerError ? "failed" : stopped ? "cancelled" : "failed", candidates, routes,
      ...(observerError ? { error: observerError.message } : stopped ? {} : { error: message }) };
  } finally {
    scope.dispose();
  }
}

