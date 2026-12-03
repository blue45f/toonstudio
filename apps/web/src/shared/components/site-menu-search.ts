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

const featured = (
  id: string,
  href: string,
  icon: SiteNavigationItem["icon"],
  ko: string,
  en: string,
  descKo: string,
  descEn: string,
  groupId = "grow",
): ExtraSiteMenuItem => ({
  id, href, icon, label: { ko, en }, description: { ko: descKo, en: descEn },
  kind: "reference", tier: "directory", audience: "public", groupId,
});

const FEATURED_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  featured("menu-integrations", "/integrations", Plug, "MCP · CLI · 스킬 · 로컬 GPU 연동", "MCP, CLI, Skills & Local GPU", "Claude·Cursor·Antigravity MCP, toonstudio-creator 스킬, CLI, Ollama 로컬 AI, 파일 왕복 안내", "Claude/Cursor/Antigravity MCP, Agent Skills, CLI, local Ollama AI and file roundtrip specs"),
  featured("menu-devices", "/devices", Smartphone, "보조 기기 · 유휴 PC GPU 허브", "Multi-device & idle GPU hub", "태블릿, QR 팔레트, 풋 페달, MIDI 다이얼, E-Ink 교정 및 홈 GPU 연동 점검", "Connect tablets, QR palettes, foot pedals, MIDI dials, E-Ink and local GPU readiness", "create"),
  featured("menu-watch", "/watch", Watch, "스마트워치 컴패니언", "Smartwatch companion", "크라운 브러시·줌 다이얼, 3초 콘티 패드, 1탭 Undo, 보이스 말풍선", "Digital crown brush/zoom dial, 3-second thumbnail pad, one-tap undo and voice balloons", "create"),
  featured("menu-infrastructure", "/about/technology/infrastructure", Network, "분산 · 무료 인프라 구성도", "Distributed & free infra blueprint", "Cloudflare 엣지, 서울 원점, 무료 AI 워터폴과 무과금 안전핀 아키텍처", "Cloudflare edge, Seoul origin, free AI waterfall and zero-overage safety architecture"),
  featured("menu-benchmarks-hub", "/about/technology/benchmarks", BarChart3, "5대 기술 · 세부 벤치마크 허브", "5-domain granular benchmarks", "브러시, 필터, 협업·가상 오피스, 3D/CAD, AI 보조·저작권 실측 비교", "Granular comparisons across brushes, filters, collab, 3D/CAD and AI assist"),
  featured("menu-3d-benchmarks", "/about/technology/3d-benchmarks", Cpu, "3D 서비스 19종 상호 비교", "3D peer benchmarks (19 tools)", "웹툰·창작 3D 보조, 포즈, 배경 스테이징, AI 3D 서비스 19종 상호 비교", "Interactive peer comparison across 19 webtoon 3D assist, posing and staging services"),
  featured("menu-ai-benchmarks", "/about/technology/ai-benchmarks", BarChart3, "AI 보조·생성 9종 상호 비교", "AI peer benchmarks (9 tools)", "웹툰·창작 AI 보조 및 생성 서비스 9종 상호 비교 벤치마크", "Peer comparison across 9 webtoon and creative AI services"),
  featured("menu-collab-benchmarks", "/about/technology/collab-benchmarks", BarChart3, "협업·리뷰 7종 상호 비교", "Collab peer benchmarks (7 tools)", "웹툰·미디어 실시간 협업 및 검수 서비스 7종 상호 비교", "Peer comparison across 7 realtime webtoon and media collaboration services"),
  featured("menu-market-benchmarks", "/about/technology/market-benchmarks", BarChart3, "소재 마켓 8종 상호 비교", "Market peer benchmarks (8 tools)", "웹툰·3D 소재 마켓플레이스 8종 라이선스·호환성 상호 비교", "Peer comparison across 8 webtoon and 3D asset marketplaces"),
  featured("menu-virtual-office-benchmarks", "/about/technology/virtual-office-benchmarks", BarChart3, "가상 오피스 6종 상호 비교", "Virtual office benchmarks (6 tools)", "가상 오피스·공간 협업 서비스 6종 실시간 원고 연동 비교", "Peer comparison across 6 virtual office and spatial collaboration tools"),
  featured("menu-story-benchmarks", "/about/technology/story-benchmarks", BarChart3, "스토리·세계관·콘티 9종 비교", "Story & lore benchmarks (9 tools)", "Plottr·Campfire·World Anvil·NovelCrafter·Scrivener·Obsidian·Boords·Tooning 비교", "Peer comparison across 9 story planning, world bible and storyboard services"),
  featured("menu-lettering-benchmarks", "/about/technology/lettering-benchmarks", BarChart3, "식자·SFX·현지화 8종 비교", "Lettering & L10n benchmarks (8 tools)", "CSP·Photoshop·InDesign·Canva·Affinity·MediBang·Procreate 식자·현지화 비교", "Peer comparison across 8 comic lettering, SFX and localization suites"),
  featured("menu-publish-benchmarks", "/about/technology/publish-benchmarks", BarChart3, "출판·슬라이싱·권리 7종 비교", "Publish & Rights BOM benchmarks (7 tools)", "Croppy·CSP·Photoshop·연재 콘솔·C2PA·Notion QA 출고·Rights BOM 비교", "Peer comparison across 7 publishing preflight, auto-slicing and provenance tools"),
  featured("menu-runtime-benchmarks", "/about/technology/runtime-benchmarks", Cpu, "성능·오프라인·로컬 GPU 8종 비교", "Runtime & local GPU benchmarks (8 tools)", "WASM64·WebGPU·OPFS·Ollama 로컬 GPU 기준 네이티브/웹 8종 비교", "Peer comparison across 8 runtime performance, offline and local GPU stacks"),
  featured("menu-monetization-benchmarks", "/about/technology/monetization-benchmarks", BarChart3, "수익화·수수료·IP 8종 비교", "Monetization & IP benchmarks (8 tools)", "Postype·Patreon·FANBOX·Gumroad·ACON3D·BOOTH·Webtoon Canvas 비교", "Peer comparison across 8 creator monetization, fee and IP dealroom ecosystems"),
  featured("menu-automation-benchmarks", "/about/technology/automation-benchmarks", BarChart3, "제작자 자동화 7종 비교", "Creator automation benchmarks (7 tools)", "Tooning AI·Dashtoon·ComicAI·Lore Machine·StoryboardHero·CSP Auto Action 비교", "Peer comparison across 7 storyboard autopilot and production automation suites"),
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
