import {
  ENGINEERING_ATLAS_CATEGORIES,
  type EngineeringAtlasCategoryId,
  type EngineeringAtlasEntry,
} from "./engineering-atlas-types";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

const CATEGORY_ORDER = new Map<EngineeringAtlasCategoryId, number>(
  ENGINEERING_ATLAS_CATEGORIES.map((category, index) => [category.id, index]),
);

const LOADED_ENTRIES: readonly EngineeringAtlasEntry[] = (
  readTechnologyDatasetSync("atlas")?.entries ?? []
)
  .slice()
  .sort((a, b) => (CATEGORY_ORDER.get(a.category) ?? 0) - (CATEGORY_ORDER.get(b.category) ?? 0));

/**
 * 기술 도감 전체 카드. 상세 데이터는 `/technology-data/atlas.json`에서 지연 로드한다.
 */
export const ENGINEERING_ATLAS_ENTRIES: readonly EngineeringAtlasEntry[] = LOADED_ENTRIES;

const BY_ID = new Map(ENGINEERING_ATLAS_ENTRIES.map((entry) => [entry.id, entry]));

export function findAtlasEntry(id: string): EngineeringAtlasEntry | undefined {
  return BY_ID.get(id);
}

export function atlasEntriesForCategory(
  category: EngineeringAtlasCategoryId,
): readonly EngineeringAtlasEntry[] {
  return ENGINEERING_ATLAS_ENTRIES.filter((entry) => entry.category === category);
}

/** 제작 스토리 챕터가 참조하는 도감 카드. */
export function atlasEntriesForChapter(
  chapterId: string,
): readonly EngineeringAtlasEntry[] {
  return ENGINEERING_ATLAS_ENTRIES.filter((entry) => entry.chapterIds.includes(chapterId));
}
