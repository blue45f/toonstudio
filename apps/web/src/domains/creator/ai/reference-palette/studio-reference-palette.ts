/** 참조 색상은 로컬 추출 뒤 사용자가 부위를 배정한다. 의미 인식이나 모델 호출은 하지 않는다. */
export const REFERENCE_PALETTE_MAX_REGIONS = 16;
export const REFERENCE_PALETTE_MAX_REGION_LENGTH = 24;
export const REFERENCE_PALETTE_BASE_PROMPT_MAX = 300;
export const REFERENCE_PALETTE_PROMPT_MAX = 1_200;
export const REFERENCE_PALETTE_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const REFERENCE_PALETTE_START = "[Region colors]";
export const REFERENCE_PALETTE_END = "[/Region colors]";
export const REFERENCE_PALETTE_DEFAULT_REGIONS = [
  "hair", "skin", "eyes", "mouth", "top", "bottom", "accessory", "background",
] as const;

export interface ReferencePaletteRegion {
  readonly region: string;
  readonly color: string | null;
}

export type ReferencePaletteError =
  | "invalidRegion" | "tooManyRegions" | "duplicateRegion" | "invalidColor"
  | "invalidBlock" | "promptTooLong" | "unsupportedFile" | "emptyFile" | "largeFile";

type Result<T> = { readonly ok: true; readonly value: T } |
  { readonly ok: false; readonly error: ReferencePaletteError };

function normalizeRegion(value: string): string | null {
  const region = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  return region.length > 0 && region.length <= REFERENCE_PALETTE_MAX_REGION_LENGTH &&
    /^[\p{L}\p{N}_ -]+$/u.test(region) ? region : null;
}

export function normalizeReferenceColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/u.test(color) ? color : null;
}

export function createReferencePaletteRegions(): ReferencePaletteRegion[] {
  return REFERENCE_PALETTE_DEFAULT_REGIONS.map((region) => ({ region, color: null }));
}

export function validateReferencePaletteRegions(
  regions: readonly ReferencePaletteRegion[],
): Result<ReferencePaletteRegion[]> {
  if (regions.length > REFERENCE_PALETTE_MAX_REGIONS) return { ok: false, error: "tooManyRegions" };
  const seen = new Set<string>();
  const normalized: ReferencePaletteRegion[] = [];
  for (const entry of regions) {
    const region = normalizeRegion(entry.region);
    if (!region) return { ok: false, error: "invalidRegion" };
    const key = region.toLowerCase();
    if (seen.has(key)) return { ok: false, error: "duplicateRegion" };
    seen.add(key);
    const color = entry.color === null ? null : normalizeReferenceColor(entry.color);
    if (entry.color !== null && color === null) return { ok: false, error: "invalidColor" };
    normalized.push({ region, color });
  }
  return { ok: true, value: normalized };
}

/** 중복을 제거하며, 한도 초과 시 일부 이름만 추가하지 않는다. */
export function addReferencePaletteRegions(
  current: readonly ReferencePaletteRegion[],
  input: string,
): Result<ReferencePaletteRegion[]> {
  const validated = validateReferencePaletteRegions(current);
  if (!validated.ok) return validated;
  const next = [...validated.value];
  const seen = new Set(next.map((entry) => entry.region.toLowerCase()));
  for (const raw of input.split(/[,\n]/u)) {
    if (!raw.trim()) continue;
    const region = normalizeRegion(raw);
    if (!region) return { ok: false, error: "invalidRegion" };
    const key = region.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push({ region, color: null });
  }
  return validateReferencePaletteRegions(next);
}

/** 잘못된 파일은 객체 URL 생성·디코딩 전에 거른다. */
export function validateReferencePaletteFile(file: Pick<File, "type" | "size">): ReferencePaletteError | null {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) return "unsupportedFile";
  if (!Number.isFinite(file.size) || file.size <= 0) return "emptyFile";
  return file.size > REFERENCE_PALETTE_FILE_MAX_BYTES ? "largeFile" : null;
}

