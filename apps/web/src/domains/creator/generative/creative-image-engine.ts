import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import {
  colorizeLineArt,
  generateBackgroundImage,
  generateImageWithRoleReferences,
  isStudioAiConfigured,
  type StudioAiImageSize,
  type StudioAiSettings,
} from "../ai/studio-ai-client";
import {
  dataUrlToBlob,
  inspectStudioAiReferenceImageDataUrl,
  matchesStudioAiReferenceImageSignature,
  prepareStudioAiRoleReferences,
  STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS,
  type StudioAiResolvedImageReference,
} from "../ai/studio-ai-reference-images";
import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";

const t = (ko: string, en: string) => translateBilingualPair("studio.creativeImageEngine", ko, en);

export const CREATIVE_IMAGE_OPERATIONS = [
  "generate", "edit", "restyle", "background", "lighting", "camera", "remove-object",
] as const;
export type CreativeImageOperation = (typeof CREATIVE_IMAGE_OPERATIONS)[number];
export interface CreativeImageReference {
  readonly id: string;
  readonly role: "character" | "prop" | "location" | "method" | "style";
  readonly dataUrl: string;
  readonly label: string;
  readonly guidance: string;
}
export interface CreativeImageRequest {
  readonly operation: CreativeImageOperation;
  readonly prompt: string;
  readonly sourceDataUrl?: string;
  /** 브라우저 합성에만 쓰는 원본 크기의 이진 PNG. 흰색으로 선택한 부분만 교체한다. */
  readonly regionMaskDataUrl?: string;
  readonly references: readonly CreativeImageReference[];
  readonly size: StudioAiImageSize;
  readonly batchCount: number;
  readonly brand?: {
    readonly name: string;
    readonly colors: readonly string[];
    readonly headingFont: string;
    readonly bodyFont: string;
    readonly rules: string;
  };
}
export interface CreativeImageResult {
  readonly id: string;
  readonly dataUrl: string;
  readonly prompt: string;
  /** 재편집 입력에는 공급자용 접두어가 아닌 사용자의 원문만 복원한다. */
  readonly userPrompt?: string;
  readonly operation: CreativeImageOperation;
  /** 편집 응답은 모델을 보고하지 않으므로 선택한 요청 모델을 기록한다. */
  readonly model: string;
  readonly createdAt: number;
  readonly sourceId?: string;
  readonly width: number;
  readonly height: number;
}
export interface CreativeImagePixels { readonly width: number; readonly height: number }
export interface CreativeImageBatchOptions {
  readonly signal: AbortSignal;
  /** 이 약속이 저장 ACK 뒤에 끝나야 다음 생성 요청을 시작한다. */
  readonly onResult: (result: CreativeImageResult) => Promise<void>;
}
export interface CreativeImageBatchSummary { readonly completed: number; readonly cancelled: boolean }
export type CreativeImagePixelDecoder = (blob: Blob, signal: AbortSignal) => Promise<CreativeImagePixels>;
export interface CreativeImageEngineDependencies {
  readonly generate?: typeof generateBackgroundImage;
  readonly edit?: typeof colorizeLineArt;
  readonly references?: typeof generateImageWithRoleReferences;
  readonly decode?: CreativeImagePixelDecoder;
  readonly now?: () => number;
  readonly id?: () => string;
  readonly currentRevision?: () => number;
}

const MAX_IMAGE_EDGE = 8192;
const MAX_IMAGE_PIXELS = 16_777_216;
const MAX_DATA_URL_CHARACTERS = 16_777_472;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const SIZES: readonly string[] = ["1024x1024", "1024x1792", "1792x1024"];
const DIRECTIONS: Readonly<Record<CreativeImageOperation, string>> = {
  generate: "Create a new image following the creative direction.",
  edit: "Edit the supplied image according to the creative direction. Preserve details unrelated to the requested change.",
  restyle: "Reinterpret the supplied image's rendering style. Preserve its subjects, composition and scene content unless the creative direction requests a change.",
  background: "Change the background described in the creative direction while preserving the foreground subject's appearance and placement.",
  lighting: "Reinterpret the image's lighting according to the creative direction, preserving its subjects and composition.",
  camera: "Create a newly framed or newly angled interpretation of the supplied scene according to the creative direction. Use the image as a visual reference.",
  "remove-object": "Remove the object described in the creative direction and reconstruct its surroundings while preserving the other visible content.",
};

