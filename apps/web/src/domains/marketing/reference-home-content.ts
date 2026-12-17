/**
 * 공개 홈(/)과 소개 페이지가 함께 쓰는 삽화 경로·서비스 소개 순서.
 * 모든 href는 실제 등록 라우트여야 한다(marketing-destinations.test).
 */
export const HOME_ART_ROOT = "/brand/illustrated-20260928";
const HOME_ATELIER_EDITORIAL_ROOT = "/brand/atelier-editorial";
const HOME_POSE_STUDIO_CARD_ART = `${HOME_ATELIER_EDITORIAL_ROOT}/pose-studio-character-card.webp`;
const HOME_CITY_OF_GRAY_PANEL_ART = `${HOME_ATELIER_EDITORIAL_ROOT}/city-of-gray-alley-panel.webp`;

export interface HomeLink {
  readonly href: string;
  readonly ko: string;
  readonly en: string;
}

export const HOME_EDITOR_FRAMES = ["canvas-noir", "project-romance", "city-of-gray-alley-panel", "project-crimson", "background-city"] as const;

/**
 * 서비스 소개의 정본 순서. /about 안내 카드 번호, 각 소개 페이지의 이전·다음이 모두 이 순서를 따른다.
 * (marketing-destinations.test가 순서를 확인한다.)
 */
export const ABOUT_JOURNEY = [
  { href: "/about", ko: "서비스 소개", en: "About ToonStudio" },
  { href: "/about/studio", ko: "작업실 둘러보기", en: "Tour the studio" },
  { href: "/about/workflow", ko: "웹툰 제작 과정", en: "Webtoon workflow" },
  { href: "/about/technology", ko: "기술과 신뢰", en: "Technology & trust" },
  { href: "/about/principles", ko: "제품 원칙", en: "Product principles" },
] as const satisfies readonly HomeLink[];

export type AboutJourneyHref = (typeof ABOUT_JOURNEY)[number]["href"];

/** 소개 페이지 이전·다음 카드의 한 줄 설명. 순서와 이름은 ABOUT_JOURNEY가 정한다. */
export const ABOUT_JOURNEY_DETAILS: Readonly<Record<AboutJourneyHref, { readonly ko: string; readonly en: string }>> = {
  "/about": { ko: "ToonStudio가 이어 주는 창작 흐름", en: "The connected creative flow at a glance" },
  "/about/studio": { ko: "작업실 화면 구성과 시작 동선", en: "How the studio screens fit together" },
  "/about/workflow": { ko: "기획부터 출고·독자 발견까지 다섯 단계", en: "Five stages from planning to reader discovery" },
  "/about/technology": { ko: "브라우저 작업실이 작품을 지키는 방식", en: "How the browser studio protects the work" },
  "/about/principles": { ko: "창작 흐름과 권리, AI, 접근성 기준", en: "Creative flow, rights, AI and accessibility" },
};

/**
 * 처음 방문·발표 시연 동선: 홈 → 서비스 소개 → 제품 투어 → 첫 작품 시작.
 * 각 단계 페이지 끝의 '다음' 버튼이 이 순서를 따른다(marketing-destinations.test).
 */
export const SERVICE_FLOW = [
  { id: "home", href: "/", ko: "홈", en: "Home" },
  { id: "about", href: "/about", ko: "서비스 소개", en: "About" },
  { id: "tour", href: "/product-tour", ko: "9분 18초 제품 투어", en: "9-minute 18-second tour" },
  { id: "start", href: "/create", ko: "첫 작품 시작", en: "Start creating" },
] as const satisfies readonly (HomeLink & { readonly id: string })[];

export type ServiceFlowStep = (typeof SERVICE_FLOW)[number]["id"];

export function homeArt(name: string, width: 320 | 640): string {
  if (name === "city-of-gray-alley-panel") {
    return HOME_CITY_OF_GRAY_PANEL_ART;
  }
  if (name === "pose-studio-character-card") {
    return HOME_POSE_STUDIO_CARD_ART;
  }
  return `${HOME_ART_ROOT}/${name}-${width}.webp`;
}
