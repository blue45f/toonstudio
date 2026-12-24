import { prepareStudioFreeImageReference } from "../ai/studio-ai-free-image-reference";
import {
  generateStudioServerFreeImage,
  STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH,
  type StudioServerFreeImageReference,
} from "../workspace/server-ai-client";

import { ILLUSTRATION_NUMERIC_CONTROLS } from "./illustration-option-controls";
import {
  getIllustrationTool,
  isIllustrationToolId,
  ILLUSTRATION_SEED_MAX,
  ILLUSTRATION_STYLES,
  type IllustrationStyleId,
  type IllustrationToolDefinition,
  type IllustrationToolId,
  type IllustrationToolOptions,
} from "./illustration-tool-catalog";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export const ILLUSTRATION_MAX_REFERENCES = 4;
export const ILLUSTRATION_MAX_SOURCE_BYTES = 16 * 1_024 * 1_024;
export const ILLUSTRATION_MAX_TOTAL_SOURCE_BYTES = 32 * 1_024 * 1_024;
export const ILLUSTRATION_MAX_PREPARED_REFERENCE_BYTES = 768 * 1_024;
export const ILLUSTRATION_MAX_SEED = ILLUSTRATION_SEED_MAX;
/** 준비 함수가 8px를 빼므로 실제 JPEG의 긴 변은 최대 504px다. */
export const ILLUSTRATION_REFERENCE_MAX_EDGE = 512;

export interface IllustrationGenerationInput {
  readonly tool: IllustrationToolId;
  readonly sourceDataUrl?: string;
  readonly secondaryDataUrl?: string;
  readonly additionalDataUrls?: readonly string[];
  readonly options: IllustrationToolOptions;
  readonly signal?: AbortSignal;
  /** 같은 입력의 재시도에 재사용한다. 새 작업에는 새 식별자를 사용한다. */
  readonly operationId?: string;
}

export interface IllustrationGenerationSnapshot extends IllustrationGenerationInput {
  readonly operationId: string;
  readonly additionalDataUrls: readonly string[];
}

export interface IllustrationGenerationResult {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly model: string;
}

export type IllustrationGenerationErrorCode =
  | "invalid-input" | "unsupported-tool" | "reference-required" | "invalid-reference"
  | "reference-too-large" | "reference-prepare-failed" | "prompt-too-long"
  | "provider-error" | "invalid-response";

export class IllustrationGenerationError extends Error {
  readonly code: IllustrationGenerationErrorCode;
  readonly providerCode?: string;

  constructor(code: IllustrationGenerationErrorCode, message: string, providerCode?: string) {
    super(message);
    this.name = "IllustrationGenerationError";
    this.code = code;
    if (providerCode !== undefined) this.providerCode = providerCode;
  }
}

function invalid(message: string): never {
  throw new IllustrationGenerationError("invalid-input", message);
}

function abortError(): DOMException {
  return new DOMException("작화 요청을 중단했어요.", "AbortError");
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** 준비 함수가 취소 신호를 받지 않아도 UI는 즉시 중단하며 늦게 끝난 결과를 사용하지 않는다. */
async function abortable<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  checkAborted(signal);
  if (!signal) return work();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      action();
    };
    const onAbort = () => finish(() => reject(abortError()));
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve().then(() => {
      checkAborted(signal);
      return work();
    }).then(
      (value) => finish(() => signal.aborted ? reject(abortError()) : resolve(value)),
      (error: unknown) => finish(() => reject(signal.aborted ? abortError() : error)),
    );
  });
}

/** 큰 문자열을 디코딩하거나 반복 그룹 정규식에 넣기 전에 길이와 padding부터 검사한다. */
function base64ByteLength(base64: string, maximum: number): number | null {
  if (base64.length < 4 || base64.length > Math.ceil(maximum / 3) * 4 || base64.length % 4 !== 0) return null;
  if (/[^A-Za-z0-9+/=]/u.test(base64)) return null;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const firstPadding = base64.indexOf("=");
  if (firstPadding !== -1 && firstPadding !== base64.length - padding) return null;
  const bytes = (base64.length / 4) * 3 - padding;
  return bytes > 0 && bytes <= maximum ? bytes : null;
}