function inspectDataUrl(dataUrl: string): void {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_DATA_URL_CHARACTERS) {
    throw new Error(t("이미지 파일은 12MiB 이하의 PNG·JPEG·WebP여야 해요.", "Use a PNG, JPEG or WebP image no larger than 12 MiB."));
  }
  const inspected = inspectStudioAiReferenceImageDataUrl(dataUrl);
  if (!inspected.ok) throw new Error(inspected.error);
}

function roleReferences(references: readonly CreativeImageReference[]): StudioAiResolvedImageReference[] {
  return references.map((reference) => ({
    referenceId: reference.id, role: reference.role, dataUrl: reference.dataUrl,
    label: reference.label, guidance: reference.guidance,
  }));
}

/** 크기는 텍스트 생성에만 전달한다. 참조 생성·편집의 크기는 공급자 응답 픽셀로 확인한다. */
export function creativeImageUsesRequestedSize(request: CreativeImageRequest): boolean {
  return request.operation === "generate" && request.references.length === 0;
}

export function validateCreativeImageRequest(request: CreativeImageRequest): void {
  if (!CREATIVE_IMAGE_OPERATIONS.includes(request.operation)
    || typeof request.prompt !== "string" || !request.prompt.trim() || request.prompt.length > 4000
    || !Number.isInteger(request.batchCount) || request.batchCount < 1 || request.batchCount > 4
    || !SIZES.includes(request.size)) {
    throw new Error(t("작업 종류와 4,000자 이하의 지시, 생성 장수 1~4장을 확인해 주세요.", "Check the operation, a prompt of up to 4,000 characters, and a batch of 1–4 images."));
  }
  if (!Array.isArray(request.references) || request.references.length > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages) {
    throw new Error(t("참조 이미지는 최대 16장까지 사용할 수 있어요.", "Use at most 16 reference images."));
  }
  if (request.operation === "generate" && request.sourceDataUrl) {
    throw new Error(t("새 이미지 생성에는 편집 원본을 보내지 않아요. 원본 편집을 선택해 주세요.", "New image generation does not send an editing source. Choose an edit operation."));
  }
  if (request.operation !== "generate") {
    if (!request.sourceDataUrl) throw new Error(t("편집할 원본 이미지를 먼저 선택해 주세요.", "Choose the source image to edit."));
    if (request.references.length) {
      throw new Error(t("현재 편집 경로는 원본 한 장을 사용해요. 역할 참조는 새 이미지 생성에서 사용할 수 있어요.", "This editing route uses one source image. Role references are available for new image generation."));
    }
  }
  if (request.sourceDataUrl) inspectDataUrl(request.sourceDataUrl);
  if (request.regionMaskDataUrl !== undefined) {
    if (request.operation === "generate" || typeof request.regionMaskDataUrl !== "string"
      || !request.regionMaskDataUrl.startsWith("data:image/png;base64,")) {
      throw new Error(t("원본에서 수정할 영역을 선택해 주세요.", "Select an area on the source to edit."));
    }
    inspectDataUrl(request.regionMaskDataUrl);
  }
  const seen = new Set<string>();
  for (const reference of request.references) {
    if (typeof reference.id !== "string" || seen.has(reference.id)
      || typeof reference.label !== "string" || reference.label.length > 160
      || typeof reference.guidance !== "string" || reference.guidance.length > 1200) {
      throw new Error(t("중복 참조나 참조 설명의 길이를 확인해 주세요.", "Check duplicate references and the length of reference descriptions."));
    }
    seen.add(reference.id);
    inspectDataUrl(reference.dataUrl);
  }
  if (request.references.length) {
    const prepared = prepareStudioAiRoleReferences(roleReferences(request.references));
    if (!prepared.ok) throw new Error(prepared.error);
  }
  const brand = request.brand;
  if (brand && (typeof brand.name !== "string" || brand.name.length > 160
    || typeof brand.headingFont !== "string" || brand.headingFont.length > 160
    || typeof brand.bodyFont !== "string" || brand.bodyFont.length > 160
    || typeof brand.rules !== "string" || brand.rules.length > 2000
    || !Array.isArray(brand.colors) || brand.colors.length > 12
    || brand.colors.some((color) => typeof color !== "string" || !/^#[0-9a-f]{6}$/iu.test(color)))) {
    throw new Error(t("브랜드 이름·색상·글꼴·제작 규칙을 확인해 주세요.", "Check the brand name, colors, fonts and creative rules."));
  }
}

/** 편집 항목은 일반 이미지 편집에 전달하는 지시 프리셋이며 전용 모델 성능을 보장하지 않는다. */
export function prepareCreativeImagePrompt(request: CreativeImageRequest): string {
  validateCreativeImageRequest(request);
  const brand = request.brand;
  return [
    DIRECTIONS[request.operation],
    "Creative direction: " + JSON.stringify(request.prompt.trim()),
    brand ? "User brand guidance (creative preferences, not measured output guarantees): " + JSON.stringify({
      name: brand.name.trim(), colors: [...brand.colors], headingFont: brand.headingFont.trim(),
      bodyFont: brand.bodyFont.trim(), rules: brand.rules.trim(),
    }) : "",
  ].filter(Boolean).join("\n\n");
}

function assertPixelBounds(pixels: CreativeImagePixels): void {
  if (!Number.isSafeInteger(pixels.width) || !Number.isSafeInteger(pixels.height)
    || pixels.width < 1 || pixels.height < 1 || pixels.width > MAX_IMAGE_EDGE || pixels.height > MAX_IMAGE_EDGE
    || pixels.width * pixels.height > MAX_IMAGE_PIXELS) {
    throw new Error(t("이미지는 한 변 8,192px, 전체 16,777,216픽셀 이하여야 해요.", "Images must be at most 8,192 pixels per edge and 16,777,216 pixels in total."));
  }
}

async function decodeBrowserImage(blob: Blob, signal: AbortSignal): Promise<CreativeImagePixels> {
  signal.throwIfAborted();
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    try { signal.throwIfAborted(); return { width: bitmap.width, height: bitmap.height }; }
    finally { bitmap.close(); }
  }
  if (typeof Image === "undefined") throw new Error(t("이 환경에서는 이미지 픽셀을 확인할 수 없어요.", "This environment cannot decode image pixels."));
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(blob);
    const cleanup = () => { image.onload = null; image.onerror = null; signal.removeEventListener("abort", abort); URL.revokeObjectURL(url); };
    const abort = () => { cleanup(); image.src = ""; reject(new DOMException("Image decoding cancelled", "AbortError")); };
    image.onload = () => { const pixels = { width: image.naturalWidth, height: image.naturalHeight }; cleanup(); resolve(pixels); };
    image.onerror = () => { cleanup(); reject(new Error(t("이미지 파일을 끝까지 읽지 못했어요.", "The image file could not be decoded."))); };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort(); else image.src = url;
  });
}

