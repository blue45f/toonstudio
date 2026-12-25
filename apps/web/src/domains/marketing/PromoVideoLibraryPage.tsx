import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleHelp,
  Copy,
  ChevronDown, Download,
  FileSpreadsheet,
  Film,
  LayoutGrid,
  Link2,
  List,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  Search,
  Square,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { copyText } from "@/shared/lib/copy-text";
import { toast } from "@/shared/lib/toast-store";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import {
  COMPETITOR_DISCOVERY_ROUTER_PRESETS,
  COMPETITOR_PLATFORM_REA_LEDGER,
  CREATOR_STUDIO_PIPELINE_STEPS,
  DEFAULT_PROMO_MEDIA_FILTER_STATE,
  SERIES_LANDING_VIEW_MODES,
  matchesPromoMediaFilter,
  runSameDocumentViewTransition,
  type MediaAspectFilter,
  type PromoMediaFilterState,
  type SeriesLandingViewMode,
} from "@/shared/navigation/webtoon-platform-router-ux-model";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";

import { PROMO_VIDEO_CATEGORIES, PROMO_VIDEO_ITEMS, promoVideosByCategory, type PromoVideoItem } from "./promo-video-library";
import { PromoClipPlayer } from "./PromoClipPlayer";
import { promoClipPoster } from "./promo-clip-posters";

import "./marketing-page.css";
import "./promo-video-library.css";
import { buildPromoLibraryManifestCsv } from "./promo-library-manifest-csv";

