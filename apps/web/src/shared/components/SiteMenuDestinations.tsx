import {
  ArrowLeft,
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
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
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
  type SiteNavigationItem,
  type SiteNavigationLocale,
} from "./site-navigation";
import { SpectrumNavIcon } from "./icons/SpectrumNavIcon";
import { PictureGrid, PictureTile } from "./scene/PictureTile";
import type { SceneId } from "./scene/scene-media";
import { EXTRA_SITE_MENU_DESTINATIONS, searchSiteMenu } from "./site-menu-search";
import "./site-menu.css";
import "./site-menu-progressive.css";

const INITIAL_SEARCH_RESULTS = 5;
const PERSONAL_GROUP_ID = "personal";

/** 타일에는 그림이 말하지 못한 것만 짧게 적는다. 정식 이름과 설명은 화면 읽기와 안쪽 화면이 맡는다. */
const GROUP_TILES: Readonly<Record<string, { readonly ko: string; readonly en: string; readonly scene: SceneId }>> = {
  create: { ko: "원고", en: "Draw", scene: "draw" },
  stage3d: { ko: "3D", en: "3D", scene: "figure" },
  publish: { ko: "연재", en: "Publish", scene: "wall" },
  grow: { ko: "소재", en: "Assets", scene: "cabinet" },
  discover: { ko: "작품", en: "Read", scene: "shelf" },
  connect: { ko: "커뮤니티", en: "Community", scene: "together" },
};

const SEARCH_PROMPTS = [
  ["콘티 쓰기", "Storyboard"], ["말풍선", "Speech bubble"], ["브러시", "Brush"], ["마감", "Deadline"], ["내보내기", "Export"],
] as const;

/** 아래 줄에 놓는 시작 행동의 짧은 이름. */
const PRIMARY_ACTION_LABELS: Readonly<Record<string, readonly [string, string]>> = {
  make: ["작품 시작", "Start"],
};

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

