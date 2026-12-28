import type { StudioCheckpointStorage } from "../studio-checkpoints";
import type { Tool } from "../workspace/editor-tool-model";

const STUDIO_SESSION_RESUME_PREFIX = "toonstudio-studio-session-resume:";
const STUDIO_SESSION_RESUME_DEFAULT_WORK_KEY = "local-studio-work";
const STUDIO_SESSION_RESUME_VERSION = 1;
const MAX_KEY_LENGTH = 160;
const MAX_PAGE_ID_LENGTH = 120;
const MAX_SCROLL_PX = 100_000;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const MIN_PEN_SIZE = 0.5;
const MAX_PEN_SIZE = 256;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/u;

export interface StudioSessionResumeState {
  readonly workKey: string;
  readonly lastPageId: string;
  readonly zoom?: number;
  readonly scrollLeft?: number;
  readonly scrollTop?: number;
  readonly activeTool?: Tool;
  readonly penSize?: number;
  readonly penColor?: string;
  readonly savedAt: string;
}

export interface StudioSessionResumeInput {
  readonly workKey: string;
  readonly lastPageId: string;
  readonly zoom?: number;
  readonly scrollLeft?: number;
  readonly scrollTop?: number;
  readonly activeTool?: Tool;
  readonly penSize?: number;
  readonly penColor?: string;
  readonly savedAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampOptionalRounded(value: unknown, min: number, max: number, decimals: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const clamped = Math.min(max, Math.max(min, value));
  if (decimals <= 0) return Math.round(clamped);
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

function parseOptionalTool(value: unknown): Tool | undefined {
  return value === "select" || value === "draw" || value === "hand" ? value : undefined;
}

function parseOptionalPenColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

function normalizeSavedAt(value: unknown): string {
  if (typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value))) {
    return value;
  }
  return new Date().toISOString();
}

function hashWorkKeySuffix(raw: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function normalizeWorkKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return STUDIO_SESSION_RESUME_DEFAULT_WORK_KEY;
  if (trimmed.length <= MAX_KEY_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_KEY_LENGTH - 9)}#${hashWorkKeySuffix(trimmed)}`;
}

function storageKey(workKey: string): string {
  return `${STUDIO_SESSION_RESUME_PREFIX}${encodeURIComponent(normalizeWorkKey(workKey))}`;
}

function resolveStorage(explicit?: StudioCheckpointStorage): StudioCheckpointStorage | null {
  if (explicit) return explicit;
  try {
    if (typeof globalThis === "undefined" || !("localStorage" in globalThis)) return null;
    const candidate = globalThis.localStorage;
    if (
      !candidate ||
      typeof candidate.getItem !== "function" ||
      typeof candidate.setItem !== "function" ||
      typeof candidate.removeItem !== "function"
    ) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

function normalizeResumeInput(input: StudioSessionResumeInput): StudioSessionResumeState | null {
  const lastPageId = typeof input.lastPageId === "string" ? input.lastPageId.trim().slice(0, MAX_PAGE_ID_LENGTH) : "";
  if (!lastPageId) return null;
  const zoom = clampOptionalRounded(input.zoom, MIN_ZOOM, MAX_ZOOM, 2);
  const scrollLeft = clampOptionalRounded(input.scrollLeft, 0, MAX_SCROLL_PX, 0);
  const scrollTop = clampOptionalRounded(input.scrollTop, 0, MAX_SCROLL_PX, 0);
  const activeTool = parseOptionalTool(input.activeTool);
  const penSize = clampOptionalRounded(input.penSize, MIN_PEN_SIZE, MAX_PEN_SIZE, 1);
  const penColor = parseOptionalPenColor(input.penColor);

  return {
    workKey: normalizeWorkKey(input.workKey),
    lastPageId,
    ...(zoom !== undefined ? { zoom } : {}),
    ...(scrollLeft !== undefined && scrollTop !== undefined ? { scrollLeft, scrollTop } : {}),
    ...(activeTool !== undefined ? { activeTool } : {}),
    ...(penSize !== undefined ? { penSize } : {}),
    ...(penColor !== undefined ? { penColor } : {}),
    savedAt: normalizeSavedAt(input.savedAt),
  };
}

/** 작품별 세션 복원 키를 안정적으로 만든다. */
export function studioResumeWorkKey(workId?: string | null): string {
  return normalizeWorkKey(workId ?? "");
}

/** 저장된 작품별 작업 위치(실제 저장된 항목만 포함)를 SSR·오류 안전하게 읽는다. */
export function readStudioSessionResume(
  workKey: string,
  storage?: StudioCheckpointStorage,
): StudioSessionResumeState | null {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(storageKey(workKey));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STUDIO_SESSION_RESUME_VERSION) return null;
    if (typeof parsed.lastPageId !== "string" || typeof parsed.savedAt !== "string") return null;
    if (!Number.isFinite(Date.parse(parsed.savedAt))) return null;
    return normalizeResumeInput({
      workKey,
      lastPageId: parsed.lastPageId,
      zoom: typeof parsed.zoom === "number" ? parsed.zoom : undefined,
      scrollLeft: typeof parsed.scrollLeft === "number" ? parsed.scrollLeft : undefined,
      scrollTop: typeof parsed.scrollTop === "number" ? parsed.scrollTop : undefined,
      activeTool: parseOptionalTool(parsed.activeTool),
      penSize: typeof parsed.penSize === "number" ? parsed.penSize : undefined,
      penColor: typeof parsed.penColor === "string" ? parsed.penColor : undefined,
      savedAt: parsed.savedAt,
    });
  } catch {
    return null;
  }
}