const COPY = {
  ko: {
    pageTitle: "홍보 영상 자료실",
    metaDescription:
      "툰스튜디오 홍보에 쓰는 생성형 AI 영상 219편을 카테고리별로 모았어요. 미리 보고 원본을 내려받아 쇼츠와 마케팅 소재로 활용하세요.",
    imageAlt: "툰스튜디오 홍보 영상 자료실",
    back: "서비스 소개",
    eyebrow: "PROMO VIDEO LIBRARY",
    title: ["홍보 영상,", "한곳에 모았어요."],
    lead: "지금까지 만든 홍보 영상을 카테고리별로 모아 둔 자료실이에요. 나중에 쇼츠를 새로 편집하거나 마케팅 소재가 필요할 때, 여기서 미리 보고 원본 파일을 바로 내려받을 수 있어요.",
    notice:
      "이 자료실의 영상은 전부 생성형 AI로 만든 개념 영상이에요. 실제 제품 화면 캡처가 아니라 분위기와 흐름을 전하는 홍보 소재라, 화면 구성은 실제 제품과 다를 수 있어요.",
    howto:
      "각 항목의 재생 버튼으로 바로 확인하고, 원본 내려받기로 MP4 파일을 가져가세요. 지금 사이트 어딘가에 걸려 쓰이는 영상은 항목마다 '쓰는 곳'으로 표시했어요.",
    factsLabel: "자료실 규모",
    jumpLabel: "카테고리 바로가기",
    clipsUnit: "편",
    specLabel: "규격",
    usageLabel: "쓰는 곳",
    download: "원본 내려받기",
    copyClipLink: "클립 링크 복사",
    clipLinkCopied: "클립 링크 복사됨",
    conceptBadge: "개념 영상",
    closingTitle: "영상이 쓰이는 자리도 함께 보세요.",
    closingBody:
      "이 자료실의 영상 상당수는 이미 브랜드 필름과 제품 투어, 기능 요약 페이지에 걸려 있어요. 완성된 화면에서 어떻게 보이는지 먼저 확인하거나, 내 작품의 홍보 예고편을 직접 만들어 보세요.",
    closingBrandFilm: "브랜드 필름 보기",
    closingTour: "제품 투어 보기",
    closingPromoStudio: "내 작품 홍보 영상 만들기",
    closingPromoteBoard: "작품 홍보",
    closingCuts: "컷츠",
    wayfindingLabel: "영상·홍보 바로가기",
    viewModeLabel: "화면 보기 방식",
    aspectFilterLabel: "화면 비율 필터",
    aspectAll: "전체 비율",
    aspectLandscape: "가로 16:9",
    aspectVertical: "세로 9:16 쇼츠",
    aspectSquare: "정사각 1:1",
    searchPlaceholder: "영상 제목·설명·쓰는 곳으로 검색",
    resetFilter: "필터 초기화",
    copyFilterLink: "조건 주소 복사",
    filterLinkCopied: "조건 주소 복사됨",
    exportCsv: "목록 CSV 저장",
    activeFiltersLabel: "적용 중인 조건",
    clearQueryPrefix: "검색어 해제",
    clearCategoryPrefix: "분류 해제",
    clearAspectPrefix: "비율 해제",
    reaBenchmarkTitle:
      "웹툰·창작 서비스의 구성과 사용 흐름 참고 자료",
    pipelineLabel: "창작·예고편·배포 동선",
    discoveryPresetsLabel: "경쟁사 표준 탐색·랭킹 바로가기",
    relatedMenu: "홍보 메뉴",
    conceptNotice: "생성형 AI 개념 영상이에요. 실제 제품 화면과 다를 수 있어요.",
    categoryFilterLabel: "영상 분류",
    categoryAll: "전체 분류",
    helpLabel: "다운로드·활용 안내",
    referenceLabel: "제작·탐색 참고 자료",
    emptyTitle: "조건에 맞는 영상이 없어요",
    emptyBody: "검색어·분류·화면 비율을 확인하거나 필터를 초기화해 주세요.",
    jumpHelp: "현재 조건에 맞는 영상이 있는 분류로 이동해요. 다른 분류를 보려면 위에서 전체 분류를 선택하세요.",
  },
  en: {
    pageTitle: "Promo Video Library",
    metaDescription:
      "All 219 AI-generated ToonStudio promo clips in one library, organized by category. Preview each clip and download the originals for shorts and marketing use.",
    imageAlt: "ToonStudio promo video library",
    back: "About ToonStudio",
    eyebrow: "PROMO VIDEO LIBRARY",
    title: ["Every promo clip,", "in one library."],
    lead: "A library of every promo clip we have made, organized by category. When you need to cut a new short or pull marketing material later, preview a clip here and download the original file right away.",
    notice:
      "Every clip in this library is an AI-generated concept video. They are promotional material that conveys mood and flow — not captures of the actual product — so layouts may differ from the real product.",
    howto:
      "Press play on any item to preview it, and use Download original to take the MP4 with you. Clips already running somewhere on the site are marked with where they are used.",
    factsLabel: "Library at a glance",
    jumpLabel: "Jump to a category",
    clipsUnit: " clips",
    specLabel: "Spec",
    usageLabel: "Used on",
    download: "Download original",
    copyClipLink: "Copy clip link",
    clipLinkCopied: "Clip link copied",
    conceptBadge: "Concept clip",
    closingTitle: "See the clips where they run.",
    closingBody:
      "Many of these clips already run on the brand film, the product tour and the features overview. Check how they look in the finished pages first, or make a promo trailer for your own work.",
    closingBrandFilm: "Watch the brand film",
    closingTour: "Watch the product tour",
    closingPromoStudio: "Make a promo for my work",
    closingPromoteBoard: "Promote",
    closingCuts: "Cuts",
    wayfindingLabel: "Video & promotion shortcuts",
    viewModeLabel: "View mode",
    aspectFilterLabel: "Aspect ratio filter",
    aspectAll: "All ratios",
    aspectLandscape: "16:9 Landscape",
    aspectVertical: "9:16 Shorts",
    aspectSquare: "1:1 Square",
    searchPlaceholder: "Search by clip title, description or usage",
    resetFilter: "Reset filters",
    copyFilterLink: "Copy filtered URL",
    filterLinkCopied: "Filtered URL copied",
    exportCsv: "Export CSV manifest",
    activeFiltersLabel: "Active filters",
    clearQueryPrefix: "Clear query",
    clearCategoryPrefix: "Clear category",
    clearAspectPrefix: "Clear ratio",
    reaBenchmarkTitle:
      "Reference material on webtoon and creator service workflows",
    pipelineLabel: "Creator-to-promotion flow",
    discoveryPresetsLabel: "Competitor-Standard Discovery & Ranking Presets",
    relatedMenu: "Promo menu",
    conceptNotice: "AI-generated concept clips. They may differ from the actual product.",
    categoryFilterLabel: "Clip category",
    categoryAll: "All categories",
    helpLabel: "Download and usage guide",
    referenceLabel: "Creation and discovery references",
    emptyTitle: "No clips match these filters",
    emptyBody: "Check the search, category or aspect ratio, or reset the filters.",
    jumpHelp: "Jump to categories that match the current filters. Select all categories above to browse another category.",
  },
} as const;

