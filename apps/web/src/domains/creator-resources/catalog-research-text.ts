import { CATALOG_RESEARCH_COPY_EN } from "./catalog-research-copy-en";
import { genreEn, PLATFORM_EN, tagEn } from "@/shared/lib/catalog-names-en";
import { countResearchFacets, RESEARCH_STATUS_LABELS } from "@/shared/lib/catalog-research";
import { getActiveI18nLocale, translateBilingualPair, translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import type { ResearchWork } from "@/shared/lib/catalog-research";

const SCOPE = "domains.creator.resources.CatalogResearchPage";

/** 한국어 원문을 지금 언어로 바꾼다. 영어 표에 없는 글은 실시간 번역으로 넘긴다. */
export function tx(source: string): string {
  const en = CATALOG_RESEARCH_COPY_EN[source];
  return en === undefined ? translateCurrentStaticSourceText(SCOPE, "ko", source) : translateBilingualPair(SCOPE, source, en);
}

export const genreName = (genre: string): string => translateBilingualPair(SCOPE, genre, genreEn(genre));
export const tagName = (tag: string): string => translateBilingualPair(SCOPE, tag, tagEn(tag));
export const statusName = (status: string): string => tx(RESEARCH_STATUS_LABELS[status] ?? "상태 미상");
export function platformName(id: string): string {
  const platform = PLATFORM_LIST.find((entry) => entry.id === id);
  return platform ? translateBilingualPair(SCOPE, platform.name, PLATFORM_EN[platform.id]) : id;
}
export const dateLocale = (): string => (getActiveI18nLocale() === "ko" ? "ko-KR" : "en-US");

/** `researchPrompts`의 영어판. 순서와 개수가 같다. */
export function researchPromptsEn(works: readonly ResearchWork[]): string[] {
  const genre = countResearchFacets(works, "genres")[0]?.name;
  const tags = countResearchFacets(works, "tags").slice(0, 3).map((tag) => tagEn(tag.name)).join(" · ");
  return [
    `What question will your first episode${genre ? ` in ${genreEn(genre)}` : ""} put to the reader? Write a situation of your own instead of borrowing an existing setup.`,
    `Turn one of these around: ${tags || "character · place · conflict"}. What new conflict appears?`,
    "Within the same genre, how do the lead's desire, what the reader knows, and the question in the last panel differ? Check the originals, and keep what you saw apart from what you guess.",
    "Design a five-panel scene that tests your idea: opening, clue, choice, cost, next question.",
  ];
}
