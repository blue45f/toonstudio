import { Download, ExternalLink, LibraryBig, Link2, PlayCircle, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  BOOK_PROVIDER_FILTERS,
  buildGlobalBooksBibliographyCsv,
  filterBookResourcesByProvider,
  parseBookProviderFilter,
  type BookProviderFilter,
} from "./global-books-bibliography-csv";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { ProviderStatus } from "./ProviderStatus";
import { researchSourceIdentity } from "./research-source-identity";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { ResearchSourceMark } from "./ResearchSourceCover";
import { TranslatedQueryNotice } from "./TranslatedQueryNotice";
import { useTranslatedResearchQuery } from "./use-translated-research-query";
import { downloadText, useCreatorWorkspace } from "./workspace";
import "./resource-search.css";

import type { CreatorResource, ResourceProvider, ResourceSearchResult } from "@/shared/lib/creator-resources";

import { copyText } from "@/shared/lib/copy-text";
import {
  attributionMarkdown,
  parseSearchResult,
  RESOURCE_LABELS,
} from "@/shared/lib/creator-resources";
import {
  formatI18nTemplate,
  getCurrentUiLocale,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { SearchExamples } from "@/shared/components/SearchExamples";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { toast } from "@/shared/lib/toast-store";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { TypographicCover } from "@/shared/components/typographic-cover";
import { MotionEmptyState } from "@/shared/motion-assets";
import { apiFetch, apiPath } from "@/platform/api";

const SCOPE = "domains.creator.resources.GlobalBooksPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);
const ARCHIVE_VIDEO_OVERVIEW = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[1];
const ARCHIVE_CAPTIONS_SRC = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[1]?.captionsSrc ?? "";

const EXAMPLES = ["webtoon drawing", "manga art", "graphic novel", "9784088820118"] as const;
const SEARCH_PROVIDERS: ResourceProvider[] = ["openlibrary", "googlebooks", "openbd"];

interface ProviderResultState {
  provider: ResourceProvider;
  result: ResourceSearchResult | null;
  error: string;
}

function normalizeIsbnCandidate(value: string): string {
  const normalized = value.replace(/[^0-9Xx]/gu, "").toUpperCase();
  return normalized.length === 10 || normalized.length === 13 ? normalized : "";
}

function usageLabel(item: CreatorResource): string {
  if (item.license === "book-promotion") return tx("도서 소개 목적");
  if (item.license === "CC0") return tx("공개 이용 확인");
  return tx("메타데이터·원문 링크");
}

function BookCover({ item }: { item: CreatorResource }) {
  const [failed, setFailed] = useState(false);
  // 표지가 없거나 불러오지 못하면 출판사·연도 타이포 커버로 통일한다(시안 폴백 규칙).
  if (item.imageUrl && !failed) {
    return (
      <img
        src={item.imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="aspect-[3/4] w-full bg-raised object-cover"
      />
    );
  }
  return (
    <TypographicCover
      title={item.title}
      seed={item.id}
      eyebrow={[item.credit, item.dateLabel].filter(Boolean).join(" · ") || undefined}
      className="aspect-[3/4] w-full"
    />
  );
}

function BookResultCard({
  item,
  saved,
  disabled,
  onToggle,
}: {
  item: CreatorResource;
  saved: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <BookCover item={item} />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold text-accent">{RESOURCE_LABELS[item.provider]}</p>
          <span className="shrink-0 rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-fg-2">
            {usageLabel(item)}
          </span>
        </div>
        <h3 className="mt-2 break-words text-lg font-bold leading-7 text-fg">{item.title}</h3>
        <p className="mt-2 text-sm leading-6 text-fg-2">
          {item.creator || tx("저자 정보는 원문에서 확인하세요.")}
        </p>
        <dl className="mt-4 grid gap-2 rounded-xl bg-raised p-3 text-xs leading-5 text-fg-2">
          {item.dateLabel ? <div><dt className="inline font-semibold text-fg">{tx("출판연도")} </dt><dd className="inline">{item.dateLabel}</dd></div> : null}
          {item.isbn ? <div><dt className="inline font-semibold text-fg">ISBN </dt><dd className="inline break-all">{item.isbn}</dd></div> : null}
          {!item.dateLabel && !item.isbn ? <div>{tx("연도·ISBN 정보는 원문에서 확인하세요.")}</div> : null}
        </dl>
        <div className="mt-auto flex flex-wrap gap-2 pt-5">
          <a className={RESOURCE_BUTTON} href={item.sourceUrl} target="_blank" rel="noopener noreferrer">
            {tx("원문 확인")} <ExternalLink size={14} aria-hidden="true" />
          </a>
          <button type="button" className={RESOURCE_BUTTON} aria-pressed={saved} disabled={disabled} onClick={onToggle}>
            {tx(saved ? "저장 해제" : "보드에 저장")}
          </button>
        </div>
      </div>
    </article>
  );
}

async function requestProvider(
  provider: ResourceProvider,
  query: string,
  page: number,
  signal: AbortSignal,
): Promise<ResourceSearchResult> {
  const search = new URLSearchParams({ provider, q: query, page: String(page) });
  const response = await apiFetch(apiPath(`/api/creator-resources/search?${search}`), {
    signal,
    headers: { Accept: "application/json" },
  });
  if (response.status === 429) throw new Error(tx("요청이 많아요. 잠시 후 다시 검색하세요."));
  if (!response.ok) throw new Error(tx("검색 제공처에 연결하지 못했어요."));
  const parsed = parseSearchResult(await response.json());
  if (!parsed || parsed.provider !== provider) throw new Error(tx("검색 응답 형식을 확인하지 못했어요."));
  return parsed;
}

export function GlobalBooksPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("GlobalBooksPage");
  const locale = getCurrentUiLocale();
  const isKo = locale.toLowerCase().startsWith("ko");
  const heroCopy = resolveAtelierHorizonHeroLocale("global-books", locale);
  const [guideVideoOpen, setGuideVideoOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const providerFilter = parseBookProviderFilter(params.get("provider"));
  // 글로벌 서지 인덱스는 영문 질의가 기본이라 한글 주제어는 공용 변환 계층으로
  // 영문 변환해 보낸다. ISBN 조회는 숫자 질의라 변환을 거치지 않는다.
  const translated = useTranslatedResearchQuery(query);
  const pageValue = Number(params.get("page") ?? 1);
  const page = Number.isInteger(pageValue) && pageValue >= 1 && pageValue <= 20 ? pageValue : 1;
  const [draft, setDraft] = useState(query);
  const [states, setStates] = useState<ProviderResultState[]>([]);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [retry, setRetry] = useState(0);
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();

  useEffect(() => { setDraft(query); }, [query]);

  useEffect(() => {
    setStates([]);
    setRequestError("");
    const trimmed = query.trim();
    if (!trimmed) { setLoading(false); return; }
    if (trimmed.length < 2 || trimmed.length > 80) {
      setLoading(false);
      setRequestError(tx("검색어를 2~80자로 입력하세요."));
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort("timeout"), 30000);
    let disposed = false;
    setLoading(true);
    const isbn = normalizeIsbnCandidate(trimmed);
    const providers = isbn && page === 1
      ? SEARCH_PROVIDERS
      : ["openlibrary", "googlebooks"] satisfies ResourceProvider[];
    const searchQuery = isbn ? trimmed : translated.effectiveQuery;
    void Promise.allSettled(
      providers.map(async (provider) => ({
        provider,
        result: await requestProvider(provider, searchQuery, page, controller.signal),
      })),
    ).then((settled) => {
      if (disposed) return;
      const next = settled.map((entry, index): ProviderResultState => {
        const provider = providers[index];
        if (entry.status === "fulfilled") return { provider, result: entry.value.result, error: "" };
        return {
          provider,
          result: null,
          error: entry.reason instanceof Error ? entry.reason.message : tx("검색하지 못했어요."),
        };
      });
      setStates(next);
      if (next.every((entry) => !entry.result)) setRequestError(tx("모든 제공처의 응답을 확인하지 못했어요. 잠시 후 다시 시도하세요."));
    }).catch(() => {
      if (!disposed) setRequestError(tx("검색 결과를 정리하지 못했어요. 다시 시도하세요."));
    }).finally(() => {
      window.clearTimeout(timeout);
      if (!disposed) setLoading(false);
    });
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query, page, retry, translated.effectiveQuery]);

  const items = useMemo(
    () => states.flatMap((state) => state.result?.items ?? []),
    [states],
  );
  const filteredItems = useMemo(
    () => filterBookResourcesByProvider(items, providerFilter),
    [items, providerFilter],
  );
  // 같은 작품의 판본은 제목 정규화 키로 묶어 표지 타일을 나란히 비교하게 한다.
  const editionGroups = useMemo(() => {
    const groups = new Map<string, CreatorResource[]>();
    for (const item of filteredItems) {
      const key = item.title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
    return [...groups.values()];
  }, [filteredItems]);
  const paginatedResults = states.filter((state) => state.provider === "openlibrary" || state.provider === "googlebooks").flatMap((state) => state.result ? [state.result] : []);
  const savedItems = workspace.saved.filter((item) => SEARCH_PROVIDERS.includes(item.provider));
  const csvTargets = useMemo(
    () => (filteredItems.length > 0 ? filteredItems : filterBookResourcesByProvider(savedItems, providerFilter)),
    [filteredItems, savedItems, providerFilter],
  );
  const hasPartialFailure = states.some((state) => state.error || state.result?.status === "partial" || state.result?.status === "unavailable" || state.result?.status === "not_configured");

  const toggle = (item: CreatorResource) => {
    const remove = workspace.saved.some((saved) => saved.id === item.id);
    void update((value) => ({
      ...value,
      saved: remove
        ? value.saved.filter((saved) => saved.id !== item.id)
        : value.saved.some((saved) => saved.id === item.id)
          ? value.saved
          : [...value.saved, item],
    }));
  };

  const applyParams = (nextQuery: string, nextPage: number, nextProvider: BookProviderFilter = providerFilter) => {
    const next: Record<string, string> = {};
    if (nextQuery.trim()) {
      next.q = nextQuery.trim();
      next.page = String(nextPage);
    }
    if (nextProvider !== "all") {
      next.provider = nextProvider;
    }
    setParams(next);
  };

  const searchFor = (value: string) => applyParams(value, 1, providerFilter);

  const selectProviderFilter = (nextProvider: BookProviderFilter) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextProvider === "all") next.delete("provider");
      else next.set("provider", nextProvider);
      return next;
    }, { replace: true });
  };

  const handleCopySearchLink = async () => {
    const suffix = params.toString();
    const url = `${window.location.origin}/research/books${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    toast(ok ? bt("검색 링크를 복사했어요.", "Search link copied.") : bt("링크를 복사하지 못했어요.", "Could not copy the link."), { tone: ok ? "success" : "error" });
  };

  const more: readonly MoreItem[] = [
    { id: "saved-count", label: formatI18nTemplate(tx("저장한 글로벌 판본 {v0}개"), { v0: savedItems.length }), icon: LibraryBig, to: "/research?view=board" },
    { id: "export-sources", label: tx("출처 내보내기"), icon: Download, disabled: !savedItems.length, onSelect: () => downloadText("toonstudio-global-book-sources.md", attributionMarkdown(savedItems)) },
    { id: "export-csv", label: tx("서지 CSV 내보내기"), icon: Download, disabled: !csvTargets.length, onSelect: () => downloadText("toonstudio-global-books-bibliography.csv", buildGlobalBooksBibliographyCsv(csvTargets), "text/csv;charset=utf-8") },
    { id: "copy-link", label: tx("검색 링크 복사"), icon: Link2, onSelect: () => void handleCopySearchLink() },
    { id: "catalog-search", label: tx("기존 작품 검색"), icon: Search, to: "/search" },
  ];

  return (
    <ResourceLayout
      title={bt("판본 찾기", "Find editions")}
      more={more}
      intro={tx("공급자를 고르지 않아도 Open Library와 무료 Google Books API의 글로벌 서지, openBD의 일본 ISBN 정보를 함께 확인해요. 결과는 판본 조사와 원문 연결을 위한 메타데이터이며, 표지·본문 이용 권한을 의미하지 않아요.")}
    >
      <AtelierPageVisualHero
        {...heroCopy}
        disclosureCount={2}
        testId="global-books-hero"
        actions={ARCHIVE_VIDEO_OVERVIEW ? (
          <div className="flex w-full flex-col gap-2">
            <button
              type="button"
              data-testid="global-books-guide-video-toggle"
              aria-pressed={guideVideoOpen}
              onClick={() => setGuideVideoOpen((open) => !open)}
              className={`inline-flex min-h-11 min-w-11 w-fit items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                guideVideoOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {guideVideoOpen ? <X size={14} aria-hidden="true" /> : <PlayCircle size={14} aria-hidden="true" />}
              <span>
                {guideVideoOpen
                  ? tx("동영상 브리핑 닫기")
                  : formatI18nTemplate(tx("한국어 동영상 브리핑 ({v0})"), { v0: ARCHIVE_VIDEO_OVERVIEW.durationLabel })}
              </span>
            </button>
            {guideVideoOpen ? (
              <div className="grid gap-1.5 rounded-xl border border-line bg-panel p-2.5">
                <p className="m-0 text-xs font-semibold text-fg [word-break:keep-all]">
                  {isKo ? ARCHIVE_VIDEO_OVERVIEW.titleKo : ARCHIVE_VIDEO_OVERVIEW.titleEn}
                </p>
                <video
                  data-testid="global-books-guide-video-player"
                  controls
                  preload="none"
                  playsInline
                  poster={ARCHIVE_VIDEO_OVERVIEW.posterSrc}
                  src={ARCHIVE_VIDEO_OVERVIEW.videoSrc}
                  aria-label={isKo ? ARCHIVE_VIDEO_OVERVIEW.titleKo : ARCHIVE_VIDEO_OVERVIEW.titleEn}
                  className="aspect-video w-full rounded-lg bg-canvas object-cover"
                >
                  <track
                    kind="captions"
                    src={ARCHIVE_CAPTIONS_SRC}
                    srcLang="ko"
                    label={tx("한국어 자막")}
                    default
                  />
                </video>
              </div>
            ) : null}
          </div>
        ) : undefined}
      >
        <p className="m-0 [word-break:keep-all]">
          {tx("Open Library와 무료 Google Books API로 글로벌 서지를 찾고, 정확한 ISBN을 입력하면 openBD 일본 판본도 함께 조회해요.")}
        </p>
        <p className="m-0 [word-break:keep-all]">
          {tx("결과는 판본 조사와 원문 연결을 위한 메타데이터이며, 표지·본문 이용 권한을 의미하지 않아요.")}
        </p>
      </AtelierPageVisualHero>

      <PageExtra>
      <section aria-labelledby="global-books-providers-title" className="space-y-3">
        <h2 id="global-books-providers-title" className="sr-only">{tx("검색 제공처 상태")}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {(["openlibrary", "googlebooks", "openbd"] as const).map((provider) => {
            const identity = researchSourceIdentity(provider);
            return (
              <div key={provider} className={`research-source research-source--${provider} flex flex-col gap-2`}>
                <p className="flex items-center gap-3">
                  <ResearchSourceMark identity={identity} />
                  <span>
                    <strong className="block text-base font-bold">{identity.name}</strong>
                    <span className="block text-xs leading-5 text-fg-2">{identity.tagline}</span>
                  </span>
                </p>
              </div>
            );
          })}
        </div>
        <ProviderStatus providers={["openlibrary", "googlebooks", "openbd"]} />
      </section>
      </PageExtra>

      <section aria-labelledby="global-books-search-title" className="space-y-4">
        <h2 id="global-books-search-title" className="sr-only">{tx("도서 검색")}</h2>
        <form role="search" className="space-y-3" onSubmit={(event) => { event.preventDefault(); searchFor(draft); }}>
          <label htmlFor="global-book-query" className="sr-only">{tx("작품명·작가·ISBN 검색")}</label>
          <SearchExamples className="open-material-search" filled={draft.trim().length > 0} submitLabel={tx("통합 검색")}
            examples={EXAMPLES.map((value) => ({ label: value, onPick: () => { setDraft(value); searchFor(value); } }))}>
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <input
                id="global-book-query"
                className={`${RESOURCE_INPUT} pl-10`}
                type="search"
                required
                minLength={2}
                maxLength={80}
                value={draft}
                placeholder={tx("예: graphic novel, manga art, ISBN")}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
          </SearchExamples>
        </form>
        {query && <TranslatedQueryNotice state={translated} />}

        {query || providerFilter !== "all" ? <div role="group" aria-label={tx("제공처 판본 필터")} className="resource-segments">
          {BOOK_PROVIDER_FILTERS.map((entry) => {
            const active = providerFilter === entry.id;
            const label = entry.provider ? researchSourceIdentity(entry.provider).name : bt("전체", "All");
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectProviderFilter(entry.id)}
              >
                {label}
              </button>
            );
          })}
        </div> : null}

      </section>

      <section aria-labelledby="global-books-results-title">
        <h2 id="global-books-results-title" className="sr-only">{tx("검색 결과")}</h2>
        <div aria-live="polite" aria-atomic="true" className="space-y-2 text-sm leading-6 text-fg-2">
          {loading ? <MotionEmptyState kind="loading" title={tx("글로벌 도서 메타데이터를 확인하고 있어요")} description={tx("Open Library·Google Books·openBD 제공처에 검색을 요청하는 중이에요.")} /> : null}
          {requestError ? <p role="alert">{requestError}</p> : null}
          {!query ? <p className="sr-only">{tx("작품명·작가를 입력하면 Open Library와 Google Books를 검색하고, 정확한 ISBN을 입력하면 openBD 일본 판본도 함께 조회해요.")}</p> : null}
          {!loading && query && !requestError && !hasPartialFailure && items.length === 0 ? <MotionEmptyState
            kind="search"
            title={tx("현재 검색 범위에서 표시할 판본을 찾지 못했어요")}
            description={tx("다른 표기나 ISBN으로 다시 확인하세요.")}
          /> : null}
          {!loading && items.length > 0 && filteredItems.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4">
              <span>{tx("선택한 제공처 필터에 해당하는 판본이 없어요.")}</span>
              <button type="button" className={RESOURCE_BUTTON} onClick={() => selectProviderFilter("all")}>
                {tx("전체 제공처 보기")}
              </button>
            </div>
          ) : null}
          {!requestError && hasPartialFailure ? (
            <p>
              {items.length > 0
                ? tx("일부 제공처는 응답하지 않았지만 확인된 결과는 계속 표시해요.")
                : bt(
                    "일부 제공처가 응답하지 않아 전체 판본을 확인하지 못했어요. 아래 상태를 확인한 뒤 다시 시도하세요.",
                    "Some providers did not respond, so not all editions could be checked. Review the provider status below and try again.",
                  )}
            </p>
          ) : null}
          {states.map((state) => {
            const detail = state.error || state.result?.message;
            return detail ? (
              <p key={state.provider}>
                {RESOURCE_LABELS[state.provider]} · {detail}
              </p>
            ) : null;
          })}
        </div>

        {requestError || hasPartialFailure ? <button className={RESOURCE_BUTTON} type="button" onClick={() => setRetry((value) => value + 1)}>{tx("다시 시도")}</button> : null}

        <div className="space-y-8" aria-busy={loading}>
          {editionGroups.map((group) => (
            <div key={group[0].id}>
              {group.length > 1 ? (
                <p className="mb-3 text-sm font-bold text-fg">
                  {group[0].title}
                  <span className="ml-2 font-semibold text-fg-3">{formatI18nTemplate(tx("판본 {v0}종"), { v0: group.length })}</span>
                </p>
              ) : null}
              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {group.map((item) => (
                  <BookResultCard
                    key={item.id}
                    item={item}
                    saved={workspace.saved.some((saved) => saved.id === item.id)}
                    disabled={!ready || !writable || saving}
                    onToggle={() => toggle(item)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {paginatedResults.some((result) => result.status === "ready" || result.status === "partial") ? (
          <nav className="flex items-center justify-center gap-4" aria-label={tx("글로벌 도서 검색 결과 페이지")}>
            <button className={RESOURCE_BUTTON} type="button" disabled={page <= 1 || loading} onClick={() => applyParams(query, page - 1)}>{tx("이전")}</button>
            <span className="text-sm text-fg-2">{formatI18nTemplate(tx("{v0} 페이지"), { v0: page })}</span>
            <button className={RESOURCE_BUTTON} type="button" disabled={page >= 20 || !paginatedResults.some((result) => result.hasMore) || loading} onClick={() => applyParams(query, page + 1)}>{tx("다음")}</button>
          </nav>
        ) : null}
      </section>

      <LocalSaveNotice error={error} writable={writable} saving={saving} />
    </ResourceLayout>
  );
}
