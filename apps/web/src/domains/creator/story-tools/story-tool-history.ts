import { normalizeStoryToolInput, type NormalizedStoryToolInput } from "./story-tool-prompts";

export interface StoryToolResult {
  readonly id: string;
  readonly createdAt: string;
  readonly input: NormalizedStoryToolInput;
  readonly content: string;
  readonly provider: string;
  readonly model: string;
  readonly requestId?: string;
}
export interface StoryToolHistoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export class StoryToolHistoryError extends Error {
  constructor(readonly code: "unavailable" | "invalid" | "too-large" | "auth-changed") {
    super(code);
    this.name = "StoryToolHistoryError";
  }
}

export const STORY_TOOL_HISTORY_LIMIT = 10;
export const STORY_TOOL_HISTORY_RESULT_LIMIT = 60_000;
const HISTORY_DOCUMENT_LIMIT = 800_000;
const queue = new Map<string, Promise<void>>();

export function storyToolHistoryKey(actorId: string | null): string {
  return actorId === null
    ? "toonstudio:story-tools:history:v1:guest"
    : `toonstudio:story-tools:history:v1:actor:${encodeURIComponent(actorId)}`;
}
function assertCurrent(canAccess: () => boolean): void {
  if (!canAccess()) throw new StoryToolHistoryError("auth-changed");
}

/** 계정 재로그인도 같은 저장 큐를 쓴다. 대기 후에 세대 fence를 다시 검사한다. */
async function transaction<T>(key: string, canAccess: () => boolean, action: () => T): Promise<T> {
  // callback의 동기 throw에도 잠금이 풀리도록 항상 Promise로 종료한다.
  const run = async () => {
    assertCurrent(canAccess);
    return action();
  };
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(key, run);
  const next = (queue.get(key) ?? Promise.resolve()).then(run);
  const settled = next.then(() => {}, () => {});
  queue.set(key, settled);
  void settled.then(() => { if (queue.get(key) === settled) queue.delete(key); });
  return next;
}
function storageOrThrow(storage?: StoryToolHistoryStorage): StoryToolHistoryStorage {
  try {
    const resolved = storage ?? globalThis.localStorage;
    if (resolved) return resolved;
  } catch { /* 브라우저 저장소 거부는 화면에 명시한다. */ }
  throw new StoryToolHistoryError("unavailable");
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const shortText = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

function validatedResult(value: unknown): StoryToolResult {
  if (!record(value) || !record(value.input)
    || !shortText(value.id, 100) || !shortText(value.createdAt, 40) || !Number.isFinite(Date.parse(value.createdAt))
    || !shortText(value.content, STORY_TOOL_HISTORY_RESULT_LIMIT) || !value.content.trim()
    || !shortText(value.provider, 100) || !shortText(value.model, 240)
    || (value.requestId !== undefined && !shortText(value.requestId, 240))) {
    throw new StoryToolHistoryError("invalid");
  }
  const input = normalizeStoryToolInput(value.input.presetId, { values: value.input.values, language: value.input.language });
  if (!input.ok) throw new StoryToolHistoryError("invalid");
  // 저장할 필드를 나열해 인증 scope나 provider 객체의 추가 필드가 저장되지 않게 한다.
  return {
    id: value.id, createdAt: value.createdAt, input: input.value, content: value.content,
    provider: value.provider, model: value.model,
    ...(value.requestId === undefined ? {} : { requestId: value.requestId }),
  };
}
function read(storage: StoryToolHistoryStorage, key: string): readonly StoryToolResult[] {
  let raw: string | null;
  try { raw = storage.getItem(key); }
  catch { throw new StoryToolHistoryError("unavailable"); }
  if (raw === null) return [];
  if (raw.length > HISTORY_DOCUMENT_LIMIT) throw new StoryToolHistoryError("too-large");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new StoryToolHistoryError("invalid"); }
  if (!record(parsed) || parsed.version !== 1 || !Array.isArray(parsed.entries)
    || parsed.entries.length > STORY_TOOL_HISTORY_LIMIT) throw new StoryToolHistoryError("invalid");
  const entries = parsed.entries.map(validatedResult);
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw new StoryToolHistoryError("invalid");
  return entries;
}

export function readStoryToolHistory(
  actorId: string | null, canRead: () => boolean, storage?: StoryToolHistoryStorage,
): Promise<readonly StoryToolResult[]> {
  const key = storyToolHistoryKey(actorId);
  return transaction(key, canRead, () => {
    const entries = read(storageOrThrow(storage), key);
    assertCurrent(canRead);
    return entries;
  });
}

export function appendStoryToolHistory(
  actorId: string | null, entry: StoryToolResult, canWrite: () => boolean, storage?: StoryToolHistoryStorage,
): Promise<readonly StoryToolResult[]> {
  const key = storyToolHistoryKey(actorId);
  return transaction(key, canWrite, () => {
    if (entry.content.length > STORY_TOOL_HISTORY_RESULT_LIMIT) throw new StoryToolHistoryError("too-large");
    const validated = validatedResult(entry);
    const target = storageOrThrow(storage);
    // 읽기 오류가 난 문서를 빈 목록으로 덮어쓰지 않는다.
    const previous = read(target, key);
    const entries = [validated, ...previous.filter((candidate) => candidate.id !== validated.id)].slice(0, STORY_TOOL_HISTORY_LIMIT);
    const raw = JSON.stringify({ version: 1, entries });
    if (raw.length > HISTORY_DOCUMENT_LIMIT) throw new StoryToolHistoryError("too-large");
    assertCurrent(canWrite);
    try {
      target.setItem(key, raw);
      if (target.getItem(key) !== raw) throw new StoryToolHistoryError("unavailable");
    } catch { throw new StoryToolHistoryError("unavailable"); }
    return entries;
  });
}
