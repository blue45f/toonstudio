import {
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  type SiteNavigationAudience,
  type SiteNavigationGroup,
  type SiteNavigationItem,
  type SiteNavigationTier,
} from "./site-navigation";

/** 전체 목록과 검색을 열 때만 각 기능의 노출 순서를 계산한다. */
export interface SiteNavigationExposureContext {
  readonly signedIn: boolean;
  readonly hasTeam: boolean;
  readonly hasProject: boolean;
  readonly isSeller: boolean;
}

export const DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT: SiteNavigationExposureContext = Object.freeze({
  signedIn: true,
  hasTeam: true,
  hasProject: true,
  isSeller: true,
});

export const NAVIGATION_TIER_RANK: Readonly<Record<SiteNavigationTier, number>> = Object.freeze({
  primary: 0,
  contextual: 1,
  directory: 2,
});

function navigationAudienceSatisfied(
  audience: SiteNavigationAudience,
  context: SiteNavigationExposureContext,
): boolean {
  switch (audience) {
    case "public":
      return true;
    case "signed-in":
      return context.signedIn;
    case "team":
      return context.hasTeam;
    case "project":
      return context.hasProject;
  }
}

function isDirectorySurfaceContext(context: SiteNavigationExposureContext): boolean {
  return (
    context === DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT
    || (context.signedIn && context.hasTeam && context.hasProject && context.isSeller)
  );
}

export function effectiveNavigationTier(
  item: SiteNavigationItem,
  context: SiteNavigationExposureContext,
): SiteNavigationTier {
  if (item.tier === "directory") return "directory";
  if (isDirectorySurfaceContext(context)) {
    if (item.tier === "primary") return "primary";
    return item.kind === "destination" ? "primary" : "contextual";
  }
  if (!navigationAudienceSatisfied(item.audience, context)) return "directory";
  return item.tier;
}

const SITE_NAVIGATION_BY_ID: ReadonlyMap<string, SiteNavigationItem> = new Map(
  Object.values(SITE_NAVIGATION_ITEMS).map((item) => [item.id, item] as const),
);

function navigationItemById(id: string): SiteNavigationItem {
  const item = SITE_NAVIGATION_BY_ID.get(id);
  if (!item) throw new Error(`Unknown site navigation item: ${id}`);
  return item;
}

const DIRECTORY_TAIL_IDS: readonly string[] = Object.freeze([
  "workspace-home",
  "library",
  "me",
  "notifications",
  "settings",
  "help",
  "workspace-hub",
  "home",
  "all-menu",
]);

export function directoryNavigationOrder(): readonly SiteNavigationItem[] {
  const items: SiteNavigationItem[] = [];
  for (const group of SITE_NAVIGATION_GROUPS) items.push(...group.items);
  for (const id of DIRECTORY_TAIL_IDS) items.push(navigationItemById(id));
  return Object.freeze(items);
}

export interface SiteNavigationTierResolution {
  readonly primary: readonly SiteNavigationItem[];
  readonly contextual: readonly SiteNavigationItem[];
  readonly directory: readonly SiteNavigationItem[];
}

export function resolveNavigationFor(context: SiteNavigationExposureContext): SiteNavigationTierResolution {
  const primary: SiteNavigationItem[] = [];
  const contextual: SiteNavigationItem[] = [];
  const directory: SiteNavigationItem[] = [];
  for (const item of directoryNavigationOrder()) {
    const tier = effectiveNavigationTier(item, context);
    if (tier === "primary") primary.push(item);
    else if (tier === "contextual") contextual.push(item);
    else directory.push(item);
  }
  return Object.freeze({
    primary: Object.freeze(primary),
    contextual: Object.freeze(contextual),
    directory: Object.freeze(directory),
  });
}

function navigationComparator(context: SiteNavigationExposureContext) {
  const orderIndex = new Map(directoryNavigationOrder().map((entry, index) => [entry.id, index]));
  const rankOf = (entry: SiteNavigationItem) => NAVIGATION_TIER_RANK[effectiveNavigationTier(entry, context)];
  const at = (entry: SiteNavigationItem) => orderIndex.get(entry.id) ?? Number.MAX_SAFE_INTEGER;
  return (a: SiteNavigationItem, b: SiteNavigationItem) => rankOf(a) - rankOf(b) || at(a) - at(b);
}

export function resolveNavigationGroupsFor(
  context: SiteNavigationExposureContext = DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT,
): readonly SiteNavigationGroup[] {
  const compare = navigationComparator(context);
  return Object.freeze(
    SITE_NAVIGATION_GROUPS.map((group) =>
      Object.freeze({ ...group, items: Object.freeze([...group.items].sort(compare)) }),
    ),
  );
}

export function resolveNavigationOrder(
  context: SiteNavigationExposureContext = DIRECTORY_NAVIGATION_EXPOSURE_CONTEXT,
): readonly SiteNavigationItem[] {
  return Object.freeze([...directoryNavigationOrder()].sort(navigationComparator(context)));
}
