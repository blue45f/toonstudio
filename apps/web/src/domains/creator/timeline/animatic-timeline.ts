/**
 * Browser-local webtoon animatic timeline.
 *
 * This is an edit-decision/timing document, not a video or audio container. It stores no pixels,
 * voices, network URLs or server state. A Studio integration can render `sourceRect` from the
 * existing page/cut canvas while this module deterministically supplies timing, camera and cue
 * metadata.
 */

import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { resolveStudioAnimaticError } from "../status-i18n/studio-producer-error-i18n";

export const STUDIO_ANIMATIC_VERSION = 1;
export const STUDIO_ANIMATIC_KIND = "toonstudio.webtoon-animatic";
export const STUDIO_ANIMATIC_STORAGE_PREFIX =
  "toonstudio-studio-animatic:v12";

export const STUDIO_ANIMATIC_DEFAULT_FPS = 12;
export const STUDIO_ANIMATIC_MIN_FPS = 1;
export const STUDIO_ANIMATIC_MAX_FPS = 30;
export const STUDIO_ANIMATIC_DEFAULT_HOLD_MS = 2_400;
export const STUDIO_ANIMATIC_MIN_HOLD_MS = 250;
export const STUDIO_ANIMATIC_MAX_HOLD_MS = 30_000;
export const STUDIO_ANIMATIC_DEFAULT_TRANSITION_MS = 400;
export const STUDIO_ANIMATIC_MIN_TRANSITION_MS = 100;
export const STUDIO_ANIMATIC_MAX_TRANSITION_MS = 5_000;
export const STUDIO_ANIMATIC_MAX_SEGMENTS = 180;
export const STUDIO_ANIMATIC_MAX_CAMERA_KEYFRAMES = 16;
export const STUDIO_ANIMATIC_MAX_CUES_PER_SEGMENT = 32;
export const STUDIO_ANIMATIC_MAX_TOTAL_DURATION_MS = 600_000;
export const STUDIO_ANIMATIC_MAX_PREVIEW_FRAMES = 18_000;
export const STUDIO_ANIMATIC_MAX_IMPORT_BYTES = 1_000_000;
export const STUDIO_ANIMATIC_MAX_EXPORT_BYTES = 800_000;
export const STUDIO_ANIMATIC_MAX_TOTAL_TEXT_CHARS = 200_000;
export const STUDIO_ANIMATIC_MAX_LABEL_CHARS = 160;
export const STUDIO_ANIMATIC_MAX_CUE_TEXT_CHARS = 500;
export const STUDIO_ANIMATIC_MAX_ID_CHARS = 180;
export const STUDIO_ANIMATIC_MAX_SCOPE_CHARS = 200;
export const STUDIO_ANIMATIC_MAX_CANVAS_EXTENT = 100_000;

export type StudioAnimaticTransitionKind = "cut" | "fade" | "pan";
export type StudioAnimaticPreviewMode = "cuts" | "vertical-scroll";
export type StudioAnimaticCueKind = "dialogue" | "sfx";
export type StudioAnimaticCameraEasing =
  | "linear"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | "ease-in-back"
  | "ease-out-back"
  | "hold"
  | "custom";

/** 커스텀 베지어 곡선 제어점 (x1,y1,x2,y2). easing이 "custom"일 때만 함께 저장된다. */
export type StudioAnimaticCameraCurvePoints = readonly [number, number, number, number];

export interface StudioAnimaticTransition {
  readonly kind: StudioAnimaticTransitionKind;
  readonly durationMs: number;
}

export interface StudioAnimaticCameraKeyframe {
  /** Normalized position within the full transition+hold segment, 0..1. */
  readonly at: number;
  readonly panXPercent: number;
  readonly panYPercent: number;
  readonly zoom: number;
  /** 컷 불투명도 0..1. 구 문서(필드 없음)는 1로 읽는다. */
  readonly opacity: number;
  readonly easing: StudioAnimaticCameraEasing;
  /** easing이 "custom"인 구간의 베지어 제어점. 그 외 이징에서는 없다. */
  readonly curve?: StudioAnimaticCameraCurvePoints;
}

export interface StudioAnimaticCue {
  readonly id: string;
  readonly kind: StudioAnimaticCueKind;
  readonly offsetMs: number;
  readonly subtitleDurationMs?: number;
  readonly text: string;
  readonly speaker?: string;
}

export interface StudioAnimaticSourceRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Absolute Y within the concatenated vertical page strip. */
  readonly stripY: number;
}

export interface StudioAnimaticSegment {
  readonly id: string;
  readonly pageId: string;
  readonly cutId: string | null;
  readonly label: string;
  readonly holdMs: number;
  readonly transition: StudioAnimaticTransition;
  readonly cameraKeyframes: readonly StudioAnimaticCameraKeyframe[];
  readonly cues: readonly StudioAnimaticCue[];
  readonly sourceRect: StudioAnimaticSourceRect;
}

export interface StudioAnimaticDocument {
  readonly kind: typeof STUDIO_ANIMATIC_KIND;
  readonly version: typeof STUDIO_ANIMATIC_VERSION;
  readonly workScope: string;
  readonly fps: number;
  readonly previewMode: StudioAnimaticPreviewMode;
  readonly loop: boolean;
  readonly segments: readonly StudioAnimaticSegment[];
}

export interface StudioAnimaticElementLike {
  readonly id: string;
  readonly type: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly text?: string;
  readonly name?: string;
  readonly speaker?: string;
  /** Explicit cue role for text/sticker/custom elements. Bubbles default to dialogue. */
  readonly animaticCueKind?: StudioAnimaticCueKind;
}

export interface StudioAnimaticPageLike {
  readonly id: string;
  readonly name?: string;
  readonly canvasW?: number;
  readonly canvasH?: number;
  readonly elements?: readonly StudioAnimaticElementLike[];
}

export interface StudioAnimaticPlanSegment {
  readonly index: number;
  readonly segmentId: string;
  readonly startMs: number;
  readonly transitionEndMs: number;
  readonly endMs: number;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly scrollStartY: number;
  readonly scrollEndY: number;
}

export interface StudioAnimaticPreviewPlan {
  readonly fps: number;
  readonly mode: StudioAnimaticPreviewMode;
  readonly totalDurationMs: number;
  readonly frameCount: number;
  readonly remainingDurationMs: number;
  readonly remainingFrames: number;
  readonly segments: readonly StudioAnimaticPlanSegment[];
}

export interface StudioAnimaticPreviewSample {
  readonly timeMs: number;
  readonly frameIndex: number;
  readonly segmentIndex: number;
  readonly segmentId: string;
  readonly localTimeMs: number;
  readonly transitionKind: StudioAnimaticTransitionKind;
  readonly transitionProgress: number;
  readonly camera: {
    readonly panXPercent: number;
    readonly panYPercent: number;
    readonly zoom: number;
    readonly opacity: number;
  };
  readonly scrollY: number;
  readonly cues: readonly StudioAnimaticCue[];
  readonly reducedMotion: boolean;
}