/** UI 업로드와 실제 요청이 같은 원본 제한을 쓸 수 있도록 공개한다. SVG·외부 URL은 받지 않는다. */
export function illustrationReferenceByteLength(dataUrl: string): number {
  const maximumLength = Math.ceil(ILLUSTRATION_MAX_SOURCE_BYTES / 3) * 4 + 32;
  if (typeof dataUrl !== "string") {
    throw new IllustrationGenerationError("invalid-reference", "참고 이미지는 PNG·JPEG·WebP 이미지여야 해요.");
  }
  if (dataUrl.length > maximumLength) {
    throw new IllustrationGenerationError("reference-too-large", "참고 이미지 한 장은 16MiB 이하여야 해요.");
  }
  const comma = dataUrl.indexOf(",");
  const header = comma > 0 && comma < 32 ? dataUrl.slice(0, comma) : "";
  if (!/^data:image\/(?:png|jpeg|webp);base64$/u.test(header)) {
    throw new IllustrationGenerationError("invalid-reference", "PNG·JPEG·WebP 이미지를 다시 선택해 주세요.");
  }
  const base64 = dataUrl.slice(comma + 1);
  const bytes = base64ByteLength(base64, ILLUSTRATION_MAX_SOURCE_BYTES);
  if (bytes === null) {
    const approximateBytes = Math.floor(base64.length / 4) * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
    if (approximateBytes > ILLUSTRATION_MAX_SOURCE_BYTES) {
      throw new IllustrationGenerationError("reference-too-large", "참고 이미지 한 장은 16MiB 이하여야 해요.");
    }
    throw new IllustrationGenerationError("invalid-reference", "참고 이미지의 데이터 형식을 읽지 못했어요.");
  }
  return bytes;
}

function validateOptions(options: IllustrationToolOptions): void {
  if (!options || typeof options !== "object") invalid("작화 설정을 확인해 주세요.");
  if (typeof options.prompt !== "string") invalid("그림 설명은 글자로 입력해 주세요.");
  if (options.prompt.length > STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH) {
    throw new IllustrationGenerationError("prompt-too-long", "그림 설명은 2,000자 이하여야 해요.");
  }
  if (!ILLUSTRATION_STYLES.some(({ id }) => id === options.style)) invalid("지원하는 그림 스타일을 선택해 주세요.");
  for (const control of ILLUSTRATION_NUMERIC_CONTROLS) {
    const value = options[control.key];
    if (!Number.isFinite(value) || value < control.min || value > control.max) {
      invalid(`${control.label.ko} 값을 ${control.min}~${control.max} 범위에서 선택해 주세요.`);
    }
  }
  for (const key of ["preserveColors", "transparentOutput", "separateBackground"] as const) {
    if (typeof options[key] !== "boolean") invalid("작화 설정의 선택 값을 확인해 주세요.");
  }
  if (options.shadowStyle !== "soft" && options.shadowStyle !== "cel") invalid("명암 방식을 선택해 주세요.");
  if (options.upscaleFactor !== 2 && options.upscaleFactor !== 4) invalid("확대 배율은 2배 또는 4배여야 해요.");
  if (options.seed !== null && (!Number.isSafeInteger(options.seed) || options.seed < 0 || options.seed > ILLUSTRATION_MAX_SEED)) {
    invalid(`생성 시드는 0~${ILLUSTRATION_MAX_SEED}의 정수이거나 빈 값이어야 해요.`);
  }
}

function optionalReference(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") invalid("참고 이미지의 형식을 확인해 주세요.");
  return value;
}

function referenceDataUrls(input: IllustrationGenerationInput): readonly string[] {
  return [
    ...(input.sourceDataUrl ? [input.sourceDataUrl] : []),
    ...(input.secondaryDataUrl ? [input.secondaryDataUrl] : []),
    ...(input.additionalDataUrls ?? []),
  ];
}

