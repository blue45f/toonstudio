/**
 * 필터 갤러리 · 기록(최근 쓴 효과).
 *
 * ibisPaint 새 기능 안내(https://ibispaint.com/newFeature.jsp: 필터 분류 메뉴에 지난번에 쓴 필터의 기록을 보여 주는 "History" 분류,
 * 최대 20개)를 갤러리 대화상자의 "기록" 분류로 옮겼다. 적용한 효과 id 를 최신이 앞에 오게 이 브라우저의 localStorage 에 둔다.
 *   - 등록부가 모르는 id·중복·문자열이 아닌 값은 읽을 때 버리고, 최대 20개만 남긴다.
 *   - 저장소가 없거나 읽기·쓰기가 실패해도(사생활 모드·용량 초과) 예외를 내지 않고 빈 기록·메모리 결과로 이어 간다.
 */
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";

export const STUDIO_FILTER_GALLERY_RECENT_LIMIT = 20;
export const STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY = "toonstudio.filterGallery.recent.v1";

export type StudioFilterGalleryRecentStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StudioFilterGalleryRecentStorage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

/** 기록 값을 정리한다: 등록부가 아는 효과 id 만, 처음 나온 자리 기준으로 중복 없이, 최대 20개. */
export function normalizeStudioFilterGalleryRecent(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const candidate of value) {
    if (typeof candidate !== "string" || seen.has(candidate) || !findStudioFilterGalleryEffect(candidate)) continue;
    seen.add(candidate);
    ids.push(candidate);
    if (ids.length >= STUDIO_FILTER_GALLERY_RECENT_LIMIT) break;
  }
  return ids;
}

export function readStudioFilterGalleryRecent(
  storage: StudioFilterGalleryRecentStorage | null = defaultStorage(),
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY);
    return raw ? normalizeStudioFilterGalleryRecent(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/**
 * 적용한 효과 id 들을 기록 앞에 넣는다. 한 번에 여러 효과를 적용하면 스택 순서대로 하나씩 앞으로 옮기므로, 맨 위 겹(마지막 효과)이
 * 가장 앞에 온다. 정리된 새 기록을 돌려준다(저장에 실패해도 같은 값).
 */
export function rememberStudioFilterGalleryRecent(
  appliedIds: readonly string[],
  storage: StudioFilterGalleryRecentStorage | null = defaultStorage(),
): string[] {
  let ids = readStudioFilterGalleryRecent(storage);
  for (const id of appliedIds) ids = [id, ...ids.filter((existing) => existing !== id)];
  const next = normalizeStudioFilterGalleryRecent(ids);
  if (storage) {
    try {
      storage.setItem(STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장소가 가득 찼거나 막힌 경우 — 기록은 이번 세션의 반환값으로만 남는다.
    }
  }
  return next;
}