export type StudioAnimaticStorage = Pick<Storage, "getItem" | "setItem">;

export interface StudioAnimaticLoadResult {
  readonly document: StudioAnimaticDocument | null;
  readonly status: "ok" | "empty" | "unavailable" | "invalid";
  readonly error?: string;
}

export interface StudioAnimaticSaveResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface StudioAnimaticExportResult {
  readonly ok: true;
  readonly json: string;
  readonly bytes: number;
}

/** D4 생산자 계약: 실패는 표시 문구가 아니라 구조화 코드+파라미터로 방출한다. 표시는 표시 지점이 status-i18n/studio-producer-error-i18n 리졸버로 해석한다. 단 LoadResult·SaveResult의 error는 문자열로 고정된 집계 경계라 load/save 함수 안에서만 해석한다(집계자 예외). */
export type StudioAnimaticErrorCode = "notDocument" | "unsupportedDocument" | "invalidSettings" | "invalidItems" | "duplicateSegmentId" | "textLimitExceeded" | "invalidWorkScope" | "invalidPageId" | "duplicatePageId" | "tooManySegments" | "invalidCutId" | "stripTooLong" | "invalidSegmentDuration" | "totalDurationTooLong" | "tooManyFrames" | "exportTooLarge" | "importTooLarge" | "importInvalidJson" | "storageUnavailable" | "storageReadFailed" | "wrongWorkScope" | "saveNoStorage" | "saveStorageFull" | "subtitlesEmpty" | "subtitlesNoCues";
export interface StudioAnimaticError {
  readonly code: StudioAnimaticErrorCode;
  readonly params?: Readonly<Record<string, string>>;
}
export interface StudioAnimaticFailure {
  readonly ok: false;
  readonly error: StudioAnimaticError;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function normalizeText(value: string): string {
  try {
    return value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  } catch {
    return value.replace(/\s+/gu, " ").trim();
  }
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stableHash(value: string, seed = 0x811c9dc5): string {
  let hash = seed;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, "0");
}

function deterministicId(prefix: string, identity: string): string {
  return `${prefix}-${stableHash(identity)}-${stableHash(identity, 0x9e3779b1)}`;
}

function utf8Bytes(value: string): number {
  if (typeof TextEncoder === "function") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 3;
}

function finiteWithin(
  value: unknown,
  min: number,
  max: number
): value is number {
  return (
    typeof value === "number"
    && Number.isFinite(value)
    && value >= min
    && value <= max
  );
}

function validId(value: unknown): value is string {
  return (
    typeof value === "string"
    && normalizeText(value).length > 0
    && normalizeText(value).length <= STUDIO_ANIMATIC_MAX_ID_CHARS
  );
}

function validLabel(value: unknown): value is string {
  return (
    typeof value === "string"
    && normalizeText(value).length > 0
    && normalizeText(value).length <= STUDIO_ANIMATIC_MAX_LABEL_CHARS
  );
}

function normalizeFps(value: number): number {
  return Math.round(
    clamp(value, STUDIO_ANIMATIC_MIN_FPS, STUDIO_ANIMATIC_MAX_FPS)
  );
}

function segmentDurationMs(segment: StudioAnimaticSegment): number {
  return segment.holdMs + segment.transition.durationMs;
}

function defaultCameraKeyframes(): StudioAnimaticCameraKeyframe[] {
  return [
    {
      at: 0,
      panXPercent: 0,
      panYPercent: 0,
      zoom: 1,
      opacity: 1,
      easing: "linear",
    },
    {
      at: 1,
      panXPercent: 0,
      panYPercent: 0,
      zoom: 1,
      opacity: 1,
      easing: "ease-in-out",
    },
  ];
}

/** 곡선 제어점을 허용 범위로 정규화한다 (keyframe-curve-model의 normalizeBezierPoints와 같은 규칙). */
export function normalizeStudioAnimaticCurvePoints(
  points: readonly [number, number, number, number]
): StudioAnimaticCameraCurvePoints {
  const clampX = (v: number) => Math.min(1, Math.max(0, v));
  const clampY = (v: number) => Math.min(1.5, Math.max(-0.5, v));
  const x1 = clampX(points[0]);
  const x2 = Math.max(x1, clampX(points[2]));
  return [x1, clampY(points[1]), x2, clampY(points[3])];
}

function sanitizeCurvePoints(value: unknown): StudioAnimaticCameraCurvePoints | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  if (!value.every((item) => typeof item === "number" && Number.isFinite(item))) return null;
  return normalizeStudioAnimaticCurvePoints(value as [number, number, number, number]);
}

function sanitizeCameraKeyframe(
  value: unknown
): StudioAnimaticCameraKeyframe | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !finiteWithin(raw.at, 0, 1)
    || !finiteWithin(raw.panXPercent, -100, 100)
    || !finiteWithin(raw.panYPercent, -100, 100)
    || !finiteWithin(raw.zoom, 0.25, 4)
    || (raw.opacity !== undefined && !finiteWithin(raw.opacity, 0, 1))
    || (raw.easing !== "linear" && raw.easing !== "ease-in" && raw.easing !== "ease-out" && raw.easing !== "ease-in-out" && raw.easing !== "ease-in-back" && raw.easing !== "ease-out-back" && raw.easing !== "hold" && raw.easing !== "custom")
  ) {
    return null;
  }
  // custom인데 곡선이 없거나 깨졌으면 기본 프리셋으로 우아하게 강등한다 (다른 값은 보존).
  const curve = raw.easing === "custom" ? sanitizeCurvePoints(raw.curve) : null;
  return {
    at: raw.at,
    panXPercent: raw.panXPercent,
    panYPercent: raw.panYPercent,
    zoom: raw.zoom,
    opacity: raw.opacity === undefined ? 1 : raw.opacity,
    easing: raw.easing === "custom" && curve === null ? "ease-in-out" : raw.easing,
    ...(curve !== null ? { curve } : {}),
  };
}

function sanitizeCameraKeyframes(
  value: unknown
): StudioAnimaticCameraKeyframe[] | null {
  if (
    !Array.isArray(value)
    || value.length === 0
    || value.length > STUDIO_ANIMATIC_MAX_CAMERA_KEYFRAMES
  ) {
    return null;
  }
  const keyframes = value.map(sanitizeCameraKeyframe);
  if (keyframes.some((keyframe) => keyframe === null)) return null;
  const normalized = (
    keyframes as StudioAnimaticCameraKeyframe[]
  ).sort((left, right) => left.at - right.at);
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index - 1]!.at === normalized[index]!.at) return null;
  }
  return normalized;
}