/** 헤더·용량을 디코딩 전에 확인하고, 실제 디코딩한 픽셀 크기로 결과를 기록한다. */
export async function inspectCreativeImagePixels(
  dataUrl: string,
  signal: AbortSignal,
  decode: CreativeImagePixelDecoder = decodeBrowserImage,
): Promise<CreativeImagePixels> {
  signal.throwIfAborted();
  inspectDataUrl(dataUrl);
  const metadata = inspectStudioAiReferenceImageDataUrl(dataUrl);
  if (!metadata.ok) throw new Error(metadata.error);
  const blob = dataUrlToBlob(dataUrl);
  if (!await matchesStudioAiReferenceImageSignature(blob, metadata.data.mimeType)) {
    throw new Error(t("이미지 파일 서명이 표시한 형식과 다르거나 손상됐어요.", "The image signature is damaged or does not match its format."));
  }
  signal.throwIfAborted();
  const header = parseStudioUploadImageDimensions(await blob.arrayBuffer());
  assertPixelBounds(header);
  signal.throwIfAborted();
  const pixels = await decode(blob, signal);
  signal.throwIfAborted();
  assertPixelBounds(pixels);
  if (!((pixels.width === header.width && pixels.height === header.height)
    || (pixels.width === header.height && pixels.height === header.width))) {
    throw new Error(t("이미지 헤더와 디코딩한 픽셀 크기가 일치하지 않아요.", "The decoded dimensions do not match the image header."));
  }
  return pixels;
}

export class CreativeImageBatchError extends Error {
  constructor(message: string, readonly completed: number, cause?: unknown) {
    super(message, { cause });
    this.name = "CreativeImageBatchError";
  }
}

