import { QueryInput } from "@/shared/components/QueryInput";
import { ArrowLeft, ArrowRight, Check, Command, Download, Link2, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";

import {
  buildSitemapHubCsv,
  downloadSitemapHubCsv,
  parseSitemapHubGroupParam,
  parseSitemapHubQueryParam,
} from "./sitemap-hub-csv";

import {
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  siteNavigationLocale,
  siteNavigationText,
  type SiteNavigationGroup,
  type SiteNavigationItem,
} from "@/shared/components/site-navigation";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { searchSiteMenu, supplementalMenuDestinations } from "@/shared/components/site-menu-search";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SpectrumNavIcon } from "@/shared/components/icons/SpectrumNavIcon";
import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./legal-scene.css";
import "./sitemap-menu.css";

const DIRECTORY_QUERY_KEYS = new Set([
  "menu", "product", "purpose", "maturity", "access", "device", "tier", "saved",
]);

const VALID_HUB_GROUP_IDS = SITE_NAVIGATION_GROUPS.map((g) => g.id);

function useLegacyDirectoryTarget(): string | null {
  const { search, hash } = useLocation();
  const hasFilter = [...new URLSearchParams(search).keys()].some((key) => DIRECTORY_QUERY_KEYS.has(key));
  return hasFilter || hash.startsWith("#sitemap-") ? `/sitemap/all${search}${hash}` : null;
}

function MenuDestination({ item, compact = false }: { readonly item: SiteNavigationItem; readonly compact?: boolean }) {
  const locale = useI18n((state) => state.lang);
  const Icon = item.icon;
  const description = siteNavigationText(item.description, locale);
  return <Link
    href={item.href}
    aria-label={siteNavigationText(item.label, locale)}
    aria-description={description}
    title={compact ? description : undefined}
    className="sitemap-menu-destination"
  >
    <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={20} strokeWidth={1.7} badge tone="domain" />
    <span><strong>{siteNavigationText(item.label, locale)}</strong>{compact ? null : <small>{description}</small>}</span>
  </Link>;
}

/** 목적마다 한 장면. 그림 아래에는 짧은 이름만 둔다. */
const SECTION_LOOK: Readonly<Record<string, { readonly scene: SceneId; readonly ko: string; readonly en: string }>> = {
  create: { scene: "desk", ko: "그리기", en: "Draw" },
  stage3d: { scene: "engine", ko: "3D", en: "3D" },
  publish: { scene: "harbor", ko: "연재·팀", en: "Publish" },
  grow: { scene: "lesson", ko: "소재·배움", en: "Learn" },
  discover: { scene: "gallery", ko: "작품", en: "Works" },
  connect: { scene: "together", ko: "커뮤니티", en: "Community" },
  personal: { scene: "key", ko: "내 공간", en: "My space" },
};

const PERSONAL_SECTION_GROUP: SiteNavigationGroup = {
  id: "personal",
  label: { ko: "내 공간", en: "My Space" },
  description: {
    ko: "작업 홈, 내 서재, 계정, 알림과 설정을 한곳에서",
    en: "Work home, library, account, notifications and settings in one place",
  },
  items: SITE_UTILITY_NAVIGATION,
};

function resolveSitemapSection(rawSection?: string): {
  readonly group: SiteNavigationGroup | undefined;
  readonly extra: readonly SiteNavigationItem[];
} {
  const key = rawSection?.toLowerCase();
  if (!key) return { group: undefined, extra: [] };
  if (key === "personal") {
    return { group: PERSONAL_SECTION_GROUP, extra: supplementalMenuDestinations("personal") };
  }
  const canonicalKey = key === "rest" ? "connect" : key;
  const group = SITE_NAVIGATION_GROUPS.find((item) => item.id === canonicalKey);
  return { group, extra: group ? supplementalMenuDestinations(group.id) : [] };
}

