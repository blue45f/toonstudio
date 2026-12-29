import {
  BarChart3,
  Cpu,
  LayoutPanelLeft,
  LifeBuoy,
  MessageCircle,
  Network,
  Search,
  Users,
} from "lucide-react";

import { drawingPanelHref, matchDrawingPanel } from "@/shared/navigation/drawing-intent";
import { choseongOf, isChoseongQuery } from "@/shared/lib/hangul";
import { CREATION_JOURNEY_EXPLORE_MORE_LINKS, resolveCreationJourneyGroupMeta } from "./creation-journey-groups";
import { HEADER_PRIMARY_NAVIGATION, headerNavigationChildren } from "./site-header-navigation";
import { type SiteNavigationItem } from "./site-navigation";
import { resolveNavigationOrder } from "./site-navigation-order";
import { SITE_TOOL_DESTINATIONS, siteTaskNames } from "./site-tool-catalog";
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

/** 자주 찾는 원고 도구만 펼침 목록에 싣고 나머지는 검색과 전체 목록에서 연다. */
const menuToolHrefs = new Set([
  "/studio/stories", "/studio/brushes", "/studio/animation", "/studio/character",
  "/studio/story-tools", "/studio/import", "/studio/assets/brushes/new",
  "/integrations", "/devices", "/watch",
]);

export const EXTRA_SITE_MENU_DESTINATIONS: readonly ExtraSiteMenuItem[] = [
  ...CORE_EXTRA_DESTINATIONS,
  ...SITE_TOOL_DESTINATIONS.filter((item) => menuToolHrefs.has(item.href) && !canonicalHrefs.has(item.href)),
];

export function supplementalMenuDestinations(groupId: string, includeReferences = false): readonly SiteNavigationItem[] {
  return [
    ...CORE_EXTRA_DESTINATIONS,
    ...SITE_TOOL_DESTINATIONS,
    ...(includeReferences ? SEARCH_ONLY_SITE_MENU_DESTINATIONS : []),
  ].filter((item) => item.groupId === groupId && !canonicalHrefs.has(item.href));
}

// 헤더와 모바일 보조 메뉴의 이름을 그대로 색인한다. 같은 경로의 다른 이름도 검색어로 보존한다.
const headerItems = HEADER_PRIMARY_NAVIGATION.flatMap(headerNavigationChildren);
const journeyItems = CREATION_JOURNEY_EXPLORE_MORE_LINKS.map((entry) => {
  const group = resolveCreationJourneyGroupMeta(entry.groupId);
  return featured(`journey-${entry.href}`, entry.href, Network, entry.koLabel, entry.enLabel, group.koSummary, group.enSummary);
});
const shortcutItems: readonly SiteNavigationItem[] = [
  ...headerItems.map((item): SiteNavigationItem => ({
    ...item, kind: "reference", tier: "directory", audience: "public",
  })),
  ...journeyItems,
];

/** 새 항목을 추가할 때 정본 링크가 우선한다. 보관함 등 검색 매개변수는 실제 별개 보기다. */
const byHref = new Map<string, SiteNavigationItem>();
for (const item of [...canonicalDestinations, ...CORE_EXTRA_DESTINATIONS, ...SITE_TOOL_DESTINATIONS, ...SEARCH_ONLY_SITE_MENU_DESTINATIONS, ...shortcutItems]) {
  if (!byHref.has(item.href)) byHref.set(item.href, item);
}
const referenceHrefs = new Set(SEARCH_ONLY_SITE_MENU_DESTINATIONS.map((item) => item.href));
const keywordsByHref = new Map(SITE_TOOL_DESTINATIONS.map((item) => [item.href, item.keywords] as const));
for (const item of shortcutItems) {
  if (byHref.get(item.href) === item) continue;
  keywordsByHref.set(item.href, [...(keywordsByHref.get(item.href) ?? []), item.label.ko, item.label.en]);
}
const normalizeSearch = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");