let operationSequence = 0;
function nextOperationId(): string {
  operationSequence += 1;
  const entropy = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${operationSequence.toString(36)}`;
  return `illustration-${entropy}-${operationSequence.toString(36)}`.slice(0, 128);
}

/** 실행 버튼을 누를 때 한 번 만들고 재시도 때 재사용한다. 편집 중인 옵션/배열과 요청을 분리한다. */
export function snapshotIllustrationGenerationInput(input: IllustrationGenerationInput): IllustrationGenerationSnapshot {
  if (!isIllustrationToolId(input.tool)) invalid("알 수 없는 작화 도구예요.");
  const tool = getIllustrationTool(input.tool);
  if (tool.execution !== "generation") {
    throw new IllustrationGenerationError("unsupported-tool", "이 도구는 기기 내 처리로 실행해 주세요.");
  }
  validateOptions(input.options);
  const options = Object.freeze({ ...input.options });
  const sourceDataUrl = optionalReference(input.sourceDataUrl);
  const secondaryDataUrl = optionalReference(input.secondaryDataUrl);
  if (input.additionalDataUrls !== undefined && !Array.isArray(input.additionalDataUrls)) invalid("추가 참고 이미지 목록을 확인해 주세요.");
  const additionalDataUrls = Object.freeze([...(input.additionalDataUrls ?? [])]);
  if (tool.source === "required" && !sourceDataUrl) {
    throw new IllustrationGenerationError("reference-required", "원본 이미지를 먼저 선택해 주세요.");
  }
  if (tool.secondary === "required" && !secondaryDataUrl) {
    throw new IllustrationGenerationError("reference-required", resolveJosa(`${tool.secondaryLabel?.ko ?? "두 번째 참고 이미지"}을(를) 먼저 선택해 주세요.`));
  }
  if (tool.source === "none" && sourceDataUrl) invalid("텍스트로 그리기는 참고 이미지 없이 실행해 주세요.");
  if (tool.secondary === "none" && secondaryDataUrl) invalid("이 도구는 두 번째 참고 이미지를 사용하지 않아요.");
  if (input.tool !== "assistant" && additionalDataUrls.length > 0) invalid("추가 참고 이미지는 작화 도우미에서만 사용할 수 있어요.");
  if (tool.promptRequired && !options.prompt.trim()) invalid("그림 설명을 입력해 주세요.");
  const operationId = input.operationId ?? nextOperationId();
  if (typeof operationId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u.test(operationId)) invalid("작화 요청 식별자를 확인해 주세요.");
  const snapshot: IllustrationGenerationSnapshot = Object.freeze({
    tool: input.tool,
    ...(sourceDataUrl ? { sourceDataUrl } : {}),
    ...(secondaryDataUrl ? { secondaryDataUrl } : {}),
    additionalDataUrls,
    options,
    operationId,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const references = referenceDataUrls(snapshot);
  if (references.length > ILLUSTRATION_MAX_REFERENCES) invalid("원본을 포함해 참고 이미지는 최대 네 장까지 사용할 수 있어요.");
  let totalBytes = 0;
  for (const dataUrl of references) {
    totalBytes += illustrationReferenceByteLength(dataUrl);
    if (totalBytes > ILLUSTRATION_MAX_TOTAL_SOURCE_BYTES) {
      throw new IllustrationGenerationError("reference-too-large", "참고 이미지 전체 크기는 32MiB 이하여야 해요.");
    }
  }
  composePrompt(snapshot, tool);
  return snapshot;
}

const STYLE_PROMPTS: Record<IllustrationStyleId, string> = {
  original: "Retain the source art style when present; do not impose an unrelated style.",
  webtoon: "Use clean webtoon illustration with readable shapes and controlled color.",
  anime: "Use anime illustration with expressive line work and cel shading.",
  manga: "Use monochrome manga line work and controlled screen tones.",
  watercolor: "Use watercolor washes with visible paper and soft pigment edges.",
  "oil-painting": "Use oil-painting brushwork and layered painted texture.",
  realistic: "Use realistic proportions, materials and lighting.",
};

const TASK_PROMPTS: Readonly<Partial<Record<IllustrationToolId, string>>> = {
  assistant: "Create or edit a drawing following the creator's instructions and the supplied references.",
  "rough-color": "Develop image 0, a rough sketch, into a colored drawing. Keep its layout and recognizable shapes.",
  "image-edit": "Edit image 0 as instructed. Keep unrelated subjects and details unchanged as closely as possible.",
  "text-image": "Create a new illustration from the creator's scene description.",
  lineart: "Convert image 0 to clean dark line art on a pure white background. Remove color fills and shading.",
  inking: "Ink the rough strokes in image 0 into clean continuous lines on pure white. Keep the intended drawing geometry.",
  "flat-color": "Apply clean flat fills inside image 0's line art using image 1's palette. Preserve the lines; add no shading.",
  coloring: "Finish image 0's line art using image 1's colors and rendering style. Keep image 0's geometry and composition.",
  "camera-angle": "Redraw the subjects of image 0 from the requested viewpoint. Retain their identity while changing the camera.",
  "pose-transfer": "Redraw the character from image 0 in image 1's pose. Transfer only pose, not image 1's identity, clothing or colors.",
  "photo-lineart": "Convert the photograph in image 0 to dark illustration line art on pure white. Follow its perspective and objects.",
};

function referenceLegend(input: IllustrationGenerationInput): string[] {
  const lines: string[] = [];
  let index = 0;
  if (input.sourceDataUrl) {
    lines.push(`Image ${index}: the source drawing; preserve its subject identity.`);
    index += 1;
  }
  if (input.secondaryDataUrl) {
    lines.push(input.tool === "pose-transfer"
      ? `Image ${index}: pose reference only; ignore its subject identity and colors.`
      : `Image ${index}: color and rendering reference only; do not copy its subjects or composition.`);
    index += 1;
  }
  for (const _reference of input.additionalDataUrls ?? []) {
    lines.push(`Image ${index}: additional visual reference; use it only as described by the creator.`);
    index += 1;
  }
  return lines;
}

function composePrompt(input: IllustrationGenerationInput, tool: IllustrationToolDefinition): string {
  const task = TASK_PROMPTS[input.tool];
  if (!task) throw new IllustrationGenerationError("unsupported-tool", "생성 지시가 없는 작화 도구예요.");
  const options = input.options;
  const controls = new Set(tool.controls);
  const lines = [task, ...referenceLegend(input)];
  if (controls.has("style")) lines.push(STYLE_PROMPTS[options.style]);
  if (controls.has("fidelity")) lines.push(`Source fidelity ${options.fidelity} on 0..1: 0 allows reinterpretation, 1 follows the source closely.`);
  if (controls.has("detail")) lines.push(`Detail ${options.detail} on 0..1: 0 is simplified, 1 includes fine detail.`);
  if (controls.has("lineWidth")) lines.push(`Line width ${options.lineWidth} on -1..1: -1 is finest, 1 is boldest.`);
  if (controls.has("taper")) lines.push(`Stroke taper ${options.taper} on 0..1: 0 has blunt ends, 1 has strongly tapered ends.`);
  if (controls.has("horizontalAngle")) lines.push(`Horizontal camera orbit ${options.horizontalAngle} degrees relative to image 0; positive is clockwise.`);
  if (controls.has("verticalAngle")) lines.push(`Vertical camera angle ${options.verticalAngle} degrees relative to image 0; positive looks from above.`);
  if (controls.has("zoom")) lines.push(`Framing zoom ${options.zoom} on 0..2: 0 is widest, 1 retains original framing, 2 is closest.`);
  if (controls.has("poseStrength")) lines.push(`Pose transfer strength ${options.poseStrength} on 0..1: 0 favors the source pose, 1 follows image 1 closely.`);
  if (controls.has("preserveColors")) {
    const palette = input.tool === "flat-color" || input.tool === "coloring" ? "image 1's palette" : "the source/reference palette";
    lines.push(options.preserveColors ? `Preserve ${palette}.` : "Colors may change according to the creator's instructions.");
  }
  if (controls.has("transparentOutput")) lines.push(options.transparentOutput
    ? "Keep the background pure white for subsequent transparent-line extraction; draw no paper texture."
    : "Return the line drawing on a white background.");
  lines.push("Do not add text, logos or watermarks unless requested.");
  if (options.prompt.trim()) lines.push(`Creator instructions: ${options.prompt.trim()}`);
  const prompt = lines.join("\n");
  if (prompt.length > STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH) {
    const available = Math.max(0, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH - (prompt.length - options.prompt.trim().length));
    throw new IllustrationGenerationError("prompt-too-long", `도구 설정과 설명을 합쳐 2,000자를 넘었어요. 그림 설명을 ${available}자 이내로 줄여 주세요.`);
  }
  return prompt;
}

export function buildIllustrationPrompt(input: IllustrationGenerationInput): string {
  const snapshot = snapshotIllustrationGenerationInput(input);
  return composePrompt(snapshot, getIllustrationTool(snapshot.tool));
}

function validatePreparedReference(reference: StudioServerFreeImageReference | null): StudioServerFreeImageReference {
  if (!reference || reference.contentType !== "image/jpeg" || typeof reference.base64 !== "string") {
    throw new IllustrationGenerationError("reference-prepare-failed", "참고 이미지를 JPEG로 준비하지 못했어요. 이미지를 다시 선택해 주세요.");
  }
  if (reference.base64.length > Math.ceil(ILLUSTRATION_MAX_PREPARED_REFERENCE_BYTES / 3) * 4) {
    throw new IllustrationGenerationError("reference-too-large", "줄인 참고 이미지가 768KiB를 넘었어요. 더 작은 이미지로 다시 시도해 주세요.");
  }
  if (base64ByteLength(reference.base64, ILLUSTRATION_MAX_PREPARED_REFERENCE_BYTES) === null) {
    throw new IllustrationGenerationError("reference-prepare-failed", "줄인 참고 이미지의 데이터 형식을 읽지 못했어요.");
  }
  return { contentType: "image/jpeg", base64: reference.base64 };
}

/** 준비/검증 실패는 그대로 중단한다. 참조 없는 생성이나 자동 재요청으로 바꾸지 않는다. */
export async function runIllustrationGeneration(input: IllustrationGenerationInput): Promise<IllustrationGenerationResult> {
  checkAborted(input.signal);
  const snapshot = snapshotIllustrationGenerationInput(input);
  const prompt = composePrompt(snapshot, getIllustrationTool(snapshot.tool));
  const references: StudioServerFreeImageReference[] = [];
  for (const dataUrl of referenceDataUrls(snapshot)) {
    let prepared: StudioServerFreeImageReference | null;
    try {
      prepared = await abortable(() => prepareStudioFreeImageReference(dataUrl, ILLUSTRATION_REFERENCE_MAX_EDGE), snapshot.signal);
    } catch (error: unknown) {
      checkAborted(snapshot.signal);
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new IllustrationGenerationError("reference-prepare-failed", "참고 이미지를 준비하지 못했어요. 입력을 유지한 채 다시 시도해 주세요.");
    }
    checkAborted(snapshot.signal);
    references.push(validatePreparedReference(prepared));
  }
  checkAborted(snapshot.signal);
  let result: Awaited<ReturnType<typeof generateStudioServerFreeImage>>;
  try {
    result = await abortable(() => generateStudioServerFreeImage({
      prompt,
      operationId: snapshot.operationId,
      ...(snapshot.options.seed === null ? {} : { seed: snapshot.options.seed }),
      ...(references.length ? { references } : {}),
    }, snapshot.signal), snapshot.signal);
  } catch (error: unknown) {
    checkAborted(snapshot.signal);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new IllustrationGenerationError("provider-error", "이미지 요청을 완료하지 못했어요. 입력을 유지한 채 다시 시도해 주세요.");
  }
  checkAborted(snapshot.signal);
  if (!result.ok) throw new IllustrationGenerationError("provider-error", result.error, result.code);
  const data = result.data;
  if (!data || !Number.isSafeInteger(data.width) || data.width < 1 || !Number.isSafeInteger(data.height) || data.height < 1
    || typeof data.model !== "string" || !data.model.trim()
    || typeof data.dataUrl !== "string" || !/^data:image\/(?:png|jpeg|webp);base64,/u.test(data.dataUrl)
    || data.dataUrl.endsWith(",")) {
    throw new IllustrationGenerationError("invalid-response", "이미지 결과의 크기나 형식을 확인하지 못했어요.");
  }
  return { dataUrl: data.dataUrl, width: data.width, height: data.height, model: data.model };
}

export const generateIllustration = runIllustrationGeneration;