/** 작품별 작업 위치(전달된 실제 항목만)를 SSR·오류 안전하게 저장한다. */
export function writeStudioSessionResume(
  input: StudioSessionResumeInput,
  storage?: StudioCheckpointStorage,
): StudioSessionResumeState | null {
  const normalized = normalizeResumeInput(input);
  if (!normalized) return null;
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) return null;
  try {
    targetStorage.setItem(
      storageKey(normalized.workKey),
      JSON.stringify({ version: STUDIO_SESSION_RESUME_VERSION, ...normalized }),
    );
    return normalized;
  } catch {
    return null;
  }
}

/** 작품별 작업 위치 기록을 안전하게 지운다. */
export function clearStudioSessionResume(
  workKey: string,
  storage?: StudioCheckpointStorage,
): boolean {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) return false;
  try {
    targetStorage.removeItem(storageKey(workKey));
    return true;
  } catch {
    return false;
  }
}

/** 실제 프로젝트 스냅샷에서 컷 ID와 측정된 스크롤·기존 실제 값만 모은다(미연결 기본값 미생성). */
export function buildStudioSessionResumeFromProject(
  workKey: string,
  project: unknown,
  existing?: StudioSessionResumeState | null,
  viewportScroll?: { readonly scrollLeft: number; readonly scrollTop: number } | null,
): StudioSessionResumeInput | null {
  if (!isRecord(project)) return null;
  const pages = Array.isArray(project.pagesList) ? project.pagesList : [];
  const validPageIds = pages
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && typeof entry.id === "string" && entry.id.trim().length > 0)
    .map((entry) => entry.id as string);
  if (validPageIds.length === 0) return null;
  const currentPageId = typeof project.currentPageId === "string" ? project.currentPageId.trim() : "";
  const lastPageId = currentPageId && validPageIds.includes(currentPageId) ? currentPageId : validPageIds[0]!;
  const hasScroll = viewportScroll !== null && viewportScroll !== undefined;
  const scrollLeft = hasScroll ? viewportScroll.scrollLeft : existing?.scrollLeft;
  const scrollTop = hasScroll ? viewportScroll.scrollTop : existing?.scrollTop;

  return {
    workKey,
    lastPageId,
    ...(existing?.zoom !== undefined ? { zoom: existing.zoom } : {}),
    ...(scrollLeft !== undefined && scrollTop !== undefined ? { scrollLeft, scrollTop } : {}),
    ...(existing?.activeTool !== undefined ? { activeTool: existing.activeTool } : {}),
    ...(existing?.penSize !== undefined ? { penSize: existing.penSize } : {}),
    ...(existing?.penColor !== undefined ? { penColor: existing.penColor } : {}),
  };
}
