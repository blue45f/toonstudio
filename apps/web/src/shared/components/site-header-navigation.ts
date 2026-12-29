import {
  Clapperboard, FileText, GraduationCap, Inbox, LayoutGrid, SlidersHorizontal, Store, UsersRound,
  type LucideIcon,
} from "lucide-react";

import {
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  TOONSTUDIO_PRIMARY_NAVIGATION,
  type SiteNavigationGroup,
  type SiteNavigationItem,
  type SiteNavigationText,
} from "./site-navigation";
import { isDiscoverPurposeRoute } from "./site-public-routes";
import { workspaceNavigationActiveId } from "./workspace/workspace-active-destination";

import { canonicalSitePath } from "@/shared/lib/site-route-authority";

/**
 * 데스크톱 헤더 1차 메뉴 5축 상시 고정(내 작업 · 소재 마켓 · 작품 찾기 · 커뮤니티 · 배우기)과 현재 구역 판정.
 * 주 이야기는 제작팀 협업·승인이다(2026-12-16 기획 결정 1-A·5): 내 작업 드롭다운은
 * 팀 협업·승인 그룹을 맨 위에 두고, 첫 항목은 어디서든 닿는 "나에게 온 승인 요청"이다.
 * 독자 탐색(작품 찾기)은 출고 후 발견 보조로 내리되 카탈로그·랭킹 자산은 그대로 둔다.
 */

export interface HeaderNavigationChild {
  readonly id: string;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly label: SiteNavigationText;
  readonly description: SiteNavigationText;
  readonly exact?: boolean;
}

export interface HeaderNavigationChildGroup {
  readonly id: string;
  readonly label: SiteNavigationText;
  readonly children: readonly HeaderNavigationChild[];
}

export interface HeaderPrimaryNavigationItem {
  readonly id: HeaderSectionId;
  readonly href: string;
  readonly label: SiteNavigationText;
  readonly description: SiteNavigationText;
  readonly exact?: boolean;
  readonly groups?: readonly HeaderNavigationChildGroup[];
}

export type HeaderSectionId = "studio" | "market" | "explore" | "community" | "learn";

const NAV_ITEMS = SITE_NAVIGATION_ITEMS;

function navGroup(id: string): SiteNavigationGroup {
  const group = SITE_NAVIGATION_GROUPS.find((entry) => entry.id === id);
  if (!group) throw new Error(`Unknown site navigation group: ${id}`);
  return group;
}

function childFromNavItem(
  item: SiteNavigationItem,
  overrides?: Partial<HeaderNavigationChild>,
): HeaderNavigationChild {
  return {
    id: item.id,
    href: item.href,
    icon: item.icon,
    label: item.label,
    description: item.description,
    ...(item.exact ? { exact: true } : null),
    ...overrides,
  };
}

function childrenFromNavGroup(groupId: string, itemIds: readonly string[]): HeaderNavigationChild[] {
  const group = navGroup(groupId);
  return itemIds.map((itemId) => {
    const found = group.items.find((entry) => entry.id === itemId);
    if (!found) throw new Error(`Navigation item "${itemId}" is not in group "${groupId}"`);
    return childFromNavItem(found);
  });
}

