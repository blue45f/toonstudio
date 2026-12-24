/**
 * 웹툰 포즈 카드 구역의 ko/en 사전. 구역이 평가될 때 동기 등록한다.
 *
 * 포즈 이름의 정본은 프리셋의 `name`이다. 「한국어 이름 (English Name)」 꼴이라 괄호 앞을 한국어, 괄호 안을 영어로 쓴다.
 * 영어는 기계 번역의 원문으로도 올려 나머지 언어가 영어에서 번역되게 한다.
 */
import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
} from "@/shared/lib/i18n";

import {
  ADVANCED_WEBTOON_POSES,
  WEBTOON_POSE_CATEGORY_META,
  WEBTOON_POSE_FIGURE_META,
  WEBTOON_POSE_GENDER_META,
  type CharacterPoseCategory,
  type WebtoonPoseFigureCount,
  type WebtoonPoseGender,
} from "./studio-3d-advanced-poses-library";
import { studioWebtoonPoseDisplayName } from "./studio-pose-library-search";

type GenderFilterId = WebtoonPoseGender | "all";
type FigureFilterId = WebtoonPoseFigureCount | "all";

export const studioWebtoonPoseNameKey = (presetId: string) => `studio.webtoonPoseGrid.poses.${presetId}`;
export const studioWebtoonPoseCategoryKey = (id: CharacterPoseCategory | "all") => `studio.webtoonPoseGrid.categories.${id}`;
export const studioWebtoonPoseGenderKey = (id: GenderFilterId) => `studio.webtoonPoseGrid.genders.${id}`;
export const studioWebtoonPoseFigureKey = (id: FigureFilterId) => `studio.webtoonPoseGrid.figures.${id}`;

const CATEGORIES_EN: Readonly<Record<CharacterPoseCategory, string>> = {
  action: "Action",
  daily: "Daily",
  dialogue: "Dialogue",
  couple: "Couple · Duo",
  sitting: "Sitting",
  dramatic: "Dramatic",
  emotion: "Emotion",
};
const GENDERS_EN: Readonly<Record<GenderFilterId, string>> = { all: "All", any: "Any", male: "Male", female: "Female" };
const FIGURES_EN: Readonly<Record<FigureFilterId, string>> = { all: "All", 1: "Solo", 2: "Duo" };

const englishName = (name: string) => /\((.+)\)$/u.exec(name)?.[1] ?? name;

registerI18nLocaleEntries("ko", {
  "studio.webtoonPoseGrid.title": "웹툰 포즈 프리셋",
  "studio.webtoonPoseGrid.intro": "포즈 카드를 클릭하면 3D 캐릭터에 바로 적용돼요.",
  "studio.webtoonPoseGrid.apply": "{name} 포즈 적용",
  "studio.webtoonPoseGrid.applyHint": "{name}. 클릭하면 바로 적용돼요.",
  "studio.webtoonPoseGrid.silhouette": "{name} 포즈 실루엣",
  "studio.webtoonPoseGrid.pin": "{name} 즐겨찾기 고정",
  "studio.webtoonPoseGrid.unpin": "{name} 즐겨찾기 해제",
  "studio.webtoonPoseGrid.pinHint": "즐겨찾기에 고정",
  "studio.webtoonPoseGrid.unpinHint": "즐겨찾기 해제",
  "studio.webtoonPoseGrid.category": "포즈 카테고리",
  "studio.webtoonPoseGrid.gender": "성별",
  "studio.webtoonPoseGrid.genderFilter": "성별 필터",
  "studio.webtoonPoseGrid.figure": "인원",
  "studio.webtoonPoseGrid.figureFilter": "인원수 필터",
  "studio.webtoonPoseGrid.search": "포즈 프리셋 검색",
  "studio.webtoonPoseGrid.searchPlaceholder": "포즈 검색 (예: 검, 포옹, 카페)",
  "studio.webtoonPoseGrid.clearSearch": "검색어 지우기",
  "studio.webtoonPoseGrid.recent": "최근 사용",
  "studio.webtoonPoseGrid.recentRegion": "최근 사용한 포즈",
  "studio.webtoonPoseGrid.favorites": "즐겨찾기",
  "studio.webtoonPoseGrid.favoritesRegion": "즐겨찾기 포즈",
  "studio.webtoonPoseGrid.all": "전체 프리셋",
  "studio.webtoonPoseGrid.allCount": "({count}개)",
  "studio.webtoonPoseGrid.listRegion": "포즈 프리셋 목록",
  "studio.webtoonPoseGrid.list": "포즈 프리셋",
  "studio.webtoonPoseGrid.scopeFavorites": "즐겨찾기 프리셋",
  "studio.webtoonPoseGrid.scopeWebtoon": "웹툰 즐겨찾기",
  "studio.webtoonPoseGrid.export": "내보내기",
  "studio.webtoonPoseGrid.exportLabel": "{scope} 내보내기",
  "studio.webtoonPoseGrid.exportHint": "{scope}: 팀과 나눌 JSON 파일로 내보내기",
  "studio.webtoonPoseGrid.exportedFavorites": "즐겨찾기 {count}개를 JSON으로 내보냈어요.",
  "studio.webtoonPoseGrid.exportedAll": "전체 프리셋 목록을 JSON으로 내보냈어요.",
  "studio.webtoonPoseGrid.import": "가져오기",
  "studio.webtoonPoseGrid.importLabel": "{scope} 가져오기",
  "studio.webtoonPoseGrid.importHint": "팀원과 공유받은 포즈 프리셋 JSON 가져오기",
  "studio.webtoonPoseGrid.importFile": "포즈 프리셋 공유 JSON 파일 가져오기",
  "studio.webtoonPoseGrid.imported": "공유 프리셋 {presets}개 중 즐겨찾기 {favorites}개를 가져왔어요.",
  "studio.webtoonPoseGrid.importUnreadable": "가져올 수 없는 파일이에요. 웹툰 포즈 공유 JSON인지 확인해 주세요.",
  [studioWebtoonPoseCategoryKey("all")]: "전체",
  ...Object.fromEntries(WEBTOON_POSE_CATEGORY_META.map(({ id, label }) => [studioWebtoonPoseCategoryKey(id), label])),
  ...Object.fromEntries(WEBTOON_POSE_GENDER_META.map(({ id, label }) => [studioWebtoonPoseGenderKey(id), label])),
  ...Object.fromEntries(WEBTOON_POSE_FIGURE_META.map(({ id, label }) => [studioWebtoonPoseFigureKey(id), label])),
  ...Object.fromEntries(ADVANCED_WEBTOON_POSES.map(({ id, name }) => [
    studioWebtoonPoseNameKey(id), studioWebtoonPoseDisplayName(name),
  ])),
});