function sanitizeCue(value: unknown, durationMs: number): StudioAnimaticCue | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !validId(raw.id)
    || (raw.kind !== "dialogue" && raw.kind !== "sfx")
    || !finiteWithin(raw.offsetMs, 0, durationMs)
    || (raw.subtitleDurationMs !== undefined && !finiteWithin(raw.subtitleDurationMs, 1, STUDIO_ANIMATIC_MAX_HOLD_MS + STUDIO_ANIMATIC_MAX_TRANSITION_MS))
    || typeof raw.text !== "string"
  ) {
    return null;
  }
  const text = normalizeText(raw.text);
  if (
    text.length === 0
    || text.length > STUDIO_ANIMATIC_MAX_CUE_TEXT_CHARS
  ) {
    return null;
  }
  if (
    raw.speaker !== undefined
    && (typeof raw.speaker !== "string"
      || normalizeText(raw.speaker).length > STUDIO_ANIMATIC_MAX_LABEL_CHARS)
  ) {
    return null;
  }
  return {
    id: normalizeText(raw.id),
    kind: raw.kind,
    offsetMs: Math.round(raw.offsetMs),
    ...(typeof raw.subtitleDurationMs === "number" ? { subtitleDurationMs: Math.round(raw.subtitleDurationMs) } : {}),
    text,
    speaker:
      typeof raw.speaker === "string" && normalizeText(raw.speaker)
        ? normalizeText(raw.speaker)
        : undefined,
  };
}

function sanitizeTransition(value: unknown): StudioAnimaticTransition | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    raw.kind !== "cut"
    && raw.kind !== "fade"
    && raw.kind !== "pan"
  ) {
    return null;
  }
  if (raw.kind === "cut") {
    return raw.durationMs === 0 ? { kind: "cut", durationMs: 0 } : null;
  }
  if (
    !finiteWithin(
      raw.durationMs,
      STUDIO_ANIMATIC_MIN_TRANSITION_MS,
      STUDIO_ANIMATIC_MAX_TRANSITION_MS
    )
  ) {
    return null;
  }
  return { kind: raw.kind, durationMs: Math.round(raw.durationMs) };
}

