import type { SiteArtCardId, SiteArtInteractiveLens } from "./site-art-ui-pack";

type Action = Pick<SiteArtInteractiveLens, "id" | "ctaLabel" | "ctaHref">;
type Actions = readonly [Action, Action, Action];

/** 다음 작업에는 세 링크만 필요하다. 원화와 긴 설명을 쓰는 화면도 같은 이름과 주소를 참조한다. */
export const SITE_ART_LINKS: Readonly<Record<SiteArtCardId, Actions>> = {
  "nb-discover-spotlight": [
    { id: "curation", ctaLabel: { ko: "장르별로 찾기", en: "Browse by genre" }, ctaHref: "/explore" },
    { id: "workflow", ctaLabel: { ko: "랭킹", en: "Rankings" }, ctaHref: "/ranking" },
    { id: "recipe", ctaLabel: { ko: "맞춤 추천", en: "Recommendations" }, ctaHref: "/recommend" },
  ],
  "nb-explore-spectrum": [
    { id: "curation", ctaLabel: { ko: "연재 캘린더", en: "Release calendar" }, ctaHref: "/calendar" },
    { id: "workflow", ctaLabel: { ko: "작품 비교", en: "Compare stories" }, ctaHref: "/compare" },
    { id: "recipe", ctaLabel: { ko: "랭킹", en: "Rankings" }, ctaHref: "/ranking" },
  ],
  "nb-ranking-constellation": [
    { id: "curation", ctaLabel: { ko: "연재 캘린더", en: "Release calendar" }, ctaHref: "/calendar" },
    { id: "workflow", ctaLabel: { ko: "조건으로 찾기", en: "Browse with filters" }, ctaHref: "/explore" },
    { id: "recipe", ctaLabel: { ko: "서재 알림", en: "Library alerts" }, ctaHref: "/library?tab=alerts" },
  ],
  "nb-library-archive": [
    { id: "curation", ctaLabel: { ko: "작품 찾기", en: "Find stories" }, ctaHref: "/discover" },
    { id: "workflow", ctaLabel: { ko: "내 취향 보기", en: "My taste" }, ctaHref: "/library?tab=taste" },
    { id: "recipe", ctaLabel: { ko: "내 정보", en: "My page" }, ctaHref: "/my" },
  ],
  "nb-create-canvas": [
    { id: "curation", ctaLabel: { ko: "간단한 캔버스", en: "Simple canvas" }, ctaHref: "/studio?uiMode=simple" },
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio" },
    { id: "recipe", ctaLabel: { ko: "3D 배경", en: "3D backgrounds" }, ctaHref: "/studio/3d" },
  ],
  "nb-planning-storylab": [
    { id: "curation", ctaLabel: { ko: "이야기 정리하기", en: "Plan a story" }, ctaHref: "/story-lab" },
    { id: "workflow", ctaLabel: { ko: "콘티 그리기", en: "Draw a storyboard" }, ctaHref: "/studio/new?lane=storyboard&start=storyboard" },
    { id: "recipe", ctaLabel: { ko: "제작 관리", en: "Production" }, ctaHref: "/production" },
  ],
  "nb-spatial-stage": [
    { id: "curation", ctaLabel: { ko: "3D 배경", en: "3D backgrounds" }, ctaHref: "/studio/3d" },
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio" },
    { id: "recipe", ctaLabel: { ko: "배경 소재", en: "Background assets" }, ctaHref: "/market" },
  ],
  "nb-production-control": [
    { id: "curation", ctaLabel: { ko: "예시 프로젝트 보기", en: "See a sample project" }, ctaHref: "/production/projects/sample-project/overview" },
    { id: "workflow", ctaLabel: { ko: "회차 비교 검수", en: "Compare episodes" }, ctaHref: "/production/projects/sample-project/episodes/episode-12?roomView=compare" },
    { id: "recipe", ctaLabel: { ko: "발행", en: "Publish" }, ctaHref: "/studio/publish" },
  ],
  "nb-market-atelier": [
    { id: "curation", ctaLabel: { ko: "소재 고르기", en: "Browse materials" }, ctaHref: "/market/browse" },
    { id: "workflow", ctaLabel: { ko: "소재 맞춰 보기", en: "Try assets on a scene" }, ctaHref: "/asset-fit" },
    { id: "recipe", ctaLabel: { ko: "산 소재", en: "My materials" }, ctaHref: "/market/library" },
  ],
  "nb-learn-academy": [
    { id: "curation", ctaLabel: { ko: "배우기", en: "Learn" }, ctaHref: "/learn" },
    { id: "workflow", ctaLabel: { ko: "캔버스에서 연습하기", en: "Practice on canvas" }, ctaHref: "/studio?uiMode=simple" },
    { id: "recipe", ctaLabel: { ko: "자료 찾기", en: "Find references" }, ctaHref: "/research" },
  ],
  "nb-community-plaza": [
    { id: "curation", ctaLabel: { ko: "커뮤니티", en: "Community" }, ctaHref: "/community" },
    { id: "workflow", ctaLabel: { ko: "팬카페", en: "Fan cafes" }, ctaHref: "/pencafe" },
    { id: "recipe", ctaLabel: { ko: "작품 리뷰", en: "Reviews" }, ctaHref: "/reviews" },
  ],
  "nb-showcase-premiere": [
    { id: "curation", ctaLabel: { ko: "창작 갤러리", en: "Creator gallery" }, ctaHref: "/showcase" },
    { id: "workflow", ctaLabel: { ko: "협업 찾기", en: "Find collaborators" }, ctaHref: "/collaborate" },
    { id: "recipe", ctaLabel: { ko: "소개 영상 만들기", en: "Make a promo video" }, ctaHref: "/showcase/promo" },
  ],
  "nb-workflow-bridge": [
    { id: "curation", ctaLabel: { ko: "작품 시작하기", en: "Start a work" }, ctaHref: "/create" },
    { id: "workflow", ctaLabel: { ko: "작품 찾기", en: "Find stories" }, ctaHref: "/discover" },
    { id: "recipe", ctaLabel: { ko: "소재 고르기", en: "Browse materials" }, ctaHref: "/market" },
  ],
  "nb-manage-vault": [
    { id: "curation", ctaLabel: { ko: "내 서재", en: "My library" }, ctaHref: "/library" },
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio/projects" },
    { id: "recipe", ctaLabel: { ko: "설정", en: "Settings" }, ctaHref: "/settings" },
  ],
  "nb-play-fortune": [
    { id: "curation", ctaLabel: { ko: "오늘의 운세", en: "Daily fortune" }, ctaHref: "/fortune" },
    { id: "workflow", ctaLabel: { ko: "컷 놀이", en: "Panel games" }, ctaHref: "/play" },
    { id: "recipe", ctaLabel: { ko: "아무 작품이나 보기", en: "Random story" }, ctaHref: "/random" },
  ],
  "nb-trust-sanctuary": [
    { id: "curation", ctaLabel: { ko: "요금제", en: "Pricing" }, ctaHref: "/pricing" },
    { id: "workflow", ctaLabel: { ko: "도움말", en: "Help" }, ctaHref: "/help" },
    { id: "recipe", ctaLabel: { ko: "서비스 상태", en: "Service status" }, ctaHref: "/status" },
  ],
};

