import { BookOpen, Check, ExternalLink, FileSpreadsheet, Link2, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { SectionArt } from "@/shared/components/section-art";

import { ManualArticleView } from "./ManualArticleView";
import { buildManualCatalogCsv, parseManualSearchParams } from "./manual-catalog-csv";
import { manualStudioHref } from "./manual-deep-link";
import { ManualHomeView, ManualSearchResults } from "./ManualHomeView";
import { ManualCategoryIcon } from "./ManualCategoryIcon";
import { ManualOriginReturnBanner } from "./ManualInteractiveWorkbench";
import {
  preserveManualReturnQuery,
  resolveManualIncomingReturnContext,
} from "./manual-workbench-model";
import { MANUAL_CATEGORIES, MANUAL_UPDATED } from "./studio-manual-data";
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
export function StudioManualPage() {
  const bt = useBilingual("StudioManualPage");
  const language = useI18n((state) => state.lang);
  const location = useLocation();
  const { articleId } = useParams<{ articleId: string }>();
  const article = findManualArticle(articleId);
  const initialSearch = parseManualSearchParams(location.search);
  const [query, setQuery] = useState(initialSearch.query);
  const [category, setCategory] = useState(initialSearch.category);
  const [copiedManualLink, setCopiedManualLink] = useState(false);
  const [dismissedReturnTo, setDismissedReturnTo] = useState<string | null>(null);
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

  useEffect(() => {
    document.title = `${title} · ${bt("ToonStudio 사용자 매뉴얼", "ToonStudio user guide")}`;
  }, [bt, title]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target;
      if (event.defaultPrevented || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  function resetSearch() {
    setQuery("");
    setCategory("all");
  }
  function navigateDocument() {
    resetSearch();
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

  const searchBar = (
    <div className="manual-search-bar manual-no-print" role="search" aria-label={bt("매뉴얼 검색", "Search the manual")}>
      <div className="manual-search-input">
        <Search size={19} aria-hidden="true" />
        <label className="manual-sr-only" htmlFor="manual-search">{bt("매뉴얼 검색어", "Search terms")}</label>
        <input
          ref={searchRef}
          id="manual-search"
          type="search"
          placeholder={bt("기능이나 궁금한 내용을 검색하세요", "Search features or questions")}
          maxLength={MANUAL_QUERY_LIMIT}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape") resetSearch(); }}
        />
        <kbd aria-hidden="true">/</kbd>
      </div>
      <label className="manual-sr-only" htmlFor="manual-category">{bt("매뉴얼 분류", "Topic")}</label>
      <select id="manual-category" value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="all">{bt("전체 분류", "All topics")}</option>
        {MANUAL_CATEGORIES.map((entry) => <option key={entry.id} value={entry.id}>{bt(entry.title, entry.titleEn)}</option>)}
      </select>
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
      <header className="manual-header manual-no-print">
        <Link className="manual-brand" to={manualHomeHref} onClick={navigateDocument}>
          <span className="manual-brand-icon" aria-hidden="true"><BookOpen size={18} /></span>
          <span>{bt("사용자 매뉴얼", "User guide")}<small>ToonStudio User Guide</small></span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="manual-copy-link"
            onClick={() => { void handleCopyManualLink(); }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copiedManualLink ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copiedManualLink ? bt("매뉴얼 주소 복사됨", "Guide link copied") : bt("매뉴얼 주소 복사", "Copy guide link")}
          </button>
          <button
            type="button"
            data-testid="manual-export-catalog-csv"
            onClick={handleExportCatalogCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            {bt("매뉴얼 목차 CSV", "Export guide CSV")}
          </button>
          <a className="manual-open" href={manualStudioHref(article)} target="_blank" rel="noopener noreferrer">
            {bt("스튜디오 열기", "Open Studio")}<span className="manual-sr-only">{bt(" (새 탭)", " (new tab)")}</span><ExternalLink size={15} aria-hidden="true" />
          </a>
        </div>
      </header>
      <div className="manual-layout">
        <aside className="manual-sidebar manual-no-print">
          <ManualContents activeId={articleId} onNavigate={navigateDocument} instanceId="sidebar" currentSearch={location.search} />
          <p className="manual-updated">
            {bt("한국어 매뉴얼", "Written in Korean")}<br />
            <time dateTime={MANUAL_UPDATED}>{bt(`${MANUAL_UPDATED.replaceAll("-", ".")} 업데이트`, `Updated ${MANUAL_UPDATED}`)}</time>
          </p>
        </aside>
        <div className="manual-main-column">
          <details ref={contentsRef} className="manual-mobile-contents manual-no-print">
            <summary>{bt("전체 목차 열기", "Open contents")}</summary>
            <ManualContents activeId={articleId} onNavigate={navigateDocument} instanceId="mobile" currentSearch={location.search} />
          </details>
          <article id="manual-content" tabIndex={-1} className="manual-content" aria-labelledby="manual-title">
            {showOriginReturnBanner ? (
              <ManualOriginReturnBanner
                context={incomingReturnContext}
                lang={language.startsWith("ko") ? "ko" : "en"}
                onDismiss={() => setDismissedReturnTo(incomingReturnContext.returnTo)}
              />
            ) : null}
            <nav className="manual-breadcrumb manual-no-print" aria-label={bt("현재 위치", "Breadcrumb")}>
              <Link to={manualHomeHref} onClick={navigateDocument}>{bt("매뉴얼", "Manual")}</Link>
              {categoryTitle ? <><span aria-hidden="true">/</span><span>{bt(categoryTitle.title, categoryTitle.titleEn)}</span></> : null}
              {articleId ? <><span aria-hidden="true">/</span><span aria-current="page" lang={article ? "ko" : undefined}>{title}</span></> : null}
            </nav>

            {!articleId || searching ? (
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
                      {bt("6단계 연재 동선", "6-stage flow")}
                    </a>
                    <a href="#manual-pipeline-title" className="manual-jump-pill">
                      {bt("5단계 공정 체크", "5-stage checks")}
                    </a>
                    <Link to={preserveManualReturnQuery("/studio/manual/shortcuts#shortcut-table", location.search)} onClick={navigateDocument} className="manual-jump-pill">
                      {bt("단축키 표 (14종)", "Shortcuts (14)")}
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
            ) : !articleId ? (
              <>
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
          <footer className="manual-footer manual-no-print">
            <p>{bt("표현 방법은 제작 강좌에서 배우고, 프로그램 조작법은 이 매뉴얼에서 찾아보세요.","Courses teach creative technique; this manual explains how the program works.")}</p>
            <Link to="/feedback">{bt("설명이 부족하거나 기능에 문제가 있나요? 의견 보내기", "Something unclear or broken? Send feedback")} →</Link>
            <p>{bt("작업 공간이나 기기, 사용자 설정에 따라 쓸 수 있는 기능이 다를 수 있어요. 실제 화면의 지원 안내도 함께 확인하세요.","Available features depend on the workspace, device and settings. Check the in-app notes as well.")}</p>
          </footer>
        </div>
      </div>
    </div>
  );
}