function sanitizeSourceRect(value: unknown): StudioAnimaticSourceRect | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !finiteWithin(raw.x, 0, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
    || !finiteWithin(raw.y, 0, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
    || !finiteWithin(raw.width, 1, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
    || !finiteWithin(raw.height, 1, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
    || !finiteWithin(raw.stripY, 0, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
  ) {
    return null;
  }
  return {
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    stripY: raw.stripY,
  };
}

function sanitizeSegment(value: unknown): StudioAnimaticSegment | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !validId(raw.id)
    || !validId(raw.pageId)
    || (raw.cutId !== null && !validId(raw.cutId))
    || !validLabel(raw.label)
    || !finiteWithin(
      raw.holdMs,
      STUDIO_ANIMATIC_MIN_HOLD_MS,
      STUDIO_ANIMATIC_MAX_HOLD_MS
    )
  ) {
    return null;
  }
  const transition = sanitizeTransition(raw.transition);
  const cameraKeyframes = sanitizeCameraKeyframes(raw.cameraKeyframes);
  const sourceRect = sanitizeSourceRect(raw.sourceRect);
  if (!transition || !cameraKeyframes || !sourceRect) return null;
  const durationMs = raw.holdMs + transition.durationMs;
  if (
    !Array.isArray(raw.cues)
    || raw.cues.length > STUDIO_ANIMATIC_MAX_CUES_PER_SEGMENT
  ) {
    return null;
  }
  const cues = raw.cues.map((cue) => sanitizeCue(cue, durationMs));
  if (cues.some((cue) => cue === null)) return null;
  const normalizedCues = (cues as StudioAnimaticCue[]).sort(
    (left, right) =>
      left.offsetMs - right.offsetMs || compareCodeUnits(left.id, right.id)
  );
  if (new Set(normalizedCues.map((cue) => cue.id)).size !== normalizedCues.length) {
    return null;
  }
  return {
    id: normalizeText(raw.id),
    pageId: normalizeText(raw.pageId),
    cutId: raw.cutId === null ? null : normalizeText(raw.cutId),
    label: normalizeText(raw.label),
    holdMs: Math.round(raw.holdMs),
    transition,
    cameraKeyframes,
    cues: normalizedCues,
    sourceRect,
  };
}

function totalTextChars(document: StudioAnimaticDocument): number {
  let total = document.workScope.length;
  for (const segment of document.segments) {
    total += segment.id.length + segment.pageId.length + segment.label.length;
    total += segment.cutId?.length ?? 0;
    for (const cue of segment.cues) {
      total += cue.id.length + cue.text.length + (cue.speaker?.length ?? 0);
    }
  }
  return total;
}

export function validateStudioAnimaticDocument(
  value: unknown
):
  | { readonly ok: true; readonly document: StudioAnimaticDocument }
  | StudioAnimaticFailure {
  if (!value || typeof value !== "object") {
    return { ok: false, error: { code: "notDocument" } };
  }
  const raw = value as Record<string, unknown>;
  if (
    raw.kind !== STUDIO_ANIMATIC_KIND
    || raw.version !== STUDIO_ANIMATIC_VERSION
  ) {
    return { ok: false, error: { code: "unsupportedDocument" } };
  }
  if (
    typeof raw.workScope !== "string"
    || normalizeText(raw.workScope).length === 0
    || normalizeText(raw.workScope).length > STUDIO_ANIMATIC_MAX_SCOPE_CHARS
    || !finiteWithin(
      raw.fps,
      STUDIO_ANIMATIC_MIN_FPS,
      STUDIO_ANIMATIC_MAX_FPS
    )
    || (raw.previewMode !== "cuts" && raw.previewMode !== "vertical-scroll")
    || typeof raw.loop !== "boolean"
    || !Array.isArray(raw.segments)
    || raw.segments.length > STUDIO_ANIMATIC_MAX_SEGMENTS
  ) {
    return { ok: false, error: { code: "invalidSettings" } };
  }
  const segments = raw.segments.map(sanitizeSegment);
  if (segments.some((segment) => segment === null)) {
    return { ok: false, error: { code: "invalidItems" } };
  }
  const normalizedSegments = segments as StudioAnimaticSegment[];
  if (
    new Set(normalizedSegments.map((segment) => segment.id)).size
    !== normalizedSegments.length
  ) {
    return { ok: false, error: { code: "duplicateSegmentId" } };
  }
  const document: StudioAnimaticDocument = {
    kind: STUDIO_ANIMATIC_KIND,
    version: STUDIO_ANIMATIC_VERSION,
    workScope: normalizeText(raw.workScope),
    fps: Math.round(raw.fps),
    previewMode: raw.previewMode,
    loop: raw.loop,
    segments: normalizedSegments,
  };
  if (totalTextChars(document) > STUDIO_ANIMATIC_MAX_TOTAL_TEXT_CHARS) {
    return { ok: false, error: { code: "textLimitExceeded" } };
  }
  const plan = planStudioAnimaticPreview(document, false);
  if (!plan.ok) return plan;
  return { ok: true, document };
}

interface FrameCandidate {
  readonly element: StudioAnimaticElementLike;
  readonly sourceIndex: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function frameCandidates(page: StudioAnimaticPageLike): FrameCandidate[] {
  const candidates: FrameCandidate[] = [];
  for (const [sourceIndex, element] of (page.elements ?? []).entries()) {
    if (
      element.type !== "frame"
      || !finiteWithin(element.x, 0, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
      || !finiteWithin(element.y, 0, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
      || !finiteWithin(element.width, 1, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
      || !finiteWithin(element.height, 1, STUDIO_ANIMATIC_MAX_CANVAS_EXTENT)
    ) {
      continue;
    }
    candidates.push({
      element,
      sourceIndex,
      x: element.x,
      y: element.y,
      width: element.width,
      height: element.height,
    });
  }
  return candidates.sort(
    (left, right) =>
      left.y - right.y
      || left.x - right.x
      || left.sourceIndex - right.sourceIndex
      || compareCodeUnits(left.element.id, right.element.id)
  );
}

function containsElement(
  frame: FrameCandidate,
  element: StudioAnimaticElementLike
): boolean {
  if (!Number.isFinite(element.x) || !Number.isFinite(element.y)) return false;
  const centerX = (element.x ?? 0) + Math.max(0, element.width ?? 0) / 2;
  const centerY = (element.y ?? 0) + Math.max(0, element.height ?? 0) / 2;
  return (
    centerX >= frame.x
    && centerX <= frame.x + frame.width
    && centerY >= frame.y
    && centerY <= frame.y + frame.height
  );
}

function cueKindForElement(
  element: StudioAnimaticElementLike
): StudioAnimaticCueKind | null {
  if (element.animaticCueKind) return element.animaticCueKind;
  if (element.type === "bubble") return "dialogue";
  if (
    element.type === "text"
    && /(?:^|\b)sfx(?:\b|$)|효과음/iu.test(element.name ?? "")
  ) {
    return "sfx";
  }
  return null;
}

function cuesForSource(
  page: StudioAnimaticPageLike,
  frame: FrameCandidate | null,
  durationMs: number
): StudioAnimaticCue[] {
  const cues: StudioAnimaticCue[] = [];
  for (const element of page.elements ?? []) {
    if (frame && !containsElement(frame, element)) continue;
    const kind = cueKindForElement(element);
    const text = normalizeText(element.text ?? "");
    if (!kind || !text) continue;
    cues.push({
      id: deterministicId("cue", `${page.id}:${element.id}:${kind}`),
      kind,
      offsetMs: Math.round(durationMs / 2),
      text: text.slice(0, STUDIO_ANIMATIC_MAX_CUE_TEXT_CHARS),
      speaker:
        kind === "dialogue" && normalizeText(element.speaker ?? "")
          ? normalizeText(element.speaker ?? "").slice(
              0,
              STUDIO_ANIMATIC_MAX_LABEL_CHARS
            )
          : undefined,
    });
  }
  return cues
    .slice(0, STUDIO_ANIMATIC_MAX_CUES_PER_SEGMENT)
    .sort((left, right) => compareCodeUnits(left.id, right.id));
}

export function createStudioAnimaticFromPages(
  pages: readonly StudioAnimaticPageLike[],
  options: {
    readonly workScope: string;
    readonly fps?: number;
    readonly previewMode?: StudioAnimaticPreviewMode;
    readonly loop?: boolean;
  }
):
  | { readonly ok: true; readonly document: StudioAnimaticDocument }
  | StudioAnimaticFailure {
  const workScope = normalizeText(options.workScope);
  if (
    !workScope
    || workScope.length > STUDIO_ANIMATIC_MAX_SCOPE_CHARS
  ) {
    return { ok: false, error: { code: "invalidWorkScope" } };
  }
  const pageIds = new Set<string>();
  const segments: StudioAnimaticSegment[] = [];
  let pageStripY = 0;
  for (const [pageIndex, page] of pages.entries()) {
    const pageId = normalizeText(page.id);
    if (!pageId || pageId.length > STUDIO_ANIMATIC_MAX_ID_CHARS) {
      return { ok: false, error: { code: "invalidPageId", params: { page: String(pageIndex + 1) } } };
    }
    if (pageIds.has(pageId)) {
      return { ok: false, error: { code: "duplicatePageId" } };
    }
    pageIds.add(pageId);
    const pageHeight = Math.round(
      clamp(
        page.canvasH ?? 1_200,
        1,
        STUDIO_ANIMATIC_MAX_CANVAS_EXTENT
      )
    );
    const pageName =
      normalizeText(page.name ?? "") || `${pageIndex + 1}페이지`;
    const frames = frameCandidates(page);
    const sources: readonly (FrameCandidate | null)[] =
      frames.length > 0 ? frames : [null];
    for (const [cutIndex, frame] of sources.entries()) {
      if (segments.length >= STUDIO_ANIMATIC_MAX_SEGMENTS) {
        return { ok: false, error: { code: "tooManySegments", params: { max: String(STUDIO_ANIMATIC_MAX_SEGMENTS) } } };
      }
      const transition: StudioAnimaticTransition =
        segments.length === 0
          ? { kind: "cut", durationMs: 0 }
          : {
              kind: "fade",
              durationMs: STUDIO_ANIMATIC_DEFAULT_TRANSITION_MS,
            };
      const durationMs =
        STUDIO_ANIMATIC_DEFAULT_HOLD_MS + transition.durationMs;
      const cutId = frame ? normalizeText(frame.element.id) : null;
      if (cutId !== null && (!cutId || cutId.length > STUDIO_ANIMATIC_MAX_ID_CHARS)) {
        return { ok: false, error: { code: "invalidCutId" } };
      }
      const identity = JSON.stringify([pageId, cutId]);
      const sourceRect: StudioAnimaticSourceRect = frame
        ? {
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            stripY: pageStripY + frame.y,
          }
        : {
            x: 0,
            y: 0,
            width: studioPageCanvasWidth(page),
            height: pageHeight,
            stripY: pageStripY,
          };
      segments.push({
        id: deterministicId("segment", identity),
        pageId,
        cutId,
        label:
          frame === null
            ? pageName.slice(0, STUDIO_ANIMATIC_MAX_LABEL_CHARS)
            : `${pageName} · ${cutIndex + 1}컷`.slice(
                0,
                STUDIO_ANIMATIC_MAX_LABEL_CHARS
              ),
        holdMs: STUDIO_ANIMATIC_DEFAULT_HOLD_MS,
        transition,
        cameraKeyframes: defaultCameraKeyframes(),
        cues: cuesForSource(page, frame, durationMs),
        sourceRect,
      });
    }
    pageStripY += pageHeight;
    if (pageStripY > STUDIO_ANIMATIC_MAX_CANVAS_EXTENT) {
      return { ok: false, error: { code: "stripTooLong" } };
    }
  }

  const document: StudioAnimaticDocument = {
    kind: STUDIO_ANIMATIC_KIND,
    version: STUDIO_ANIMATIC_VERSION,
    workScope,
    fps: normalizeFps(options.fps ?? STUDIO_ANIMATIC_DEFAULT_FPS),
    previewMode: options.previewMode ?? "cuts",
    loop: options.loop ?? false,
    segments,
  };
  const validated = validateStudioAnimaticDocument(document);
  return validated;
}

export function planStudioAnimaticPreview(
  document: StudioAnimaticDocument,
  reducedMotion = false
):
  | { readonly ok: true; readonly plan: StudioAnimaticPreviewPlan }
  | StudioAnimaticFailure {
  const fps = normalizeFps(document.fps);
  const segments: StudioAnimaticPlanSegment[] = [];
  let cursorMs = 0;
  for (const [index, segment] of document.segments.entries()) {
    const durationMs = segmentDurationMs(segment);
    if (
      !Number.isFinite(durationMs)
      || durationMs < STUDIO_ANIMATIC_MIN_HOLD_MS
    ) {
      return { ok: false, error: { code: "invalidSegmentDuration" } };
    }
    const startMs = cursorMs;
    const effectiveTransitionMs = reducedMotion
      ? 0
      : segment.transition.durationMs;
    const endMs = startMs + durationMs;
    const currentCenter =
      segment.sourceRect.stripY + segment.sourceRect.height / 2;
    const nextSegment = document.segments[index + 1];
    const nextCenter = nextSegment
      ? nextSegment.sourceRect.stripY + nextSegment.sourceRect.height / 2
      : currentCenter;
    segments.push({
      index,
      segmentId: segment.id,
      startMs,
      transitionEndMs: startMs + effectiveTransitionMs,
      endMs,
      startFrame: Math.floor((startMs * fps) / 1_000),
      endFrame: Math.max(
        Math.floor((startMs * fps) / 1_000),
        Math.ceil((endMs * fps) / 1_000) - 1
      ),
      scrollStartY: currentCenter,
      scrollEndY:
        document.previewMode === "vertical-scroll" && !reducedMotion
          ? nextCenter
          : currentCenter,
    });
    cursorMs = endMs;
    if (cursorMs > STUDIO_ANIMATIC_MAX_TOTAL_DURATION_MS) {
      return { ok: false, error: { code: "totalDurationTooLong", params: { minutes: String(STUDIO_ANIMATIC_MAX_TOTAL_DURATION_MS / 60_000) } } };
    }
  }
  const frameCount =
    cursorMs > 0 ? Math.max(1, Math.ceil((cursorMs * fps) / 1_000)) : 0;
  if (frameCount > STUDIO_ANIMATIC_MAX_PREVIEW_FRAMES) {
    return { ok: false, error: { code: "tooManyFrames", params: { max: STUDIO_ANIMATIC_MAX_PREVIEW_FRAMES.toLocaleString("ko-KR") } } };
  }
  return {
    ok: true,
    plan: {
      fps,
      mode: document.previewMode,
      totalDurationMs: cursorMs,
      frameCount,
      remainingDurationMs:
        STUDIO_ANIMATIC_MAX_TOTAL_DURATION_MS - cursorMs,
      remainingFrames: STUDIO_ANIMATIC_MAX_PREVIEW_FRAMES - frameCount,
      segments,
    },
  };
}

function bezierAxis(t: number, p1: number, p2: number): number {
  const mt = 1 - t;
  return 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t;
}

/** cubic-bezier(x1,y1,x2,y2)에서 진행률 x에 대한 y를 이분 탐색으로 푼다. */
function cubicBezierY(x: number, x1: number, y1: number, x2: number, y2: number): number {
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 24; i += 1) {
    const v = bezierAxis(t, x1, x2);
    if (Math.abs(v - x) < 1e-6) break;
    if (v < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return bezierAxis(t, y1, y2);
}

/**
 * 프리셋 이름 → 베지어 제어점. 정본은 animatic/keyframe-curve-model.ts의
 * EASING_PRESETS이며, 값 일치는 테스트(animatic-keyframe-curve-editing.test.ts)가 고정한다.
 * hold는 step(끝에서 점프)이라 제어점이 없다.
 */
export const STUDIO_ANIMATIC_EASING_CURVE_POINTS: Readonly<
  Partial<Record<StudioAnimaticCameraEasing, StudioAnimaticCameraCurvePoints>>
> = {
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  "ease-in-back": [0.36, 0, 0.66, -0.56],
  "ease-out-back": [0.34, 1.56, 0.64, 1],
};

function easedProgress(
  progress: number,
  easing: StudioAnimaticCameraEasing,
  curve?: StudioAnimaticCameraCurvePoints
): number {
  const t = clamp01(progress);
  if (easing === "hold") return 0;
  if (easing === "linear") return t;
  const points = easing === "custom" && curve ? curve : STUDIO_ANIMATIC_EASING_CURVE_POINTS[easing];
  if (!points) return t;
  return cubicBezierY(t, points[0], points[1], points[2], points[3]);
}

function cameraAt(
  keyframes: readonly StudioAnimaticCameraKeyframe[],
  progress: number,
  reducedMotion: boolean
): StudioAnimaticPreviewSample["camera"] {
  const first = keyframes[0] ?? defaultCameraKeyframes()[0]!;
  if (reducedMotion || keyframes.length === 1) {
    return {
      panXPercent: first.panXPercent,
      panYPercent: first.panYPercent,
      zoom: first.zoom,
      opacity: first.opacity,
    };
  }
  const t = clamp01(progress);
  let left = first;
  let right = keyframes[keyframes.length - 1] ?? first;
  for (let index = 1; index < keyframes.length; index += 1) {
    const candidate = keyframes[index]!;
    if (t <= candidate.at) {
      right = candidate;
      left = keyframes[index - 1] ?? first;
      break;
    }
  }
  const span = right.at - left.at;
  const local = span > 0 ? easedProgress((t - left.at) / span, right.easing, right.curve) : 0;
  return {
    panXPercent:
      left.panXPercent + (right.panXPercent - left.panXPercent) * local,
    panYPercent:
      left.panYPercent + (right.panYPercent - left.panYPercent) * local,
    zoom: left.zoom + (right.zoom - left.zoom) * local,
    opacity: left.opacity + (right.opacity - left.opacity) * local,
  };
}

export function sampleStudioAnimaticPreview(
  document: StudioAnimaticDocument,
  plan: StudioAnimaticPreviewPlan,
  timeMs: number,
  reducedMotion = false
): StudioAnimaticPreviewSample | null {
  if (plan.segments.length === 0 || document.segments.length === 0) return null;
  const total = plan.totalDurationMs;
  const requested = Number.isFinite(timeMs) ? timeMs : 0;
  const t =
    document.loop && total > 0
      ? ((requested % total) + total) % total
      : clamp(requested, 0, Math.max(0, total - 0.0001));
  let planSegment = plan.segments[plan.segments.length - 1]!;
  for (const candidate of plan.segments) {
    if (t < candidate.endMs) {
      planSegment = candidate;
      break;
    }
  }
  const segment = document.segments[planSegment.index];
  if (!segment) return null;
  const durationMs = segmentDurationMs(segment);
  const localTimeMs = Math.max(0, t - planSegment.startMs);
  const progress = durationMs > 0 ? clamp01(localTimeMs / durationMs) : 0;
  const camera = cameraAt(segment.cameraKeyframes, progress, reducedMotion);
  const transitionDuration = reducedMotion ? 0 : segment.transition.durationMs;
  const transitionProgress =
    transitionDuration > 0
      ? clamp01(localTimeMs / transitionDuration)
      : 1;
  const scrollProgress =
    document.previewMode === "vertical-scroll" && !reducedMotion
      ? progress
      : 0;
  return {
    timeMs: t,
    frameIndex: Math.min(
      Math.max(0, plan.frameCount - 1),
      Math.floor((t * plan.fps) / 1_000)
    ),
    segmentIndex: planSegment.index,
    segmentId: segment.id,
    localTimeMs,
    transitionKind: reducedMotion ? "cut" : segment.transition.kind,
    transitionProgress,
    camera,
    scrollY:
      planSegment.scrollStartY
      + (planSegment.scrollEndY - planSegment.scrollStartY) * scrollProgress
      + (segment.sourceRect.height * camera.panYPercent) / 100,
    cues: segment.cues.filter(
      (cue) =>
        cue.offsetMs <= localTimeMs
        && cue.offsetMs > localTimeMs - 1_000 / plan.fps
    ),
    reducedMotion,
  };
}

function replaceSegment(
  document: StudioAnimaticDocument,
  segmentId: string,
  replacement: StudioAnimaticSegment
): StudioAnimaticDocument {
  const index = document.segments.findIndex(
    (segment) => segment.id === segmentId
  );
  if (index === -1) return document;
  const segments = document.segments.slice();
  segments[index] = replacement;
  const candidate = { ...document, segments };
  return planStudioAnimaticPreview(candidate).ok ? candidate : document;
}

export function setStudioAnimaticFps(
  document: StudioAnimaticDocument,
  fps: number
): StudioAnimaticDocument {
  const candidate = { ...document, fps: normalizeFps(fps) };
  return planStudioAnimaticPreview(candidate).ok ? candidate : document;
}

export function setStudioAnimaticPreviewMode(
  document: StudioAnimaticDocument,
  previewMode: StudioAnimaticPreviewMode
): StudioAnimaticDocument {
  return previewMode === "cuts" || previewMode === "vertical-scroll"
    ? { ...document, previewMode }
    : document;
}

export function setStudioAnimaticLoop(
  document: StudioAnimaticDocument,
  loop: boolean
): StudioAnimaticDocument {
  return { ...document, loop };
}

export function setStudioAnimaticSegmentTiming(
  document: StudioAnimaticDocument,
  segmentId: string,
  input: {
    readonly holdMs?: number;
    readonly transitionKind?: StudioAnimaticTransitionKind;
    readonly transitionDurationMs?: number;
  }
): StudioAnimaticDocument {
  const segment = document.segments.find(
    (candidate) => candidate.id === segmentId
  );
  if (!segment) return document;
  const holdMs = Math.round(
    clamp(
      input.holdMs ?? segment.holdMs,
      STUDIO_ANIMATIC_MIN_HOLD_MS,
      STUDIO_ANIMATIC_MAX_HOLD_MS
    )
  );
  const kind = input.transitionKind ?? segment.transition.kind;
  const durationMs =
    kind === "cut"
      ? 0
      : Math.round(
          clamp(
            input.transitionDurationMs
              ?? (segment.transition.durationMs || STUDIO_ANIMATIC_DEFAULT_TRANSITION_MS),
            STUDIO_ANIMATIC_MIN_TRANSITION_MS,
            STUDIO_ANIMATIC_MAX_TRANSITION_MS
          )
        );
  const total = holdMs + durationMs;
  const cues = segment.cues.map((cue) => ({
    ...cue,
    offsetMs: Math.min(total, cue.offsetMs),
  }));
  return replaceSegment(document, segmentId, {
    ...segment,
    holdMs,
    transition: { kind, durationMs },
    cues,
  });
}

/** 이징 패치 해석: curve가 오면 custom으로, 이름이 오면 그 프리셋으로 (곡선 제거), 없으면 기존 유지. */
function resolveCameraCurvePatch(
  target: StudioAnimaticCameraKeyframe,
  patch: Partial<Pick<StudioAnimaticCameraKeyframe, "easing" | "curve">>
): { easing: StudioAnimaticCameraEasing; curve?: StudioAnimaticCameraCurvePoints } {
  if (patch.curve && patch.curve.every((value) => Number.isFinite(value))) {
    return { easing: "custom", curve: normalizeStudioAnimaticCurvePoints(patch.curve) };
  }
  if (validCameraEasing(patch.easing)) {
    return { easing: patch.easing };
  }
  return { easing: target.easing, ...(target.curve ? { curve: target.curve } : {}) };
}

export function setStudioAnimaticCameraEndpoint(
  document: StudioAnimaticDocument,
  segmentId: string,
  endpoint: "start" | "end",
  patch: Partial<
    Pick<
      StudioAnimaticCameraKeyframe,
      "panXPercent" | "panYPercent" | "zoom" | "opacity" | "easing" | "curve"
    >
  >
): StudioAnimaticDocument {
  const segment = document.segments.find(
    (candidate) => candidate.id === segmentId
  );
  if (!segment) return document;
  const first = segment.cameraKeyframes[0] ?? defaultCameraKeyframes()[0]!;
  const last =
    segment.cameraKeyframes[segment.cameraKeyframes.length - 1]
    ?? defaultCameraKeyframes()[1]!;
  const target = endpoint === "start" ? first : last;
  const updated: StudioAnimaticCameraKeyframe = {
    at: endpoint === "start" ? 0 : 1,
    panXPercent: clamp(
      patch.panXPercent ?? target.panXPercent,
      -100,
      100
    ),
    panYPercent: clamp(
      patch.panYPercent ?? target.panYPercent,
      -100,
      100
    ),
    zoom: clamp(patch.zoom ?? target.zoom, 0.25, 4),
    opacity: clamp(patch.opacity ?? target.opacity, 0, 1),
    ...resolveCameraCurvePatch(target, patch),
  };
  const middle = segment.cameraKeyframes.filter(
    (keyframe) => keyframe.at > 0 && keyframe.at < 1
  );
  const cameraKeyframes =
    endpoint === "start"
      ? [updated, ...middle, { ...last, at: 1 }]
      : [{ ...first, at: 0 }, ...middle, updated];
  return replaceSegment(document, segmentId, {
    ...segment,
    cameraKeyframes,
  });
}


const CAMERA_EASINGS: readonly StudioAnimaticCameraEasing[] = ["linear", "ease-in", "ease-out", "ease-in-out", "ease-in-back", "ease-out-back", "hold", "custom"];

function validCameraEasing(value: unknown): value is StudioAnimaticCameraEasing {
  return typeof value === "string" && (CAMERA_EASINGS as readonly string[]).includes(value);
}

function normalizedCameraKeyframes(keyframes: readonly StudioAnimaticCameraKeyframe[]): StudioAnimaticCameraKeyframe[] {
  return [...keyframes].sort((a, b) => a.at - b.at);
}

/** 두 이웃 키프레임 사이를 선형 보간한 값 (새 키프레임의 초기값). */
function interpolatedCameraKeyframe(segment: StudioAnimaticSegment, at: number): StudioAnimaticCameraKeyframe {
  const kfs = segment.cameraKeyframes;
  const sample = cameraAt(kfs, clamp01(at), false);
  return { at: clamp01(at), panXPercent: sample.panXPercent, panYPercent: sample.panYPercent, zoom: sample.zoom, opacity: sample.opacity, easing: "ease-in-out" };
}

/**
 * 컷에 카메라 키프레임을 추가한다. at을 생략하면 가장 넓은 구간의 가운데에 넣고,
 * 초기값은 그 위치의 보간값이라 추가만으로 움직임이 튀지 않는다.
 */
export function addStudioAnimaticCameraKeyframe(
  document: StudioAnimaticDocument,
  segmentId: string,
  at?: number,
): StudioAnimaticDocument {
  const segment = document.segments.find((candidate) => candidate.id === segmentId);
  if (!segment || segment.cameraKeyframes.length >= STUDIO_ANIMATIC_MAX_CAMERA_KEYFRAMES) return document;
  let position = at === undefined ? Number.NaN : clamp01(at);
  if (!Number.isFinite(position)) {
    let widest = -1;
    position = 0.5;
    for (let i = 0; i < segment.cameraKeyframes.length - 1; i += 1) {
      const span = segment.cameraKeyframes[i + 1]!.at - segment.cameraKeyframes[i]!.at;
      if (span > widest) { widest = span; position = (segment.cameraKeyframes[i]!.at + segment.cameraKeyframes[i + 1]!.at) / 2; }
    }
    if (segment.cameraKeyframes.length === 1) position = segment.cameraKeyframes[0]!.at < 0.5 ? 1 : 0;
  }
  if (segment.cameraKeyframes.some((kf) => Math.abs(kf.at - position) < 1e-9)) return document;
  const keyframe = interpolatedCameraKeyframe(segment, position);
  return replaceSegment(document, segmentId, { ...segment, cameraKeyframes: normalizedCameraKeyframes([...segment.cameraKeyframes, keyframe]) });
}

/** 키프레임 위치를 옮긴다. 다른 키프레임과 같은 위치로는 옮기지 않는다. */
export function moveStudioAnimaticCameraKeyframe(
  document: StudioAnimaticDocument,
  segmentId: string,
  fromAt: number,
  toAt: number,
): StudioAnimaticDocument {
  const segment = document.segments.find((candidate) => candidate.id === segmentId);
  if (!segment || !Number.isFinite(toAt)) return document;
  const target = clamp01(toAt);
  const index = segment.cameraKeyframes.findIndex((kf) => Math.abs(kf.at - fromAt) < 1e-9);
  if (index < 0) return document;
  if (segment.cameraKeyframes.some((kf, i) => i !== index && Math.abs(kf.at - target) < 1e-9)) return document;
  const keyframes = segment.cameraKeyframes.map((kf, i) => (i === index ? { ...kf, at: target } : kf));
  return replaceSegment(document, segmentId, { ...segment, cameraKeyframes: normalizedCameraKeyframes(keyframes) });
}

/** 지정 위치의 키프레임 값을 바꾼다 (이동·줌·불투명도·이징·커스텀 곡선). */
export function patchStudioAnimaticCameraKeyframe(
  document: StudioAnimaticDocument,
  segmentId: string,
  at: number,
  patch: Partial<Pick<StudioAnimaticCameraKeyframe, "panXPercent" | "panYPercent" | "zoom" | "opacity" | "easing" | "curve">>,
): StudioAnimaticDocument {
  const segment = document.segments.find((candidate) => candidate.id === segmentId);
  if (!segment) return document;
  const index = segment.cameraKeyframes.findIndex((kf) => Math.abs(kf.at - at) < 1e-9);
  if (index < 0) return document;
  const target = segment.cameraKeyframes[index]!;
  const curvePatch = resolveCameraCurvePatch(target, patch);
  const updated: StudioAnimaticCameraKeyframe = {
    ...target,
    panXPercent: clamp(patch.panXPercent ?? target.panXPercent, -100, 100),
    panYPercent: clamp(patch.panYPercent ?? target.panYPercent, -100, 100),
    zoom: clamp(patch.zoom ?? target.zoom, 0.25, 4),
    opacity: clamp(patch.opacity ?? target.opacity, 0, 1),
    easing: curvePatch.easing,
    // 프리셋으로 바꾸면 곡선을 비운다 (undefined는 직렬화에서 사라지고 sanitize도 무시한다).
    curve: curvePatch.curve ?? undefined,
  };
  const keyframes = segment.cameraKeyframes.map((kf, i) => (i === index ? updated : kf));
  return replaceSegment(document, segmentId, { ...segment, cameraKeyframes: keyframes });
}

/** 키프레임을 삭제한다. 시작·끝 키프레임은 남겨 최소 2개를 유지한다. */
export function removeStudioAnimaticCameraKeyframe(
  document: StudioAnimaticDocument,
  segmentId: string,
  at: number,
): StudioAnimaticDocument {
  const segment = document.segments.find((candidate) => candidate.id === segmentId);
  if (!segment || segment.cameraKeyframes.length <= 2) return document;
  const index = segment.cameraKeyframes.findIndex((kf) => Math.abs(kf.at - at) < 1e-9);
  if (index <= 0 || index >= segment.cameraKeyframes.length - 1) return document;
  return replaceSegment(document, segmentId, { ...segment, cameraKeyframes: segment.cameraKeyframes.filter((_, i) => i !== index) });
}

function nextCueId(
  segment: StudioAnimaticSegment,
  kind: StudioAnimaticCueKind
): string {
  let ordinal = segment.cues.length + 1;
  let id = `cue-${kind}-${ordinal}`;
  const ids = new Set(segment.cues.map((cue) => cue.id));
  while (ids.has(id)) {
    ordinal += 1;
    id = `cue-${kind}-${ordinal}`;
  }
  return id;
}

export function addStudioAnimaticCue(
  document: StudioAnimaticDocument,
  segmentId: string,
  kind: StudioAnimaticCueKind
): StudioAnimaticDocument {
  const segment = document.segments.find(
    (candidate) => candidate.id === segmentId
  );
  if (
    !segment
    || segment.cues.length >= STUDIO_ANIMATIC_MAX_CUES_PER_SEGMENT
  ) {
    return document;
  }
  const cue: StudioAnimaticCue = {
    id: nextCueId(segment, kind),
    kind,
    offsetMs: Math.round(segmentDurationMs(segment) / 2),
    text: kind === "dialogue" ? "새 대사 cue" : "새 효과음 cue",
  };
  return replaceSegment(document, segmentId, {
    ...segment,
    cues: [...segment.cues, cue].sort(
      (left, right) =>
        left.offsetMs - right.offsetMs || compareCodeUnits(left.id, right.id)
    ),
  });
}

export function patchStudioAnimaticCue(
  document: StudioAnimaticDocument,
  segmentId: string,
  cueId: string,
  patch: Partial<
    Pick<StudioAnimaticCue, "kind" | "offsetMs" | "subtitleDurationMs" | "text" | "speaker">
  >
): StudioAnimaticDocument {
  const segment = document.segments.find(
    (candidate) => candidate.id === segmentId
  );
  if (!segment) return document;
  let changed = false;
  const cues = segment.cues.map((cue) => {
    if (cue.id !== cueId) return cue;
    const text = normalizeText(patch.text ?? cue.text).slice(
      0,
      STUDIO_ANIMATIC_MAX_CUE_TEXT_CHARS
    );
    if (!text) return cue;
    changed = true;
    return {
      ...cue,
      kind:
        patch.kind === "dialogue" || patch.kind === "sfx"
          ? patch.kind
          : cue.kind,
      offsetMs: Math.round(clamp(patch.offsetMs ?? cue.offsetMs, 0, segmentDurationMs(segment))),
      ...(patch.subtitleDurationMs !== undefined && Number.isFinite(patch.subtitleDurationMs)
        ? { subtitleDurationMs: Math.round(clamp(patch.subtitleDurationMs, 1, segmentDurationMs(segment))) }
        : {}),
      text,
      speaker:
        patch.speaker === undefined
          ? cue.speaker
          : normalizeText(patch.speaker).slice(
              0,
              STUDIO_ANIMATIC_MAX_LABEL_CHARS
            ) || undefined,
    };
  });
  if (!changed) return document;
  return replaceSegment(document, segmentId, {
    ...segment,
    cues: cues.sort(
      (left, right) =>
        left.offsetMs - right.offsetMs || compareCodeUnits(left.id, right.id)
    ),
  });
}

export function removeStudioAnimaticCue(
  document: StudioAnimaticDocument,
  segmentId: string,
  cueId: string
): StudioAnimaticDocument {
  const segment = document.segments.find(
    (candidate) => candidate.id === segmentId
  );
  if (!segment) return document;
  const cues = segment.cues.filter((cue) => cue.id !== cueId);
  return cues.length === segment.cues.length
    ? document
    : replaceSegment(document, segmentId, { ...segment, cues });
}

export function exportStudioAnimaticDocument(
  document: StudioAnimaticDocument
): StudioAnimaticExportResult | StudioAnimaticFailure {
  const validated = validateStudioAnimaticDocument(document);
  if (!validated.ok) return validated;
  const json = JSON.stringify(validated.document, null, 2);
  const bytes = utf8Bytes(json);
  if (bytes > STUDIO_ANIMATIC_MAX_EXPORT_BYTES) {
    return { ok: false, error: { code: "exportTooLarge", params: { size: (STUDIO_ANIMATIC_MAX_EXPORT_BYTES / 1_000).toFixed(0) } } };
  }
  return { ok: true, json, bytes };
}

export function importStudioAnimaticDocument(
  raw: string
):
  | { readonly ok: true; readonly document: StudioAnimaticDocument }
  | StudioAnimaticFailure {
  if (utf8Bytes(raw) > STUDIO_ANIMATIC_MAX_IMPORT_BYTES) {
    return { ok: false, error: { code: "importTooLarge", params: { size: (STUDIO_ANIMATIC_MAX_IMPORT_BYTES / 1_000).toFixed(0) } } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: { code: "importInvalidJson" } };
  }
  return validateStudioAnimaticDocument(parsed);
}

export function studioAnimaticStorageKey(workScope: string): string {
  const normalized = normalizeText(workScope);
  return `${STUDIO_ANIMATIC_STORAGE_PREFIX}:${stableHash(normalized)}:${stableHash(normalized, 0x9e3779b1)}`;
}

export function loadStudioAnimaticDocument(
  storage: StudioAnimaticStorage | null,
  workScope: string
): StudioAnimaticLoadResult {
  if (!storage) {
    // LoadResult.error는 문자열로 고정된 집계 경계라 이 함수 안에서만 해석한다(집계자 예외, D4).
    return { document: null, status: "unavailable", error: resolveStudioAnimaticError({ code: "storageUnavailable" }) };
  }
  let raw: string | null;
  try {
    raw = storage.getItem(studioAnimaticStorageKey(workScope));
  } catch {
    return { document: null, status: "unavailable", error: resolveStudioAnimaticError({ code: "storageReadFailed" }) };
  }
  if (!raw) return { document: null, status: "empty" };
  const imported = importStudioAnimaticDocument(raw);
  if (!imported.ok) {
    return { document: null, status: "invalid", error: resolveStudioAnimaticError(imported.error) };
  }
  if (imported.document.workScope !== normalizeText(workScope)) {
    return { document: null, status: "invalid", error: resolveStudioAnimaticError({ code: "wrongWorkScope" }) };
  }
  return { document: imported.document, status: "ok" };
}

export function saveStudioAnimaticDocument(
  storage: StudioAnimaticStorage | null,
  document: StudioAnimaticDocument
): StudioAnimaticSaveResult {
  if (!storage) {
    // SaveResult.error도 문자열 집계 경계라 여기서만 해석한다(집계자 예외, D4).
    return { ok: false, error: resolveStudioAnimaticError({ code: "saveNoStorage" }) };
  }
  const exported = exportStudioAnimaticDocument(document);
  if (!exported.ok) return { ok: false, error: resolveStudioAnimaticError(exported.error) };
  try {
    storage.setItem(
      studioAnimaticStorageKey(document.workScope),
      exported.json
    );
    return { ok: true };
  } catch {
    return { ok: false, error: resolveStudioAnimaticError({ code: "saveStorageFull" }) };
  }
}

export function studioAnimaticBrowserStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined"
      ? null
      : globalThis.localStorage;
  } catch {
    return null;
  }
}
