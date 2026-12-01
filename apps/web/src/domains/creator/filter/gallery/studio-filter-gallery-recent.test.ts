/**
 * 필터 갤러리 · 기록(최근 쓴 효과, ibisPaint 필터 History 분류) 시험.
 */
import { describe, expect, it } from "vitest";

import {
  STUDIO_FILTER_GALLERY_RECENT_LIMIT,
  STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY,
  normalizeStudioFilterGalleryRecent,
  readStudioFilterGalleryRecent,
  rememberStudioFilterGalleryRecent,
  type StudioFilterGalleryRecentStorage,
} from "./studio-filter-gallery-recent";
import { STUDIO_FILTER_GALLERY_RECENT_I18N_EN, STUDIO_FILTER_GALLERY_RECENT_I18N_KO } from "./studio-filter-gallery-recent-i18n";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

function memoryStorage(initial?: string): StudioFilterGalleryRecentStorage & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY, initial);
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
}

const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);

describe("필터 갤러리 기록(ibisPaint History)", () => {
  it("모르는 id·중복·문자열이 아닌 값은 버리고 최대 20개만 남긴다", () => {
    expect(STUDIO_FILTER_GALLERY_RECENT_LIMIT).toBe(20);
    expect(normalizeStudioFilterGalleryRecent([ids[0], "color.not-real", 7, ids[0], ids[1]])).toEqual([ids[0], ids[1]]);
    expect(normalizeStudioFilterGalleryRecent(ids.slice(0, 30))).toEqual(ids.slice(0, 20));
    expect(normalizeStudioFilterGalleryRecent({ ids })).toEqual([]);
  });

  it("적용한 효과를 앞으로 옮기고, 여러 개면 맨 위 겹(마지막)이 맨 앞에 온다", () => {
    const storage = memoryStorage(JSON.stringify([ids[2], ids[0]]));
    const next = rememberStudioFilterGalleryRecent([ids[0], ids[1]], storage);
    expect(next).toEqual([ids[1], ids[0], ids[2]]);
    expect(readStudioFilterGalleryRecent(storage)).toEqual(next);
    expect(JSON.parse(storage.values.get(STUDIO_FILTER_GALLERY_RECENT_STORAGE_KEY)!)).toEqual(next);
  });

  it("21번째로 쓴 효과가 들어오면 가장 오래된 효과가 빠진다", () => {
    const storage = memoryStorage(JSON.stringify(ids.slice(0, 20)));
    const next = rememberStudioFilterGalleryRecent([ids[25]!], storage);
    expect(next).toHaveLength(20);
    expect(next[0]).toBe(ids[25]);
    expect(next).not.toContain(ids[19]);
  });

  it("저장소가 없거나 읽기·쓰기가 실패해도 예외 없이 이어 간다", () => {
    expect(readStudioFilterGalleryRecent(null)).toEqual([]);
    expect(rememberStudioFilterGalleryRecent([ids[3]!], null)).toEqual([ids[3]]);
    const broken: StudioFilterGalleryRecentStorage = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(readStudioFilterGalleryRecent(broken)).toEqual([]);
    expect(rememberStudioFilterGalleryRecent([ids[4]!], broken)).toEqual([ids[4]]);
    expect(readStudioFilterGalleryRecent(memoryStorage("{not json"))).toEqual([]);
  });

  it("두 로케일의 키 목록이 같다", () => {
    expect(Object.keys(STUDIO_FILTER_GALLERY_RECENT_I18N_EN).sort()).toEqual(Object.keys(STUDIO_FILTER_GALLERY_RECENT_I18N_KO).sort());
  });
});