export function SitemapPage() {
  const bt = useBilingual("SitemapPage");
  const locale = useI18n((state) => state.lang);
  const langKey = siteNavigationLocale(locale);
  const openCommandPalette = useUi((state) => state.openCommandPalette);
  const ime = usePaletteImeGuard();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = parseSitemapHubQueryParam(searchParams.get("q"));
  const activeGroupId = parseSitemapHubGroupParam(searchParams.get("group"), VALID_HUB_GROUP_IDS);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const legacyTarget = useLegacyDirectoryTarget();
  const filtering = Boolean(searchQuery.trim()) || activeGroupId !== "all";
  // 한 번 나온 거르기 칸은 이 방문 동안 남긴다. '전체'를 고르는 순간 사라지면 초점이 갈 곳을 잃는다.
  const [filterShown, setFilterShown] = useState(filtering);
  if (filtering && !filterShown) setFilterShown(true);
  const filterRef = useRef<HTMLSelectElement>(null);

  // 같은 화면에서 링크를 열거나 뒤로 가도 주소와 결과가 어긋나지 않게 한다.
  const syncHubUrl = (nextQuery: string, nextGroup: string) => {
    setCopyState("idle");
    const next = new URLSearchParams(searchParams);
    if (nextQuery) next.set("q", nextQuery);
    else next.delete("q");
    if (nextGroup !== "all") next.set("group", nextGroup);
    else next.delete("group");
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };
  const resetHubFilters = () => syncHubUrl("", "all");

  const filteredGroups = useMemo(() => {
    const query = searchQuery.trim();
    const ranks = new Map(searchSiteMenu(query).map((item, rank) => [item.href, rank] as const));
    const rank = (item: SiteNavigationItem) => ranks.get(item.href) ?? Number.MAX_SAFE_INTEGER;
    const quickLinks = new Set([SITE_NAVIGATION_ITEMS.make.href, SITE_NAVIGATION_ITEMS.studio.href]);
    const searchableGroups = query && activeGroupId === "all"
      ? [...SITE_NAVIGATION_GROUPS, PERSONAL_SECTION_GROUP]
      : SITE_NAVIGATION_GROUPS;
    return searchableGroups.flatMap((group, index) => {
      if (activeGroupId !== "all" && group.id !== activeGroupId) return [];
      const entries = [
        ...group.items,
        ...supplementalMenuDestinations(group.id, Boolean(query)),
      ];
      const cards = entries.filter((item) => {
        if (!filtering && quickLinks.has(item.href)) return false;
        return !query || ranks.has(item.href);
      }).sort((left, right) => rank(left) - rank(right));
      const first = cards[0];
      return first ? [{ group, cards, index, priority: rank(first) }] : [];
    }).sort((left, right) => left.priority - right.priority);
  }, [activeGroupId, filtering, searchQuery]);

  const handleCopyHubLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (activeGroupId !== "all") params.set("group", activeGroupId);
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (!navigator.clipboard?.writeText) {
        setCopyState("failed");
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const handleExportHubCsv = () => {
    const rows = [
      ...filteredGroups.flatMap(({ group, cards }) => {
        const items = !filtering && group.id === "create"
          ? [SITE_NAVIGATION_ITEMS.make, SITE_NAVIGATION_ITEMS.studio, ...cards]
          : cards;
        return items.map((card) => ({
          groupTitle: siteNavigationText(group.label, locale),
          title: siteNavigationText(card.label, locale),
          description: siteNavigationText(card.description, locale),
          href: card.href,
        }));
      }),
      ...(!filtering ? SITE_UTILITY_NAVIGATION.map((card) => ({
        groupTitle: siteNavigationText(PERSONAL_SECTION_GROUP.label, locale),
        title: siteNavigationText(card.label, locale),
        description: siteNavigationText(card.description, locale),
        href: card.href,
      })) : []),
    ];
    downloadSitemapHubCsv(
      `toonstudio-sitemap-hub-${langKey}.csv`,
      buildSitemapHubCsv(rows, langKey),
    );
  };

  if (legacyTarget) return <Navigate to={legacyTarget} replace />;

  const more: MoreItem[] = [
    { label: siteNavigationText(SITE_NAVIGATION_ITEMS.make.label, locale), to: SITE_NAVIGATION_ITEMS.make.href, icon: SITE_NAVIGATION_ITEMS.make.icon },
    { label: siteNavigationText(SITE_NAVIGATION_ITEMS.studio.label, locale), to: SITE_NAVIGATION_ITEMS.studio.href, icon: SITE_NAVIGATION_ITEMS.studio.icon },
    { label: bt("작품·명령 검색", "Search works and commands"), icon: Command, onSelect: openCommandPalette },
    { label: copyState === "copied" ? bt("주소 복사됨", "Link copied") : bt("메뉴 필터 주소 복사", "Copy menu link"), icon: copyState === "copied" ? Check : Link2, onSelect: () => void handleCopyHubLink() },
    { label: bt("목적별 메뉴 CSV", "Export menu CSV"), icon: Download, onSelect: handleExportHubCsv },
  ];

  return <div className="legal-scene" data-sitemap-view="hub">
    <SceneHead
      scene="islandmap"
      size="strip"
      title={bt("무엇을 할까요?", "What next?")}
      more={more}
      moreLabel={bt("더보기", "More")}
    />
    <div className="sitemap-lookup">
      <label className="legal-scene__search">
        <Search size={18} aria-hidden="true" />
        <QueryInput
          type="search"
          value={searchQuery}
          maxLength={80}
          onChange={(event) => syncHubUrl(event.target.value, activeGroupId)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !ime.shouldIgnoreKeyDown(event)) {
              event.preventDefault();
              resetHubFilters();
            }
          }}
          data-testid="sitemap-inline-search"
          aria-label={bt("기능 찾기", "Find a feature")}
          placeholder={bt("말풍선, ㅁㅍㅅ", "Speech bubble")}
        />
      </label>
      {filterShown ? <select
        ref={filterRef}
        className="sitemap-filter"
        aria-label={bt("목적으로 거르기", "Filter by purpose")}
        value={activeGroupId}
        onChange={(event) => syncHubUrl(searchQuery, event.target.value)}
      >
        <option value="all">{bt("전체", "All")}</option>
        {SITE_NAVIGATION_GROUPS.map((group) => (
          <option key={group.id} value={group.id}>{siteNavigationText(group.label, locale)}</option>
        ))}
      </select> : null}
    </div>
    {copyState === "failed" ? <p role="alert">{bt("주소창의 링크를 복사해 주세요.", "Copy the link from your address bar.")}</p> : null}

    {filtering ? <div className="sitemap-results-summary">
      <p role="status">{bt("검색 결과", "Results")} · {filteredGroups.reduce((sum, entry) => sum + entry.cards.length, 0)}</p>
      <button type="button" onClick={() => { filterRef.current?.focus(); resetHubFilters(); }}>{bt("필터 초기화", "Reset filter")}</button>
    </div> : (
      <nav aria-label={bt("목적별 메뉴", "Menus by purpose")}>
        <PictureGrid min="9rem">
          {SITE_NAVIGATION_GROUPS.map((group) => {
            const look = SECTION_LOOK[group.id];
            const name = siteNavigationText(group.label, locale);
            return <PictureTile key={group.id} to={`/sitemap/${group.id}`} scene={look?.scene ?? "door"} ratio="wide" label={look ? bt(look.ko, look.en) : name} description={name} />;
          })}
        </PictureGrid>
      </nav>
    )}

    <section className="legal-scene__folds" aria-label={bt("목적별 기능 목록", "Features by purpose")} data-testid="sitemap-zero-click-directory">
      {!filtering ? <details className="legal-fold">
        <summary>
          <h2 className="text-base font-bold">{bt("목록으로 보기", "View as a list")}</h2>
          <span className="legal-fold__count">{filteredGroups.reduce<number>((sum, entry) => sum + entry.cards.length, SITE_UTILITY_NAVIGATION.length)}</span>
        </summary>
        {filteredGroups.map(({ group, cards }) => (
          <section key={group.id} className="sitemap-entry-group" aria-label={siteNavigationText(group.label, locale)}>
            <h3 className="text-sm font-bold">{siteNavigationText(group.label, locale)}</h3>
            <ul className="sitemap-entry-list">
              {cards.map((item) => <li key={item.id}><MenuDestination item={item} /></li>)}
            </ul>
          </section>
        ))}
        <section className="sitemap-entry-group" aria-label={siteNavigationText(PERSONAL_SECTION_GROUP.label, locale)}>
          <h3 className="text-sm font-bold">{siteNavigationText(PERSONAL_SECTION_GROUP.label, locale)}</h3>
          <nav className="sitemap-menu-utilities" aria-label={bt("내 공간과 도움말", "My Space and help")}>
            {SITE_UTILITY_NAVIGATION.map((item) => <Link key={item.id} href={item.href}>{siteNavigationText(item.label, locale)}</Link>)}
          </nav>
        </section>
      </details> : filteredGroups.length ? filteredGroups.map(({ group, cards }) => (
        <details key={group.id} className="legal-fold" open>
          <summary>
            <h2 className="text-base font-bold">{siteNavigationText(group.label, locale)}</h2>
            <span className="legal-fold__count">{cards.length}</span>
          </summary>
          <ul className="sitemap-entry-list">
            {cards.map((item) => <li key={item.id}><MenuDestination item={item} /></li>)}
          </ul>
        </details>
      )) : <div className="sitemap-empty">
        <p>{bt("일치하는 기능이 없어요. 검색어를 지우거나 전체 기능 목록에서 찾아보세요.", "No features match. Clear the query or look in the full feature list.")}</p>
      </div>}
    </section>
    <Link href="/sitemap/all" className="sitemap-menu-directory">
      <span>{bt("전체 기능 목록 보기", "Browse every feature")}</span><ArrowRight size={17} aria-hidden="true" />
    </Link>
  </div>;
}

