
export type ProductLocale = "ko" | "en";

export interface ProductIdentityCopy {
  readonly brand: string;
  readonly category: string;
  readonly headline: readonly [string, string];
  readonly description: string;
  readonly promise: string;
  readonly seoTitle: string;
  readonly seoDescription: string;
}

export const PRODUCT_IDENTITY = {
  ko: {
    brand: "툰스튜디오",
    category: "브라우저 웹툰 작업실",
    headline: ["첫 컷부터", "연재까지."],
    description: "콘티를 짜고 3D로 구도를 잡아 웹툰을 그려 보세요. 팀과 함께 원고를 검수·승인하고 다음 화 마감까지 챙길 수 있어요.",
    promise: "그리던 원고는 내 작업에서, 회차별 마감은 연재 관리에서 확인하세요.",
    seoTitle: "툰스튜디오 · 웹툰 제작과 연재 관리",
    seoDescription: "현재 베타·파일럿 운영 중이에요. 첫 컷부터 연재까지, 툰스튜디오에서 콘티와 2D 작화, 3D 배경으로 웹툰을 만드세요. 원고 검수·승인과 내보내기, 회차별 마감도 브라우저에서 관리할 수 있어요.",
  },
  en: {
    brand: "ToonStudio",
    category: "Webtoon studio in your browser",
    headline: ["From sketch", "to series."],
    description: "Plan the panels, frame a scene in 3D and draw your webtoon. Review pages with your team and keep track of the next deadline.",
    promise: "Return to your pages in My work. Check episode deadlines in Manage series.",
    seoTitle: "ToonStudio · Create webtoons and manage your series",
    seoDescription: "From sketch to series. Plan panels, draw your webtoon and frame scenes in 3D. Review pages with your team, export episodes and track deadlines in your browser.",
  },
} as const satisfies Record<ProductLocale, ProductIdentityCopy>;

export interface ProductStartDestination {
  readonly id: "plan" | "draw" | "three-d" | "assets" | "collaborate" | "publish";
  readonly href: string;
  readonly label: Readonly<Record<ProductLocale, string>>;
  readonly description: Readonly<Record<ProductLocale, string>>;
}

export const PRODUCT_START_DESTINATIONS = [
  {
    id: "plan",
    href: "/story-lab",
    label: { ko: "기획 시작", en: "Start planning" },
    description: { ko: "작품 설정과 캐릭터, 시즌, 대본을 정리해요.", en: "Shape the world, characters, season and script." },
  },
  {
    id: "draw",
    href: "/create",
    label: { ko: "웹툰 그리기", en: "Draw a webtoon" },
    description: { ko: "콘티, 선화, 채색, 컷, 말풍선을 직접 만들어요.", en: "Create storyboards, line art, color, panels and balloons." },
  },
  {
    id: "three-d",
    href: "/studio/bg3d",
    label: { ko: "3D 배경", en: "3D backgrounds" },
    description: { ko: "캐릭터 포즈와 배경, 소품, 카메라 구도를 만들어요.", en: "Build poses, backgrounds, props and camera compositions." },
  },
  {
    id: "assets",
    href: "/studio/assets",
    label: { ko: "작품 재료", en: "Project assets" },
    description: { ko: "브러시, 배경, 캐릭터, 폰트와 사용 권리를 관리해요.", en: "Manage brushes, backgrounds, characters, fonts and rights." },
  },
  {
    id: "collaborate",
    href: "/production",
    label: { ko: "연재 관리", en: "Manage series" },
    description: { ko: "회차마다 마감과 담당자를 정하고 수정 요청을 확인해요.", en: "Set deadlines, assign each episode and track revisions." },
  },
  {
    id: "publish",
    href: "/studio/publish",
    label: { ko: "검수·내보내기", en: "Review & export" },
    description: { ko: "원고를 파일로 받거나 회차 게시를 준비해요.", en: "Download artwork or prepare an episode for publishing." },
  },
] as const satisfies readonly ProductStartDestination[];

export type ProductStartDestinationId = (typeof PRODUCT_START_DESTINATIONS)[number]["id"];

export function resolveProductLocale(language: string): ProductLocale {
  return language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
}