const HEADER_EXTRA_CHILDREN = {
  reviewInbox: {
    id: "header-review-inbox",
    href: "/production#review-inbox",
    icon: Inbox,
    label: { ko: "나에게 온 승인 요청", en: "Approvals for me" },
    description: { ko: "검토·승인 요청을 한곳에서 보기", en: "Review and approval requests in one place" },
  },
  teamPeople: {
    id: "header-team-people",
    href: "/team/people",
    icon: UsersRound,
    label: { ko: "팀·권한", en: "Team & roles" },
    description: { ko: "멤버 초대와 역할별 권한", en: "Invite members and manage roles" },
  },
  marketBrowse: {
    id: "header-market-browse",
    href: "/market/browse",
    icon: Store,
    label: { ko: "전체 소재 탐색", en: "Browse assets" },
    description: { ko: "브러시·3D·배경 소재 찾기", en: "Find brushes, 3D and backgrounds" },
  },
  marketFit: {
    id: "header-market-fit",
    href: "/market/fit",
    icon: SlidersHorizontal,
    label: { ko: "원고 위 소재 시험", en: "Try assets on a page" },
    description: { ko: "받기 전에 내 원고에 올려 확인", en: "Preview assets on your page first" },
  },
  exploreGenres: {
    id: "header-explore-genres",
    href: "/explore",
    icon: LayoutGrid,
    label: { ko: "장르", en: "Genres" },
    description: { ko: "장르·태그로 작품 찾기", en: "Find works by genre and tag" },
  },
  exploreCuts: {
    id: "header-explore-cuts",
    href: "/cuts",
    icon: Clapperboard,
    label: { ko: "컷츠", en: "Cuts" },
    description: { ko: "세로 컷으로 작품 발견", en: "Find works via vertical cuts" },
  },
  learnManual: {
    id: "header-learn-manual",
    href: "/studio/manual",
    icon: FileText,
    label: { ko: "스튜디오 매뉴얼 · 가이드", en: "Studio manual & guide" },
    description: { ko: "웹툰 공정과 도구 사용법", en: "Workflow and tool reference" },
  },
  learnClassroom: {
    id: "header-learn-classroom",
    href: "/learn/classroom",
    icon: GraduationCap,
    label: { ko: "클래스룸", en: "Classroom" },
    description: { ko: "단계별 창작 강좌", en: "Step-by-step creator courses" },
  },
} as const satisfies Record<string, HeaderNavigationChild>;

const GROUP_TEXT = {
  make: { ko: "원고 · 3D 제작", en: "Manuscript & 3D" },
  together: { ko: "팀 협업 · 승인", en: "Team review & approval" },
  market: { ko: "소재 · 리서치", en: "Assets & Research" },
  find: { ko: "출고 후 독자 발견", en: "Reader discovery" },
  share: { ko: "나누기", en: "Share" },
  study: { ko: "배우기", en: "Study" },
} as const satisfies Record<string, SiteNavigationText>;

/** 데스크톱 1차 GNB 5축 상시 고정: 내 작업 · 소재 마켓 · 작품 찾기 · 커뮤니티 · 배우기. */
export const HEADER_PRIMARY_NAVIGATION: readonly HeaderPrimaryNavigationItem[] = [
  {
    id: "studio",
    href: NAV_ITEMS.studio.href,
    label: NAV_ITEMS.studio.label,
    description: NAV_ITEMS.studio.description,
    groups: [
      {
        id: "together",
        label: GROUP_TEXT.together,
        children: [
          HEADER_EXTRA_CHILDREN.reviewInbox,
          childFromNavItem(NAV_ITEMS.production, { exact: undefined }),
          HEADER_EXTRA_CHILDREN.teamPeople,
          childFromNavItem(NAV_ITEMS.publish),
        ],
      },
      {
        id: "make",
        label: GROUP_TEXT.make,
        children: [
          ...childrenFromNavGroup("create", ["comic"]),
          ...childrenFromNavGroup("stage3d", ["bg3d", "shaper"]),
        ],
      },
    ],
  },
  {
    id: "market",
    href: NAV_ITEMS.market.href,
    label: NAV_ITEMS.market.label,
    description: NAV_ITEMS.market.description,
    groups: [
      {
        id: "market",
        label: GROUP_TEXT.market,
        children: [
          HEADER_EXTRA_CHILDREN.marketBrowse,
          HEADER_EXTRA_CHILDREN.marketFit,
          ...childrenFromNavGroup("grow", ["research", "insights"]),
        ],
      },
    ],
  },
  {
    id: "explore",
    href: NAV_ITEMS.explore.href,
    label: NAV_ITEMS.explore.label,
    description: NAV_ITEMS.explore.description,
    groups: [
      {
        id: "find",
        label: GROUP_TEXT.find,
        children: [
          HEADER_EXTRA_CHILDREN.exploreGenres,
          ...childrenFromNavGroup("discover", ["ranking", "calendar", "recommend"]),
          HEADER_EXTRA_CHILDREN.exploreCuts,
        ],
      },
    ],
  },
  {
    id: "community",
    href: NAV_ITEMS.community.href,
    label: NAV_ITEMS.community.label,
    description: NAV_ITEMS.community.description,
    groups: [
      {
        id: "share",
        label: GROUP_TEXT.share,
        children: [
          childFromNavItem(NAV_ITEMS.collaborate),
          childFromNavItem(NAV_ITEMS.reviews),
          childFromNavItem(NAV_ITEMS.gallery),
          childFromNavItem(NAV_ITEMS.opportunities),
        ],
      },
    ],
  },
  {
    id: "learn",
    href: NAV_ITEMS.learn.href,
    label: NAV_ITEMS.learn.label,
    description: NAV_ITEMS.learn.description,
    groups: [
      {
        id: "study",
        label: GROUP_TEXT.study,
        children: [
          HEADER_EXTRA_CHILDREN.learnManual,
          HEADER_EXTRA_CHILDREN.learnClassroom,
          childFromNavItem(NAV_ITEMS.technology),
          childFromNavItem(NAV_ITEMS.help),
        ],
      },
    ],
  },
];

