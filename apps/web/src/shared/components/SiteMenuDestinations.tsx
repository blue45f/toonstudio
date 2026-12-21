import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  LayoutGrid,
  Mountain,
  Palette,
  Search,
  Send,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import Link from "@/shared/navigation/router-link";

import {
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  resolveNavigationGroupsFor,
  siteNavigationText,
  type SiteNavigationGroup,
  type SiteNavigationLocale,
} from "./site-navigation";
import { SpectrumNavIcon } from "./icons/SpectrumNavIcon";
import { EXTRA_SITE_MENU_DESTINATIONS, searchSiteMenu } from "./site-menu-search";
import "./site-menu.css";
import "./site-menu-progressive.css";

const INITIAL_SEARCH_RESULTS = 5;

const EXTRA_DESTINATIONS_BY_GROUP = (() => {
  const grouped = new Map<string, (typeof EXTRA_SITE_MENU_DESTINATIONS)[number][]>();
  for (const item of EXTRA_SITE_MENU_DESTINATIONS) {
    const bucket = grouped.get(item.groupId);
    if (bucket) bucket.push(item);
    else grouped.set(item.groupId, [item]);
  }
  return grouped;
})();

const TASK_PICTOGRAMS: Readonly<Partial<Record<string, LucideIcon>>> = {
  create: Palette,
  stage3d: Mountain,
  publish: Send,
  grow: BookOpen,
  discover: Compass,
  connect: Users,
};

const GROUP_SPECTRUM_DOMAINS: Readonly<Partial<Record<string, "draw" | "3d" | "character" | "market" | "collab">>> = {
  create: "draw",
  stage3d: "3d",
  publish: "collab",
  grow: "market",
  discover: "character",
  connect: "collab",
};

const GROUP_ATELIER_JEWEL_ICONS: Readonly<Partial<Record<string, string>>> = {
  discover: "/brand/atelier-scenes/icon-nav-discover-cuts.webp",
  grow: "/brand/atelier-scenes/icon-nav-learn-collab.webp",
};

