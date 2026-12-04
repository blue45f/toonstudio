/**
 * 광장의 이 기기 저장소 접근은 전부 여기를 거친다. 사파리 비공개 창처럼 저장소가 막힌 곳에서도
 * 예외가 화면까지 올라가지 않게 읽기·쓰기를 감싼다. 키는 늘 `toonstudio.plaza.*`.
 */

import type { PlazaMyPostRecord, WebtoonGenreTag } from "./plaza-types";

export const PLAZA_STORAGE_KEYS = Object.freeze({
  myPosts: "toonstudio.plaza.myPosts",
  examples: "toonstudio.plaza.examples",
  selfPrefix: "toonstudio.plaza.self.",
  stagePrefs: "toonstudio.plaza.stagePrefs",
});

type StorageKind = "local" | "session";

function storageOf(kind: StorageKind): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** JSON 값을 읽는다. 없거나 깨졌거나 저장소가 막혔으면 null. */
export function readPlazaStorage(kind: StorageKind, key: string): unknown {
  const storage = storageOf(kind);
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** JSON 값을 쓴다. 저장소가 막혔으면 false(호출자는 메모리 값으로 계속 간다). */
export function writePlazaStorage(kind: StorageKind, key: string, value: unknown): boolean {
  const storage = storageOf(kind);
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removePlazaStorage(kind: StorageKind, key: string): void {
  const storage = storageOf(kind);
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // 지우지 못해도 다음 읽기에서 값 검증으로 걸러진다.
  }
}

function isGenre(value: unknown): value is WebtoonGenreTag {
  return typeof value === "string" && value.length > 0;
}

/** 이 기기에서 올린 모집 기록. 모양이 틀린 원소는 버린다. */
export function readMyPosts(): PlazaMyPostRecord[] {
  const raw = readPlazaStorage("local", PLAZA_STORAGE_KEYS.myPosts);
  if (!Array.isArray(raw)) return [];
  const out: PlazaMyPostRecord[] = [];
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.partyId !== "string" || rec.partyId.length === 0) continue;
    const collabId = typeof rec.collaborationPostId === "string" && rec.collaborationPostId.trim().length > 0
      ? rec.collaborationPostId.trim()
      : undefined;
    out.push({
      partyId: rec.partyId,
      genre: isGenre(rec.genre) ? rec.genre : null,
      hidden: rec.hidden === true,
      ...(collabId ? { collaborationPostId: collabId } : {}),
    });
  }
  return out;
}

export function writeMyPosts(records: readonly PlazaMyPostRecord[]): void {
  writePlazaStorage("local", PLAZA_STORAGE_KEYS.myPosts, records);
}

/** 기록을 더하거나(같은 partyId면 덮어씀) 바꾼다. 바뀐 목록을 돌려준다. */
export function upsertMyPost(record: PlazaMyPostRecord): PlazaMyPostRecord[] {
  const next = readMyPosts().filter((rec) => rec.partyId !== record.partyId);
  next.unshift(record);
  writeMyPosts(next);
  return next;
}

export function readExampleMode(): boolean {
  return readPlazaStorage("session", PLAZA_STORAGE_KEYS.examples) === true;
}

export function writeExampleMode(on: boolean): void {
  if (on) writePlazaStorage("session", PLAZA_STORAGE_KEYS.examples, true);
  else removePlazaStorage("session", PLAZA_STORAGE_KEYS.examples);
}
