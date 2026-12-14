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
    { id: "curation", ctaLabel: { ko: "간단한 캔버스", en: "Simple canvas" }, ctaHref: "/studio/canvas?uiMode=simple" },
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio" },
    { id: "recipe", ctaLabel: { ko: "3D 배경", en: "3D backgrounds" }, ctaHref: "/studio/3d" },
  ],
  "nb-planning-storylab": [
    { id: "curation", ctaLabel: { ko: "이야기 정리하기", en: "Plan a story" }, ctaHref: "/story-lab" },
    { id: "workflow", ctaLabel: { ko: "콘티 그리기", en: "Draw a storyboard" }, ctaHref: "/studio/new?lane=storyboard&start=storyboard" },
    { id: "recipe", ctaLabel: { ko: "연재 관리", en: "Manage series" }, ctaHref: "/production" },
  ],
  "nb-spatial-stage": [
    { id: "curation", ctaLabel: { ko: "3D 배경", en: "3D backgrounds" }, ctaHref: "/studio/3d" },
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio" },
    { id: "recipe", ctaLabel: { ko: "배경 소재", en: "Background assets" }, ctaHref: "/market" },
  ],
  "nb-production-control": [
    { id: "curation", ctaLabel: { ko: "예시 작품 둘러보기", en: "Explore the sample series" }, ctaHref: "/production/projects/sample-project/overview" },
    { id: "workflow", ctaLabel: { ko: "12화 원고 비교", en: "Compare episode 12 drafts" }, ctaHref: "/production/projects/sample-project/episodes/episode-12?roomView=compare" },
    { id: "recipe", ctaLabel: { ko: "검수·내보내기", en: "Review & export" }, ctaHref: "/studio/publish" },
  ],
  "nb-market-atelier": [
    { id: "curation", ctaLabel: { ko: "소재 고르기", en: "Browse materials" }, ctaHref: "/market/browse" },
    { id: "workflow", ctaLabel: { ko: "소재 맞춰 보기", en: "Try assets on a scene" }, ctaHref: "/market/fit" },
    { id: "recipe", ctaLabel: { ko: "산 소재", en: "My materials" }, ctaHref: "/market/library" },
  ],
  "nb-learn-academy": [
    { id: "curation", ctaLabel: { ko: "배우기", en: "Learn" }, ctaHref: "/learn" },
    { id: "workflow", ctaLabel: { ko: "캔버스에서 연습하기", en: "Practice on canvas" }, ctaHref: "/studio/canvas?uiMode=simple" },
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
    { id: "workflow", ctaLabel: { ko: "내 작업", en: "My work" }, ctaHref: "/studio" },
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

export { siteArtCardIdForPath } from "./site-art-routes";
