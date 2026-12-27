import { canonicalSitePath } from "@/shared/lib/site-route-authority";

export type CreationJourneyGroupId = "draw" | "series-team" | "assets-learn";

export interface CreationJourneyGroupMeta {
  readonly id: CreationJourneyGroupId;
  readonly koLabel: string;
  readonly enLabel: string;
  readonly koSummary: string;
  readonly enSummary: string;
  readonly domain: "draw" | "collab" | "market";
  readonly siteGroupIds: readonly string[];
}

export interface CreationJourneyExploreLink {
  readonly href: string;
  readonly groupId: CreationJourneyGroupId;
  readonly koLabel: string;
  readonly enLabel: string;
}

/** 모바일 서랍·작업실·문맥 서브내비·다음 이동이 공유하는 3대 창작 여정 그룹 정본. */
export const CREATION_JOURNEY_GROUPS: readonly CreationJourneyGroupMeta[] = Object.freeze([
  {
    id: "draw",
    koLabel: "그리기",
    enLabel: "Draw",
    koSummary: "원고·컷·3D",
    enSummary: "Pages, panels & 3D",
    domain: "draw",
    siteGroupIds: Object.freeze(["create", "stage3d"]),
  },
  {
    id: "series-team",
    koLabel: "연재/팀",
    enLabel: "Series & Team",
    koSummary: "검수·협업·홍보",
    enSummary: "Review, team & share",
    domain: "collab",
    siteGroupIds: Object.freeze(["publish", "connect"]),
  },
  {
    id: "assets-learn",
    koLabel: "소재/배움",
    enLabel: "Assets & Learn",
    koSummary: "소재·탐색·학습",
    enSummary: "Assets, explore & learn",
    domain: "market",
    siteGroupIds: Object.freeze(["grow", "discover"]),
  },
]);

const GROUP_BY_ID: Readonly<Record<CreationJourneyGroupId, CreationJourneyGroupMeta>> = {
  draw: CREATION_JOURNEY_GROUPS[0]!,
  "series-team": CREATION_JOURNEY_GROUPS[1]!,
  "assets-learn": CREATION_JOURNEY_GROUPS[2]!,
};

const GROUP_ORDER: Readonly<Record<CreationJourneyGroupId, number>> = {
  draw: 0,
  "series-team": 1,
  "assets-learn": 2,
};

/**
 * 전체 메뉴(SiteMenuDestinations)에 중복되지 않는 보조·실험실·기술 비교 정본 경로.
 * 모바일 서랍의 닫힌 단일 깊이 <details>(더 둘러보기)에서만 노출한다.
 */
export const CREATION_JOURNEY_EXPLORE_MORE_LINKS: readonly CreationJourneyExploreLink[] = Object.freeze([
  { href: "/studio/ai-lab", groupId: "draw", koLabel: "AI 창작 실험실", enLabel: "AI Creative Lab" },
  { href: "/studio/versions", groupId: "draw", koLabel: "변경 기록 · 복구", enLabel: "Version history" },
  { href: "/brand-film", groupId: "series-team", koLabel: "브랜드 필름", enLabel: "Brand film" },
  { href: "/promo-library", groupId: "series-team", koLabel: "홍보 영상 자료실", enLabel: "Promo video library" },
  { href: "/product-tour", groupId: "assets-learn", koLabel: "제품 투어", enLabel: "Product tour" },
  { href: "/about/technology/benchmarks", groupId: "assets-learn", koLabel: "기술 비교 자료", enLabel: "Technical benchmarks" },
]);

const SERIES_TEAM_PREFIXES: readonly string[] = [
  "/production",
  "/publish",
  "/team",
  "/collaborate",
  "/community",
  "/showcase",
  "/reviews",
  "/opportunities",
  "/character-chat",
  "/promo-library",
  "/brand-film",
  "/cuts/rewards",
  "/studio/publish",
  "/studio/growth",
  "/studio/review",
  "/studio/projects",
  "/studio/share",
  "/studio/present",
];