/** 전체 메뉴와 사이트맵은 목적별 다층 컬러 아이콘과 분류를 공유한다. */
export function SitePurposeGraphic({ group }: { readonly group: SiteNavigationGroup }) {
  const Icon = TASK_PICTOGRAMS[group.id] ?? LayoutGrid;
  const spectrumDomain = GROUP_SPECTRUM_DOMAINS[group.id];
  const jewelIconSrc = GROUP_ATELIER_JEWEL_ICONS[group.id];
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (jewelIconSrc && failedSrc !== jewelIconSrc) {
    return (
      <span
        className="spectrum-duotone-icon spectrum-nav-badge site-purpose-graphic overflow-hidden"
        data-spectrum-domain={spectrumDomain}
        data-icon-scale="md"
        aria-hidden="true"
      >
        <img
          src={jewelIconSrc}
          alt=""
          aria-hidden="true"
          width={32}
          height={32}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(jewelIconSrc)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <SpectrumNavIcon
      id={group.id === "stage3d" ? "bg3d" : group.id}
      fallbackIcon={Icon}
      domain={spectrumDomain}
      size={20}
      strokeWidth={1.65}
      badge
      badgeClassName="site-purpose-graphic"
    />
  );
}

/** 시작 행동은 먼저, 나머지 기능은 목적을 고른 뒤 펼친다. 주소·권한은 기존 지도를 따른다. */
export function SiteMenuDestinations({
  locale,
  currentGroupId,
  isActive,
  menuId,
  currentPathname,
  reservedDestinationHrefs = [],
  children,
}: {
  readonly locale: SiteNavigationLocale;
  readonly currentGroupId: string | null;
  readonly isActive: (href: string, exact?: boolean) => boolean;
  readonly menuId: string;
  readonly currentPathname?: string;
  readonly reservedDestinationHrefs?: readonly string[];
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("site-menu-destinations");
  const location = useLocation();
  const activePathname = currentPathname ?? location.pathname;
  // 홈에서는 모든 묶음을 접고, 작업 중 열었다면 현재 묶음 하나만 펼친다.
  const contextualGroupId = activePathname === "/" ? null : currentGroupId;
  const [expandedGroupId, setExpandedGroupId] = useState(contextualGroupId);
  const [query, setQuery] = useState("");
  const [showAllResults, setShowAllResults] = useState(false);
  const ime = usePaletteImeGuard();
  const searchInput = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const extraResultsId = `${menuId}-more-results`;
  const searching = query.trim().length > 0;
  const results = useMemo(() => searchSiteMenu(query), [query]);
  // 보관함·휴지통은 같은 경로에 딸린 별도 보기다. 가장 구체적인 목적지만 현재로 읽는다.
  const view = useMemo(() => new URLSearchParams(location.search).get("view"), [location.search]);
  let currentResult: (typeof results)[number] | undefined;
  for (const candidate of results) {
    const [path, viewQuery] = candidate.href.split("?");
    if (!path || !isActive(path, candidate.exact)) continue;
    const matchesView = viewQuery
      ? new URLSearchParams(viewQuery).get("view") === view
      : path !== "/studio" || (view !== "archived" && view !== "trash");
    if (!matchesView) continue;
    if (!currentResult || candidate.href.length > currentResult.href.length) {
      currentResult = candidate;
    }
  }
  const { primaryActions, destinationGroups, personalUtilityItems } = useMemo(() => {
    const occupiedHrefs = new Set(reservedDestinationHrefs);
    const claimDestinations = <T extends { readonly href: string }>(items: readonly T[]): T[] => items.filter((item) => {
      if (occupiedHrefs.has(item.href)) return false;
      occupiedHrefs.add(item.href);
      return true;
    });
    const nextPrimary = claimDestinations([SITE_NAVIGATION_ITEMS.make, SITE_NAVIGATION_ITEMS.studio]);
    const nextGroups = resolveNavigationGroupsFor().map((group) => ({
      ...group,
      directItems: claimDestinations([
        ...group.items,
        ...(EXTRA_DESTINATIONS_BY_GROUP.get(group.id) ?? []),
      ]),
    }));
    const groupIds = new Set(nextGroups.map((group) => group.id));
    const nextPersonal = claimDestinations([
      ...SITE_UTILITY_NAVIGATION,
      ...EXTRA_SITE_MENU_DESTINATIONS.filter((item) => !groupIds.has(item.groupId)),
    ]);
    return {
      primaryActions: nextPrimary,
      destinationGroups: nextGroups,
      personalUtilityItems: nextPersonal,
    };
  }, [reservedDestinationHrefs]);
  let currentDirect: (typeof destinationGroups)[number]["directItems"][number] | (typeof personalUtilityItems)[number] | undefined;
  for (const group of destinationGroups) {
    for (const item of group.directItems) {
      if (isActive(item.href, item.exact) && (!currentDirect || item.href.length > currentDirect.href.length)) {
        currentDirect = item;
      }
    }
  }
  for (const item of personalUtilityItems) {
    if (isActive(item.href, item.exact) && (!currentDirect || item.href.length > currentDirect.href.length)) {
      currentDirect = item;
    }
  }
  const updateSearch = (value: string) => {
    setQuery(value);
    setShowAllResults(false);
  };
  const clearSearch = () => {
    updateSearch("");
    searchInput.current?.focus();
  };
  const navigateResults = (event: KeyboardEvent<HTMLElement>) => {
    if (!searching || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || ime.shouldIgnoreKeyDown(event)) return;
    if (!["Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    const input = searchInput.current;
    const fromInput = event.target === input;
    const links = Array.from(resultList.current?.querySelectorAll<HTMLAnchorElement>(".site-menu-results:not([hidden]) a") ?? []);
    if (!links.length) return;
    if (fromInput && event.key === "Enter") {
      event.preventDefault();
      links[0]?.click();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const index = links.findIndex((link) => link === event.target);
    if (!fromInput && index < 0) return;
    event.preventDefault();
    const nextIndex = fromInput && event.key === "ArrowUp" ? links.length - 1
      : index + (event.key === "ArrowDown" ? 1 : -1);
    (links[nextIndex] ?? input)?.focus();
  };
  const renderResult = (item: (typeof results)[number]) => {
    const Icon = item.icon;
    return <li key={item.id}>
      <Link href={item.href} aria-label={siteNavigationText(item.label, locale)} onKeyDown={navigateResults} aria-current={currentResult === item ? "page" : undefined}>
        <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={18} strokeWidth={1.7} badge scale="sm" />
        <span><strong>{siteNavigationText(item.label, locale)}</strong><small>{siteNavigationText(item.description, locale)}</small></span>
        <ChevronRight size={16} aria-hidden="true" />
      </Link>
    </li>;
  };

  return <>
    <div className="site-menu-progressive">
      <div className="site-menu-search">
        <label htmlFor={`${menuId}-search`}>{bt("어떤 작업을 찾으세요?", "What would you like to do?")}</label>
        <div className="site-menu-search__field">
          <Search size={18} strokeWidth={1.7} aria-hidden="true" />
          <input
            id={`${menuId}-search`}
            ref={searchInput}
            type="search"
            value={query}
            placeholder={bt("메뉴 이름이나 하고 싶은 일 검색", "Search menus or tasks")}
            autoComplete="off"
            enterKeyHint="go"
            onKeyDown={navigateResults}
            aria-controls={`${menuId}-destinations`}
            onChange={(event) => updateSearch(event.target.value)}
          />
          {query ? <button type="button" onClick={clearSearch} aria-label={bt("메뉴 검색 지우기", "Clear menu search")}>
            <X size={16} aria-hidden="true" />
          </button> : null}
        </div>
      </div>
      <div id={`${menuId}-destinations`} ref={resultList}>
        {searching ? <>
          <p className="site-menu-search__status" role="status">{bt("검색 결과", "Results")} · {results.length}</p>
          {results.length ? <>
            <ul className="site-menu-results">
              {results.slice(0, INITIAL_SEARCH_RESULTS).map(renderResult)}
            </ul>
            {results.length > INITIAL_SEARCH_RESULTS ? <>
              <button
                type="button"
                className="site-menu-more-results"
                aria-expanded={showAllResults}
                aria-controls={extraResultsId}
                onClick={() => setShowAllResults((shown) => !shown)}
              >
                {showAllResults
                  ? bt("추가 결과 접기", "Hide additional results")
                  : `${bt("추가 결과 보기", "Show more results")} · ${results.length - INITIAL_SEARCH_RESULTS}`}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              <ul id={extraResultsId} className="site-menu-results" hidden={!showAllResults} aria-label={bt("추가 검색 결과", "Additional search results")}>
                {results.slice(INITIAL_SEARCH_RESULTS).map(renderResult)}
              </ul>
            </> : null}
          </> : <div className="site-menu-empty">
            <p>{bt("일치하는 메뉴가 없어요", "No matching menus")}</p>
            <p>{bt("다른 단어로 검색하거나 목적별 메뉴를 선택하세요", "Try another word or return to the task menu")}</p>
            <button type="button" onClick={clearSearch}>{bt("목적별 메뉴 보기", "Browse tasks")}</button>
          </div>}
        </> : <>
          <div className="site-menu-actions">
            {primaryActions.map((item, index) => {
              const Icon = item.icon;
              return <Link
                key={item.id}
                href={item.href}
                aria-label={siteNavigationText(item.label, locale)}
                aria-current={isActive(item.href, true) ? "page" : undefined}
                className={index === 0 ? "site-menu-actions__create" : "site-menu-actions__projects"}
              >
                <SpectrumNavIcon
                  id={item.id}
                  href={item.href}
                  fallbackIcon={Icon}
                  size={19}
                  strokeWidth={1.75}
                  badge
                  tone={index === 0 ? "on-accent" : "domain"}
                />
                <span>{siteNavigationText(item.label, locale)}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>;
            })}
          </div>
          <div className="site-menu-prompts" role="group" aria-label={bt("작업명으로 찾기", "Find by task")}>
            {([
              ["콘티 쓰기", "Storyboard"], ["말풍선", "Speech bubble"], ["브러시", "Brush"], ["마감", "Deadline"], ["내보내기", "Export"],
            ] as const).map(([ko, en]) => (
              <button key={en} type="button" onClick={() => {
                updateSearch(locale === "ko" ? ko : en);
                searchInput.current?.focus();
              }}>{bt(ko, en)}</button>
            ))}
          </div>
          <div className="site-menu-tasks">
            {destinationGroups.map((group, index) => {
              const label = siteNavigationText(group.label, locale);
              const expanded = expandedGroupId === group.id;
              return <details
                key={group.id}
                className="site-menu-group"
                data-menu-group={group.id}
                data-spectrum-domain={GROUP_SPECTRUM_DOMAINS[group.id]}
                data-current-group={group.id === contextualGroupId ? "true" : undefined}
                open={expanded}
              >
                <summary
                  className="site-menu-task"
                  aria-expanded={expanded}
                  aria-controls={`${menuId}-group-${group.id}`}
                  data-current-journey={group.id === contextualGroupId ? "true" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    setExpandedGroupId(expanded ? null : group.id);
                  }}
                >
                  <span className="site-menu-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <SitePurposeGraphic group={group} />
                  <span className="site-menu-task__copy"><strong>{label}</strong><small>{siteNavigationText(group.description, locale)}</small></span>
                  {group.id === contextualGroupId ? <span className="site-menu-group__current">{bt("현재", "Current")}</span> : null}
                  <ChevronDown size={18} className="site-menu-group__chevron" aria-hidden="true" />
                </summary>
                <div id={`${menuId}-group-${group.id}`} className="site-menu-group__body" hidden={!expanded}>
                  <ul className="site-menu-task__subgrid" aria-label={`${label} ${bt("바로가기", "shortcuts")}`}>
                    {group.directItems.map((item) => {
                      const Icon = item.icon;
                      const itemLabel = siteNavigationText(item.label, locale);
                      return <li key={item.id}>
                        <Link
                          href={item.href}
                          aria-label={itemLabel}
                          aria-current={item === currentDirect ? "page" : undefined}
                          className="site-menu-task__sublink"
                        >
                          <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={16} strokeWidth={1.7} badge scale="sm" />
                          <span>{itemLabel}</span>
                        </Link>
                      </li>;
                    })}
                  </ul>
                  <Link href={`/sitemap/${group.id}`} className="site-menu-group__all">
                    {bt("이 메뉴 자세히 보기", "Explore this section")}<ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </details>;
            })}
          </div>
        </>}
      </div>
    </div>
    {searching ? null : (
      <>
        {children}
        {personalUtilityItems.length > 0 ? (
          <nav className="site-menu-personal" aria-label={bt("내 공간", "My Space")}>
            <p className="site-menu-personal__heading">{bt("내 공간", "My Space")}</p>
            <div className="site-menu-personal__links">
              {personalUtilityItems.map((item) => {
                const Icon = item.icon;
                const label = siteNavigationText(item.label, locale);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    aria-label={label}
                    aria-current={item === currentDirect ? "page" : undefined}
                    className="site-menu-link"
                  >
                    <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={17} strokeWidth={1.7} bare />
                    <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{label}</span>
                    <span aria-hidden="true" className="ml-auto text-xs text-fg-3">↗</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        ) : null}
      </>
    )}
  </>;
}