function readPromoFilter(search: string): PromoMediaFilterState {
  const params = new URLSearchParams(search);
  return {
    viewMode: SERIES_LANDING_VIEW_MODES.find((mode) => mode.id === params.get("promo-view"))?.id ?? DEFAULT_PROMO_MEDIA_FILTER_STATE.viewMode,
    aspectFilter: (["all", "landscape-16-9", "vertical-9-16", "square-1-1"] as const).find((aspect) => aspect === params.get("promo-ratio")) ?? "all",
    categoryFilter: PROMO_VIDEO_CATEGORIES.find((category) => category.id === params.get("promo-category"))?.id ?? "all",
    searchQuery: params.get("promo-q") ?? "",
  };
}

function samePromoFilter(left: PromoMediaFilterState, right: PromoMediaFilterState): boolean {
  return left.viewMode === right.viewMode && left.aspectFilter === right.aspectFilter
    && left.categoryFilter === right.categoryFilter && left.searchQuery === right.searchQuery;
}

function closePromoDisclosure(event: globalThis.KeyboardEvent, root: HTMLElement | null): void {
  if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !(event.target instanceof Element) || !root?.contains(event.target)) return;
  const owner = event.target.closest("[data-promo-disclosure]");
  const nested = event.target instanceof Element ? event.target.closest("details[open]") : null;
  if (!(nested instanceof HTMLDetailsElement) || !owner || !owner.contains(nested)) return;
  event.preventDefault(); event.stopPropagation();
  nested.open = false;
  nested.querySelector("summary")?.focus();
}

function PromoVideoCard({
  item,
  pathname,
}: {
  readonly item: PromoVideoItem;
  readonly pathname: string;
}) {
  const bi = useBilingualLocalizer("domains.marketing.PromoVideoLibraryPage");
  const copy = bi(COPY.ko, COPY.en);
  const itemCopy = bi(item.ko, item.en);
  const usage = bi(item.usage.ko, item.usage.en);
  const note = item.note ? bi(item.note.ko, item.note.en) : undefined;
  const [copied, setCopied] = useState(false);

  const handleCopyClipLink = async () => {
    const clipAnchor = `promo-clip-${item.id}`;
    const targetUrl = `${window.location.origin}${pathname}?promo-q=${encodeURIComponent(itemCopy.title)}#${clipAnchor}`;
    try {
      if (!(await copyText(targetUrl))) throw new Error("copy failed");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <li
      id={`promo-clip-${item.id}`}
      className="promo-library__card mk-card"
      data-promo-video={item.id}
    >
      <header className="promo-library__card-heading"><h3 className="[word-break:keep-all]">{itemCopy.title}</h3></header>
      {/*
        자료실은 목록 페이지라 자동재생을 쓰지 않는다. 수십 개 영상이 한꺼번에
        움직이면 어지럽고 데이터도 많이 쓰며, 움직임 최소화를 선호하는
        사용자에게도 안전하지 않다. 재생은 사용자가 직접 누를 때만 일어난다.
      */}
      <PromoClipPlayer
        src={item.src}
        poster={promoClipPoster(item.src)}
        width={item.width}
        height={item.height}
        title={itemCopy.title}
      />
      <div className="promo-library__card-copy [word-break:keep-all]">
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            {bi("영상 정보", "Clip details")}
            <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <p>{itemCopy.body}</p>
          {note ? <p className="promo-library__note">{note}</p> : null}
          <div className="promo-library__meta">
            <span className="mk-badge">
              <Film size={13} aria-hidden="true" />
              {copy.conceptBadge}
            </span>
            <span className="promo-library__spec tabular-nums">
              {copy.specLabel} {item.width}×{item.height} · {item.durationLabel}
            </span>
          </div>
          <p className="promo-library__usage">
            <span>{copy.usageLabel}</span>
            {usage}
          </p>
        </details>
        <div className="promo-library__card-actions flex flex-wrap items-center gap-2">
          <a href={item.src} download aria-label={`${itemCopy.title} · ${copy.download} MP4`} className="mk-button min-h-11 [word-break:keep-all]">
            <Download size={15} aria-hidden="true" />
            {copy.download}
          </a>
          <button
            type="button"
            data-testid={`promo-copy-clip-${item.id}`}
            onClick={() => { void handleCopyClipLink(); }}
            aria-label={`${itemCopy.title} · ${copy.copyClipLink}`}
            className="mk-button min-h-11 [word-break:keep-all]"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copied ? copy.clipLinkCopied : copy.copyClipLink}
          </button>
        </div>
      </div>
    </li>
  );
}