export function SitemapSectionPage() {
  const { section } = useParams<{ section: string }>();
  const bt = useBilingual("SitemapPage");
  const locale = useI18n((state) => state.lang);
  const { group, extra } = resolveSitemapSection(section);
  const description = group ? siteNavigationText(group.description, locale) : null;

  return <div className="legal-scene" data-sitemap-view="section">
    <SceneHead
      scene={group ? SECTION_LOOK[group.id]?.scene ?? "door" : "lost"}
      size="strip"
      title={group ? siteNavigationText(group.label, locale) : bt("메뉴를 찾을 수 없어요", "Menu not found")}
      corner={<Link href="/sitemap" className="sitemap-menu-back"><ArrowLeft size={18} aria-hidden="true" />{bt("전체 메뉴", "All menus")}</Link>}
    />
    {description ? <PageExtra><p className="m-0 text-sm leading-6 text-fg-2">{description}</p></PageExtra>
      : <p className="m-0 text-fg-2">{bt("전체 메뉴에서 하려는 일을 다시 골라주세요.", "Return to all menus and choose what you want to do.")}</p>}
    {group ? <nav className="sitemap-menu-destinations" aria-label={siteNavigationText(group.label, locale)}>
      {group.items.map((item) => <MenuDestination key={item.id} item={item} compact />)}
    </nav> : null}
    {extra.length ? <details className="legal-fold">
      <summary><h2 className="text-base font-bold">{bt("관련 도구", "Related tools")}</h2><span className="legal-fold__count">{extra.length}</span></summary>
      <div className="sitemap-entry-list">{extra.map((item) => <MenuDestination key={item.id} item={item} />)}</div>
    </details> : null}
  </div>;
}