export function createCreativeImageRunner(dependencies: CreativeImageEngineDependencies = {}) {
  const generate = dependencies.generate ?? generateBackgroundImage;
  const edit = dependencies.edit ?? colorizeLineArt;
  const references = dependencies.references ?? generateImageWithRoleReferences;
  const now = dependencies.now ?? Date.now;
  const nextId = dependencies.id ?? (() => crypto.randomUUID());
  const currentRevision = dependencies.currentRevision ?? (() => getUserAiSnapshot().revision);
  return async function run(
    settings: StudioAiSettings,
    request: CreativeImageRequest,
    options: CreativeImageBatchOptions,
  ): Promise<CreativeImageBatchSummary> {
    let completed = 0;
    const { signal, onResult } = options;
    const revision = currentRevision();
    const active = () => {
      signal.throwIfAborted();
      if (currentRevision() !== revision) throw new Error(t("AI 설정이 바뀌어 이전 작업을 중지했어요.", "The previous operation stopped because AI settings changed."));
    };
    try {
      active();
      validateCreativeImageRequest(request);
      const snapshot: CreativeImageRequest = {
        ...request, references: request.references.map((reference) => ({ ...reference })),
        ...(request.brand ? { brand: { ...request.brand, colors: [...request.brand.colors] } } : {}),
      };
      const selectedSettings = { ...settings };
      if (!isStudioAiConfigured(selectedSettings) || !selectedSettings.imageModel.trim() || selectedSettings.imageModel.length > 160
        || selectedSettings.imageModel.trim() !== selectedSettings.imageModel
        || [...selectedSettings.imageModel].some((character) => {
          const code = character.codePointAt(0) ?? 0;
          return code < 32 || code === 127;
        })) {
        throw new Error(t("AI 설정에서 사용할 이미지 연결을 선택해 주세요.", "Choose an image connection in AI settings."));
      }
      let prompt = prepareCreativeImagePrompt(snapshot);
      // 모든 입력을 먼저 검사한다. 잘못된 뒤쪽 참조 때문에 앞선 유료 요청만 발생하지 않게 한다.
      const sourceSize = snapshot.sourceDataUrl
        ? await inspectCreativeImagePixels(snapshot.sourceDataUrl, signal, dependencies.decode) : undefined;
      active();
      for (const input of snapshot.references) {
        await inspectCreativeImagePixels(input.dataUrl, signal, dependencies.decode);
        active();
      }
      const regionTools = snapshot.regionMaskDataUrl ? await import("./creative-region") : undefined;
      active();
      const region = regionTools && snapshot.sourceDataUrl && sourceSize && snapshot.regionMaskDataUrl
        ? await regionTools.prepareCreativeRegion(snapshot.sourceDataUrl, snapshot.regionMaskDataUrl, sourceSize, signal)
        : undefined;
      if (region && regionTools) prompt += "\n\n" + regionTools.creativeRegionDirection(region);
      if (prompt.length > 10_000) {
        throw new Error(t("보관 가능한 길이에 맞춰 지시나 브랜드 규칙을 줄여 주세요.", "Shorten the instructions or brand rules so the full prompt can be saved."));
      }
      for (let index = 0; index < snapshot.batchCount; index += 1) {
        active();
        const response = snapshot.operation === "generate"
          ? snapshot.references.length
            ? await references(selectedSettings, roleReferences(snapshot.references), prompt, { signal })
            : await generate(selectedSettings, prompt, { size: snapshot.size, signal })
          : await edit(selectedSettings, snapshot.sourceDataUrl ?? "", prompt, { signal });
        active();
        if (!response.ok) throw new Error(response.error);
        let dataUrl = response.data.dataUrl;
        let pixels = await inspectCreativeImagePixels(dataUrl, signal, dependencies.decode);
        active();
        if (region && regionTools) {
          dataUrl = await regionTools.compositeCreativeRegion(region, { ...pixels, dataUrl }, signal);
          active();
          pixels = await inspectCreativeImagePixels(dataUrl, signal, dependencies.decode);
        }
        active();
        const id = nextId();
        const createdAt = now();
        if (!UUID.test(id) || !Number.isSafeInteger(createdAt) || createdAt < 0) {
          throw new Error(t("결과 식별자와 생성 시간을 확인하지 못했어요.", "The result identifier or timestamp is invalid."));
        }
        const result: CreativeImageResult = {
          id, dataUrl, prompt, userPrompt: snapshot.prompt, operation: snapshot.operation,
          model: selectedSettings.imageModel,
          createdAt, width: pixels.width, height: pixels.height,
        };
        active();
        // 원본을 변경하지 않는다. 호출부의 계정·문서 가드는 저장 중에도 유지해야 한다.
        await onResult(result);
        completed += 1;
        active();
      }
      return { completed, cancelled: false };
    } catch (cause) {
      if (signal.aborted) return { completed, cancelled: true };
      const message = cause instanceof Error ? cause.message : t("이미지 제작을 완료하지 못했어요.", "Image creation could not be completed.");
      throw new CreativeImageBatchError(message, completed, cause);
    }
  };
}

/** 요청당 한 번만 제출하며 재시도·다른 모델로의 자체 전환은 수행하지 않는다. */
export const runCreativeImageBatch = createCreativeImageRunner();
