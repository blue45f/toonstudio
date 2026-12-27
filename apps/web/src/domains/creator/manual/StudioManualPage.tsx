import { ArrowLeft, ArrowRight, BookOpen, Check, Compass, FileSpreadsheet, Keyboard, Link2, ListTree, MessageSquarePlus, Printer, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { toast } from "@/shared/lib/toast-store";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { SectionArt } from "@/shared/components/section-art";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { SceneAction } from "@/shared/components/scene/SceneAction";

import { ManualArticleView } from "./ManualArticleView";
import { ManualAudioVisualGuideStrip } from "./ManualAudioVisualGuideStrip";
import { ManualJourneyHubStrip } from "./ManualJourneyHubStrip";
import { ManualPictureMap } from "./ManualPictureMap";
import { MANUAL_TOOLS } from "./manual-tools";
import { ManualToolTiles } from "./ManualToolTiles";
import { buildManualCatalogCsv, parseManualSearchParams } from "./manual-catalog-csv";
import { MANUAL_ARTICLE_SCENES } from "./manual-article-scenes";
import { manualStudioHref, manualWorkspaceHref } from "./manual-deep-link";
import { ManualHomeView, ManualSearchResults } from "./ManualHomeView";
import { ManualCategoryIcon } from "./ManualCategoryIcon";
import { ManualOriginReturnBanner } from "./ManualInteractiveWorkbench";
import {
  preserveManualReturnQuery,
  resolveManualIncomingReturnContext,
} from "./manual-workbench-model";
import { MANUAL_CATEGORIES, MANUAL_SHORTCUTS, MANUAL_UPDATED, MANUAL_WORKSPACE_LABELS } from "./studio-manual-data";
import {
  findManualArticle,
  findManualCategory,
  MANUAL_BASE_PATH,
  MANUAL_QUERY_LIMIT,
  MANUAL_SUGGESTED_QUERIES,
  MANUAL_ARTICLES_IN_ORDER,
  manualArticleHref,
  manualArticlesInCategory,
  searchManual,
} from "./studio-manual-search";

import "./studio-manual.css";
import "./manual-scene.css";

const CONTENTS_CATEGORY_DOMAIN: Readonly<Record<string, "draw" | "3d" | "character" | "market" | "collab">> = {
  start: "character",
  drawing: "draw",
  comic: "market",
  three: "3d",
  "ai-tools": "collab",
  output: "collab",
  help: "3d",
};

function ManualContents({
  activeId,
  onNavigate,
  instanceId,
  currentSearch,
}: {
  readonly activeId?: string;
  readonly onNavigate: () => void;
  readonly instanceId: string;
  readonly currentSearch: string;
}) {
  const bt = useBilingual("StudioManualPage.contents");
  return (
    <nav aria-label={bt("전체 매뉴얼 목차", "Manual contents")} className="manual-contents">
      <Link
        to={preserveManualReturnQuery(MANUAL_BASE_PATH, currentSearch)}
        onClick={onNavigate}
        aria-current={activeId ? undefined : "page"}
        className="manual-contents-home"
      >
        <BookOpen size={15} aria-hidden="true" />
        {bt("매뉴얼 홈", "Manual home")}
      </Link>
      {MANUAL_CATEGORIES.map((category) => (
        <section
          key={category.id}
          data-manual-domain={CONTENTS_CATEGORY_DOMAIN[category.id] ?? "draw"}
          aria-labelledby={`manual-contents-${instanceId}-${category.id}`}
        >
          <h2 id={`manual-contents-${instanceId}-${category.id}`}><ManualCategoryIcon categoryId={category.id} size={13} />{bt(category.title, category.titleEn)}</h2>
          {manualArticlesInCategory(category.id).map((article) => (
            <Link
              key={article.id}
              to={preserveManualReturnQuery(manualArticleHref(article.id), currentSearch)}
              onClick={onNavigate}
              aria-current={activeId === article.id ? "page" : undefined}
              lang="ko"
            >
              {article.title}
            </Link>
          ))}
        </section>
      ))}
    </nav>
  );
}

/**
 * `/studio/manual` — 검색·목차·단계별 안내·관련 도구 바로가기와 양방향 작업 복귀 동선을 제공한다.
 * 본문은 한국어 원문이며, 화면 안내 문구는 현재 언어로 표시한다.
 */
/** 매뉴얼 첫 화면의 다른 보기(시작 안내·전체 목차). 작업 공간에서 들어온 복귀 문맥은 그대로 잇는다. */
function manualViewHref(view: "guide" | "contents", currentSearch: string): string {
  const base = preserveManualReturnQuery(MANUAL_BASE_PATH, currentSearch);
  return `${base}${base.includes("?") ? "&" : "?"}view=${view}`;
}

export function StudioManualPage() {
  const bt = useBilingual("StudioManualPage");
  const language = useI18n((state) => state.lang);
  const location = useLocation();
  const { articleId } = useParams<{ articleId: string }>();
  const article = findManualArticle(articleId);
  const [searchState, setSearchState] = useState(() => ({
    source: location.search,
    ...parseManualSearchParams(location.search),
  }));
  // 검색어를 타이핑할 때는 로컬 입력을 유지하고, 같은 경로의 새 주소를 열 때만 다시 읽는다.
  const search = searchState.source === location.search ? searchState : {
    source: location.search,
    ...parseManualSearchParams(location.search),
  };
  if (search !== searchState) setSearchState(search);
  const { query, category } = search;
  function setQuery(query: string) {
    setSearchState({ ...search, query });
  }
  function setCategory(category: string) {
    setSearchState({ ...search, category });
  }
  const [copiedManualLink, setCopiedManualLink] = useState(false);
  const [dismissedReturnTo, setDismissedReturnTo] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentsRef = useRef<HTMLDetailsElement>(null);
  const searching = query.trim().length > 0 || category !== "all";
  const notFound = Boolean(articleId && !article);
  const title = notFound
    ? bt("문서를 찾을 수 없어요", "Article not found")
    : article?.title ?? bt("스튜디오 매뉴얼", "Studio manual");
  const categoryTitle = article ? findManualCategory(article.category) : undefined;
  const incomingReturnContext = resolveManualIncomingReturnContext(location.search);
  const showOriginReturnBanner =
    incomingReturnContext !== null && dismissedReturnTo !== incomingReturnContext.returnTo;
  const manualHomeHref = preserveManualReturnQuery(MANUAL_BASE_PATH, location.search);
  const view = new URLSearchParams(location.search).get("view");
  const contentsView = !articleId && view === "contents";
  // 맨 /studio/manual 은 그림 지도 한 장. 예전 첫 화면(시작 안내·직군·공정)은 ?view=guide 에 그대로 있다.
  const sceneMode = !articleId && view !== "guide" && !contentsView;
  const sceneHome = sceneMode && !searching;
  // 그림 머리를 쓰는 화면에는 옆 목차·상단 줄·꼬리말을 따로 두지 않는다.
  const pictureHead = sceneMode || contentsView || Boolean(article);

  useEffect(() => {
    document.title = `${title} · ${bt("ToonStudio 사용자 매뉴얼", "ToonStudio user guide")}`;
  }, [bt, title]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target;
      if (event.defaultPrevented || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      event.preventDefault();
      // 문서에서는 찾기 칸이 접혀 있다. 칸이 놓인 뒤에 초점을 준다.
      setFindOpen(true);
      if (searchRef.current) searchRef.current.focus();
      else requestAnimationFrame(() => searchRef.current?.focus());
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  function resetSearch() {
    setSearchState({ ...search, query: "", category: "all" });
  }
  function navigateDocument() {
    resetSearch();
    setFindOpen(false);
    if (contentsRef.current) contentsRef.current.open = false;
  }
  function pickQuery(value: string) {
    setQuery(value);
    searchRef.current?.focus();
  }
  async function handleCopyManualLink() {
    const params = new URLSearchParams(location.search);
    if (query.trim()) params.set("q", query.trim());
    else params.delete("q");
    if (category !== "all") params.set("cat", category);
    else params.delete("cat");
    const qs = params.toString();
    const ok = await copyText(`${window.location.origin}${location.pathname}${qs ? `?${qs}` : ""}`);
    if (ok) {
      setCopiedManualLink(true);
      window.setTimeout(() => setCopiedManualLink(false), 2000);
    } else {
      toast(bt("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
    }
  }
  function handleExportCatalogCsv() {
    const matched = searching ? searchManual(query, category) : (article ? [article] : MANUAL_ARTICLES_IN_ORDER);
    const source = matched.length > 0 ? matched : MANUAL_ARTICLES_IN_ORDER;
    const csv = buildManualCatalogCsv(source);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-manual-catalog-${article?.id ?? category}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const moreItems: MoreItem[] = [
    { label: bt("전체 목차", "All contents"), icon: ListTree, to: manualViewHref("contents", location.search) },
    { label: bt("시작 안내", "Getting-started guide"), icon: Compass, to: manualViewHref("guide", location.search) },
    { label: bt("단축키 표", "Shortcut table"), icon: Keyboard, to: preserveManualReturnQuery("/studio/manual/shortcuts#shortcut-table", location.search) },
    { label: copiedManualLink ? bt("매뉴얼 주소 복사됨", "Guide link copied") : bt("매뉴얼 주소 복사", "Copy guide link"), icon: copiedManualLink ? Check : Link2, onSelect: () => { void handleCopyManualLink(); } },
    { label: bt("매뉴얼 목차 CSV", "Export guide CSV"), icon: FileSpreadsheet, onSelect: handleExportCatalogCsv },
    { label: bt("의견 보내기", "Send feedback"), icon: MessageSquarePlus, to: "/feedback" },
  ];

  const workspaceName = article ? MANUAL_WORKSPACE_LABELS[article.workspace] : undefined;

  const searchBar = (
    <div className="manual-search-bar manual-no-print" role="search" aria-label={bt("매뉴얼 검색", "Search the manual")}>
      <div className="manual-search-input">
        <Search size={19} aria-hidden="true" />
        <label className="manual-sr-only" htmlFor="manual-search">{bt("매뉴얼 검색어", "Search terms")}</label>
        <input
          ref={searchRef}
          id="manual-search"
          type="search"
          placeholder={bt("기능 찾기", "Find a feature")}
          maxLength={MANUAL_QUERY_LIMIT}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape") resetSearch(); }}
        />
        <kbd aria-hidden="true">/</kbd>
      </div>
      {sceneHome ? null : (
        <>
          <label className="manual-sr-only" htmlFor="manual-category">{bt("매뉴얼 분류", "Topic")}</label>
          <select id="manual-category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">{bt("전체 분류", "All topics")}</option>
            {MANUAL_CATEGORIES.map((entry) => <option key={entry.id} value={entry.id}>{bt(entry.title, entry.titleEn)}</option>)}
          </select>
        </>
      )}
      {searching ? (
        <button type="button" onClick={resetSearch} className="manual-reset">
          <X size={15} aria-hidden="true" />
          {bt("검색 초기화", "Clear search")}
        </button>
      ) : null}
    </div>
  );

  return (
    <div className="studio-manual" data-testid="studio-manual">
      <a className="manual-skip" data-studio-skip-link="true" href="#manual-content">{bt("매뉴얼 본문으로 건너뛰기", "Skip to manual content")}</a>
      {pictureHead ? null : <header className="manual-header manual-no-print">
        <Link className="manual-brand" to={manualHomeHref} onClick={navigateDocument}>
          <span className="manual-brand-icon" aria-hidden="true"><BookOpen size={18} /></span>
          <span>{bt("사용자 매뉴얼", "User guide")}<small>ToonStudio User Guide</small></span>
        </Link>
        <div className="manual-header-actions">
          <MoreMenu label={bt("더보기", "More")} items={moreItems} />
          <SceneAction to={manualStudioHref(article)} label={bt("스튜디오 열기", "Open Studio")} icon={ArrowRight} />
        </div>
      </header>}
      <div className="manual-layout" data-scene={pictureHead ? "true" : undefined}>
        {pictureHead ? null : <aside className="manual-sidebar manual-no-print">
          <ManualContents activeId={articleId} onNavigate={navigateDocument} instanceId="sidebar" currentSearch={location.search} />
          <p className="manual-updated">
            {bt("한국어 매뉴얼", "Written in Korean")}<br />
            <time dateTime={MANUAL_UPDATED}>{bt(`${MANUAL_UPDATED.replaceAll("-", ".")} 업데이트`, `Updated ${MANUAL_UPDATED}`)}</time>
          </p>
        </aside>}
        <div className="manual-main-column">
          {pictureHead ? null : (
            <details ref={contentsRef} className="manual-mobile-contents manual-no-print">
              <summary>{bt("전체 목차 열기", "Open contents")}</summary>
              <ManualContents activeId={articleId} onNavigate={navigateDocument} instanceId="mobile" currentSearch={location.search} />
            </details>
          )}
          <article id="manual-content" tabIndex={-1} className="manual-content" aria-labelledby="manual-title">
            {showOriginReturnBanner ? (
              <ManualOriginReturnBanner
                context={incomingReturnContext}
                lang={language.startsWith("ko") ? "ko" : "en"}
                onDismiss={() => setDismissedReturnTo(incomingReturnContext.returnTo)}
              />
            ) : null}
            {pictureHead ? null : <nav className="manual-breadcrumb manual-no-print" aria-label={bt("현재 위치", "Breadcrumb")}>
              <Link to={manualHomeHref} onClick={navigateDocument}>{bt("매뉴얼", "Manual")}</Link>
              {categoryTitle ? <><span aria-hidden="true">/</span><span>{bt(categoryTitle.title, categoryTitle.titleEn)}</span></> : null}
              {articleId ? <><span aria-hidden="true">/</span><span aria-current="page" lang={article ? "ko" : undefined}>{title}</span></> : null}
            </nav>}

            {sceneMode ? (
              <section className="manual-scene" aria-labelledby="manual-title">
                <SceneHead
                  scene="bigbrush"
                  size="strip"
                  title={bt("매뉴얼", "Manual")}
                  titleId="manual-title"
                  action={{ to: manualStudioHref(article), label: bt("스튜디오 열기", "Open Studio"), icon: ArrowRight }}
                  moreLabel={bt("더보기", "More")}
                  more={moreItems}
                />
                {searchBar}
                {searching ? null : <ManualJourneyHubStrip currentSearch={location.search} onNavigate={navigateDocument} />}
                {searching ? null : <ManualPictureMap currentSearch={location.search} onNavigate={navigateDocument} />}
                {searching ? null : <ManualAudioVisualGuideStrip className="manual-no-print" />}
                {searching ? null : (
                  <details className="manual-fold manual-no-print">
                    <summary><strong>{bt(`자주 쓰는 도구 ${MANUAL_TOOLS.filter((tool) => Boolean(tool.art)).length}`, `Core tools ${MANUAL_TOOLS.filter((tool) => Boolean(tool.art)).length}`)}</strong></summary>
                    <ManualToolTiles group="main" />
                  </details>
                )}
                {searching ? null : (
                  <details className="manual-fold manual-map-more manual-no-print">
                    <summary><strong>{bt(`도구 더 보기 ${MANUAL_TOOLS.filter((tool) => !tool.art).length}`, `More tools ${MANUAL_TOOLS.filter((tool) => !tool.art).length}`)}</strong></summary>
                    <ManualToolTiles group="more" />
                  </details>
                )}
              </section>
            ) : contentsView ? (
              <section className="manual-scene" aria-labelledby="manual-title">
                <SceneHead
                  scene="guide"
                  size="strip"
                  title={bt("전체 목차", "All contents")}
                  titleId="manual-title"
                  moreLabel={bt("더보기", "More")}
                  more={[{ label: bt("매뉴얼 첫 화면", "Manual home"), icon: ArrowLeft, to: manualHomeHref }, ...moreItems.slice(1)]}
                />
                <ManualContents activeId={undefined} onNavigate={navigateDocument} instanceId="page" currentSearch={location.search} />
              </section>
            ) : article ? (
              <div className="manual-scene">
                <SceneHead
                  scene={MANUAL_ARTICLE_SCENES[article.id]?.head ?? "guide"}
                  size="strip"
                  title={title}
                  titleId="manual-title"
                  corner={
                    <SceneSwitch
                      label={bt("매뉴얼", "Manual")}
                      items={[
                        { id: "home", label: bt("매뉴얼 첫 화면", "Manual home"), icon: ArrowLeft, to: manualHomeHref, onSelect: navigateDocument },
                        ...MANUAL_ARTICLES_IN_ORDER.map((entry) => ({
                          id: entry.id, label: entry.title, active: entry.id === article.id,
                          to: preserveManualReturnQuery(manualArticleHref(entry.id), location.search), onSelect: navigateDocument,
                        })),
                      ]}
                    />
                  }
                  action={{ to: manualWorkspaceHref(article), label: workspaceName ? bt(workspaceName.ko, workspaceName.en) : bt("관련 작업 공간 열기", "Open the related workspace"), icon: ArrowRight }}
                  moreLabel={bt("더보기", "More")}
                  more={[
                    { label: bt("기능 찾기", "Find a feature"), icon: Search, opensPanel: true, onSelect: () => { setFindOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); } },
                    { label: bt("스튜디오 열기", "Open Studio"), icon: ArrowRight, to: manualStudioHref(article) },
                    { label: bt("인쇄", "Print"), icon: Printer, onSelect: () => window.setTimeout(() => window.print(), 0) },
                    ...moreItems,
                  ]}
                />
                {findOpen || searching ? searchBar : null}
              </div>
            ) : !articleId || searching ? (
              <section className="manual-hero" aria-labelledby="manual-title">
                <div className="manual-hero-main">
                <p className="manual-eyebrow">ToonStudio user guide</p>
                <h1 id="manual-title">{searching ? bt("매뉴얼 검색", "Search the manual") : bt("무엇을 도와드릴까요?", "How can we help?")}</h1>
                {!searching ? (
                  <p className="manual-summary">{bt("처음 그리는 한 컷부터 AI와 음악 도구, 문제 해결까지 필요한 기능을 찾아보세요.","From your first panel to AI, music tools and troubleshooting — find what you need, when you need it.")}</p>
                ) : null}
                {searchBar}
                <div className="manual-chips manual-no-print" aria-label={bt("추천 검색어", "Suggested searches")}>
                  <span>{bt("많이 찾는 기능", "Popular")}</span>
                  {MANUAL_SUGGESTED_QUERIES.map((suggestion) => (
                    <button key={suggestion} type="button" className="fx-press" aria-pressed={query === suggestion} onClick={() => pickQuery(suggestion)}>{suggestion}</button>
                  ))}
                </div>
                {!searching ? (
                  <nav className="manual-quick-jumps manual-no-print" aria-label={bt("핵심 섹션·단축키 바로가기", "Quick jumps to workflows & shortcuts")}>
                    <a href="#manual-serial-compass" className="manual-jump-pill">
                      {bt("5단계 제작 공정", "5-stage flow")}
                    </a>
                    <a href="#manual-pipeline-title" className="manual-jump-pill">
                      {bt("5단계 공정 체크", "5-stage checks")}
                    </a>
                    <Link to={preserveManualReturnQuery("/studio/manual/shortcuts#shortcut-table", location.search)} onClick={navigateDocument} className="manual-jump-pill">
                      {bt(`단축키 표 (${MANUAL_SHORTCUTS.length}종)`, `Shortcuts (${MANUAL_SHORTCUTS.length})`)}
                    </Link>
                    <Link to={preserveManualReturnQuery("/studio/manual/ai-director#zero-billing-credits", location.search)} onClick={navigateDocument} className="manual-jump-pill">
                      {bt("₩0 무료 크레딧 활용", "₩0 free credits")}
                    </Link>
                  </nav>
                ) : null}
                {!language.startsWith("ko") ? (
                  <p className="manual-language-note">{bt("매뉴얼 본문은 아직 한국어로만 볼 수 있어요.","Article text is currently available in Korean.")}</p>
                ) : null}
                </div>
                {!searching ? (
                  <SectionArt image="learn" className="manual-hero-art" />
                ) : null}
              </section>
            ) : (
              searchBar
            )}

            {searching ? (
              <ManualSearchResults
                query={query}
                category={category}
                onReset={resetSearch}
                onPickQuery={pickQuery}
                onNavigate={navigateDocument}
                suggestions={MANUAL_SUGGESTED_QUERIES}
                currentSearch={location.search}
              />
            ) : sceneMode || contentsView ? null : !articleId ? (
              <>
                <ManualAudioVisualGuideStrip className="manual-no-print mb-6" />
                <PageMotionExplainerBanner
                  id="manual-motion-guide"
                  locale={language.startsWith("en") ? "en" : "ko"}
                  domain="draw"
                  defaultCollapsed
                  className="manual-no-print mb-6"
                  heading={bt(
                    "막힌 조작법을 4초 흐름으로 보고 바로 원고로 이어가세요",
                    "Preview key studio workflows in 4 seconds and jump straight back to your page",
                  )}
                  summary={bt(
                    "단축키 검색, 직군별 실전 활용 가이드, 완성 1컷 4겹 벗겨보기를 순서대로 훑어보면 필요한 조작법만 빠르게 찾을 수 있습니다.",
                    "Search tools with `/`, switch across creator role playbooks, and peel the 4-layer panel breakdown to find exact controls fast.",
                  )}
                  steps={[
                    {
                      id: "manual-search",
                      label: bt("키워드 즉시 검색", "Instant `/` search"),
                      detail: bt(
                        "키보드 `/`를 눌러 브러시·말풍선·OST·내보내기 문서를 바로 찾습니다.",
                        "Press `/` anywhere to filter brush, lettering, OST, or export guides immediately.",
                      ),
                      previewTimeSec: 0,
                    },
                    {
                      id: "manual-xray",
                      label: bt("4겹 컷 분해 보기", "4-layer panel X-Ray"),
                      detail: bt(
                        "3D 구도·선화·채색·말풍선 레이어가 한 컷으로 합쳐지는 순서를 직접 벗겨 봅니다.",
                        "Peel 3D framing, ink, color, and lettering layers to see how one finished panel comes together.",
                      ),
                      previewTimeSec: 1.4,
                    },
                    {
                      id: "manual-deeplink",
                      label: bt("도구 바로 실행", "Deep-link to tool"),
                      detail: bt(
                        "각 문서의 바로가기로 해당 작업실에 들어가고 끝나면 매뉴얼로 바로 복귀합니다.",
                        "Open the exact studio tool from any guide section with return context preserved.",
                      ),
                      previewTimeSec: 2.8,
                    },
                  ]}
                  cta={{
                    label: bt("첫 컷 시작 문서 보기", "Read first-panel guide"),
                    href: preserveManualReturnQuery("/studio/manual/getting-started", location.search),
                  }}
                  videoSrc="/brand/page-guides/studio-manual.mp4"
                  posterSrc="/brand/atelier-editorial/hero-sunlit-atelier.webp"
                  posterAlt={bt(
                    "스튜디오 사용자 매뉴얼 검색과 4겹 컷 분해를 보여 주는 4초 안내 영상",
                    "4-second guide showing manual search and 4-layer panel walkthrough",
                  )}
                />
                <ManualHomeView
                  onNavigate={navigateDocument}
                  onPickQuery={pickQuery}
                  currentSearch={location.search}
                />
              </>
            ) : article ? (
              <ManualArticleView article={article} />
            ) : (
              <div className="manual-empty">
                <h1 id="manual-title">{title}</h1>
                <p>{bt("주소가 바뀌었거나 없는 문서예요. 목차나 검색으로 필요한 기능을 찾아보세요.","This address changed or the article doesn't exist. Use the contents or search to find what you need.")}</p>
                <Link className="manual-secondary" to={manualHomeHref}>{bt("매뉴얼 홈으로 돌아가기", "Back to the manual home")}</Link>
              </div>
            )}
          </article>
          {sceneMode || article ? null : <footer className="manual-footer manual-no-print">
            <p>{bt("표현 방법은 제작 강좌에서 배우고, 프로그램 조작법은 이 매뉴얼에서 찾아보세요.","Courses teach creative technique; this manual explains how the program works.")}</p>
            <Link to="/feedback">{bt("설명이 부족하거나 기능에 문제가 있나요? 의견 보내기", "Something unclear or broken? Send feedback")} →</Link>
            <p>{bt("작업 공간이나 기기, 사용자 설정에 따라 쓸 수 있는 기능이 다를 수 있어요. 실제 화면의 지원 안내도 함께 확인하세요.","Available features depend on the workspace, device and settings. Check the in-app notes as well.")}</p>
          </footer>}
        </div>
      </div>
    </div>
  );
}