/** 첫 화면은 찾기와 그림 타일, 아래 줄뿐이다. 타일을 고르면 같은 판에서 그 묶음의 바로가기로 바뀐다. */
export function SiteMenuDestinations({
  locale,
  currentGroupId,
  isActive,
  menuId,
  currentPathname,
  reservedDestinationHrefs = [],
  lead,
  personalEnd,
  children,
}: {
  readonly locale: SiteNavigationLocale;
  readonly currentGroupId: string | null;
  readonly isActive: (href: string, exact?: boolean) => boolean;
  readonly menuId: string;
  readonly currentPathname?: string;
  readonly reservedDestinationHrefs?: readonly string[];
  /** 찾기 칸보다 먼저 오는 묶음(작업 화면의 도구). */
  readonly lead?: ReactNode;
  /** '내 공간' 바로가기 끝에 오는 한 칸(앱 설치). */
  readonly personalEnd?: ReactNode;
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("site-menu-destinations");
  const location = useLocation();
  const activePathname = currentPathname ?? location.pathname;
  const contextualGroupId = activePathname === "/" ? null : currentGroupId;
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const returnGroupId = useRef<string | null>(null);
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
  // 안으로 들어가면 뒤로 단추에, 나오면 누른 타일에 초점을 둔다.
  useLayoutEffect(() => {
    const container = stage.current;
    if (!container) return;
    if (openGroupId) {
      container.querySelector<HTMLElement>("[data-menu-group]:not([hidden]) [data-site-menu-back]")?.focus();
    } else if (returnGroupId.current) {
      container.querySelector<HTMLElement>(`[data-menu-opener="${returnGroupId.current}"] button`)?.focus();
      returnGroupId.current = null;
    }
  }, [openGroupId]);
  const leaveGroup = () => {
    returnGroupId.current = openGroupId;
    setOpenGroupId(null);
  };
  const leaveSearch = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false);
  };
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

  const renderShortcuts = (items: readonly SiteNavigationItem[], label: string, end?: ReactNode) => (
    <ul className="site-menu-task__subgrid" aria-label={`${label} ${bt("바로가기", "shortcuts")}`}>
      {items.map((item) => {
        const itemLabel = siteNavigationText(item.label, locale);
        return <li key={item.id}>
          <Link
            href={item.href}
            aria-label={itemLabel}
            aria-current={item === currentDirect ? "page" : undefined}
            className="site-menu-task__sublink"
          >
            <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={item.icon} size={18} strokeWidth={1.7} badge scale="sm" />
            <span>{itemLabel}</span>
          </Link>
        </li>;
      })}
      {end ? <li>{end}</li> : null}
    </ul>
  );
  const renderGroupHead = (id: string, label: string, graphic: ReactNode) => (
    <div className="site-menu-group__head">
      <button type="button" data-site-menu-back="true" onClick={leaveGroup} aria-label={bt("뒤로", "Back")}>
        <ArrowLeft size={22} aria-hidden="true" />
      </button>
      {graphic}
      <h2 id={`${menuId}-title-${id}`}>{label}</h2>
    </div>
  );
  const personalLabel = bt("내 공간", "My Space");

  return <div ref={stage} className="site-menu-stage">
    <div className="site-menu-root" data-away={openGroupId ? "true" : undefined} inert={openGroupId !== null} aria-hidden={openGroupId ? true : undefined}>
      {lead}
      <div className="site-menu-search" onFocus={() => setSearchFocused(true)} onBlur={leaveSearch}>
        <label className="sr-only" htmlFor={`${menuId}-search`}>{bt("어떤 작업을 찾으세요?", "What would you like to do?")}</label>
        <div className="site-menu-search__field">
          <Search size={18} strokeWidth={1.7} aria-hidden="true" />
          <input
            id={`${menuId}-search`}
            ref={searchInput}
            type="search"
            value={query}
            placeholder={bt("메뉴 찾기", "Find a menu")}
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
        {/* 타일 위에 겹쳐 뜬다. 나타나고 사라질 때 아래 타일이 밀리면 누르던 자리가 어긋난다. */}
        {searchFocused && !searching ? <div className="site-menu-prompts" role="group" aria-label={bt("작업명으로 찾기", "Find by task")}
          onPointerDown={(event) => event.preventDefault()}>
          {SEARCH_PROMPTS.map(([ko, en]) => (
            <button key={en} type="button" onClick={() => {
              updateSearch(locale === "ko" ? ko : en);
              searchInput.current?.focus();
            }}>{bt(ko, en)}</button>
          ))}
        </div> : null}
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
        </> : <PictureGrid className="site-menu-tiles" label={bt("목적별 메뉴", "Menus by task")}>
          {destinationGroups.map((group) => {
            const tile = GROUP_TILES[group.id];
            const current = group.id === contextualGroupId;
            const label = siteNavigationText(group.label, locale);
            const description = siteNavigationText(group.description, locale);
            return <div key={group.id} className="site-menu-tile" data-menu-opener={group.id} aria-current={current ? "true" : undefined}>
              <PictureTile
                label={tile ? bt(tile.ko, tile.en) : label}
                scene={tile?.scene ?? "map"}
                ratio="wide"
                description={`${current ? `${bt("지금 여기", "You are here")}. ` : ""}${label}. ${description}`}
                onSelect={() => setOpenGroupId(group.id)}
              />
            </div>;
          })}
        </PictureGrid>}
      </div>
      {searching ? null : <div className="site-menu-dock">
        {primaryActions.map((item) => {
          const Icon = item.icon;
          const label = siteNavigationText(item.label, locale);
          const short = PRIMARY_ACTION_LABELS[item.id];
          return <Link
            key={item.id}
            href={item.href}
            aria-label={label}
            aria-current={isActive(item.href, true) ? "page" : undefined}
            className="site-menu-dock__item"
            data-menu-primary={item.id}
          >
            <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
            <span>{short ? bt(short[0], short[1]) : label}</span>
          </Link>;
        })}
        {personalUtilityItems.length > 0 ? <div data-menu-opener={PERSONAL_GROUP_ID}>
          <button type="button" className="site-menu-dock__item" onClick={() => setOpenGroupId(PERSONAL_GROUP_ID)}>
            <UserRound size={22} strokeWidth={1.8} aria-hidden="true" />
            <span>{personalLabel}</span>
          </button>
        </div> : null}
        {children}
      </div>}
    </div>
    {searching ? null : destinationGroups.map((group) => {
      const label = siteNavigationText(group.label, locale);
      return <section
        key={group.id}
        id={`${menuId}-group-${group.id}`}
        className="site-menu-group"
        data-menu-group={group.id}
        data-spectrum-domain={GROUP_SPECTRUM_DOMAINS[group.id]}
        data-current-group={group.id === contextualGroupId ? "true" : undefined}
        aria-labelledby={`${menuId}-title-${group.id}`}
        hidden={openGroupId !== group.id}
      >
        {renderGroupHead(group.id, label, <SitePurposeGraphic group={group} />)}
        {renderShortcuts(group.directItems, label)}
        <Link href={`/sitemap/${group.id}`} className="site-menu-group__all">
          {bt("전부 보기", "See all")}<ArrowRight size={16} aria-hidden="true" />
        </Link>
      </section>;
    })}
    {!searching && personalUtilityItems.length > 0 ? <section
      id={`${menuId}-group-${PERSONAL_GROUP_ID}`}
      className="site-menu-group"
      data-menu-group={PERSONAL_GROUP_ID}
      aria-labelledby={`${menuId}-title-${PERSONAL_GROUP_ID}`}
      hidden={openGroupId !== PERSONAL_GROUP_ID}
    >
      {renderGroupHead(PERSONAL_GROUP_ID, personalLabel, null)}
      {renderShortcuts(personalUtilityItems, personalLabel, personalEnd)}
    </section> : null}
  </div>;
}