const ASSETS_LEARN_PREFIXES: readonly string[] = [
  "/market",
  "/research",
  "/learn",
  "/insights",
  "/about/technology",
  "/product-tour",
  "/discover",
  "/explore",
  "/ranking",
  "/calendar",
  "/recommend",
  "/search",
  "/library",
  "/my",
  "/authors",
  "/author",
  "/title",
  "/tags",
  "/news",
  "/guide",
  "/compare",
  "/random",
  "/references",
  "/now",
  "/play",
  "/fortune",
  "/sitemap",
  "/studio/brushes",
];

const DRAW_PREFIXES: readonly string[] = [
  "/studio",
  "/create",
  "/story-lab",
  "/cuts/studio",
  "/make",
  "/shaper",
  "/brush-lab",
  "/home",
];

const AUXILIARY_LAB_PREFIXES: readonly string[] = [
  "/studio/ai-lab",
  "/studio/generate",
  "/studio/ai-runtime",
  "/studio/jobs",
  "/studio/versions",
  "/studio/ai-settings",
  "/studio/growth",
  "/studio/present",
  "/cuts/rewards",
  "/brand-film",
  "/product-tour",
  "/promo-library",
  "/about/technology",
  "/integrations",
  "/devices",
  "/watch",
  "/settings/ai",
  "/play",
  "/fortune",
  "/now",
];

const matchesPrefix = (path: string, prefix: string): boolean =>
  path === prefix || path.startsWith(`${prefix}/`);

const normalizePathWithoutQuery = (rawHref: string): string => {
  const withoutHash = rawHref.split("#")[0] ?? "/";
  const withoutQuery = withoutHash.split("?")[0] ?? "/";
  return canonicalSitePath(withoutQuery || "/");
};

export function resolveCreationJourneyGroupMeta(id: CreationJourneyGroupId): CreationJourneyGroupMeta {
  return GROUP_BY_ID[id];
}

/** 경로를 3대 창작 여정 그룹(그리기 · 연재/팀 · 소재/배움)으로 분류한다. */
export function resolveCreationJourneyGroupIdForPath(pathname: string): CreationJourneyGroupId | null {
  const path = normalizePathWithoutQuery(pathname);
  if (path === "/") return "draw";
  if (path === "/studio/support" || path === "/studio/ai-settings") return null;
  if (SERIES_TEAM_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) return "series-team";
  if (path === "/cuts") return "series-team";
  if (ASSETS_LEARN_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) return "assets-learn";
  if (DRAW_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) return "draw";
  return null;
}

function isAuxiliaryJourneyPath(href: string): boolean {
  const path = normalizePathWithoutQuery(href);
  return AUXILIARY_LAB_PREFIXES.some((prefix) => matchesPrefix(path, prefix));
}

/** 항목을 3대 여정 순서(그리기 → 연재/팀 → 소재/배움)로 안정 정렬한다. */
export function sortItemsByCreationJourney<T extends { readonly href: string }>(
  items: readonly T[],
  fallbackGroupId: CreationJourneyGroupId = "assets-learn",
): readonly { readonly item: T; readonly groupId: CreationJourneyGroupId }[] {
  return items
    .map((item, index) => ({
      item,
      index,
      groupId: resolveCreationJourneyGroupIdForPath(item.href) ?? fallbackGroupId,
    }))
    .sort((left, right) => GROUP_ORDER[left.groupId] - GROUP_ORDER[right.groupId] || left.index - right.index)
    .map(({ item, groupId }) => ({ item, groupId }));
}

/** 핵심 여정 이동 링크와 보조·실험실 이동 링크를 분리한다. */
export function splitJourneyPrimaryAndAuxiliary<T extends { readonly href: string }>(
  items: readonly T[],
): { readonly primary: readonly T[]; readonly auxiliary: readonly T[] } {
  const primary: T[] = [];
  const auxiliary: T[] = [];
  for (const item of items) {
    if (isAuxiliaryJourneyPath(item.href)) auxiliary.push(item);
    else primary.push(item);
  }
  return { primary, auxiliary };
}
