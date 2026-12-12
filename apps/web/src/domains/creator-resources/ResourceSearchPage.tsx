import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { EmptySearchArt, ResourcePreSearchFallback } from "./ResourcePreSearchFallback";

import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { resourceStatusText } from "./resource-status-i18n";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { WeatherLightBoard } from "./WeatherLightBoard";
import { downloadText, useCreatorWorkspace } from "./workspace";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { TypographicCover } from "@/shared/components/typographic-cover";

import type { CreatorResource, ResourceSearchResult } from "@/shared/lib/creator-resources";

import { attributionMarkdown, deadlineCalendar, deadlineLabel, parseSearchResult, RESOURCE_LABELS } from "@/shared/lib/creator-resources";
import { apiFetch, apiPath } from "@/platform/api";

import type { SourceStageCopy } from "./OpenDataSourceStage";
import { ResourceSearchHeader } from "./ResourceSearchHeader";
import "./resource-search.css";
import { researchSourceIdentity } from "./research-source-identity";
import { RESOURCE_SEARCH_CONFIG, RESOURCE_SEARCH_TRANSLATED_PROVIDERS, isServerAliasResolvedQuery } from "./resource-search-config";

import type { ResourceSearchProvider } from "./resource-search-config";

import { TranslatedQueryNotice } from "./TranslatedQueryNotice";
import { useTranslatedResearchQuery } from "./use-translated-research-query";

import { PolyHavenCategoryGuide } from "./PolyHavenCategoryGuide";
import { polyHavenCardDecoration } from "./polyhaven-resource";
import { resourceUsageDescription, resourceUsageLabel } from "./resource-usage";
import { useWikimediaDefaultDashboard } from "./use-wikimedia-default-dashboard";
import {
  WikimediaDashboardSkeleton,
  WikimediaInterestDashboard,
} from "./WikimediaInterestDashboard";

