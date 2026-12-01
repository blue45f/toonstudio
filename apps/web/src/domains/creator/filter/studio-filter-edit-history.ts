/**
 * 필터 대화상자(단일 필터·필터 갤러리)의 실행 취소·다시 실행 기록. Procreate 조정 화면의 "마지막 변경 되돌리기(화면에
 * 남음)"에 대응한다.
 *
 * 대화상자 상태를 한 걸음 단위로 통째로 기록한다. 같은 슬라이더·색·글자 칸을 잇달아 바꾸면 마지막 변경 뒤
 * STUDIO_FILTER_EDIT_HISTORY_MERGE_MS 안의 변경을 한 걸음으로 묶어, 슬라이더를 한 번 끌면 한 번에 되돌아간다. 결과가
 * 바뀌지 않는 조작(갤러리 행 선택)은 걸음을 늘리지 않고 현재 걸음만 고친다. 기록은 대화상자를 닫으면 사라지고 문서
 * 실행 취소와는 따로다.
 */

/** 되돌릴 수 있는 걸음 수. 넘치면 가장 오래된 걸음부터 버린다. */
export const STUDIO_FILTER_EDIT_HISTORY_LIMIT = 50;
/** 같은 묶음 키의 변경을 한 걸음으로 묶는 간격(ms). */
export const STUDIO_FILTER_EDIT_HISTORY_MERGE_MS = 1000;

export interface StudioFilterEditHistory<T extends object> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  /** 마지막으로 기록한 변경의 묶음 키와 시각(ms). 키가 null 이면 다음 변경은 늘 새 걸음이다. */
  readonly mergeKey: string | null;
  readonly mergedAt: number;
}

export function createStudioFilterEditHistory<T extends object>(present: T): StudioFilterEditHistory<T> {
  return { past: [], present, future: [], mergeKey: null, mergedAt: 0 };
}

/**
 * 결과가 바뀌는 변경을 기록한다. 다시 하기 목록은 버린다. mergeKey 가 마지막 변경과 같고 그 뒤 묶음 간격이 지나지 않았으면
 * 새 걸음을 만들지 않고 마지막 걸음을 덮어쓴다(되돌리면 묶음이 시작되기 전 상태로 간다).
 */
export function commitStudioFilterEditHistory<T extends object>(
  history: StudioFilterEditHistory<T>,
  next: T,
  now: number,
  mergeKey: string | null = null,
): StudioFilterEditHistory<T> {
  const elapsed = now - history.mergedAt;
  const merges = mergeKey !== null && mergeKey === history.mergeKey && elapsed >= 0
    && elapsed <= STUDIO_FILTER_EDIT_HISTORY_MERGE_MS;
  return {
    past: merges ? history.past : [...history.past, history.present].slice(-STUDIO_FILTER_EDIT_HISTORY_LIMIT),
    present: next,
    future: [],
    mergeKey,
    mergedAt: now,
  };
}

/** 걸음을 늘리지 않고 현재 상태만 바꾼다(행 선택). 다음 변경은 묶이지 않고 새 걸음이 된다. */
export function replaceStudioFilterEditHistoryPresent<T extends object>(
  history: StudioFilterEditHistory<T>,
  present: T,
): StudioFilterEditHistory<T> {
  return { ...history, present, mergeKey: null };
}

export function undoStudioFilterEditHistory<T extends object>(
  history: StudioFilterEditHistory<T>,
): StudioFilterEditHistory<T> {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    mergeKey: null,
    mergedAt: 0,
  };
}

export function redoStudioFilterEditHistory<T extends object>(
  history: StudioFilterEditHistory<T>,
): StudioFilterEditHistory<T> {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future: rest, mergeKey: null, mergedAt: 0 };
}

export interface StudioFilterEditHistoryKeyEvent {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Ctrl/⌘+Z 는 되돌리기, Ctrl/⌘+Shift+Z·Ctrl/⌘+Y 는 다시 하기. 한글 자판처럼 글자가 영문이 아니면 물리 키(code)로
 * 본다(Dvorak 처럼 영문 글자가 오는 자판은 글자 그대로 따른다).
 */
export function studioFilterEditHistoryShortcut(event: StudioFilterEditHistoryKeyEvent): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  const ascii = key.length === 1 && key.charCodeAt(0) < 128;
  const letter = ascii ? key : event.code === "KeyZ" ? "z" : event.code === "KeyY" ? "y" : "";
  if (letter === "z") return event.shiftKey ? "redo" : "undo";
  return letter === "y" && !event.shiftKey ? "redo" : null;
}

/**
 * 단일 필터 초안처럼 최상위 필드로 된 상태의 변경을 판정한다. 종류(kind)가 같고 바뀐 최상위 필드가 하나면 그 필드가 묶음
 * 키이고, 그 필드가 값 묶음(평범한 객체)이면 안에서 하나만 바뀌었을 때 그 값 이름까지 붙인다. 값 묶음을 새 객체로 바꿨어도
 * 안의 값이 모두 같으면 바뀌지 않은 것으로 본다(걸음을 늘리지 않는다).
 */
export function studioFilterEditChange(
  previous: object & { readonly kind: string },
  next: object & { readonly kind: string },
): { readonly changed: boolean; readonly mergeKey: string | null } {
  if (previous.kind !== next.kind) return { changed: true, mergeKey: null };
  const top = changedFields(previous, next);
  const [field] = top;
  if (field === undefined) return { changed: false, mergeKey: null };
  if (top.length > 1) return { changed: true, mergeKey: null };
  const before = fieldValue(previous, field);
  const after = fieldValue(next, field);
  if (!isPlainRecord(before) || !isPlainRecord(after)) return { changed: true, mergeKey: `${next.kind}:${field}` };
  const inner = changedFields(before, after);
  if (inner.length === 0) return { changed: false, mergeKey: null };
  return { changed: true, mergeKey: `${next.kind}:${field}${inner.length === 1 ? `.${inner[0]}` : ""}` };
}

function fieldValue(value: object, field: string): unknown {
  return new Map<string, unknown>(Object.entries(value)).get(field);
}

function isPlainRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function changedFields(previous: object, next: object): string[] {
  const before = new Map<string, unknown>(Object.entries(previous));
  const after = new Map<string, unknown>(Object.entries(next));
  return [...new Set([...before.keys(), ...after.keys()])].filter((key) => !Object.is(before.get(key), after.get(key)));
}

const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

/** 글자를 고치는 칸에서는 단축키를 브라우저의 글자 되돌리기에 맡긴다. */
export function isStudioFilterEditTextEntryTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type);
}
