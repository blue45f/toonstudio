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
  featured("menu-integrations", "/integrations", Plug, "외부 도구 연결", "Connect other tools", "AI 도우미(MCP)·명령줄(CLI)·내 PC의 AI(Ollama)와 원고 주고받기", "Work with AI assistants (MCP), the command line (CLI) and on-device AI (Ollama)"),
  featured("menu-devices", "/devices", Smartphone, "보조 기기 연결", "Companion devices", "태블릿·QR 팔레트·페달·MIDI 다이얼·전자잉크 화면을 작업 도구로", "Use tablets, QR palettes, pedals, MIDI dials and e-ink screens as tools", "create"),
  featured("menu-watch", "/watch", Watch, "스마트워치 연결", "Smartwatch", "워치 크라운으로 브러시·확대 조절, 손목에서 실행 취소", "Adjust brush and zoom with the crown, undo from your wrist", "create"),
];

/**
 * 기술 비교·인프라 문서는 일반 메뉴 묶음에 늘어놓지 않는다. '제작 기술'(/about/technology) 한 줄에서
 * 들어가 그 화면 안에서 닿고, 메뉴 검색과 사이트맵에서도 그대로 찾을 수 있다.
 */
export const SEARCH_ONLY_SITE_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  featured("menu-infrastructure", "/about/technology/infrastructure", Network, "서비스 구성도", "Service architecture", "서버·저장소·AI 호출이 어디서 돌아가는지", "Where servers, storage and AI calls run"),
  featured("menu-benchmarks-hub", "/about/technology/benchmarks", BarChart3, "기술 비교 자료", "Technical comparisons", "브러시·필터·협업·3D·AI 보조 비교 벤치마크", "Benchmarks for brushes, filters, collaboration, 3D and AI assist"),
  featured("menu-3d-benchmarks", "/about/technology/3d-benchmarks", Cpu, "3D 도구 비교", "3D tool comparison", "포즈·배경 배치·3D 보조 도구 비교 벤치마크", "Benchmarks for posing, staging and 3D assist tools"),
  featured("menu-ai-benchmarks", "/about/technology/ai-benchmarks", BarChart3, "AI 보조 도구 비교", "AI assist comparison", "창작 AI 보조·생성 도구 비교 벤치마크", "Benchmarks for creative AI assist and generation tools"),
  featured("menu-collab-benchmarks", "/about/technology/collab-benchmarks", BarChart3, "협업·검수 도구 비교", "Collaboration comparison", "실시간 협업·검수 도구 비교 벤치마크", "Benchmarks for realtime collaboration and review tools"),
  featured("menu-market-benchmarks", "/about/technology/market-benchmarks", BarChart3, "소재 마켓 비교", "Asset market comparison", "소재 마켓의 라이선스·호환성 비교 벤치마크", "Benchmarks for asset market licensing and compatibility"),
  featured("menu-virtual-office-benchmarks", "/about/technology/virtual-office-benchmarks", BarChart3, "가상 오피스 비교", "Virtual office comparison", "공간 협업 도구 비교 벤치마크", "Benchmarks for spatial collaboration tools"),
  featured("menu-story-benchmarks", "/about/technology/story-benchmarks", BarChart3, "이야기·콘티 도구 비교", "Story tool comparison", "이야기 구성·세계관·콘티 도구 비교 벤치마크", "Benchmarks for story planning, world-building and storyboard tools"),
  featured("menu-lettering-benchmarks", "/about/technology/lettering-benchmarks", BarChart3, "식자·번역 도구 비교", "Lettering comparison", "식자·효과음·번역 도구 비교 벤치마크", "Benchmarks for lettering, sound effects and translation tools"),
  featured("menu-publish-benchmarks", "/about/technology/publish-benchmarks", BarChart3, "출판·내보내기 도구 비교", "Publishing comparison", "출판 전 점검·자르기·출처 표기 도구 비교 벤치마크", "Benchmarks for preflight, slicing and provenance tools"),
  featured("menu-runtime-benchmarks", "/about/technology/runtime-benchmarks", Cpu, "성능·오프라인 비교", "Performance comparison", "브라우저 성능·오프라인·내 PC GPU 비교 벤치마크", "Benchmarks for browser performance, offline use and local GPU"),
  featured("menu-monetization-benchmarks", "/about/technology/monetization-benchmarks", BarChart3, "수익화 플랫폼 비교", "Monetization comparison", "후원·판매·수수료 비교 벤치마크", "Benchmarks for memberships, sales and fees"),
  featured("menu-automation-benchmarks", "/about/technology/automation-benchmarks", BarChart3, "제작 자동화 비교", "Automation comparison", "콘티·제작 자동화 도구 비교 벤치마크", "Benchmarks for storyboard and production automation tools"),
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

/** 기존 보조 바로가기와 연동·기기 페이지를 전체 메뉴와 검색에 노출한다(기술 비교 문서는 검색에만). */
export const EXTRA_SITE_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  ...CORE_EXTRA_DESTINATIONS,
  ...FEATURED_MENU_DESTINATIONS.filter(
    (item) => !canonicalHrefs.has(item.href) && !CORE_EXTRA_DESTINATIONS.some((core) => core.href === item.href),
  ),
];

const searchDestinations = [...canonicalDestinations, ...EXTRA_SITE_MENU_DESTINATIONS, ...SEARCH_ONLY_SITE_MENU_DESTINATIONS];
const referenceHrefs = new Set(SEARCH_ONLY_SITE_MENU_DESTINATIONS.map((item) => item.href));
const normalizeSearch = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");

/** Keep all matches, but put an exact destination and everyday task names ahead of incidental text. */
export function searchSiteMenu(query: string): readonly SiteNavigationItem[] {
  const normalized = normalizeSearch(query);
  if (!normalized) return [];
  const terms = normalized.split(" ");
  return searchDestinations.flatMap((item) => {
    const labels = [item.label.ko, item.label.en].map(normalizeSearch);
    const href = normalizeSearch(item.href);
    const text = [...labels, item.description.ko, item.description.en, href].map(normalizeSearch).join(" ");
    if (!terms.every((term) => text.includes(term))) return [];
    const labelMatch = labels.some((label) => terms.every((term) => label.includes(term)));
    const priority = href === normalized ? 0
      : labels.includes(normalized) ? 1
      : labelMatch ? (referenceHrefs.has(item.href) ? 3 : 2)
      : referenceHrefs.has(item.href) ? 5 : 4;
    return [{ item, priority }];
  }).sort((a, b) => a.priority - b.priority).map(({ item }) => item);
}