function GoogleFontPreview({ family }: { family: string }) {
  const safeFamily = family.replace(/["'\\]/gu, "");
  useEffect(() => {
    if (!safeFamily) return;
    const id = `toonstudio-google-font-${safeFamily.toLocaleLowerCase("en").replace(/[^a-z0-9]+/gu, "-")}`;
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(safeFamily).replace(/%20/gu, "+")}&display=swap`;
    document.head.append(link);
  }, [safeFamily]);
  return <div className="flex h-full flex-col justify-center bg-raised px-5 py-6" aria-label={`${family} 글꼴 미리보기`}>
    <p className="break-words text-2xl leading-relaxed text-fg" style={{ fontFamily: `"${safeFamily}", sans-serif` }}>가나다라마바사 ABC 123</p>
    <p className="mt-2 text-xs text-fg-3">실제 브라우저 렌더링 · 문구와 글리프 지원은 상세 페이지 확인</p>
  </div>;
}

export function ResourceCard({ item, saved, onToggle, disabled, kindLabel, wideTile }: { item: CreatorResource; saved: boolean; onToggle: () => void; disabled: boolean; kindLabel?: string | null; wideTile?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(item.imageUrl) && !imageFailed;
  return <article data-resource-card="" className="ink-frame flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-panel">
    {/* 아트 타일 — 이미지는 풀블리드로 채우고, 없거나 불러오지 못하면 타이포그래픽 커버가 자리를 지킨다.
        제공처·이용조건은 법적 고지라 지우지 않고 타일 아래 배지로 압축한다.
        kindLabel·wideTile은 종류 구분이 있는 제공처 표면(Poly Haven)만 넘긴다 — 종류 배지는
        좌상단에 고정하고, HDRI 타일은 2:1 파노라마 비율을 쓴다. */}
    <div className={`ink-cover relative w-full overflow-hidden bg-raised ${wideTile ? "aspect-[2/1]" : "aspect-[4/3]"}`}>
      {item.provider === "googlefonts" ? <GoogleFontPreview family={item.title} />
        : showImage ? <img src={item.imageUrl} alt={item.title} loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
        : <TypographicCover title={item.title} seed={item.id} className="absolute inset-0" />}
      {kindLabel && <span className="absolute left-3 top-3 rounded-md bg-scrim/75 px-2 py-0.5 text-xs font-medium text-on-scrim">{kindLabel}</span>}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-1.5 bg-gradient-to-t from-scrim/65 via-scrim/25 to-transparent p-3 pt-8">
        <span className="rounded-md bg-scrim/75 px-2 py-0.5 text-xs font-medium text-on-scrim">{RESOURCE_LABELS[item.provider]}</span>
        <span className="rounded-md bg-scrim/75 px-2 py-0.5 text-xs font-medium text-on-scrim/95">{resourceUsageLabel(item)}</span>
      </div>
    </div>
    <div className="flex flex-1 flex-col space-y-3 break-keep [overflow-wrap:break-word] p-4 sm:p-5">
      <h3 className="text-base font-semibold leading-[1.35] tracking-[-0.015em] sm:text-lg">{item.title}</h3>
      <p className="text-sm tabular-nums text-fg-2">{item.creator || "저작자·기관 원문 확인"}{item.dateLabel ? ` · ${item.dateLabel}` : ""}</p>
      {item.description && <p className="text-sm leading-[1.6] tracking-[-0.01em] text-fg-2">{item.description}</p>}
      {item.provider === "bizinfo" && <div className="rounded-lg bg-card p-3 text-sm leading-[1.6]"><p className="font-semibold tabular-nums">{deadlineLabel(item.deadline)}</p><p className="text-fg-2">신청 대상: {item.eligibility}</p></div>}
      {item.isbn && <p className="text-xs text-fg-2 tabular-nums">ISBN: {item.isbn}</p>}
      <details className="text-sm leading-[1.6] text-fg-2"><summary className="min-h-11 cursor-pointer py-2 font-medium text-fg-3 transition-colors duration-150 hover:text-fg sm:min-h-0 sm:py-1.5">출처·이용조건·조회일</summary>
        <p>{item.credit || "크레딧 원문 확인"}</p><p>{resourceUsageDescription(item)}</p>
        {item.licenseUrl && <a className="underline" href={item.licenseUrl} target="_blank" rel="noopener noreferrer">이용조건 확인 ↗</a>}
        <p className="tabular-nums">조회: {item.fetchedAt}</p>
      </details>
      <div className="mt-auto flex flex-wrap gap-2 pt-2">
        <a href={item.sourceUrl} className={RESOURCE_BUTTON} target="_blank" rel="noopener noreferrer">원문 확인 ↗</a>
        <button className={RESOURCE_BUTTON} aria-pressed={saved} disabled={disabled} onClick={onToggle}>{saved ? "저장 해제" : "보드에 저장"}</button>
        <Link to="/studio/growth-ip#rights" className={RESOURCE_BUTTON}>3컷 파일럿 시드</Link>
        {item.provider === "bizinfo" && item.deadline && <button className={RESOURCE_BUTTON} onClick={() => downloadText("opportunity-deadline.ics", deadlineCalendar(item), "text/calendar;charset=utf-8")}>마감일 일정 파일</button>}
      </div>
    </div>
  </article>;
}

type CurationState =
  | { phase: "loading" }
  | { phase: "ready"; items: CreatorResource[] }
  | { phase: "unavailable" };

/**
 * 검색 전 큐레이션 — 제공처 대표 검색어로 실제 검색 API를 한 번 호출해, 돌아온 실제 자료로만
 * 타일을 만든다. 위장 방지가 계약이다: API 미설정·실패·이미지 부족이면 타일을 만들지 않고
 * "unavailable"로 떨어져 정직한 빈 상태 구성이 대신한다. featured가 없는 제공처
 * (음악 메타데이터·날씨·학교·사전·조회 신호·지원사업)는 시안 지시대로 타일 자체를 시도하지 않는다.
 */
function useResourceCuration(provider: ResourceSearchProvider): CurationState {
  const featured = RESOURCE_SEARCH_CONFIG[provider].featured;
  const [state, setState] = useState<CurationState>({ phase: "loading" });
  useEffect(() => {
    if (!featured) { setState({ phase: "unavailable" }); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort("timeout"), 30000);
    let disposed = false;
    setState({ phase: "loading" });
    const search = new URLSearchParams({ provider, q: featured.query, page: "1" });
    void apiFetch(apiPath(`/api/creator-resources/search?${search}`), { signal: controller.signal, headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("curation_unavailable");
        const parsed = parseSearchResult(await response.json());
        if (!parsed || parsed.provider !== provider || (parsed.status !== "ready" && parsed.status !== "partial")) throw new Error("curation_unavailable");
        const items = (featured.kind === "font" ? parsed.items : parsed.items.filter((item) => item.imageUrl)).slice(0, 8);
        if (!disposed) setState(items.length >= 3 ? { phase: "ready", items } : { phase: "unavailable" });
      })
      .catch(() => { if (!disposed) setState({ phase: "unavailable" }); })
      .finally(() => { window.clearTimeout(timeout); });
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort(); };
  }, [provider, featured]);
  return state;
}

function CurationTile({ item, provider, query, onRunSearch }: { item: CreatorResource; provider: ResourceSearchProvider; query: string; onRunSearch: (q: string) => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(item.imageUrl) && !imageFailed;
  return (
    <button type="button" onClick={() => onRunSearch(query)} aria-label={`${item.title} — '${query}' 검색 결과 보기`}
      className="ink-frame fx-press flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-panel text-left transition hover:border-line-strong">
      <span className="ink-cover relative block aspect-[4/3] w-full overflow-hidden bg-raised">
        {item.provider === "googlefonts" ? <GoogleFontPreview family={item.title} />
          : showImage ? <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
          : <TypographicCover title={item.title} seed={item.id} className="absolute inset-0" />}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-1.5 bg-gradient-to-t from-scrim/65 via-scrim/25 to-transparent p-3 pt-8">
          <span className="rounded-md bg-scrim/75 px-2 py-0.5 text-xs font-medium text-on-scrim">{RESOURCE_LABELS[provider]}</span>
          <span className="rounded-md bg-scrim/75 px-2 py-0.5 text-xs font-medium text-on-scrim/95">{resourceUsageLabel(item)}</span>
        </span>
      </span>
      <span className="flex flex-1 flex-col gap-1 p-4">
        <span className="break-words text-sm font-semibold leading-5 [word-break:keep-all]">{item.title}</span>
        <span className="break-words text-xs text-fg-2">{item.creator || "저작자·기관 원문 확인"}{item.dateLabel ? ` · ${item.dateLabel}` : ""}</span>
      </span>
    </button>
  );
}

export { ResourcePreSearchFallback };

/**
 * 검색 전 구성 (공통) — 큐레이션을 쓸 수 있으면 대표 아트 타일 + 다음 행동을,
 * 쓸 수 없으면 일러스트 + 안내 + 추천 키워드(다음 행동)로 정직하게 구성한다.
 */
function PreSearchGuide({ provider, onRunSearch }: { provider: ResourceSearchProvider; onRunSearch: (q: string) => void }) {
  const config = RESOURCE_SEARCH_CONFIG[provider];
  const featured = config.featured;
  const curation = useResourceCuration(provider);
  if (featured && curation.phase === "loading") {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 motion-safe:animate-pulse motion-reduce:animate-none" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="aspect-[4/3] w-full bg-raised" />
            <div className="space-y-2 p-4">
              <div className="h-4 w-3/4 rounded bg-raised" />
              <div className="h-3 w-1/2 rounded bg-raised" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (featured && curation.phase === "ready") {
    return (
      <section aria-label="검색 전 대표 자료" className="space-y-3 py-2 text-left">
        <div>
          <h3 className="text-base font-bold">검색 전에 둘러보기</h3>
          <p className="mt-1 text-sm leading-6 text-fg-2">‘{featured.query}’ 검색으로 확인한 {RESOURCE_LABELS[provider]} 대표 자료예요. 타일을 누르면 같은 검색을 바로 실행해요.</p>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {curation.items.map((item) => <CurationTile key={item.id} item={item} provider={provider} query={featured.query} onRunSearch={onRunSearch} />)}
        </div>
      </section>
    );
  }
  return <ResourcePreSearchFallback provider={provider} onRunSearch={onRunSearch} apiNote={!featured} />;
}
/** 결과 카드 장식 — 종류 배지·타일 비율처럼 제공처 표면 전용 표현을 카드에 넘기는 통로. */
export interface ResourceCardDecoration {
  kindLabel?: string | null;
  wideTile?: boolean;
}

/**
 * 검색 전 wikimedia 구성 (S4-09) — 기본 주제의 실제 조회 추이가 닿으면 대시보드를
 * 페이지 주인공으로 세우고, 닿지 않으면(API 미설정·실패·시계열 없음) 공통의
 * 정직한 빈 상태(일러스트+추천 키워드)로 떨어진다. 타일을 강제하지 않는 제공처라
 * PreSearchGuide의 featured 경로는 타지 않는다.
 */
function WikimediaPreSearch({ isSaved, onToggleItem, saveDisabled, onRunSearch }: {
  isSaved: (itemId: string) => boolean;
  onToggleItem: (item: CreatorResource) => void;
  saveDisabled: boolean;
  onRunSearch: (q: string) => void;
}) {
  const topic = RESOURCE_SEARCH_CONFIG.wikimedia.examples[0];
  const state = useWikimediaDefaultDashboard();
  if (state.phase === "loading") return <WikimediaDashboardSkeleton />;
  if (state.phase === "ready") {
    return (
      <section aria-label="기본 주제 조회 추이" className="space-y-3 py-2 text-left">
        <p className="text-sm leading-6 text-fg-2">
          기본 주제 <strong className="text-fg">‘{topic}’</strong>의 최근 30일 조회 추이예요. 다른 백과 문서는 위에서 검색하면 그 문서의 추이로 바뀌어요.
        </p>
        <WikimediaInterestDashboard
          item={state.item}
          saved={isSaved(state.item.id)}
          disabled={saveDisabled}
          onToggle={() => onToggleItem(state.item)}
        />
      </section>
    );
  }
  return <PreSearchGuide provider="wikimedia" onRunSearch={onRunSearch} />;
}

export function ResourceSearchPage({ provider, preSearchGuide, cardDecoration, heroStage = false, stageCopy }: {
  provider: ResourceSearchProvider;
  /** 제공처 전용 검색 전 구성. 지정하면 공통 큐레이션(PreSearchGuide) 대신 이 구성을 쓴다. */
  preSearchGuide?: (onRunSearch: (q: string) => void) => ReactNode;
  /** 결과·저장 카드 장식. 지정한 제공처 표면만 넘긴다 — 나머지 제공처는 기존 카드 그대로다. */
  cardDecoration?: (item: CreatorResource) => ResourceCardDecoration | undefined;
  /**
   * 첫 화면 무대 (디자인 웨이브 15 파일럿 → 웨이브 16 전파) — 켜면 제공처 장면
   * 아트를 전폭 무대로 세우는 구도 교체(OpenDataSourceStage)를 마스트헤드 대신
   * 얹는다. 장면 아트가 없는 제공처는 무대를 만들지 않고 기존 마스트헤드로
   * 남는다. 이 옵션을 켜는 것은 장면 보유 제공처의 상세 전용 래퍼뿐이며, 그
   * 밖의 경로는 기존 렌더와 동일하다.
   */
  heroStage?: boolean;
  /**
   * 무대 카피 슬롯 (디자인 웨이브 19 골격 일반화) — 상세 라우트가 없는 전용
   * 경로가 무대의 소속 표기(브레드크럼·eyebrow·aria-label)와 접근 칩 판정을
   * 자기 값으로 넘긴다. 넘기지 않으면 공개 데이터 상세 기본값이라 상세
   * 래퍼의 렌더는 무변경이다. heroStage가 켜졌을 때만 쓰인다.
   */
  stageCopy?: SourceStageCopy;
}) {
  const bt = useBilingual("ResourceSearchPage");
  const tools = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const owner = tools.current;
    if (!owner) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !owner.open) return;
      event.preventDefault();
      event.stopPropagation();
      owner.open = false;
      owner.querySelector("summary")?.focus({ preventScroll: true });
    };
    owner.addEventListener("keydown", closeOnEscape);
    return () => owner.removeEventListener("keydown", closeOnEscape);
  }, []);
  const config = RESOURCE_SEARCH_CONFIG[provider];
  const identity = researchSourceIdentity(provider);
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const query = params.get("q") ?? "";
  // 영문 인덱스 제공처는 한글 검색어를 공용 변환 계층으로 영문 변환해 보낸다.
  // URL에는 사용자 원문을 유지하고, 변환은 표시·수정 가능한 상태로만 얹는다.
  // 단, 질의 전체를 서버 별칭표가 해석하는 경우(gbif 종명)는 서버 해석이 우선이라
  // 사전 변환을 건너뛰고 원문을 그대로 보낸다 (F-B14-1).
  const translationEnabled = RESOURCE_SEARCH_TRANSLATED_PROVIDERS.has(provider) && !isServerAliasResolvedQuery(provider, query);
  const translated = useTranslatedResearchQuery(query, { enabled: translationEnabled });
  const effectiveQuery = translationEnabled ? translated.effectiveQuery : query;
  const pageValue = Number(params.get("page") ?? 1);
  const page = Number.isInteger(pageValue) && pageValue >= 1 && pageValue <= 20 ? pageValue : 1;
  const [draft, setDraft] = useState(query);
  const [savedOnly, setSavedOnly] = useState(false);
  const [refineQuery, setRefineQuery] = useState("");
  const [imagesOnly, setImagesOnly] = useState(false);
  const [resultSort, setResultSort] = useState<"default" | "title" | "creator">("default");
  const [result, setResult] = useState<ResourceSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [retry, setRetry] = useState(0);
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();
  useEffect(() => { setDraft(query); setRefineQuery(""); setImagesOnly(false); setResultSort("default"); }, [query, provider]);
  useEffect(() => {
    setResult(null); setRequestError("");
    if (savedOnly || !query) { setLoading(false); return; }
    if (query.trim().length < 2 || query.length > 80) { setLoading(false); setRequestError("검색어를 2~80자로 입력하세요."); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort("timeout"), 30000);
    let disposed = false;
    setLoading(true);
    const search = new URLSearchParams({ provider, q: effectiveQuery, page: String(page) });
    void apiFetch(apiPath(`/api/creator-resources/search?${search}`), { signal: controller.signal, headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (response.status === 429) throw new Error("요청이 많아요. 1분 후 다시 검색하세요.");
        if (!response.ok) throw new Error(resourceStatusText("resources.status.resourceSearch.serverConnectFailed", "검색 서버에 연결하지 못했어요. 공식 사이트를 이용하거나 다시 시도하세요."));
        const parsed = parseSearchResult(await response.json());
        if (!parsed || parsed.provider !== provider) throw new Error(resourceStatusText("resources.status.resourceSearch.responseFormatFailed", "검색 응답의 형식을 확인하지 못했어요."));
        if (!disposed) setResult(parsed);
      }).catch((cause: unknown) => {
        if (!disposed) setRequestError(controller.signal.aborted ? resourceStatusText("resources.status.resourceSearch.searchTimeout", "검색 시간이 초과됐어요. 다시 시도하세요.") : cause instanceof Error ? cause.message : resourceStatusText("resources.status.resourceSearch.searchFailed", "검색하지 못했어요."));
      }).finally(() => { window.clearTimeout(timeout); if (!disposed) setLoading(false); });
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort(); };
  }, [provider, query, effectiveQuery, page, retry, savedOnly]);
  const savedItems = workspace.saved.filter((item) => item.provider === provider);
  const rawItems = savedOnly ? savedItems : result?.items ?? [];
  const items = (() => {
    let filtered = rawItems;
    if (imagesOnly) {
      filtered = filtered.filter((item) => Boolean(item.imageUrl));
    }
    const refineTokens = refineQuery.normalize("NFKC").toLowerCase().trim().split(/\s+/u).filter(Boolean);
    if (refineTokens.length > 0) {
      filtered = filtered.filter((item) => {
        const hay = [item.title, item.creator, item.description, item.credit].filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
        return refineTokens.every((tok) => {
          if ((tok.startsWith("-") || tok.startsWith("!")) && tok.length > 1) return !hay.includes(tok.slice(1));
          return hay.includes(tok);
        });
      });
    }
    if (resultSort === "title") {
      return [...filtered].sort((a, b) => a.title.localeCompare(b.title, "ko"));
    }
    if (resultSort === "creator") {
      return [...filtered].sort((a, b) => (a.creator || "").localeCompare(b.creator || "", "ko"));
    }
    return filtered;
  })();
  // wikimedia 검색 결과 1건이 곧 대시보드다 (S4-09) — 일별 시계열이 실린 항목이면
  // 카드 그리드 대신 조회 추이 대시보드로 본체를 교체하고, 시계열이 없으면 기존 카드로 폴백한다.
  const dashboardItem = !savedOnly && provider === "wikimedia"
    ? items.find((item) => (item.dailyViews?.length ?? 0) >= 2)
    : undefined;
  const toggle = (item: CreatorResource) => {
    const remove = workspace.saved.some((saved) => saved.id === item.id);
    void update((value) => ({ ...value,
      saved: remove ? value.saved.filter((saved) => saved.id !== item.id)
        : value.saved.some((saved) => saved.id === item.id) ? value.saved : [...value.saved, item],
    }));
  };
  // 검색 소유 값만 바꾸고 원고에서 온 복귀 문맥·해시·다른 쿼리는 그대로 둔다.
  const changeSearchPage = (q: string, nextPage: number) => {
    const next = new URLSearchParams(params);
    next.set("q", q);
    next.set("page", String(nextPage));
    navigate({ pathname: location.pathname, search: `?${next.toString()}`, hash: location.hash }, { state: location.state });
  };
  const searchFor = (q: string) => { setSavedOnly(false); changeSearchPage(q, 1); };
  const boardLink = (
    <Link className={RESOURCE_BUTTON} to="/research#saved-board">
      {bt("전체 저장 보드 검색·정렬", "Search and sort the saved board")}
    </Link>
  );
  return <div className="resource-search-page"><ResourceLayout menu={false} title={config.title} intro={config.intro} sourceIdentity={identity}
    heroStage={<ResourceSearchHeader provider={provider} stage={heroStage} stageCopy={stageCopy}>
    <section aria-labelledby="resource-search-heading">
    <h2 id="resource-search-heading" className="sr-only">자료 검색</h2>
    <form className="space-y-3 rounded-2xl border border-line bg-panel p-4" onSubmit={(event) => { event.preventDefault(); searchFor(draft.trim()); }}>
      <label htmlFor={`resource-query-${provider}`} className="block text-base font-semibold">{RESOURCE_LABELS[provider]} 검색</label>
      <div className="resource-search-submit"><input id={`resource-query-${provider}`} className={RESOURCE_INPUT} type="search" required minLength={2} maxLength={80} value={draft} placeholder={config.hint} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.nativeEvent.isComposing && event.key === "Enter") event.preventDefault(); }} /><button className={`${RESOURCE_BUTTON} shrink-0 bg-accent-soft`} type="submit">검색하기</button></div>
      <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">{config.examples.map((value) => <button key={value} type="button" className={`${RESOURCE_BUTTON} shrink-0 whitespace-nowrap`} onClick={() => searchFor(value)}>{value}</button>)}</div>
    </form>
    {translationEnabled && query && <TranslatedQueryNotice state={translated} />}
    <div className="resource-query-views flex flex-wrap items-center gap-3">
      <button type="button" className={RESOURCE_BUTTON} aria-pressed={!savedOnly} onClick={() => setSavedOnly(false)}>검색 결과</button>
      <button type="button" className={RESOURCE_BUTTON} aria-pressed={savedOnly} onClick={() => setSavedOnly(true)}>저장한 자료 {savedItems.length}</button>
      {savedOnly && boardLink}
      {savedOnly && savedItems.length > 0 && (
        <button type="button" className={RESOURCE_BUTTON} onClick={() => downloadText(`${provider}-attributions.md`, attributionMarkdown(savedItems), "text/markdown;charset=utf-8")}>
          {bt("저장 목록 출처 Markdown 내보내기", "Export saved attributions")}
        </button>
      )}
    </div>
    </section>
    </ResourceSearchHeader>}>
    {provider === "metweather" && <WeatherLightBoard />}
    <section aria-labelledby="resource-results-heading">
    <h2 id="resource-results-heading" className="sr-only">검색 결과</h2>
    <div aria-live="polite" aria-atomic="true" className="text-sm leading-6 text-fg-2">
      {!savedOnly && loading && <p role="status">공식 제공처에서 자료를 확인하고 있어요…</p>}
      {!savedOnly && requestError && <p role="alert">{requestError}</p>}
      {!savedOnly && result && <p>{result.status === "not_configured" ? "API 연결 대기 · " : result.status === "unavailable" ? resourceStatusText("resources.status.resourceSearch.temporarilyUnavailable", "일시적으로 이용 불가 · ") : ""}{result.message}</p>}
      {!savedOnly && !query && (provider === "wikimedia"
        ? <WikimediaPreSearch
            isSaved={(itemId) => workspace.saved.some((saved) => saved.id === itemId)}
            onToggleItem={toggle}
            saveDisabled={!ready || !writable || saving}
            onRunSearch={searchFor}
          />
        : preSearchGuide ? preSearchGuide(searchFor) : <PreSearchGuide provider={provider} onRunSearch={searchFor} />)}
      {!loading && !items.length && (savedOnly || result?.status === "ready") && <div className="flex flex-col items-center py-4 text-center">
        <EmptySearchArt />
        <p>{savedOnly ? resourceStatusText("resources.status.resourceSearch.savedEmpty", "이 제공처에서 저장한 자료가 없어요.") : resourceStatusText("resources.status.resourceSearch.resultsEmpty", "현재 검색 범위에 표시할 자료가 없어요. 다른 검색어 또는 다음 페이지를 확인하세요.")}</p>
        {!savedOnly && <div className="mt-3 flex flex-wrap justify-center gap-2">
          {config.examples.filter((value) => value !== query).map((value) => <button key={value} type="button" className={RESOURCE_BUTTON} onClick={() => searchFor(value)}>{value}</button>)}
        </div>}
      </div>}
    </div>
    {!savedOnly && (requestError || result?.status === "unavailable" || result?.status === "partial") && <button className={RESOURCE_BUTTON} onClick={() => setRetry((value) => value + 1)}>{resourceStatusText("resources.status.resourceSearch.retry", "다시 시도")}</button>}
    {dashboardItem ? (
      <WikimediaInterestDashboard
        item={dashboardItem}
        saved={workspace.saved.some((saved) => saved.id === dashboardItem.id)}
        disabled={!ready || !writable || saving}
        onToggle={() => toggle(dashboardItem)}
      />
    ) : !savedOnly && loading && items.length === 0 ? (
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 motion-safe:animate-pulse motion-reduce:animate-none" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="overflow-hidden rounded-2xl border border-line bg-panel">
            <div className="aspect-[4/3] w-full bg-raised" />
            <div className="space-y-3 p-5">
              <div className="h-5 w-3/4 rounded bg-raised" />
              <div className="h-4 w-1/2 rounded bg-raised" />
              <div className="h-4 w-full rounded bg-raised" />
            </div>
          </div>
        ))}
      </div>
    ) : (
      <>
      {rawItems.length > 1 && (
        <div data-testid="resource-result-refine-bar" className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-panel p-3">
          <input
            type="search"
            aria-label={bt("결과 내 재검색", "Filter within results")}
            value={refineQuery}
            onChange={(event) => setRefineQuery(event.target.value)}
            placeholder={bt("결과 내 키워드 또는 -제외어 입력…", "Keyword or -exclude within results…")}
            className={`${RESOURCE_INPUT} min-w-[180px] flex-1 py-1.5 text-xs`}
          />
          {provider !== "googlefonts" && (
            <button
              type="button"
              aria-pressed={imagesOnly}
              onClick={() => setImagesOnly((prev) => !prev)}
              className={`${RESOURCE_BUTTON} py-1.5 text-xs ${imagesOnly ? "border-accent bg-accent-soft text-accent" : ""}`}
            >
              {bt("이미지만 보기", "Images only")}
            </button>
          )}
          <select
            aria-label={bt("결과 정렬", "Sort results")}
            value={resultSort}
            onChange={(event) => setResultSort(event.target.value as "default" | "title" | "creator")}
            className={`${RESOURCE_INPUT} w-auto py-1.5 text-xs`}
          >
            <option value="default">{bt("기본 순서", "Default order")}</option>
            <option value="title">{bt("제목순", "By title")}</option>
            <option value="creator">{bt("저작자·기관순", "By creator")}</option>
          </select>
          {(refineQuery.trim() || imagesOnly || resultSort !== "default") && (
            <button
              type="button"
              onClick={() => { setRefineQuery(""); setImagesOnly(false); setResultSort("default"); }}
              className={`${RESOURCE_BUTTON} py-1.5 text-xs`}
            >
              {bt("재검색 초기화", "Reset filter")}
            </button>
          )}
        </div>
      )}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3" aria-busy={!savedOnly && loading}>
        {items.map((item) => { const decoration = cardDecoration?.(item); return <ResourceCard key={item.id} item={item} saved={workspace.saved.some((saved) => saved.id === item.id)} disabled={!ready || !writable || saving} onToggle={() => toggle(item)} kindLabel={decoration?.kindLabel} wideTile={decoration?.wideTile} />; })}
      </div>
      </>
    )}
    {!savedOnly && result && (result.status === "ready" || result.status === "partial") && <nav className="flex items-center justify-center gap-4" aria-label="검색 결과 페이지">
      <button className={RESOURCE_BUTTON} disabled={page <= 1 || loading} onClick={() => changeSearchPage(query, page - 1)}>이전</button><span>{page} 페이지</span>
      <button className={RESOURCE_BUTTON} disabled={!result.hasMore || loading} onClick={() => changeSearchPage(query, page + 1)}>다음</button>
    </nav>}
    </section>
    <details ref={tools} className="resource-search-tools">
      <summary>{bt("보관·출처 도구", "Saved sources & credits")} <span aria-hidden="true">⌄</span></summary>
      <div className="flex flex-wrap gap-2 p-3">
      <button className={RESOURCE_BUTTON} disabled={!savedItems.length} onClick={() => downloadText(`${provider}-sources.md`, attributionMarkdown(savedItems))}>출처 내보내기</button>
      {!savedOnly && boardLink}
      <a href={config.url} className={RESOURCE_BUTTON} target="_blank" rel="noopener noreferrer">공식 사이트 ↗</a>
      {provider === "kakao" && <Link className={RESOURCE_BUTTON} to="/search">기존 웹툰·작품 검색</Link>}

      </div>
    </details>
    <LocalSaveNotice error={error} writable={writable} saving={saving} />
  </ResourceLayout></div>;
}
export function ReferencesPage() { return <ResourceSearchPage provider="met" />; }
export function OpportunitiesPage() { return <ResourceSearchPage provider="bizinfo" />; }
export function WorksPage() { return <ResourceSearchPage provider="kakao" />; }
export function PolyHavenPage() {
  return <ResourceSearchPage provider="polyhaven"
    preSearchGuide={(onRunSearch) => <PolyHavenCategoryGuide onRunSearch={onRunSearch} />}
    cardDecoration={polyHavenCardDecoration} />;
}
export function AmbientCgPage() { return <ResourceSearchPage provider="ambientcg" />; }
export function NasaImagesPage() { return <ResourceSearchPage provider="nasa" />; }
export function VamCollectionsPage() { return <ResourceSearchPage provider="vam" />; }
/**
 * 전용 경로 무대 카피 (디자인 웨이브 19 골격 일반화) — 상세 라우트가 없는
 * 전용 경로는 공개 데이터 허브 소속이 아니라 리서치 데스크 소속이라, 무대의
 * 소속 표기를 데스크로 넘긴다. 접근 칩은 서버 제공처 상태
 * (GET /api/creator-resources/providers)와 대조한 실제 값이다 —
 * rijksmuseum은 인증키 없이 검색 가능(keyless), googlefonts는 서버 인증키형.
 */
const RESEARCH_DESK_STAGE_COPY = {
  crumbTo: "/research",
  crumbLabel: "리서치 데스크",
  eyebrow: "RESEARCH SOURCE",
  ariaLabel: "자료 제공처 소개",
} as const;
export function RijksmuseumPage() { return <ResourceSearchPage provider="rijksmuseum" heroStage stageCopy={{ ...RESEARCH_DESK_STAGE_COPY, keyless: true }} />; }
export function GoogleFontsPage() { return <ResourceSearchPage provider="googlefonts" heroStage stageCopy={{ ...RESEARCH_DESK_STAGE_COPY, keyless: false }} />; }
export function GbifPage() { return <ResourceSearchPage provider="gbif" />; }
export function MusicBrainzPage() { return <ResourceSearchPage provider="musicbrainz" />; }
export function InternetArchivePage() { return <ResourceSearchPage provider="internetarchive" />; }
export function MetWeatherPage() { return <ResourceSearchPage provider="metweather" />; }
export function KoreanHeritagePage() { return <ResourceSearchPage provider="kheritage" />; }
export function NeisSchoolPage() { return <ResourceSearchPage provider="neis" />; }
export function TourApiPage() { return <ResourceSearchPage provider="tourapi" />; }
export function KoreanDictionaryPage() { return <ResourceSearchPage provider="korean" />; }
export function SmithsonianPage() { return <ResourceSearchPage provider="smithsonian" />; }
export function WikimediaInterestPage() { return <ResourceSearchPage provider="wikimedia" />; }
export function EuropeanaPage() { return <ResourceSearchPage provider="europeana" />; }
export function DplaPage() { return <ResourceSearchPage provider="dpla" />; }
// 공개 데이터 상세 무대 (디자인 웨이브 15 파일럿 → 웨이브 16 전파 → 웨이브 17 완결) —
// /research/open-data/* 경로 전용 래퍼다. 장면(scene) 아트를 보유한 제공처의
// 상세만 이 래퍼를 둔다. 같은 제공처의 다른 경로(/research/space-assets 등
// 별칭)는 기존 마스트헤드 그대로다. ambientcg·neis는 웨이브 17에서 전용 장면을
// 제작·배정받아 마지막으로 합류했고, 이로써 상세 14곳 전부가 장면 무대를 쓴다.
export function OpenDataNasaPage() { return <ResourceSearchPage provider="nasa" heroStage />; }
export function OpenDataGbifPage() { return <ResourceSearchPage provider="gbif" heroStage />; }
export function OpenDataVamPage() { return <ResourceSearchPage provider="vam" heroStage />; }
export function OpenDataMusicBrainzPage() { return <ResourceSearchPage provider="musicbrainz" heroStage />; }
export function OpenDataInternetArchivePage() { return <ResourceSearchPage provider="internetarchive" heroStage />; }
export function OpenDataSmithsonianPage() { return <ResourceSearchPage provider="smithsonian" heroStage />; }
export function OpenDataEuropeanaPage() { return <ResourceSearchPage provider="europeana" heroStage />; }
export function OpenDataDplaPage() { return <ResourceSearchPage provider="dpla" heroStage />; }
export function OpenDataKheritagePage() { return <ResourceSearchPage provider="kheritage" heroStage />; }
export function OpenDataTourApiPage() { return <ResourceSearchPage provider="tourapi" heroStage />; }
export function OpenDataKoreanPage() { return <ResourceSearchPage provider="korean" heroStage />; }
export function OpenDataWikimediaPage() { return <ResourceSearchPage provider="wikimedia" heroStage />; }
export function OpenDataAmbientCgPage() { return <ResourceSearchPage provider="ambientcg" heroStage />; }
export function OpenDataNeisPage() { return <ResourceSearchPage provider="neis" heroStage />; }
