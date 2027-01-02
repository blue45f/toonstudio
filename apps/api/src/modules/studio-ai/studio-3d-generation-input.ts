/**
 * 3D 생성 요청 페이로드 Fail-Closed 검증 및 서버 권위 최소 예상 크레딧 산출기.
 * HTTP 컨트롤러와 서비스 경계에서 공용으로 사용한다.
 */
import { BadRequestException } from "@nestjs/common";

export const STUDIO_3D_INLINE_INPUT_MAX_BYTES = 10 * 1024 * 1024;
const STUDIO_3D_MAX_PROMPT_CHARS = 1_024;
const STUDIO_3D_MAX_IMAGES = 5;
const STUDIO_3D_MAX_OPTION_KEYS = 32;
const STUDIO_3D_MAX_OPTION_STRING_CHARS = 512;
const STUDIO_3D_MAX_OPTION_ARRAY_ITEMS = 16;

export interface Studio3dGenerationBinaryInput {
  readonly filename: string;
  readonly mimeType: string;
  readonly dataBase64: string;
  readonly label?: string;
}

export interface Studio3dGenerationCreateInput {
  readonly mode: "text-to-3d" | "image-to-3d" | "multiview-to-3d" | "texture-only";
  readonly prompt?: string;
  readonly images?: readonly Studio3dGenerationBinaryInput[];
  readonly model?: Studio3dGenerationBinaryInput;
  readonly transport?: "server" | "byok";
  readonly options?: Readonly<
    Record<string, string | number | boolean | readonly number[] | readonly string[]>
  >;
  readonly estimatedCredits?: number;
  /** 지정하면 개인 지갑이 아니라 조직 풀에서만 차감한다. */
  readonly organizationId?: string;
}

const VALID_3D_MODES = new Set<Studio3dGenerationCreateInput["mode"]>([
  "text-to-3d",
  "image-to-3d",
  "multiview-to-3d",
  "texture-only",
]);
const VALID_3D_QUALITIES = new Set(["extra-low", "low", "medium", "high"]);
const VALID_3D_TRANSPORTS = new Set(["server", "byok"]);
const VALID_3D_MESH_MODES = new Set(["Raw", "Quad"]);
const VALID_3D_MATERIALS = new Set(["PBR", "Shaded", "Hybrid", "All", "None"]);
const VALID_3D_SURFACES = new Set(["studio", "nc-openapi"]);
const FORBIDDEN_OPTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function validateBinaryInput(raw: unknown, field: string): Studio3dGenerationBinaryInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BadRequestException(`${field} must be an object.`);
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.filename !== "string" ||
    !obj.filename.trim() ||
    obj.filename.trim().length > 180
  ) {
    throw new BadRequestException(`${field}.filename is invalid.`);
  }
  const filename = obj.filename.trim();
  if (filename.includes("/") || filename.includes("\\") || filename.includes("\0")) {
    throw new BadRequestException(`${field}.filename contains disallowed path characters.`);
  }
  if (
    typeof obj.mimeType !== "string" ||
    !obj.mimeType.trim() ||
    obj.mimeType.trim().length > 120
  ) {
    throw new BadRequestException(`${field}.mimeType is invalid.`);
  }
  if (
    typeof obj.dataBase64 !== "string" ||
    obj.dataBase64.length === 0 ||
    obj.dataBase64.length > Math.ceil((STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4) / 3) + 16
  ) {
    throw new BadRequestException(`${field} exceeds the 10MB request budget or is empty.`);
  }
  if (obj.label !== undefined && (typeof obj.label !== "string" || obj.label.trim().length > 80)) {
    throw new BadRequestException(`${field}.label is invalid.`);
  }
  return {
    filename,
    mimeType: obj.mimeType.trim(),
    dataBase64: obj.dataBase64,
    ...(typeof obj.label === "string" && obj.label.trim() ? { label: obj.label.trim() } : {}),
  };
}