export function headerNavigationChildren(item: HeaderPrimaryNavigationItem): readonly HeaderNavigationChild[] {
  return item.groups?.flatMap((group) => group.children) ?? [];
}

const STUDIO_PREFIXES = [
  "/studio", "/create", "/production", "/team", "/publish", "/publishing", "/creator", "/automation",
  "/creator-support", "/cuts/studio", "/make", "/brush-lab", "/shaper", "/music",
] as const;
const MARKET_PREFIXES = ["/market", "/asset-points", "/research", "/insights"] as const;
const LEARN_PREFIXES = ["/learn", "/help", "/guide", "/studio/manual", "/about/technology", "/developers", "/integrations", "/devices", "/watch"] as const;
const COMMUNITY_PREFIXES = [
  "/community", "/collaborate", "/reviews", "/showcase", "/pencafe",
  "/events", "/newsletter", "/character-chat", "/support-creators", "/opportunities",
] as const;
const MY_PURPOSE_PREFIXES = ["/my", "/me", "/library", "/notifications", "/messages", "/settings", "/memberships"] as const;

export const VIRTUAL_STUDIO_PATTERN = /^\/studio\/(?:space|p\/[^/]+\/space)(?:\/|$)/u;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function pathMatchesAny(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => matchesPrefix(pathname, prefix));
}

const HEADER_SECTION_BY_HREF: Readonly<Record<string, HeaderSectionId>> = Object.fromEntries(
  HEADER_PRIMARY_NAVIGATION.map((entry) => [entry.href, entry.id] as const),
);

/** 현재 경로가 속한 헤더 5축 중 하나를 우선순위로 단일 분류한다. */
export function headerSectionForPath(rawPathname: string): HeaderSectionId | null {
  const pathname = canonicalSitePath(rawPathname);
  if (pathMatchesAny(pathname, LEARN_PREFIXES)) return "learn";
  if (pathMatchesAny(pathname, MARKET_PREFIXES)) return "market";
  if (VIRTUAL_STUDIO_PATTERN.test(pathname) || pathMatchesAny(pathname, STUDIO_PREFIXES)) return "studio";
  if (pathMatchesAny(pathname, COMMUNITY_PREFIXES)) return "community";
  if (isDiscoverPurposeRoute(pathname) || matchesPrefix(pathname, "/cuts")) return "explore";
  return null;
}

export function purposeActive(pathname: string, href: string, exact?: boolean): boolean {
  // 페이지 안 앵커(예: 승인 요청 인박스)는 현재 위치를 차지하지 않는다. 부모 항목이 현재 위치다.
  if (href.includes("#")) return false;
  const section = HEADER_SECTION_BY_HREF[href];
  if (section) return headerSectionForPath(pathname) === section;
  const destination = TOONSTUDIO_PRIMARY_NAVIGATION.find((entry) => entry.href === href);
  if (destination) return workspaceNavigationActiveId(pathname) === destination.id;
  if (exact || href === "/") return pathname === href;
  if (href === "/my") return pathMatchesAny(pathname, MY_PURPOSE_PREFIXES);
  return matchesPrefix(pathname, href);
}
