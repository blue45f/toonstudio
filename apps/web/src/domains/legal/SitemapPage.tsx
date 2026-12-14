import { ArrowLeft, ArrowRight, Check, ChevronRight, Download, Link2, Search } from "lucide-react";
import { useMemo, useState } from "react";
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
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { SpectrumNavIcon } from "@/shared/components/icons/SpectrumNavIcon";
import { SitePurposeGraphic } from "@/shared/components/SiteMenuDestinations";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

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

function MenuDestination({
  item,
  tone = "domain",
}: {
  readonly item: SiteNavigationItem;
  readonly tone?: "domain" | "on-accent";
}) {
  const locale = useI18n((state) => state.lang);
  const Icon = item.icon;
  return <Link href={item.href} aria-label={siteNavigationText(item.label, locale)} className="sitemap-menu-destination">
    <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={20} strokeWidth={1.7} badge tone={tone} />
    <span><strong>{siteNavigationText(item.label, locale)}</strong><small>{siteNavigationText(item.description, locale)}</small></span>
    <ChevronRight size={18} aria-hidden="true" />
  </Link>;
}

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
  const ime = usePaletteImeGuard();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = parseSitemapHubQueryParam(searchParams.get("q"));
  const activeGroupId = parseSitemapHubGroupParam(searchParams.get("group"), VALID_HUB_GROUP_IDS);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const legacyTarget = useLegacyDirectoryTarget();
  const filtering = Boolean(searchQuery.trim()) || activeGroupId !== "all";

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

  return <div className="sitemap-menu-page" data-sitemap-view="hub">
    <header className="sitemap-menu-header">
      <h1>{bt("무엇을 하고 싶으세요?", "What would you like to do?")}</h1>
      <p>{bt("기능 이름이나 초성으로 찾아 바로 열어요.", "Find any feature by name or keyword and open it.")}</p>
    </header>
    <div className="sitemap-lookup">
      <label className="sitemap-field">
        <Search size={22} aria-hidden="true" />
        <input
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
          placeholder={bt("말풍선, ㅁㅍㅅ, 콘티 쓰기", "Speech bubble, storyboard, import")}
        />
      </label>
      <select
        className="sitemap-filter"
        aria-label={bt("목적으로 거르기", "Filter by purpose")}
        value={activeGroupId}
        onChange={(event) => syncHubUrl(searchQuery, event.target.value)}
      >
        <option value="all">{bt("전체", "All")}</option>
        {SITE_NAVIGATION_GROUPS.map((group) => (
          <option key={group.id} value={group.id}>{siteNavigationText(group.label, locale)}</option>
        ))}
      </select>
      <OpenSearchButton className="sitemap-menu-search min-h-11">
        <span>{bt("작품·명령 검색", "Search works and commands")}</span>
        <kbd aria-hidden="true">⌘ K</kbd>
      </OpenSearchButton>
    </div>

    {filtering ? <div className="sitemap-results-summary">
      <p role="status">{bt("검색 결과", "Results")} · {filteredGroups.reduce((sum, entry) => sum + entry.cards.length, 0)}</p>
      <button type="button" onClick={resetHubFilters}>{bt("필터 초기화", "Reset filter")}</button>
    </div> : (
      <nav className="sitemap-menu-start" aria-label={bt("바로 시작", "Quick start")}>
        <MenuDestination item={SITE_NAVIGATION_ITEMS.make} tone="on-accent" />
        <MenuDestination item={SITE_NAVIGATION_ITEMS.studio} />
      </nav>
    )}

    <div className="sitemap-layout" data-filtering={filtering || undefined}>
      <nav hidden={filtering} className="sitemap-menu-sections" aria-label={bt("목적별 메뉴", "Menus by purpose")}>
        {SITE_NAVIGATION_GROUPS.map((group, index) => (
          <Link key={group.id} href={`/sitemap/${group.id}`} className="sitemap-menu-section">
            <span aria-hidden="true" className="sitemap-index">{String(index + 1).padStart(2, "0")}</span>
            <span>{siteNavigationText(group.label, locale)}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </nav>
      <section aria-label={bt("목적별 기능 목록", "Features by purpose")} data-testid="sitemap-zero-click-directory">
        {filteredGroups.length ? filteredGroups.map(({ group, cards, index }) => (
          <article key={group.id} className="sitemap-entry-group">
            <div className="sitemap-entry-title">
              <span aria-hidden="true" className="sitemap-index">{String(index + 1).padStart(2, "0")}</span>
              <h2>{siteNavigationText(group.label, locale)}</h2>
              <SitePurposeGraphic group={group} />
            </div>
            <ul className="sitemap-entry-list">
              {cards.map((item) => <li key={item.id}><MenuDestination item={item} /></li>)}
            </ul>
          </article>
        )) : <div className="sitemap-empty">
          <p>{bt("일치하는 기능이 없어요. 검색어를 지우거나 전체 기능 목록에서 찾아보세요.", "No features match. Clear the query or look in the full feature list.")}</p>
        </div>}
      </section>
    </div>

    {!filtering && <nav className="sitemap-menu-utilities" aria-label={bt("내 공간과 도움말", "My Space and help")}>
      {SITE_UTILITY_NAVIGATION.map((item) => <Link key={item.id} href={item.href}>{siteNavigationText(item.label, locale)}</Link>)}
    </nav>}
    <div className="sitemap-actions">
      <Link href="/sitemap/all" className="sitemap-menu-directory">
        <span>{bt("전체 기능 목록 보기", "Browse every feature")}</span><ArrowRight size={17} aria-hidden="true" />
      </Link>
      <button type="button" className="min-h-11" data-testid="sitemap-hub-copy-link" onClick={() => void handleCopyHubLink()}>
        {copyState === "copied" ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
        {copyState === "copied" ? bt("주소 복사됨", "Link copied") : bt("메뉴 필터 주소 복사", "Copy menu link")}
      </button>
      <button type="button" className="min-h-11" data-testid="sitemap-hub-export-csv" onClick={handleExportHubCsv}>
        <Download size={16} aria-hidden="true" />
        {bt("목적별 메뉴 CSV", "Export menu CSV")}
      </button>
    </div>
    {copyState === "failed" ? <p role="alert">{bt("주소창의 링크를 복사해 주세요.", "Copy the link from your address bar.")}</p> : null}
  </div>;
}

export function SitemapSectionPage() {
  const { section } = useParams<{ section: string }>();
  const bt = useBilingual("SitemapPage");
  const locale = useI18n((state) => state.lang);
  const { group, extra } = resolveSitemapSection(section);

  return <div className="sitemap-menu-page" data-sitemap-view="section">
    <Link href="/sitemap" className="sitemap-menu-back"><ArrowLeft size={18} aria-hidden="true" />{bt("전체 메뉴", "All menus")}</Link>
    <header className="sitemap-menu-header">
      <h1>{group ? siteNavigationText(group.label, locale) : bt("메뉴를 찾을 수 없어요", "Menu not found")}</h1>
      <p>{group ? siteNavigationText(group.description, locale) : bt("전체 메뉴에서 하려는 일을 다시 골라주세요.", "Return to all menus and choose what you want to do.")}</p>
    </header>
    {group ? <nav className="sitemap-menu-destinations" aria-label={siteNavigationText(group.label, locale)}>
      {group.items.map((item) => <MenuDestination key={item.id} item={item} />)}
    </nav> : null}
    {extra.length ? <div className="sitemap-extra">
      <h2>{bt("관련 도구", "Related tools")}</h2>
      {extra.map((item) => <MenuDestination key={item.id} item={item} />)}
    </div> : null}
  </div>;
}