export function siteArtCardIdForPath(pathname: string): SiteArtCardId {
  const clean = (pathname.split(/[?#]/, 1)[0] || "/").toLowerCase();

  if (clean === "/" || clean.startsWith("/workflow")) {
    return "nb-workflow-bridge";
  }
  if (clean.startsWith("/explore") || clean.startsWith("/genres") || clean.startsWith("/search")) {
    return "nb-explore-spectrum";
  }
  if (clean.startsWith("/ranking") || clean.startsWith("/calendar") || clean.startsWith("/schedule")) {
    return "nb-ranking-constellation";
  }
  if (clean.startsWith("/library") || clean.startsWith("/bookmarks") || clean.startsWith("/history")) {
    return "nb-library-archive";
  }
  if (clean.startsWith("/discover") || clean.startsWith("/webtoon") || clean.startsWith("/series")) {
    return "nb-discover-spotlight";
  }
  if (clean.startsWith("/story-lab") || clean.startsWith("/novel") || clean.startsWith("/planning")) {
    return "nb-planning-storylab";
  }
  if (clean.startsWith("/studio/3d") || clean.startsWith("/world") || clean.startsWith("/spatial")) {
    return "nb-spatial-stage";
  }
  if (clean.startsWith("/studio/ai-lab")) {
    return "nb-create-canvas";
  }
  if (
    clean.startsWith("/production") ||
    clean.startsWith("/quality") ||
    clean.startsWith("/ops") ||
    clean.startsWith("/publish")
  ) {
    return "nb-production-control";
  }
  if (clean.startsWith("/create") || clean.startsWith("/studio")) {
    return "nb-create-canvas";
  }
  if (clean.startsWith("/market") || clean.startsWith("/asset-fit") || clean.startsWith("/goods")) {
    return "nb-market-atelier";
  }
  if (
    clean.startsWith("/learn") ||
    clean.startsWith("/trace") ||
    clean.startsWith("/academy") ||
    clean.startsWith("/encyclopedia") ||
    clean.startsWith("/cliche")
  ) {
    return "nb-learn-academy";
  }
  if (clean.startsWith("/community") || clean.startsWith("/league") || clean.startsWith("/cafe")) {
    return "nb-community-plaza";
  }
  if (clean.startsWith("/showcase") || clean.startsWith("/collab")) {
    return "nb-showcase-premiere";
  }
  if (
    clean.startsWith("/devices") ||
    clean.startsWith("/watch") ||
    clean.startsWith("/my-space") ||
    clean.startsWith("/me") ||
    clean.startsWith("/creator") ||
    clean.startsWith("/onboarding")
  ) {
    return "nb-manage-vault";
  }
  if (clean.startsWith("/play") || clean.startsWith("/fortune") || clean.startsWith("/cut-play")) {
    return "nb-play-fortune";
  }
  if (
    clean.startsWith("/pricing") ||
    clean.startsWith("/security") ||
    clean.startsWith("/accessibility") ||
    clean.startsWith("/trust") ||
    clean.startsWith("/terms") ||
    clean.startsWith("/privacy")
  ) {
    return "nb-trust-sanctuary";
  }

  if (clean.startsWith("/admin")) {
    return "nb-production-control";
  }

  return "nb-workflow-bridge";
}