// 입력마다 모든 항목을 다시 분해하지 않는다. 초성은 NFKC로 호환 자모가 바뀌기 전에 얻는다.
const searchIndex = Array.from(byHref.values(), (item) => {
  const labels = [item.label.ko, item.label.en].map(normalizeSearch);
  const aliases = [...siteTaskNames(item.href), ...(keywordsByHref.get(item.href) ?? [])].map(normalizeSearch);
  const text = [...labels, ...aliases, item.description.ko, item.description.en, item.href].map(normalizeSearch).join(" ");
  const initials = (value: string) => choseongOf(value).replace(/\s+/gu, "");
  const words = (value: string) => new Set(value.split(/[^a-z0-9]+/u));
  return {
    item, labels, aliases, href: normalizeSearch(item.href), text,
    compact: text.replace(/\s+/gu, ""), initials: initials(text),
    labelInitials: labels.map(initials), aliasInitials: aliases.map(initials),
    words: words(text), labelWords: words(labels.join(" ")),
  };
});

// AI·IP 등은 Daily·Clip 중간의 두 글자를 찾지 않는다.
const SHORT_CODES = new Set(["ai", "ip", "api", "mcp", "psd", "pdf", "3d", "2d", "sdk", "png"]);

/** 주소와 작업명이 우선이다. 참고 문서는 경로를 직접 찾은 경우를 제외하고 제작 작업 뒤에 둔다. */
export function searchSiteMenu(query: string): readonly SiteNavigationItem[] {
  const raw = normalizeSearch(query);
  const normalized = raw.startsWith("/") ? raw : raw
    .replace(/[?!]+$/u, "")
    .replace(/(?:하고 싶(?:어요?|다|습니다)|하는 법|하려면|해 ?줘(?:요)?|해 주세요)$/u, "")
    .replace(/(?:고 싶(?:어요?|다|습니다)|는 법)$/u, "기")
    .trim();
  if (!normalized) return [];
  const terms = normalized.split(" ");
  const initials = isChoseongQuery(query) ? query.replace(/\s+/gu, "") : "";
  const compact = normalized.replace(/\s+/gu, "");
  const codes = terms.filter((term) => SHORT_CODES.has(term));
  return searchIndex.flatMap((entry) => {
    const { item, labels, aliases, href, text } = entry;
    if (!codes.every((code) => entry.words.has(code))) return [];
    if (initials ? !entry.initials.includes(initials)
      : !terms.every((term) => text.includes(term)) && !entry.compact.includes(compact)) return [];
    const labelMatch = initials ? entry.labelInitials.some((label) => label.includes(initials))
      : codes.every((code) => entry.labelWords.has(code)) && labels.some((label) => terms.every((term) => label.includes(term)));
    const taskMatch = initials ? entry.aliasInitials.includes(initials) : aliases.includes(normalized);
    const priority = href === normalized ? 0
      : labels.includes(normalized) ? 1
      : referenceHrefs.has(item.href) ? 5
      : labelMatch ? 2
      : taskMatch ? 3 : 4;
    return [{ item, priority }];
  }).sort((a, b) => a.priority - b.priority).map(({ item }) => item);
}

/** 명확한 조작 요청은 작업실 링크보다 먼저 둔다. 본래의 제작 화면도 계속 고를 수 있다. */
export function searchDrawingShortcut(query: string): SiteNavigationItem | null {
  const panel = matchDrawingPanel(query);
  if (!panel) return null;
  const bubble = panel === "bubble";
  return {
    id: `open-${panel}`, href: drawingPanelHref(panel), kind: "workspace", tier: "contextual", audience: "public",
    icon: bubble ? MessageCircle : LayoutPanelLeft,
    label: bubble ? { ko: "말풍선 넣기", en: "Add a speech bubble" } : { ko: "컷 넣기·나누기", en: "Add or split panels" },
    description: bubble
      ? { ko: "캔버스에서 모양과 대사 고르기", en: "Choose the shape and dialogue on canvas" }
      : { ko: "캔버스에서 컷 수와 배치 고르기", en: "Choose a panel layout on canvas" },
  };
}