const INITIAL_PROMO_VISIBLE = 24;

export function PromoVideoLibraryPage() {
  const bi = useBilingualLocalizer("domains.marketing.PromoVideoLibraryPage");
  const language = useI18n((state) => state.lang);
  const documentLocale = normalizeLocaleCode(language) || "en";
  const isKo = documentLocale === "ko";
  const copy = bi(COPY.ko, COPY.en);
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const routeRef = useRef(location);
  routeRef.current = location;
  const mounted = useRef(true);
  const [filter, setFilter] = useState<PromoMediaFilterState>(() => readPromoFilter(location.search));
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_PROMO_VISIBLE);
  const filterRef = useRef(filter);
  const authoredSearch = useRef<string | null>(null);
  const composing = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const closeDisclosure = (event: globalThis.KeyboardEvent) => closePromoDisclosure(event, rootRef.current);
    document.addEventListener("keydown", closeDisclosure);
    return () => document.removeEventListener("keydown", closeDisclosure);
  }, []);
  useLayoutEffect(() => {
    if (navigationType !== "POP" && authoredSearch.current === location.search) { authoredSearch.current = null; return; }
    authoredSearch.current = null; composing.current = false;
    const restored = readPromoFilter(location.search);
    if (samePromoFilter(filterRef.current, restored)) return;
    filterRef.current = restored; setFilter(restored);
  }, [location.key, location.search, navigationType]);
  const patchFilter = (patch: Partial<PromoMediaFilterState>, writeUrl = true) => {
    if (!mounted.current) return;
    const next = { ...filterRef.current, ...patch };
    filterRef.current = next; setFilter(next);
    if (!writeUrl) return;
    const currentRoute = routeRef.current;
    const params = new URLSearchParams(currentRoute.search);
    for (const [key, value, defaultValue] of [
      ["promo-q", next.searchQuery, ""], ["promo-category", next.categoryFilter, "all"],
      ["promo-ratio", next.aspectFilter, "all"], ["promo-view", next.viewMode, "card"],
    ] as const) { if (value === defaultValue) params.delete(key); else params.set(key, value); }
    const search = params.size ? `?${params.toString()}` : "";
    let hash = currentRoute.hash;
    if (hash.startsWith("#promo-category-")) {
      const targetCategory = hash.slice("#promo-category-".length);
      if (!PROMO_VIDEO_ITEMS.some((item) => item.categoryId === targetCategory && matchesPromoMediaFilter(item, next))) hash = "";
    }
    if (search === currentRoute.search && hash === currentRoute.hash) return;
    authoredSearch.current = search;
    navigate({ pathname: currentRoute.pathname, search, hash }, { replace: true, state: currentRoute.state });
  };

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);
  usePageSocialMeta({
    canonicalPath: "/promo-library",
    title: copy.pageTitle,
    description: copy.metaDescription,
    image: `${SITE_URL}/brand/toonstudio-og.png`,
    imageAlt: copy.imageAlt,
  });

  const updateViewMode = (viewMode: SeriesLandingViewMode) => {
    runSameDocumentViewTransition(() => {
      patchFilter({ viewMode });
    });
  };

  const updateAspectFilter = (aspectFilter: MediaAspectFilter) => {
    runSameDocumentViewTransition(() => {
      patchFilter({ aspectFilter });
    });
  };

  const hasActiveFilter =
    filter.aspectFilter !== "all" ||
    filter.categoryFilter !== "all" ||
    filter.searchQuery.trim().length > 0;

  const categoryResults = PROMO_VIDEO_CATEGORIES.map((category) => ({ category, items: promoVideosByCategory(category.id).filter((item) => matchesPromoMediaFilter(item, filter)) }));
  const matchedItems = categoryResults.flatMap((entry) => entry.items);
  const resultCount = matchedItems.length;
  const autoExpandPromo = hasActiveFilter || Boolean(location.hash);
  const initialWindowBudget = autoExpandPromo ? Number.POSITIVE_INFINITY : visibleLimit;
  const windowedCategoryResults = categoryResults.reduce<{
    readonly budget: number;
    readonly list: readonly { category: (typeof categoryResults)[number]["category"]; items: readonly PromoVideoItem[] }[];
  }>(
    (acc, { category, items }) => {
      const slice = acc.budget <= 0 ? ([] as readonly PromoVideoItem[]) : items.slice(0, acc.budget);
      return {
        budget: acc.budget - slice.length,
        list: [...acc.list, { category, items: slice }],
      };
    },
    { budget: initialWindowBudget, list: [] },
  ).list;
  const renderedPromoCount = windowedCategoryResults.reduce((sum, entry) => sum + entry.items.length, 0);
  const remainingPromoCount = Math.max(0, resultCount - renderedPromoCount);

  const aspectOptions: readonly { id: MediaAspectFilter; label: string }[] = [
    { id: "all", label: copy.aspectAll },
    { id: "landscape-16-9", label: copy.aspectLandscape },
    { id: "vertical-9-16", label: copy.aspectVertical },
    { id: "square-1-1", label: copy.aspectSquare },
  ];

  // 폰은 분류 칸 하나만 두고 비율은 더보기에서 고른다. 고른 비율은 찾기 칸 아래 표식으로 보이고, 다시 고르면 풀린다.
  const aspectInMenu = useMediaQuery(SCENE_NARROW);
  const aspectItems: MoreItem[] = aspectInMenu ? aspectOptions.filter((option) => option.id !== "all").map((option) => ({
    id: `aspect-${option.id}`, label: option.label, icon: option.id === "vertical-9-16" ? RectangleVertical : option.id === "square-1-1" ? Square : RectangleHorizontal,
    active: filter.aspectFilter === option.id, onSelect: () => updateAspectFilter(filter.aspectFilter === option.id ? "all" : option.id),
  })) : [];

  const activeCategoryObj = PROMO_VIDEO_CATEGORIES.find((entry) => entry.id === filter.categoryFilter);
  const activeAspectObj = aspectOptions.find((entry) => entry.id === filter.aspectFilter);

  const handleCopyFilteredUrl = async () => {
    const fullUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    try {
      if (!(await copyText(fullUrl))) throw new Error("copy failed");
      toast(copy.filterLinkCopied, { tone: "success" });
    } catch {
      toast(bi("복사하지 못했어요", "Could not copy"), { tone: "error" });
    }
  };

  // 활용 안내는 목록 아래에 접혀 있다. 더보기에서 고르면 펼치고 그 자리로 간다.
  const openGuide = () => {
    const guide = rootRef.current?.querySelector<HTMLDetailsElement>("#promo-guide");
    if (!guide) return;
    guide.open = true;
    guide.scrollIntoView({ block: "start" });
    guide.querySelector("summary")?.focus({ preventScroll: true });
  };

  const handleExportCsv = () => {
    if (matchedItems.length === 0) return;
    const csv = buildPromoLibraryManifestCsv(matchedItems, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-promo-clips-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <div
      ref={rootRef}
      className="mk-page promo-library"
      lang={documentLocale}
      data-view-mode={filter.viewMode}
    >
      <header className="mk-shell promo-library__hero">
        <SceneHead
          scene="filming"
          title={bi("영상 모음", "Clips")}
          titleId="promo-library-title"
          corner={<SiteContextualSubNav />}
          action={{ label: bi("재생", "Play"), icon: Film, onSelect: () => rootRef.current?.querySelector("[data-testid^='promo-copy-clip-']")?.closest("article, li")?.scrollIntoView({ block: "start" }) }}
          more={[
            ...aspectItems,
            { label: copy.closingPromoStudio, to: "/showcase/promo", icon: ArrowRight },
            ...SERIES_LANDING_VIEW_MODES.map((mode) => ({
              id: `view-${mode.id}`, label: isKo ? mode.koLabel : mode.enLabel, icon: mode.id === "list" ? List : LayoutGrid,
              active: filter.viewMode === mode.id, onSelect: () => updateViewMode(mode.id),
            })),
            { label: copy.helpLabel, icon: CircleHelp, opensPanel: true, onSelect: openGuide },
            { label: copy.copyFilterLink, icon: Copy, onSelect: () => void handleCopyFilteredUrl() },
            { label: copy.exportCsv, icon: FileSpreadsheet, disabled: resultCount === 0, onSelect: handleExportCsv },
          ] satisfies MoreItem[]}
          moreLabel={bi("더보기", "More")}
        />
        <form className="promo-library__controls" aria-label={bi("홍보 영상 찾기", "Find promo clips")} onSubmit={(event) => {
          event.preventDefault();
          if (!composing.current) patchFilter({ searchQuery: searchInput.current?.value ?? filterRef.current.searchQuery });
        }}>
          <div className="promo-library__controls-row">
            <label className="promo-library__search-box min-h-11">
              <Search size={15} aria-hidden="true" />
              <span className="sr-only">{copy.searchPlaceholder}</span>
              <input ref={searchInput} type="search" value={filter.searchQuery} placeholder={copy.searchPlaceholder}
                className="min-h-11"
                onChange={(event) => patchFilter({ searchQuery: event.currentTarget.value }, !composing.current)}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={(event) => { composing.current = false; patchFilter({ searchQuery: event.currentTarget.value }); }}
                onKeyDown={(event) => { if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }} />
            </label>
            <label className="promo-library__select">
              <span className="sr-only">{copy.categoryFilterLabel}</span>
              <select data-select-native="true" aria-label={copy.categoryFilterLabel} className="min-h-11" value={filter.categoryFilter} onChange={(event) => {
                const categoryFilter = PROMO_VIDEO_CATEGORIES.find((category) => category.id === event.currentTarget.value)?.id ?? "all";
                patchFilter({ categoryFilter });
              }}>
                <option value="all">{`${copy.categoryAll} · ${PROMO_VIDEO_ITEMS.length}${copy.clipsUnit}`}</option>
                {PROMO_VIDEO_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{`${bi(category.ko, category.en).title} · ${promoVideosByCategory(category.id).length}${copy.clipsUnit}`}</option>)}
              </select>
            </label>
            {aspectInMenu ? null : <label className="promo-library__select">
              <span className="sr-only">{copy.aspectFilterLabel}</span>
              <select data-select-native="true" aria-label={copy.aspectFilterLabel} className="min-h-11" value={filter.aspectFilter} onChange={(event) => {
                const aspect = aspectOptions.find((option) => option.id === event.currentTarget.value)?.id;
                if (aspect) updateAspectFilter(aspect);
              }}>{aspectOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
            </label>}
          </div>
          {hasActiveFilter ? (
            <div
              data-testid="promo-active-filters"
              role="group"
              aria-label={copy.activeFiltersLabel}
              className="mt-2 flex flex-wrap items-center gap-2"
            >
              {filter.searchQuery.trim().length > 0 ? (
                <button
                  type="button"
                  data-testid="promo-clear-query"
                  onClick={() => patchFilter({ searchQuery: "" })}
                  className="promo-library__filter-btn inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
                >
                  <span>{`${copy.clearQueryPrefix}: ${filter.searchQuery.trim()}`}</span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
              {filter.categoryFilter !== "all" && activeCategoryObj ? (
                <button
                  type="button"
                  data-testid="promo-clear-category"
                  onClick={() => patchFilter({ categoryFilter: "all" })}
                  className="promo-library__filter-btn inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
                >
                  <span>{`${copy.clearCategoryPrefix}: ${bi(activeCategoryObj.ko, activeCategoryObj.en).title}`}</span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
              {filter.aspectFilter !== "all" && activeAspectObj ? (
                <button
                  type="button"
                  data-testid="promo-clear-aspect"
                  onClick={() => updateAspectFilter("all")}
                  className="promo-library__filter-btn inline-flex min-h-11 items-center gap-1.5 [word-break:keep-all]"
                >
                  <span>{`${copy.clearAspectPrefix}: ${activeAspectObj.label}`}</span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="promo-library__controls-secondary">
            <p role="status" aria-live="polite" aria-atomic="true" className="promo-library__results-count tabular-nums">{bi(`${resultCount} / ${PROMO_VIDEO_ITEMS.length}편`, `${resultCount} / ${PROMO_VIDEO_ITEMS.length} clips`)}</p>
            {hasActiveFilter && resultCount > 0 ? <button type="button" onClick={() => patchFilter(DEFAULT_PROMO_MEDIA_FILTER_STATE)} className="promo-library__filter-btn min-h-11 [word-break:keep-all]"><RotateCcw size={14} aria-hidden="true" />{copy.resetFilter}</button> : null}
          </div>
        </form>
        <SurfaceTelemetryAudioHud
          testId="promo-library-telemetry-hud"
          locale={isKo ? "ko" : "en"}
          title={bi("홍보 영상 클립 비율·표시 분포", "Promo clip ratio & window distribution")}
          summaryBadge={bi(`${resultCount}/${PROMO_VIDEO_ITEMS.length}편`, `${resultCount}/${PROMO_VIDEO_ITEMS.length} clips`)}
          className="mt-3"
          segments={[
            { id: "shorts", label: bi("세로 쇼츠", "Vertical shorts"), value: matchedItems.filter((item) => item.categoryId === "shorts").length, tone: "accent" },
            { id: "wide", label: bi("가로·브랜드", "Landscape & brand"), value: matchedItems.filter((item) => item.categoryId !== "shorts").length, tone: "good" },
            { id: "shown", label: bi("현재 렌더", "Rendered now"), value: renderedPromoCount, tone: "cool" },
          ]}
        />
      </header>
      {resultCount === 0 ? <section className="mk-shell promo-library__empty [word-break:keep-all]" aria-labelledby="promo-library-empty-title"><h2 id="promo-library-empty-title" className="mk-h2 [word-break:keep-all]">{copy.emptyTitle}</h2><p className="mk-body [word-break:keep-all]">{copy.emptyBody}</p><button type="button" className="mk-button mk-button--primary min-h-11 [word-break:keep-all]" onClick={() => patchFilter(DEFAULT_PROMO_MEDIA_FILTER_STATE)}>{copy.resetFilter}</button></section> : null}

      {windowedCategoryResults.map(({ category, items }) => {
        const categoryCopy = bi(category.ko, category.en);
        const fullCategoryCount = categoryResults.find((entry) => entry.category.id === category.id)?.items.length ?? items.length;
        if (items.length === 0) return null;
        return (
          <section
            key={category.id}
            id={`promo-category-${category.id}`}
            tabIndex={-1}
            className="mk-shell promo-library__section"
            aria-labelledby={`promo-category-${category.id}-title`}
          >
            <div className="promo-library__section-head">
              <h2 id={`promo-category-${category.id}-title`} className="mk-h2 [word-break:keep-all]">{categoryCopy.title}</h2>
              <span className="promo-library__count tabular-nums">{fullCategoryCount}{copy.clipsUnit}</span>
            </div>
            <ul className={`promo-library__grid${category.id === "shorts" ? " promo-library__grid--portrait" : ""}`}>
              {items.map((item) => (
                <PromoVideoCard key={item.id} item={item} pathname={location.pathname} />
              ))}
            </ul>
          </section>
        );
      })}

      {remainingPromoCount > 0 ? (
        <div className="mk-shell mt-4 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            className="mk-button mk-button--primary min-h-11 min-w-11 tabular-nums [word-break:keep-all]"
            onClick={() => setVisibleLimit((prev) => prev + INITIAL_PROMO_VISIBLE)}
          >
            {bi(`항목 더보기 (남은 ${remainingPromoCount}개)`, `Show more (${remainingPromoCount} left)`)}
          </button>
          <button
            type="button"
            className="mk-button min-h-11 min-w-11 [word-break:keep-all]"
            onClick={() => setVisibleLimit(PROMO_VIDEO_ITEMS.length)}
          >
            {bi("전체 펼치기", "Expand all")}
          </button>
        </div>
      ) : null}

      <div className="mk-shell promo-library__footer [word-break:keep-all]">
        <details id="promo-guide" className="promo-library__guidance" data-promo-disclosure="true">
          <summary className="min-h-11 [word-break:keep-all]">{copy.helpLabel}</summary>
          <div className="promo-library__guidance-panel">
            <p className="promo-library__concept">{copy.conceptNotice}</p>
            <div className="promo-library__facts tabular-nums" role="group" aria-label={copy.factsLabel}>
              <strong>{bi(`전체 ${PROMO_VIDEO_ITEMS.length}편`, `${PROMO_VIDEO_ITEMS.length} clips total`)}</strong>
              <span>{bi(`세로 쇼츠 ${promoVideosByCategory("shorts").length}편 포함`, `${promoVideosByCategory("shorts").length} vertical shorts included`)}</span>
              <span>{bi("원본 MP4 제공", "Original MP4 files")}</span>
            </div>
            <p className="mk-body">{copy.lead}</p><p className="mk-body promo-library__notice">{copy.notice}</p><p className="mk-body">{copy.howto}</p>
            <nav className="mk-actions" aria-label={copy.wayfindingLabel}>
              <Link href="/showcase/promo" className="mk-button min-h-11 [word-break:keep-all]">{copy.closingPromoStudio}<ArrowRight size={17} aria-hidden="true" /></Link>
              <Link href="/community/promote" className="mk-button min-h-11 [word-break:keep-all]">{copy.closingPromoteBoard}</Link><Link href="/cuts" className="mk-button min-h-11 [word-break:keep-all]">{copy.closingCuts}</Link>
            </nav>
            <p className="mk-body">{copy.jumpHelp}</p>
            <nav className="promo-library__nav" aria-label={copy.jumpLabel}>
              {categoryResults.map(({ category, items }) => {
                const label = `${bi(category.ko, category.en).title} · ${items.length}${copy.clipsUnit}`;
                return items.length > 0 ? <a key={category.id} href={`#promo-category-${category.id}`} className="mk-chip promo-library__nav-chip min-h-11 tabular-nums [word-break:keep-all]">{label}</a> : <span key={category.id} className="mk-chip promo-library__nav-chip tabular-nums [word-break:keep-all]" aria-disabled="true">{label}</span>;
              })}
            </nav>
          </div>
        </details>
        <details className="promo-library__rea-benchmark" data-promo-disclosure="true">
          <summary className="min-h-11 [word-break:keep-all]">{bi("분류별 영상 안내", "About each clip category")}</summary>
          {PROMO_VIDEO_CATEGORIES.map((category) => <div key={category.id}><h3 className="[word-break:keep-all]">{bi(category.ko, category.en).title}</h3><p className="mk-body">{bi(category.ko, category.en).body}</p></div>)}
        </details>
        <details className="promo-library__rea-benchmark" data-promo-disclosure="true">
          <summary className="min-h-11 [word-break:keep-all]">{copy.referenceLabel}</summary>
          <p className="mk-body">{copy.reaBenchmarkTitle}</p>
          <ul className="promo-library__rea-grid">
            {COMPETITOR_PLATFORM_REA_LEDGER.map((entry) => (
              <li key={entry.id} className="promo-library__rea-item" data-rea-platform={entry.id}>
                <strong>
                  {entry.name} ({entry.appVersion})
                </strong>
                <span>{entry.routerFramework}</span>
                <code>{entry.astAnalysisViewEvidenceId}</code>
              </li>
            ))}
          </ul>
          <nav className="promo-library__rea-flows" aria-label={copy.pipelineLabel}>
            <ul className="promo-library__rea-grid">
              {CREATOR_STUDIO_PIPELINE_STEPS.map((step) => (
                <li key={step.id} className="promo-library__rea-item">
                  <Link href={step.toonstudioHref} className="inline-flex min-h-11 min-w-11 items-center [word-break:keep-all]">
                    <strong>{isKo ? step.koTitle : step.enTitle}</strong>
                  </Link>
                  <span>{isKo ? step.koSummary : step.enSummary}</span>
                </li>
              ))}
            </ul>
          </nav>
          <nav className="promo-library__rea-presets" aria-label={copy.discoveryPresetsLabel}>
            {COMPETITOR_DISCOVERY_ROUTER_PRESETS.map((preset) => (
              <Link
                key={preset.id}
                href={preset.toonstudioHref}
                className="mk-chip promo-library__nav-chip min-h-11 [word-break:keep-all]"
              >
                {isKo ? preset.koLabel : preset.enLabel}
              </Link>
            ))}
          </nav>
        </details>
        <section className="mk-closing promo-library__closing" aria-labelledby="promo-library-closing-title">
          <div>
            <h2 id="promo-library-closing-title" className="mk-h2 [word-break:keep-all]">{copy.closingTitle}</h2>
            <p className="mk-body [word-break:keep-all]">{copy.closingBody}</p>
          </div>
          <div className="mk-actions">
            <Link href="/brand-film" className="mk-button mk-button--primary min-h-11">
              {copy.closingBrandFilm}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <Link href="/product-tour" className="mk-button min-h-11">
              {copy.closingTour}
            </Link>
            <Link href="/showcase/promo" className="mk-button min-h-11">
              {copy.closingPromoStudio}
            </Link>
            <Link href="/community/promote" className="mk-button min-h-11">
              {copy.closingPromoteBoard}
            </Link>
          </div>
        </section>
        <div className="promo-library__back">
          <Link href="/about" className="mk-back inline-flex min-h-11 items-center">
            <ArrowLeft size={16} aria-hidden="true" />
            {copy.back}
          </Link>
        </div>
      </div>
    </div>
  );
}