export function serializeReferencePalette(regions: readonly ReferencePaletteRegion[]): Result<string> {
  const result = validateReferencePaletteRegions(regions);
  if (!result.ok) return result;
  const assignments = result.value.filter((entry) => entry.color !== null);
  if (!assignments.length) return { ok: true, value: "" };
  return {
    ok: true,
    value: REFERENCE_PALETTE_START + "\n" +
      assignments.map((entry) => entry.region + "=" + entry.color).join("; ") +
      "\n" + REFERENCE_PALETTE_END,
  };
}

export interface ParsedReferencePalette {
  readonly basePrompt: string;
  readonly regions: readonly ReferencePaletteRegion[];
  readonly block: string;
}

/** 중복·잘림·잘못된 색상 블록을 거절하여 일부 조건만 전송하지 않는다. */
export function parseReferencePalettePrompt(prompt: string): Result<ParsedReferencePalette> {
  const start = prompt.indexOf(REFERENCE_PALETTE_START);
  const end = prompt.indexOf(REFERENCE_PALETTE_END);
  if (start < 0 && end < 0) {
    return { ok: true, value: { basePrompt: prompt.trim(), regions: [], block: "" } };
  }
  if (
    start < 0 || end < start ||
    prompt.indexOf(REFERENCE_PALETTE_START, start + REFERENCE_PALETTE_START.length) >= 0 ||
    prompt.indexOf(REFERENCE_PALETTE_END, end + REFERENCE_PALETTE_END.length) >= 0
  ) return { ok: false, error: "invalidBlock" };
  const body = prompt.slice(start + REFERENCE_PALETTE_START.length, end).trim();
  if (!body) return { ok: false, error: "invalidBlock" };
  const regions: ReferencePaletteRegion[] = [];
  for (const part of body.split(";")) {
    const fields = part.trim().split("=");
    const region = fields[0];
    const color = fields[1];
    if (fields.length !== 2 || !region || !color) return { ok: false, error: "invalidBlock" };
    regions.push({ region, color });
  }
  const checked = validateReferencePaletteRegions(regions);
  if (!checked.ok) return checked;
  const serialized = serializeReferencePalette(checked.value);
  if (!serialized.ok) return serialized;
  const basePrompt = [
    prompt.slice(0, start).trim(),
    prompt.slice(end + REFERENCE_PALETTE_END.length).trim(),
  ].filter(Boolean).join("\n\n");
  return { ok: true, value: { basePrompt, regions: checked.value, block: serialized.value } };
}

export function applyReferencePalettePrompt(
  prompt: string,
  regions: readonly ReferencePaletteRegion[],
): Result<string> {
  const parsed = parseReferencePalettePrompt(prompt);
  if (!parsed.ok) return parsed;
  if (parsed.value.basePrompt.length > REFERENCE_PALETTE_BASE_PROMPT_MAX) {
    return { ok: false, error: "promptTooLong" };
  }
  const block = serializeReferencePalette(regions);
  if (!block.ok) return block;
  const combined = [parsed.value.basePrompt, block.value].filter(Boolean).join("\n\n");
  if (combined.length > REFERENCE_PALETTE_PROMPT_MAX) return { ok: false, error: "promptTooLong" };
  return { ok: true, value: combined };
}

/** 명시적인 초기화에만 사용한다. 깨진 블록도 사용자가 제거할 수 있다. */
export function removeReferencePalettePrompt(prompt: string): string {
  const parsed = parseReferencePalettePrompt(prompt);
  if (parsed.ok) return parsed.value.basePrompt;
  const start = prompt.indexOf(REFERENCE_PALETTE_START);
  const end = prompt.indexOf(REFERENCE_PALETTE_END);
  const boundary = start >= 0 ? start : end;
  return (boundary < 0 ? prompt : prompt.slice(0, boundary)).trim();
}

/** 서버 프롬프트 예산에서 부위 조건 전체를 먼저 확보하고 자유 지시만 줄인다. */
export function fitReferencePalettePrompt(prompt: string, maxLength: number): string {
  const parsed = parseReferencePalettePrompt(prompt);
  if (!parsed.ok || !Number.isSafeInteger(maxLength) || maxLength < 0) return "";
  const { basePrompt, block } = parsed.value;
  if (!block) return basePrompt.slice(0, maxLength).trim();
  if (block.length > maxLength) return "";
  const base = basePrompt.slice(0, Math.max(0, maxLength - block.length - 2)).trim();
  return [base, block].filter(Boolean).join("\n\n");
}
