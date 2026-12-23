/**
 * 아주 작은 화면(`/watch`)에서 쓰는 장면 메모, 컷 수, 25분 타이머의 저장소.
 *
 * 모두 이 기기의 브라우저에만 저장한다. 편집기나 다른 기기는 이 값을 읽지 않는다.
 */

export const WATCH_QUICK_NOTES_STORAGE_KEY = "toonstudio:watch-quick-notes";
export const WATCH_CUT_PROGRESS_STORAGE_KEY = "toonstudio:watch-cut-progress";
export const WATCH_TIMER_STORAGE_KEY = "toonstudio:watch-timer";
export const WATCH_POMODORO_SECONDS = 25 * 60;
export const WATCH_MAX_SAVED_NOTES = 200;
export const WATCH_MAX_TARGET_CUTS = 200;

export type WatchNoteTag = "대사" | "구도" | "배경" | "수정";

export const WATCH_NOTE_TAGS: readonly WatchNoteTag[] = [
  "대사",
  "구도",
  "배경",
  "수정",
] as const;

export interface WatchQuickNote {
  readonly id: string;
  readonly tag: WatchNoteTag;
  readonly text: string;
  readonly createdAt: string;
  readonly source: "watch";
}

export interface WatchCutProgress {
  readonly completedCuts: number;
  readonly targetCuts: number;
}

export const DEFAULT_WATCH_CUT_PROGRESS: WatchCutProgress = { completedCuts: 0, targetCuts: 10 };

/** 켜져 있으면 끝나는 시각을, 멈춰 있으면 남은 초를 기준으로 센다. */
export interface WatchTimer {
  readonly endsAt: number | null;
  readonly remaining: number;
}

export const DEFAULT_WATCH_TIMER: WatchTimer = { endsAt: null, remaining: WATCH_POMODORO_SECONDS };

export interface WatchStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): WatchStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 브라우저가 저장을 막거나 공간이 없으면 false. */
function writeWatchValue(storage: WatchStorageLike | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function boundedCount(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, Math.round(value)))
    : fallback;
}

function isValidTag(value: unknown): value is WatchNoteTag {
  return typeof value === "string" && (WATCH_NOTE_TAGS as readonly string[]).includes(value);
}

export function sanitizeWatchNoteText(raw: string): string {
  return raw.replace(/\s+/gu, " ").trim().slice(0, 140);
}

export function readWatchQuickNotes(
  storage: WatchStorageLike | null = defaultStorage(),
): readonly WatchQuickNote[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(WATCH_QUICK_NOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: WatchQuickNote[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Record<string, unknown>;
      const text = typeof candidate.text === "string" ? sanitizeWatchNoteText(candidate.text) : "";
      if (!text) continue;
      valid.push({
        id: typeof candidate.id === "string" && candidate.id.length > 0
          ? candidate.id
          : `note-${valid.length + 1}`,
        tag: isValidTag(candidate.tag) ? candidate.tag : "대사",
        text,
        createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : new Date(0).toISOString(),
        source: "watch",
      });
      if (valid.length >= WATCH_MAX_SAVED_NOTES) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveWatchQuickNote(
  input: { readonly tag: WatchNoteTag; readonly text: string },
  storage: WatchStorageLike | null = defaultStorage(),
  now = new Date(),
): { readonly notes: readonly WatchQuickNote[]; readonly saved: boolean } {
  const existing = readWatchQuickNotes(storage);
  const note: WatchQuickNote = {
    id: `watch-${now.getTime()}-${existing.length + 1}`,
    tag: input.tag,
    text: sanitizeWatchNoteText(input.text),
    createdAt: now.toISOString(),
    source: "watch",
  };
  const notes = [note, ...existing].slice(0, WATCH_MAX_SAVED_NOTES);
  return { notes, saved: writeWatchValue(storage, WATCH_QUICK_NOTES_STORAGE_KEY, notes) };
}

export function removeWatchQuickNote(
  noteId: string,
  storage: WatchStorageLike | null = defaultStorage(),
): readonly WatchQuickNote[] {
  const next = readWatchQuickNotes(storage).filter((item) => item.id !== noteId);
  writeWatchValue(storage, WATCH_QUICK_NOTES_STORAGE_KEY, next);
  return next;
}

export function readWatchCutProgress(
  storage: WatchStorageLike | null = defaultStorage(),
): WatchCutProgress {
  try {
    const parsed = JSON.parse(storage?.getItem(WATCH_CUT_PROGRESS_STORAGE_KEY) ?? "null") as Partial<WatchCutProgress> | null;
    const targetCuts = boundedCount(parsed?.targetCuts, 1, WATCH_MAX_TARGET_CUTS, DEFAULT_WATCH_CUT_PROGRESS.targetCuts);
    return { completedCuts: boundedCount(parsed?.completedCuts, 0, targetCuts, DEFAULT_WATCH_CUT_PROGRESS.completedCuts), targetCuts };
  } catch {
    return DEFAULT_WATCH_CUT_PROGRESS;
  }
}

export function persistWatchCutProgress(
  progress: WatchCutProgress,
  storage: WatchStorageLike | null = defaultStorage(),
): WatchCutProgress {
  const targetCuts = boundedCount(progress.targetCuts, 1, WATCH_MAX_TARGET_CUTS, DEFAULT_WATCH_CUT_PROGRESS.targetCuts);
  const next = { completedCuts: boundedCount(progress.completedCuts, 0, targetCuts, 0), targetCuts };
  writeWatchValue(storage, WATCH_CUT_PROGRESS_STORAGE_KEY, next);
  return next;
}

export function watchTimerSeconds(timer: WatchTimer, now: number): number {
  return timer.endsAt === null ? timer.remaining : Math.max(0, Math.ceil((timer.endsAt - now) / 1_000));
}

export function readWatchTimer(
  storage: WatchStorageLike | null = defaultStorage(),
  now = Date.now(),
): WatchTimer {
  try {
    const parsed = JSON.parse(storage?.getItem(WATCH_TIMER_STORAGE_KEY) ?? "null") as Partial<WatchTimer> | null;
    // 기기 시계가 뒤로 바뀌어도 25분보다 길게 남지 않는다.
    const endsAt = typeof parsed?.endsAt === "number" && Number.isFinite(parsed.endsAt)
      ? Math.min(parsed.endsAt, now + WATCH_POMODORO_SECONDS * 1_000)
      : null;
    return { endsAt, remaining: boundedCount(parsed?.remaining, 0, WATCH_POMODORO_SECONDS, WATCH_POMODORO_SECONDS) };
  } catch {
    return DEFAULT_WATCH_TIMER;
  }
}

export function persistWatchTimer(
  timer: WatchTimer,
  storage: WatchStorageLike | null = defaultStorage(),
): WatchTimer {
  writeWatchValue(storage, WATCH_TIMER_STORAGE_KEY, timer);
  return timer;
}

export function formatWatchTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function computeRingStrokeOffset(ratio: number, circumference: number): number {
  const safeRatio = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return circumference * (1 - safeRatio);
}
