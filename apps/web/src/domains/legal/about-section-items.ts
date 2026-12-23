import { Layers, Scale, Sparkles, Wrench, type LucideIcon } from "lucide-react";

interface AboutNavItem {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly ko: { readonly label: string; readonly description: string };
  readonly en: { readonly label: string; readonly description: string };
  /** 하위 경로도 이 탭의 위치로 표시한다. */
  readonly includesDescendants?: boolean;
}

/** 소개의 네 화면. 이름표(AboutSectionNav)와 소개 첫 화면의 더보기가 함께 쓴다. */
export const ABOUT_ITEMS: readonly AboutNavItem[] = [
  {
    href: "/about",
    icon: Sparkles,
    ko: { label: "서비스 소개", description: "ToonStudio가 연결하는 창작 경험" },
    en: { label: "Service", description: "How ToonStudio connects creation" },
  },
  {
    href: "/about/workflow",
    icon: Layers,
    ko: { label: "웹툰 제작 과정", description: "기획부터 저장·연재까지" },
    en: { label: "Webtoon workflow", description: "From planning to saving and release" },
  },
  {
    href: "/about/technology",
    icon: Wrench,
    ko: { label: "기술과 신뢰", description: "브라우저 작업실을 만드는 기술" },
    en: { label: "Technology & trust", description: "Technology behind the browser studio" },
    includesDescendants: true,
  },
  {
    href: "/about/principles",
    icon: Scale,
    ko: { label: "제품 원칙", description: "창작 흐름과 권리, AI, 접근성의 기준" },
    en: { label: "Product principles", description: "Creative flow, rights, AI and accessibility" },
  },
];
