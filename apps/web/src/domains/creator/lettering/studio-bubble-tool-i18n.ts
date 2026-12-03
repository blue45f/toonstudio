/**
 * 말풍선 라이브러리(검색·즐겨찾기·빈 결과), 말풍선 도구 팝오버(대사 분위기 추천·실시간 미리보기), 컷 안 말풍선 자리
 * 추천의 ko/en 문구 사전.
 *
 * 두 화면은 `localizeText(t, 한국어 기본 문구, key)`로 문구를 부르지만 키가 어느 사전에도 없어서, 영어를 비롯한 한국어 밖의
 * 화면에도 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와
 * 같은 지연 등록 패턴), 세 화면이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. ko 값은 소스의
 * 한국어 기본 문구와 같아야 하고, 조건부 키(즐겨찾기 추가·해제, 즐겨찾기·검색 빈 결과)는 두 갈래를 모두 등록한다.
 * countSuffix는 개수 바로 뒤에 붙으므로 en 값은 공백으로 시작한다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-bubble-tool-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // 말풍선 라이브러리 (StudioBubbleLibraryPanel) · 즐겨찾기·빈 결과는 조건부 두 갈래
  "studio.bubble.library.searchAria": "말풍선 이름, 감정 또는 용도 검색",
  "studio.bubble.library.searchPlaceholder": "이름·감정·용도 검색",
  "studio.bubble.library.clearSearch": "말풍선 검색어 지우기",
  "studio.bubble.library.favorites": "즐겨찾기",
  "studio.bubble.library.repeatLast": "최근 다시 넣기",
  "studio.bubble.library.countSuffix": "개",
  "studio.bubble.library.favorite": "즐겨찾기에 추가",
  "studio.bubble.library.unfavorite": "즐겨찾기 해제",
  "studio.bubble.library.emptyFavorites": "조건에 맞는 즐겨찾기가 없어요",
  "studio.bubble.library.emptySearch": "검색 결과가 없어요",
  "studio.bubble.library.emptyHint": "감정·용도·한국어/영어 키워드로 다시 찾아보세요.",
  "studio.bubble.library.reset": "전체 말풍선 보기",
  // 말풍선 도구 팝오버 (StudioBubbleToolPopoverBody)
  "studio.bubble.recommendation.title": "대사 분위기 추천",
  "studio.bubble.recommendation.localOnly": "기기 안에서 분석",
  "studio.bubble.recommendation.review": "확인 권장",
  "studio.bubble.recommendation.insert": "추천 넣기",
  "studio.bubble.livePreview": "실시간 12종 말풍선 SVG 미리보기",
  "studio.bubble.livePreviewHeading": "실시간 12종 미리보기",
  // 컷 안 말풍선 자리 추천 (StudioBubbleScenePlacementDisclosure)
  "studio.bubble.scenePlacement.summary": "컷 안 말풍선 자리 추천",
  "studio.bubble.scenePlacement.scope": "인물은 알아보지 않아요. 선택한 컷 안의 말풍선·글자·그림을 피해 빈 자리를 골라요.",
  "studio.bubble.scenePlacement.loading": "자리 추천을 불러오고 있어요.",
  "studio.bubble.scenePlacement.applied": "고른 자리에 말풍선을 넣었어요.",
  "studio.bubble.scenePlacement.selectFrame": "컷을 먼저 선택하면 그 컷 안에서 자리를 골라 드려요.",
  "studio.bubble.scenePlacement.requestLabel": "새 말풍선",
});

registerI18nLocaleEntries("en", {
  // 말풍선 라이브러리 (StudioBubbleLibraryPanel) · 즐겨찾기·빈 결과는 조건부 두 갈래
  "studio.bubble.library.searchAria": "Search bubbles by name, emotion or use",
  "studio.bubble.library.searchPlaceholder": "Search name, emotion, use",
  "studio.bubble.library.clearSearch": "Clear bubble search",
  "studio.bubble.library.favorites": "Favorites",
  "studio.bubble.library.repeatLast": "Insert last used",
  "studio.bubble.library.countSuffix": " shown",
  "studio.bubble.library.favorite": "Add to favorites",
  "studio.bubble.library.unfavorite": "Remove from favorites",
  "studio.bubble.library.emptyFavorites": "No favorites match",
  "studio.bubble.library.emptySearch": "No results",
  "studio.bubble.library.emptyHint": "Try again with an emotion, a use, or a Korean or English keyword.",
  "studio.bubble.library.reset": "Show all bubbles",
  // 말풍선 도구 팝오버 (StudioBubbleToolPopoverBody)
  "studio.bubble.recommendation.title": "Suggested for the line's mood",
  "studio.bubble.recommendation.localOnly": "Analyzed on this device",
  "studio.bubble.recommendation.review": "Review recommended",
  "studio.bubble.recommendation.insert": "Insert suggestion",
  "studio.bubble.livePreview": "Live SVG preview of 12 bubble types",
  "studio.bubble.livePreviewHeading": "Live preview · 12 types",
  // 컷 안 말풍선 자리 추천 (StudioBubbleScenePlacementDisclosure)
  "studio.bubble.scenePlacement.summary": "Suggest a bubble spot in the panel",
  "studio.bubble.scenePlacement.scope": "Characters aren't recognized. It picks an empty spot that avoids the bubbles, text and images already in the selected panel.",
  "studio.bubble.scenePlacement.loading": "Loading spot suggestions.",
  "studio.bubble.scenePlacement.applied": "Added a bubble at the chosen spot.",
  "studio.bubble.scenePlacement.selectFrame": "Select a panel first to get spot suggestions inside it.",
  "studio.bubble.scenePlacement.requestLabel": "New bubble",
});
