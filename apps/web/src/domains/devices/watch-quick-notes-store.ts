/**
 * 스마트워치 컴패니언 빠른 장면 메모 · 컷 진행률 · 포모도로 타이머 순수 저장소 유틸리티.
 *
 * - 키: `toonstudio:watch-quick-notes` (워치에서 기록한 장면 메모를 PC/태블릿 스튜디오에서 즉시 이어 본다)
 * - 키: `toonstudio:watch-cut-progress` (오늘의 마감 컷 진행 상태)
 * - 사생활 보호 모드·할당량 초과·SSR 환경에서도 예외 없이 안전하게 폴백한다.
 */

export const WATCH_QUICK_NOTES_STORAGE_KEY = "toonstudio:watch-quick-notes";
export const WATCH_CUT_PROGRESS_STORAGE_KEY = "toonstudio:watch-cut-progress";
export const WATCH_REMOTE_COMMAND_STORAGE_KEY = "toonstudio:watch-remote-command";
export const WATCH_REMOTE_CHANNEL_NAME = "toonstudio:watch-remote:v1";
export const WATCH_POMODORO_SECONDS = 25 * 60;
export const WATCH_MAX_SAVED_NOTES = 24;

export type WatchRemoteActionId = "undo" | "save" | "quick-palette";

export interface WatchRemoteCommand {
  readonly action: WatchRemoteActionId;
  readonly labelKo: string;
  readonly issuedAt: string;
}

export type WatchNoteTag = "대사" | "구도" | "배경" | "수정";

export const WATCH_NOTE_TAGS: readonly WatchNoteTag[] = [
  "대사",
  "구도",
  "배경",
  "수정",
] as const;

export const WATCH_TAG_PRESET_PROMPTS: Readonly<Record<WatchNoteTag, string>> = {
  대사: "핵심 대사 호흡 줄이고 여백 확보",
  구도: "하이 앵글 컷 전환으로 긴장감 강조",
  배경: "역광 그림자 톤 추가 메모",
  수정: "표정·손동작 디테일 마감 전 재검수",
};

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
  readonly deadlineLabel: string;
}

export const DEFAULT_WATCH_CUT_PROGRESS: WatchCutProgress = {
  completedCuts: 6,
  targetCuts: 10,
  deadlineLabel: "목요일 22:00 연재 마감",
};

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
  input: { readonly tag: WatchNoteTag; readonly text?: string },
  storage: WatchStorageLike | null = defaultStorage(),
  now = new Date(),
): readonly WatchQuickNote[] {
  const existing = readWatchQuickNotes(storage);
  const cleaned = sanitizeWatchNoteText(input.text ?? "");
  const finalText = cleaned || WATCH_TAG_PRESET_PROMPTS[input.tag];
  const note: WatchQuickNote = {
    id: `watch-${now.getTime()}-${existing.length + 1}`,
    tag: input.tag,
    text: finalText,
    createdAt: now.toISOString(),
    source: "watch",
  };
  const next = [note, ...existing].slice(0, WATCH_MAX_SAVED_NOTES);
  if (storage) {
    try {
      storage.setItem(WATCH_QUICK_NOTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장소 할당량 초과·사생활 보호 모드에서도 메모리 상태는 유지한다.
    }
  }
  return next;
}

export function removeWatchQuickNote(
  noteId: string,
  storage: WatchStorageLike | null = defaultStorage(),
): readonly WatchQuickNote[] {
  const next = readWatchQuickNotes(storage).filter((item) => item.id !== noteId);
  if (storage) {
    try {
      storage.setItem(WATCH_QUICK_NOTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장 실패는 화면 동작을 막지 않는다.
    }
  }
  return next;
}

export function readWatchCutProgress(
  storage: WatchStorageLike | null = defaultStorage(),
): WatchCutProgress {
  if (!storage) return DEFAULT_WATCH_CUT_PROGRESS;
  try {
    const raw = storage.getItem(WATCH_CUT_PROGRESS_STORAGE_KEY);
    if (!raw) return DEFAULT_WATCH_CUT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<WatchCutProgress>;
    const targetCuts =
      typeof parsed.targetCuts === "number" && Number.isFinite(parsed.targetCuts)
        ? Math.min(200, Math.max(1, Math.round(parsed.targetCuts)))
        : DEFAULT_WATCH_CUT_PROGRESS.targetCuts;
    const completedCuts =
      typeof parsed.completedCuts === "number" && Number.isFinite(parsed.completedCuts)
        ? Math.min(targetCuts, Math.max(0, Math.round(parsed.completedCuts)))
        : DEFAULT_WATCH_CUT_PROGRESS.completedCuts;
    const deadlineLabel =
      typeof parsed.deadlineLabel === "string" && parsed.deadlineLabel.trim().length > 0
        ? parsed.deadlineLabel.trim().slice(0, 48)
        : DEFAULT_WATCH_CUT_PROGRESS.deadlineLabel;
    return { completedCuts, targetCuts, deadlineLabel };
  } catch {
    return DEFAULT_WATCH_CUT_PROGRESS;
  }
}

export function persistWatchCutProgress(
  progress: WatchCutProgress,
  storage: WatchStorageLike | null = defaultStorage(),
): WatchCutProgress {
  const safeTarget = Math.min(200, Math.max(1, Math.round(progress.targetCuts)));
  const normalized: WatchCutProgress = {
    completedCuts: Math.min(safeTarget, Math.max(0, Math.round(progress.completedCuts))),
    targetCuts: safeTarget,
    deadlineLabel: progress.deadlineLabel.trim() || DEFAULT_WATCH_CUT_PROGRESS.deadlineLabel,
  };
  if (storage) {
    try {
      storage.setItem(WATCH_CUT_PROGRESS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 저장 실패는 무시하고 정규화 값을 돌려준다.
    }
  }
  return normalized;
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

const WATCH_REMOTE_LABELS: Readonly<Record<WatchRemoteActionId, string>> = {
  undo: "원고 되돌리기",
  save: "작업 저장",
  "quick-palette": "대표 팔레트 호출",
};

export function dispatchWatchRemoteCommand(
  action: WatchRemoteActionId,
  storage: WatchStorageLike | null = defaultStorage(),
): WatchRemoteCommand {
  const command: WatchRemoteCommand = {
    action,
    labelKo: WATCH_REMOTE_LABELS[action],
    issuedAt: new Date().toISOString(),
  };
  if (storage) {
    try {
      storage.setItem(WATCH_REMOTE_COMMAND_STORAGE_KEY, JSON.stringify(command));
    } catch {
      // ignore storage restrictions
    }
  }
  if (typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    try {
      const channel = new window.BroadcastChannel(WATCH_REMOTE_CHANNEL_NAME);
      channel.postMessage(command);
      channel.close();
    } catch {
      // ignore channel failures in restricted contexts
    }
  }
  return command;
}
