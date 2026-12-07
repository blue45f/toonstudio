/**
 * 모션 웹툰 회차 로컬 저장소.
 *
 * 공유 링크(#motion-episode=<id>)가 실제로 동작하도록 회차를
 * localStorage에 저장·복원한다. 공유는 같은 브라우저 안에서만
 * 복원된다는 점을 UI 문구로 정직하게 안내한다.
 */

import { safeDecodeRouteText } from "@/shared/lib/safe-route-text";

import type { MotionEpisode } from "./motion-webtoon-model";

export const MOTION_EPISODE_SHARE_HASH_PREFIX = "#motion-episode=";

/**
 * 공유 해시에서 회차 ID를 추출한다. 해시는 누구나 만들어 보낼 수 있어서, 짝이 맞지 않는 퍼센트 인코딩은
 * URIError 를 던지는 대신 원문 그대로 돌려준다(첫 렌더에서 읽으므로 던지면 화면 전체가 오류 경계로 떨어진다).
 * 해독하지 못한 값은 저장된 회차와 맞지 않아 "공유 회차를 찾지 못함" 안내로 이어진다.
 */
export function parseShareHashId(hash: string): string | null {
  if (!hash.startsWith(MOTION_EPISODE_SHARE_HASH_PREFIX)) return null;
  const id = safeDecodeRouteText(hash.slice(MOTION_EPISODE_SHARE_HASH_PREFIX.length));
  return id.trim() ? id : null;
}

/** 회차 ID로 공유 해시를 만든다. */
export function buildShareHashId(episodeId: string): string {
  return `${MOTION_EPISODE_SHARE_HASH_PREFIX}${encodeURIComponent(episodeId)}`;
}

function storageKey(episodeId: string): string {
  return `toonstudio:motion-webtoon:episode:${episodeId}`;
}

function readStorage(key: string, storage: Storage | null): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** 저장에 성공하면 true. 저장 공간 부족·비공개 모드에서도 편집은 계속되고, 실패 사실만 호출자에게 알린다. */
function writeStorage(key: string, value: string, storage: Storage | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(key: string, storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // 무시
  }
}

/** 저장된 회차인지 가볍게 확인한다. */
export function isStoredMotionEpisode(value: unknown): value is MotionEpisode {
  if (typeof value !== "object" || value === null) return false;
  const episode = value as Partial<MotionEpisode>;
  return (
    typeof episode.id === "string" &&
    typeof episode.titleKo === "string" &&
    Array.isArray(episode.cuts) &&
    Array.isArray(episode.characters)
  );
}

/**
 * 회차를 저장한다 (에디터 onChange에서 호출).
 * 회차 본문 저장에 성공했는지 돌려준다 — 실패하면 화면이 "이 탭에서만 유지됨"을 알릴 수 있다.
 */
export function saveMotionEpisode(episode: MotionEpisode, storage: Storage | null = defaultStorage()): boolean {
  const saved = writeStorage(storageKey(episode.id), JSON.stringify(episode), storage);
  if (saved) writeStorage(lastEpisodeKey, episode.id, storage);
  return saved;
}

interface SeasonStorageChange {
  readonly key: string;
  readonly before: string | null;
  readonly after: string | null;
}

export interface MotionSeasonStorageReceipt {
  readonly changes: readonly SeasonStorageChange[];
}

const lastEpisodeKey = "toonstudio:motion-webtoon:last-episode-id";

/** 실패한 쓰기는 적용된 키만 원래 바이트로 복원한다. Web Storage는 탭 간 트랜잭션을 제공하지 않는다. */
function applySeasonChanges(storage: Storage, changes: readonly SeasonStorageChange[]): boolean {
  const applied: SeasonStorageChange[] = [];
  try {
    for (const change of changes) {
      if (change.before === change.after) continue;
      if (change.after === null) storage.removeItem(change.key);
      else storage.setItem(change.key, change.after);
      applied.push(change);
    }
    return true;
  } catch {
    for (const change of applied.reverse()) {
      try {
        if (storage.getItem(change.key) !== change.after) continue;
        if (change.before === null) storage.removeItem(change.key);
        else storage.setItem(change.key, change.before);
      } catch {
        // 복구 결과를 성공으로 보고하지 않는다. 이후에도 원본 수신 대기열을 유지한다.
      }
    }
    return false;
  }
}

/** 보관본 복원과 새 아크 수신의 덮어쓰기 정책을 구분한다. */
export function saveMotionSeason(
  episodes: readonly MotionEpisode[],
  activeId: string,
  { allowReplace, storage = defaultStorage() }: { allowReplace: boolean; storage?: Storage | null },
): MotionSeasonStorageReceipt | null {
  if (!storage) return null;
  const ids = new Set(episodes.map((episode) => episode.id));
  if (ids.size !== episodes.length || !ids.has(activeId)) return null;
  try {
    const changes = episodes.map((episode) => {
      const key = storageKey(episode.id);
      return { key, before: storage.getItem(key), after: JSON.stringify(episode) };
    });
    if (!allowReplace && changes.some((change) => change.before !== null)) return null;
    const pointer = { key: lastEpisodeKey, before: storage.getItem(lastEpisodeKey), after: activeId };
    return applySeasonChanges(storage, [...changes, pointer]) ? { changes } : null;
  } catch {
    return null;
  }
}

/** 가져오기 이후 편집되었거나 다른 탭에서 바뀐 회차는 되돌리지 않는다. */
export function undoMotionSeason(
  receipt: MotionSeasonStorageReceipt,
  activeId: string,
  storage: Storage | null = defaultStorage(),
): { readonly skipped: number } | null {
  if (!storage) return null;
  try {
    const changes: SeasonStorageChange[] = [];
    for (const change of receipt.changes) {
      if (storage.getItem(change.key) === change.after) {
        changes.push({ key: change.key, before: change.after, after: change.before });
      }
    }
    const nextPointer = { key: lastEpisodeKey, before: storage.getItem(lastEpisodeKey), after: activeId };
    return applySeasonChanges(storage, [...changes, nextPointer])
      ? { skipped: receipt.changes.length - changes.length }
      : null;
  } catch {
    return null;
  }
}

/** ID로 회차를 복원한다. 없거나 손상되면 null. */
export function loadMotionEpisode(episodeId: string, storage: Storage | null = defaultStorage()): MotionEpisode | null {
  const raw = readStorage(storageKey(episodeId), storage);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isStoredMotionEpisode(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 저장된 회차를 모두 열거한다 (애니툰 변환의 작품 선택용).
 * 손상됐거나 형식이 다른 항목은 조용히 건너뛴다. 순서는 저장 키 순서다.
 */
export function listStoredMotionEpisodes(storage: Storage | null = defaultStorage()): MotionEpisode[] {
  if (!storage) return [];
  const episodes: MotionEpisode[] = [];
  const prefix = "toonstudio:motion-webtoon:episode:";
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || !key.startsWith(prefix)) continue;
      const episode = loadMotionEpisode(key.slice(prefix.length), storage);
      if (episode) episodes.push(episode);
    }
  } catch {
    return episodes;
  }
  return episodes;
}

/** 마지막으로 편집하던 회차 ID. */
export function loadLastEpisodeId(storage: Storage | null = defaultStorage()): string | null {
  return readStorage(lastEpisodeKey, storage);
}

/** 저장된 회차를 삭제한다. */
export function deleteMotionEpisode(episodeId: string, storage: Storage | null = defaultStorage()): void {
  removeStorage(storageKey(episodeId), storage);
}

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