function validateOptionsInput(
  raw: unknown,
): Readonly<Record<string, string | number | boolean | readonly number[] | readonly string[]>> {
  if (raw === undefined) return Object.freeze({});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BadRequestException("3D 생성 options 필드는 객체여야 해요.");
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > STUDIO_3D_MAX_OPTION_KEYS) {
    throw new BadRequestException("3D 생성 options 항목 수가 허용 상한을 초과했어요.");
  }
  const clean: Record<
    string,
    string | number | boolean | readonly number[] | readonly string[]
  > = {};
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    if (!key || key.length > 64 || FORBIDDEN_OPTION_KEYS.has(key)) {
      throw new BadRequestException(`허용되지 않은 3D 옵션 키입니다: ${key}`);
    }
    if (typeof value === "string") {
      if (value.length > STUDIO_3D_MAX_OPTION_STRING_CHARS) {
        throw new BadRequestException(`options.${key} 문자열 길이가 상한을 초과했어요.`);
      }
      clean[key] = value;
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new BadRequestException(`options.${key} 숫자가 유효하지 않아요.`);
      }
      clean[key] = value;
    } else if (typeof value === "boolean") {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      if (value.length > STUDIO_3D_MAX_OPTION_ARRAY_ITEMS) {
        throw new BadRequestException(`options.${key} 배열 길이가 상한을 초과했어요.`);
      }
      const allNumbers = value.every((item) => typeof item === "number" && Number.isFinite(item));
      const allStrings = value.every(
        (item) => typeof item === "string" && item.length <= STUDIO_3D_MAX_OPTION_STRING_CHARS,
      );
      if (!allNumbers && !allStrings) {
        throw new BadRequestException(`options.${key} 배열 원소 형식이 올바르지 않아요.`);
      }
      clean[key] = allNumbers ? [...(value as number[])] : [...(value as string[])];
    } else {
      throw new BadRequestException(`options.${key} 값 형식이 지원되지 않아요.`);
    }
  }
  if (
    clean.quality !== undefined &&
    (typeof clean.quality !== "string" || !VALID_3D_QUALITIES.has(clean.quality))
  ) {
    throw new BadRequestException("3D 생성 quality 옵션이 올바르지 않아요.");
  }
  if (
    clean.meshMode !== undefined &&
    (typeof clean.meshMode !== "string" || !VALID_3D_MESH_MODES.has(clean.meshMode))
  ) {
    throw new BadRequestException("3D 생성 meshMode 옵션이 올바르지 않아요.");
  }
  if (
    clean.material !== undefined &&
    (typeof clean.material !== "string" || !VALID_3D_MATERIALS.has(clean.material))
  ) {
    throw new BadRequestException("3D 생성 material 옵션이 올바르지 않아요.");
  }
  if (
    clean.surface !== undefined &&
    (typeof clean.surface !== "string" || !VALID_3D_SURFACES.has(clean.surface))
  ) {
    throw new BadRequestException("3D 생성 surface 옵션이 올바르지 않아요.");
  }
  if (
    clean.provider !== undefined &&
    (typeof clean.provider !== "string" || !clean.provider.trim() || clean.provider.trim().length > 64)
  ) {
    throw new BadRequestException("3D 생성 provider 옵션이 올바르지 않아요.");
  }
  if (clean.targetFaceCount !== undefined) {
    if (
      typeof clean.targetFaceCount !== "number" ||
      !Number.isSafeInteger(clean.targetFaceCount) ||
      clean.targetFaceCount < 500 ||
      clean.targetFaceCount > 2_000_000
    ) {
      throw new BadRequestException("3D 생성 targetFaceCount는 500~2000000 사이의 정수여야 해요.");
    }
  }
  if (clean.seed !== undefined) {
    if (
      typeof clean.seed !== "number" ||
      !Number.isSafeInteger(clean.seed) ||
      clean.seed < 0 ||
      clean.seed > 65_535
    ) {
      throw new BadRequestException("3D 생성 seed는 0~65535 사이의 정수여야 해요.");
    }
  }
  return Object.freeze(clean);
}

