import {
  BarChart3,
  Cpu,
  LifeBuoy,
  Network,
  Plug,
  Search,
  Smartphone,
  Users,
  Watch,
} from "lucide-react";

import { resolveNavigationOrder, type SiteNavigationItem } from "./site-navigation";
import { CORE_SURFACE_QUICK_LINKS } from "./workspace/page-role-journey-map";

const canonicalDestinations = resolveNavigationOrder();
const canonicalHrefs = new Set(canonicalDestinations.map((item) => item.href));

type ExtraSiteMenuItem = SiteNavigationItem & { readonly groupId: string };

const FEATURED_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  {
    id: "menu-integrations",
    href: "/integrations",
    icon: Plug,
    label: { ko: "MCP · CLI · 스킬 · 로컬 GPU 연동", en: "MCP, CLI, Skills & Local GPU" },
    description: {
      ko: "Claude·Cursor·Antigravity MCP, toonstudio-creator 스킬, CLI, Ollama 로컬 AI, 파일 왕복 안내",
      en: "Claude/Cursor/Antigravity MCP, Agent Skills, CLI, local Ollama AI and file roundtrip specs",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-devices",
    href: "/devices",
    icon: Smartphone,
    label: { ko: "보조 기기 · 유휴 PC GPU 허브", en: "Multi-device & idle GPU hub" },
    description: {
      ko: "태블릿, QR 팔레트, 풋 페달, MIDI 다이얼, E-Ink 교정 및 홈 GPU 연동 점검",
      en: "Connect tablets, QR palettes, foot pedals, MIDI dials, E-Ink and local GPU readiness",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "create",
  },
  {
    id: "menu-watch",
    href: "/watch",
    icon: Watch,
    label: { ko: "스마트워치 컴패니언", en: "Smartwatch companion" },
    description: {
      ko: "크라운 브러시·줌 다이얼, 3초 콘티 패드, 1탭 Undo, 보이스 말풍선",
      en: "Digital crown brush/zoom dial, 3-second thumbnail pad, one-tap undo and voice balloons",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "create",
  },
  {
    id: "menu-infrastructure",
    href: "/about/technology/infrastructure",
    icon: Network,
    label: { ko: "분산 · 무료 인프라 구성도", en: "Distributed & free infra blueprint" },
    description: {
      ko: "Cloudflare 엣지, 서울 원점, 무료 AI 워터폴과 무과금 안전핀 아키텍처",
      en: "Cloudflare edge, Seoul origin, free AI waterfall and zero-overage safety architecture",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-benchmarks-hub",
    href: "/about/technology/benchmarks",
    icon: BarChart3,
    label: { ko: "5대 기술 · 세부 벤치마크 허브", en: "5-domain granular benchmarks" },
    description: {
      ko: "브러시, 필터, 협업·가상 오피스, 3D/CAD, AI 보조·저작권 실측 비교",
      en: "Granular comparisons across brushes, filters, collab, 3D/CAD and AI assist",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-3d-benchmarks",
    href: "/about/technology/3d-benchmarks",
    icon: Cpu,
    label: { ko: "3D 서비스 19종 상호 비교", en: "3D peer benchmarks (19 tools)" },
    description: {
      ko: "웹툰·창작 3D 보조, 포즈, 배경 스테이징, AI 3D 서비스 19종 상호 비교",
      en: "Interactive peer comparison across 19 webtoon 3D assist, posing and staging services",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-ai-benchmarks",
    href: "/about/technology/ai-benchmarks",
    icon: BarChart3,
    label: { ko: "AI 보조·생성 9종 상호 비교", en: "AI peer benchmarks (9 tools)" },
    description: {
      ko: "웹툰·창작 AI 보조 및 생성 서비스 9종 상호 비교 벤치마크",
      en: "Peer comparison across 9 webtoon and creative AI services",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-collab-benchmarks",
    href: "/about/technology/collab-benchmarks",
    icon: BarChart3,
    label: { ko: "협업·리뷰 7종 상호 비교", en: "Collab peer benchmarks (7 tools)" },
    description: {
      ko: "웹툰·미디어 실시간 협업 및 검수 서비스 7종 상호 비교",
      en: "Peer comparison across 7 realtime webtoon and media collaboration services",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-market-benchmarks",
    href: "/about/technology/market-benchmarks",
    icon: BarChart3,
    label: { ko: "소재 마켓 8종 상호 비교", en: "Market peer benchmarks (8 tools)" },
    description: {
      ko: "웹툰·3D 소재 마켓플레이스 8종 라이선스·호환성 상호 비교",
      en: "Peer comparison across 8 webtoon and 3D asset marketplaces",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
  {
    id: "menu-virtual-office-benchmarks",
    href: "/about/technology/virtual-office-benchmarks",
    icon: BarChart3,
    label: { ko: "가상 오피스 6종 상호 비교", en: "Virtual office benchmarks (6 tools)" },
    description: {
      ko: "가상 오피스·공간 협업 서비스 6종 실시간 원고 연동 비교",
      en: "Peer comparison across 6 virtual office and spatial collaboration tools",
    },
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: "grow",
  },
];

const CORE_EXTRA_DESTINATIONS: readonly ExtraSiteMenuItem[] =
  CORE_SURFACE_QUICK_LINKS.filter((item) => !canonicalHrefs.has(item.href)).map((item) => ({
    id: `menu-${item.href}`,
    href: item.href,
    label: { ko: item.labelKo, en: item.labelEn },
    description: { ko: item.reasonKo, en: item.reasonEn },
    icon: item.href === "/studio/support" ? LifeBuoy : item.href === "/research/materials" ? Search : Users,
    kind: "reference",
    tier: "directory",
    audience: "public",
    groupId: item.href === "/studio/support" ? "personal" : "grow",
  }));

/** 기존 보조 바로가기와 핵심 기술·연동·기기 페이지를 전체 메뉴와 검색에 빠짐없이 노출한다. */
export const EXTRA_SITE_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  ...CORE_EXTRA_DESTINATIONS,
  ...FEATURED_MENU_DESTINATIONS.filter(
    (item) => !canonicalHrefs.has(item.href) && !CORE_EXTRA_DESTINATIONS.some((core) => core.href === item.href),
  ),
];

/** 정본 목적지에서 검색하므로 메뉴를 접거나 페이지로 나눠도 기능이 누락되지 않는다. */
export function searchSiteMenu(query: string): readonly SiteNavigationItem[] {
  const terms = query.normalize("NFKC").trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  if (!terms.length) return [];
  return [...canonicalDestinations, ...EXTRA_SITE_MENU_DESTINATIONS].filter((item) => {
    const text = [item.label.ko, item.label.en, item.description.ko, item.description.en, item.href]
      .join(" ").normalize("NFKC").toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