registerI18nEnglishSourceEntries({
  "studio.webtoonPoseGrid.title": "Webtoon pose presets",
  "studio.webtoonPoseGrid.intro": "Click a pose card to apply it to the 3D character right away.",
  "studio.webtoonPoseGrid.apply": "Apply pose: {name}",
  "studio.webtoonPoseGrid.applyHint": "{name}. Click to apply it right away.",
  "studio.webtoonPoseGrid.silhouette": "Pose silhouette: {name}",
  "studio.webtoonPoseGrid.pin": "Pin to favorites: {name}",
  "studio.webtoonPoseGrid.unpin": "Unpin from favorites: {name}",
  "studio.webtoonPoseGrid.pinHint": "Pin to favorites",
  "studio.webtoonPoseGrid.unpinHint": "Unpin from favorites",
  "studio.webtoonPoseGrid.category": "Pose category",
  "studio.webtoonPoseGrid.gender": "Gender",
  "studio.webtoonPoseGrid.genderFilter": "Gender filter",
  "studio.webtoonPoseGrid.figure": "People",
  "studio.webtoonPoseGrid.figureFilter": "Number of people filter",
  "studio.webtoonPoseGrid.search": "Search pose presets",
  "studio.webtoonPoseGrid.searchPlaceholder": "Search poses (e.g. sword, hug, phone)",
  "studio.webtoonPoseGrid.clearSearch": "Clear search",
  "studio.webtoonPoseGrid.recent": "Recently used",
  "studio.webtoonPoseGrid.recentRegion": "Recently used poses",
  "studio.webtoonPoseGrid.favorites": "Favorites",
  "studio.webtoonPoseGrid.favoritesRegion": "Favorite poses",
  "studio.webtoonPoseGrid.all": "All presets",
  "studio.webtoonPoseGrid.allCount": "({count})",
  "studio.webtoonPoseGrid.listRegion": "Pose preset list",
  "studio.webtoonPoseGrid.list": "Pose presets",
  "studio.webtoonPoseGrid.scopeFavorites": "Favorite presets",
  "studio.webtoonPoseGrid.scopeWebtoon": "Webtoon favorites",
  "studio.webtoonPoseGrid.export": "Export",
  "studio.webtoonPoseGrid.exportLabel": "Export: {scope}",
  "studio.webtoonPoseGrid.exportHint": "{scope}: Export a JSON file to share with your team",
  "studio.webtoonPoseGrid.exportedFavorites": "Favorites exported as JSON: {count}.",
  "studio.webtoonPoseGrid.exportedAll": "The full preset list was exported as JSON.",
  "studio.webtoonPoseGrid.import": "Import",
  "studio.webtoonPoseGrid.importLabel": "Import: {scope}",
  "studio.webtoonPoseGrid.importHint": "Import a pose preset JSON shared by a teammate",
  "studio.webtoonPoseGrid.importFile": "Import a shared pose preset JSON file",
  "studio.webtoonPoseGrid.imported": "Shared presets: {presets}. Favorites imported: {favorites}.",
  "studio.webtoonPoseGrid.importUnreadable": "This file can’t be imported. Check that it is a webtoon pose share JSON.",
  [studioWebtoonPoseCategoryKey("all")]: "All",
  ...Object.fromEntries(WEBTOON_POSE_CATEGORY_META.map(({ id }) => [studioWebtoonPoseCategoryKey(id), CATEGORIES_EN[id]])),
  ...Object.fromEntries(WEBTOON_POSE_GENDER_META.map(({ id }) => [studioWebtoonPoseGenderKey(id), GENDERS_EN[id]])),
  ...Object.fromEntries(WEBTOON_POSE_FIGURE_META.map(({ id }) => [studioWebtoonPoseFigureKey(id), FIGURES_EN[id]])),
  ...Object.fromEntries(ADVANCED_WEBTOON_POSES.map(({ id, name }) => [studioWebtoonPoseNameKey(id), englishName(name)])),
});