/** HTTP 컨트롤러·서비스 경계에서 3D 생성 요청을 Fail-Closed 검증하고 클라이언트 estimatedCredits를 제거한다. */
export function validateStudio3dGenerationCreateInput(raw: unknown): Studio3dGenerationCreateInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new BadRequestException("3D 생성 요청 본문이 올바르지 않아요.");
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.mode !== "string" ||
    !VALID_3D_MODES.has(obj.mode as Studio3dGenerationCreateInput["mode"])
  ) {
    throw new BadRequestException("지원하지 않는 3D 생성 mode입니다.");
  }
  const mode = obj.mode as Studio3dGenerationCreateInput["mode"];
  if (obj.prompt !== undefined && typeof obj.prompt !== "string") {
    throw new BadRequestException("3D 생성 prompt는 문자열이어야 해요.");
  }
  const prompt = typeof obj.prompt === "string" ? obj.prompt.trim() : undefined;
  if (prompt !== undefined && prompt.length > STUDIO_3D_MAX_PROMPT_CHARS) {
    throw new BadRequestException("3D generation prompt exceeds 1024 characters.");
  }
  if (mode === "text-to-3d" && !prompt) {
    throw new BadRequestException("text-to-3d 요청에는 비어 있지 않은 prompt가 필요해요.");
  }
  if (
    obj.transport !== undefined &&
    (typeof obj.transport !== "string" || !VALID_3D_TRANSPORTS.has(obj.transport))
  ) {
    throw new BadRequestException("3D 생성 transport는 'server' 또는 'byok'여야 해요.");
  }
  if (
    obj.organizationId !== undefined &&
    (typeof obj.organizationId !== "string" ||
      !obj.organizationId.trim() ||
      obj.organizationId.trim().length > 200)
  ) {
    throw new BadRequestException("organizationId 형식이 올바르지 않아요.");
  }
  if (
    obj.estimatedCredits !== undefined &&
    (typeof obj.estimatedCredits !== "number" ||
      !Number.isFinite(obj.estimatedCredits) ||
      obj.estimatedCredits < 0)
  ) {
    throw new BadRequestException("estimatedCredits 형식이 올바르지 않아요.");
  }
  let images: Studio3dGenerationBinaryInput[] | undefined;
  if (obj.images !== undefined) {
    if (!Array.isArray(obj.images) || obj.images.length > STUDIO_3D_MAX_IMAGES) {
      throw new BadRequestException(
        `3D 생성 images는 최대 ${STUDIO_3D_MAX_IMAGES}개 배열이어야 해요.`,
      );
    }
    images = obj.images.map((item, idx) => validateBinaryInput(item, `images[${idx}]`));
  }
  const model = obj.model !== undefined ? validateBinaryInput(obj.model, "model") : undefined;
  if (mode === "image-to-3d" && (images?.length ?? 0) !== 1) {
    throw new BadRequestException("image-to-3d 요청에는 참조 이미지 1장이 필요해요.");
  }
  if (
    mode === "multiview-to-3d" &&
    ((images?.length ?? 0) < 2 || (images?.length ?? 0) > STUDIO_3D_MAX_IMAGES)
  ) {
    throw new BadRequestException("multiview-to-3d 요청에는 2~5장의 참조 이미지가 필요해요.");
  }
  const options = validateOptionsInput(obj.options);
  if (mode === "texture-only") {
    const meshy = options.provider === "meshy-3d" || options.provider === "meshy3d" || options.provider === "meshy";
    const imageCount = images?.length ?? 0;
    const validStyle = meshy
      ? (Boolean(prompt) && imageCount === 0) || (!prompt && imageCount === 1)
      : imageCount === 1;
    if (!model || !validStyle) throw new BadRequestException(meshy
      ? "Meshy 재질 생성에는 원본 모델과 설명 또는 참조 이미지 1장 중 한 가지가 필요해요."
      : "texture-only 요청에는 참조 이미지 1장과 원본 모델이 필요해요.");
  }
  return Object.freeze({
    mode,
    ...(prompt ? { prompt } : {}),
    ...(images ? { images: Object.freeze(images) } : {}),
    ...(model ? { model } : {}),
    ...(obj.transport ? { transport: obj.transport as "server" | "byok" } : {}),
    ...(typeof obj.organizationId === "string"
      ? { organizationId: obj.organizationId.trim() }
      : {}),
    options,
  });
}

/** 검증된 mode·quality 기준으로 서버 권위 최소 예상 크레딧(>= 1)을 산출한다. 클라이언트 값은 신뢰하지 않는다. */
export function computeServerStudio3dEstimatedCredits(
  input: Pick<Studio3dGenerationCreateInput, "mode" | "options">,
): number {
  const baseByMode: Readonly<Record<Studio3dGenerationCreateInput["mode"], number>> = {
    "text-to-3d": 1,
    "image-to-3d": 1,
    "multiview-to-3d": 2,
    "texture-only": 1,
  };
  const base = baseByMode[input.mode];
  if (typeof base !== "number") {
    throw new BadRequestException("지원하지 않는 3D 생성 mode입니다.");
  }
  const opts = input.options ?? {};
  const highQualityBoost =
    opts.quality === "high" ||
    opts.highDefinitionTexture === true ||
    opts.ultraHighDefinitionTexture === true
      ? 1
      : 0;
  return Math.max(1, base + highQualityBoost);
}

export function parseStudio3dEnvBudget(
  raw: string | undefined,
  fallback: number,
  min: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}
