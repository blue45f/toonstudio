import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Filter,
  Headphones,
  Info,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AtelierReferenceMoodboardGallery } from "./AtelierReferenceMoodboardGallery";
import { RESOURCE_BUTTON } from "./navigation";
import { ProviderStatus } from "./ProviderStatus";
import { AssetImage, CountBadge } from "./reference-asset-ui";
import { buildReferenceAssetsCsv } from "./reference-assets-csv";
import {
  ReferenceComparisonDialog,
  ReferenceDetailDialog,
} from "./ReferenceAssetDialogs";
import {
  ResultControls,
  SearchLensGrid,
  SearchWorkspace,
} from "./ReferenceAssetDiscovery";
import type { RecentReferenceSearch } from "./ReferenceAssetDiscovery";
import {
  AssetCard,
  EmptyState,
  ResultSkeleton,
} from "./ReferenceAssetGallery";
import { resourceStatusText } from "./resource-status-i18n";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { TranslatedQueryNotice } from "./TranslatedQueryNotice";
import { useTranslatedResearchQuery } from "./use-translated-research-query";
import { downloadText, useCreatorWorkspace } from "./workspace";

import type { CreatorResource, ResourceSearchResult } from "@/shared/lib/creator-resources";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { ReferenceSearchState, ReferenceViewState } from "@/shared/lib/reference-assets";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { apiFetch, apiPath } from "@/platform/api";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { copyText } from "@/shared/lib/copy-text";
import { attributionMarkdown, parseSearchResult } from "@/shared/lib/creator-resources";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import {
  buildReferenceApiParams,
  buildReferenceUrlParams,
  defaultReferenceSearchState,
  defaultReferenceViewState,
  filterAndSortReferenceItems,
  nextReferenceComparison,
  parseReferenceUrlParams,
  referenceFacets,
  referenceSearchLabel,
  referenceSearchValidation,
} from "@/shared/lib/reference-assets";
import { toast } from "@/shared/lib/toast-store";

const RECENT_SEARCH_KEY = "toonstudio.reference-assets.recent.v1";
const MAX_COMPARISON = 4;
const EMPTY_RESOURCES: CreatorResource[] = [];
const SCOPE = "domains.creator.resources.ReferenceAssetsPage";
const REFERENCE_ASSETS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["reference-assets"];
const RESEARCH_DESK_SHOWCASE = ATELIER_ECOSYSTEM_SHOWCASE_8.find(
  (art) => art.id === "ecosystem-research-desk",
);
const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (guide) => guide.id === "guide-ecosystem-research-fandom",
);
const HERO_MEDIA_BTN =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function readRecentSearches(): RecentReferenceSearch[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(RECENT_SEARCH_KEY) ?? "[]") as unknown;
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const candidate = entry as Partial<RecentReferenceSearch>;
      return typeof candidate.key === "string"
        && typeof candidate.label === "string"
        && typeof candidate.params === "string"
        && candidate.key.length <= 500
        && candidate.label.length <= 200
        && candidate.params.length <= 1000
        ? [{ key: candidate.key, label: candidate.label, params: candidate.params }]
        : [];
    }).slice(0, 6);
  } catch {
    return [];
  }
}

function writeRecentSearches(items: RecentReferenceSearch[]) {
  try {
    window.localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(items.slice(0, 6)));
  } catch {
    // Search remains fully usable when browser storage is unavailable.
  }
}

export function ReferenceAssetsPage() {
  useBilingualI18nRevision();
  const bt = useBilingual(SCOPE);
  const [params, setParams] = useSearchParams();
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const paramKey = params.toString();
  const parsed = useMemo(() => parseReferenceUrlParams(new URLSearchParams(paramKey)), [paramKey]);
  const search = parsed.search;
  const view = parsed.view;
  const requestSearch = useMemo<ReferenceSearchState>(() => ({
    query: search.query,
    page: search.page,
    field: search.field,
    departmentId: search.departmentId,
    medium: search.medium,
    geoLocation: search.geoLocation,
    dateBegin: search.dateBegin,
    dateEnd: search.dateEnd,
    highlightOnly: search.highlightOnly,
  }), [
    search.query,
    search.page,
    search.field,
    search.departmentId,
    search.medium,
    search.geoLocation,
    search.dateBegin,
    search.dateEnd,
    search.highlightOnly,
  ]);
  const [draft, setDraft] = useState<ReferenceSearchState>(requestSearch);
  // Met 인덱스는 영문이라 한글 검색어는 공용 변환 계층으로 영문 변환해 보낸다.
  // 서버에도 같은 사전 변환이 있어 멱등하고, 여기서는 투명 표시·직접 수정·
  // 모델 보강까지 얹는다. URL·최근 검색에는 사용자 원문을 유지한다.
  const translated = useTranslatedResearchQuery(requestSearch.query);
  const [advancedOpen, setAdvancedOpen] = useState(() => Boolean(
    search.departmentId || search.medium || search.geoLocation || search.dateBegin || search.dateEnd || search.highlightOnly || search.field !== "all",
  ));
  const [recent, setRecent] = useState<RecentReferenceSearch[]>(readRecentSearches);
  const [result, setResult] = useState<ResourceSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [formError, setFormError] = useState("");
  const [retry, setRetry] = useState(0);
  const [detail, setDetail] = useState<CreatorResource | null>(null);
  const [detailReturnFocus, setDetailReturnFocus] = useState<HTMLElement | null>(null);
  const [comparison, setComparison] = useState<CreatorResource[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareReturnFocus, setCompareReturnFocus] = useState<HTMLElement | null>(null);
  const { workspace, update, error, ready, saving, writable } = useCreatorWorkspace();

  useEffect(() => {
    setDraft(requestSearch);
    if (requestSearch.field !== "all" || requestSearch.departmentId || requestSearch.medium || requestSearch.geoLocation || requestSearch.dateBegin || requestSearch.dateEnd || requestSearch.highlightOnly) {
      setAdvancedOpen(true);
    }
  }, [requestSearch]);

  useEffect(() => {
    setRequestError("");
    setFormError("");
    if (view.mode === "saved") {
      setLoading(false);
      return;
    }
    if (!requestSearch.query) {
      setResult(null);
      setLoading(false);
      return;
    }
    const validation = referenceSearchValidation(requestSearch);
    if (validation) {
      setResult(null);
      setLoading(false);
      setRequestError(validation);
      return;
    }
    setResult(null);
    setLoading(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort("timeout"), 30000);
    let disposed = false;
    void apiFetch(apiPath(`/api/creator-resources/search?${buildReferenceApiParams({ ...requestSearch, query: translated.effectiveQuery })}`), {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    }).then(async (response) => {
      if (response.status === 429) throw new Error(resourceStatusText("resources.status.referenceAssets.tooManyRequests", "검색 요청이 많아요. 잠시 후 다시 시도하세요."));
      if (!response.ok) throw new Error(resourceStatusText("resources.status.referenceAssets.serverConnectFailed", "Met 검색 서버에 연결하지 못했어요."));
      const parsedResult = parseSearchResult(await response.json());
      if (!parsedResult || parsedResult.provider !== "met") throw new Error(resourceStatusText("resources.status.referenceAssets.responseFormatFailed", "검색 응답 형식을 확인하지 못했어요."));
      if (!disposed) setResult(parsedResult);
    }).catch((cause: unknown) => {
      if (disposed) return;
      setRequestError(controller.signal.aborted
        ? resourceStatusText("resources.status.referenceAssets.searchTimeout", "검색 시간이 초과됐어요. 조건을 줄이거나 다시 시도하세요.")
        : cause instanceof Error ? cause.message : resourceStatusText("resources.status.referenceAssets.searchFailed", "검색하지 못했어요."));
    }).finally(() => {
      window.clearTimeout(timeout);
      if (!disposed) setLoading(false);
    });
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [requestSearch, view.mode, retry, translated.effectiveQuery]);

  const savedItems = useMemo(
    () => workspace.saved.filter((item) => item.provider === "met"),
    [workspace.saved],
  );
  const savedIds = useMemo(() => new Set(workspace.saved.map((item) => item.id)), [workspace.saved]);
  const sourceItems = view.mode === "saved" ? savedItems : result?.items ?? EMPTY_RESOURCES;
  const facets = useMemo(() => ({
    departments: referenceFacets(sourceItems, "department"),
    cultures: referenceFacets(sourceItems, "culture"),
    classifications: referenceFacets(sourceItems, "classification"),
  }), [sourceItems]);
  const visibleItems = useMemo(
    () => filterAndSortReferenceItems(sourceItems, view, savedIds),
    [sourceItems, view, savedIds],
  );
  const csvTargets = useMemo(
    () => (visibleItems.length > 0 ? visibleItems : savedItems),
    [visibleItems, savedItems],
  );
  const savingDisabled = !ready || !writable || saving;

  const replaceUrl = (nextSearch: ReferenceSearchState, nextView: ReferenceViewState) => {
    setParams(buildReferenceUrlParams(nextSearch, nextView));
  };

  const updateView = (next: Partial<ReferenceViewState>) => {
    replaceUrl(search, { ...view, ...next });
  };

  const rememberSearch = (nextSearch: ReferenceSearchState) => {
    const paramsValue = buildReferenceUrlParams(nextSearch, defaultReferenceViewState()).toString();
    const entry: RecentReferenceSearch = {
      key: paramsValue,
      label: referenceSearchLabel(nextSearch),
      params: paramsValue,
    };
    setRecent((current) => {
      const next = [entry, ...current.filter((item) => item.key !== entry.key)].slice(0, 6);
      writeRecentSearches(next);
      return next;
    });
  };

  const runSearch = (nextDraft = draft) => {
    const normalized = {
      ...nextDraft,
      query: nextDraft.query.trim(),
      medium: nextDraft.medium.trim(),
      geoLocation: nextDraft.geoLocation.trim(),
      dateBegin: nextDraft.dateBegin.trim(),
      dateEnd: nextDraft.dateEnd.trim(),
      page: 1,
    };
    const validation = referenceSearchValidation(normalized);
    setFormError(validation);
    if (validation) return;
    const nextView = {
      ...view,
      mode: "results" as const,
      within: "",
      department: "",
      culture: "",
      classification: "",
    };
    rememberSearch(normalized);
    replaceUrl(normalized, nextView);
  };

  const runSimilarSearch = (query: string) => {
    const next = {
      ...defaultReferenceSearchState(),
      query: query.trim().slice(0, 80),
    };
    setDetail(null);
    runSearch(next);
  };

  const toggleSaved = (item: CreatorResource) => {
    const remove = savedIds.has(item.id);
    if (!remove && workspace.saved.length >= 200) {
      toast(resourceStatusText("resources.status.referenceAssets.boardLimitReached", "연구 보드는 최대 200개까지 저장할 수 있어요. 기존 자료를 정리한 뒤 다시 시도하세요."), { tone: "error" });
      return;
    }
    void update((value) => ({
      ...value,
      saved: remove
        ? value.saved.filter((saved) => saved.id !== item.id)
        : value.saved.some((saved) => saved.id === item.id)
          ? value.saved
          : [...value.saved, item],
    })).then((committed) => {
      if (committed) toast(remove ? "연구 보드에서 제거했어요." : "연구 보드에 저장했어요.", { tone: "success" });
    });
  };

  const toggleComparison = (item: CreatorResource) => {
    const currentIds = comparison.map((candidate) => candidate.id);
    const nextIds = nextReferenceComparison(currentIds, item.id, MAX_COMPARISON);
    if (!currentIds.includes(item.id) && nextIds.length === currentIds.length) {
      toast(`비교 보드에는 최대 ${MAX_COMPARISON}개까지 담을 수 있어요.`, { tone: "error" });
      return;
    }
    setComparison(nextIds.map((id) => comparison.find((candidate) => candidate.id === id) ?? item));
  };

  const openDetail = (item: CreatorResource, trigger: HTMLElement | null) => {
    setDetailReturnFocus(trigger);
    setDetail(item);
  };

  const exportJson = () => {
    downloadText(
      "toonstudio-reference-board.json",
      JSON.stringify({
        schema: "toonstudio.reference-board.v1",
        exportedAt: new Date().toISOString(),
        notice: "Met CC0 표시와 각 작품 원문을 제작 시점에 다시 확인하세요.",
        items: savedItems,
      }, null, 2),
      "application/json;charset=utf-8",
    );
  };

  const exportReferenceCsv = () => {
    downloadText(
      "toonstudio-reference-assets.csv",
      buildReferenceAssetsCsv(csvTargets, savedIds),
      "text/csv;charset=utf-8",
    );
  };

  const handleCopySearchLink = async () => {
    const url = `${window.location.origin}/research/assets${paramKey ? `?${paramKey}` : ""}`;
    const ok = await copyText(url);
    toast(ok ? bt("검색 조건 링크를 복사했어요.", "Search link copied.") : bt("링크를 복사하지 못했어요.", "Could not copy the link."), { tone: ok ? "success" : "error" });
  };

  const showControls = Boolean(search.query || view.mode === "saved" || savedItems.length);
  const gridClass = view.density === "compact"
    ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5"
    : "grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
  // 히어로 대표작은 위장 큐레이션을 만들지 않고, 이미 불러와 공개 검증된
  // 결과·저장 자료 중 대표작(isHighlight) 표시가 있는 1점만 쓴다.
  const heroItem = useMemo(() => {
    const pool = view.mode === "saved" ? savedItems : result?.items ?? EMPTY_RESOURCES;
    return pool.find((item) => item.asset?.isHighlight && item.imageUrl) ?? null;
  }, [view.mode, savedItems, result]);

  const more: readonly MoreItem[] = showControls ? [
    { id: "copy-search", label: "검색 조건 링크 복사", icon: Link2, onSelect: () => void handleCopySearchLink() },
    { id: "export-csv", label: "레퍼런스 출처 CSV", icon: Download, disabled: !csvTargets.length, onSelect: exportReferenceCsv },
  ] : [];

  return (
    <ResourceLayout
      width="wide"
      title={bt("레퍼런스", "References")}
      more={more}
      intro={bt(
        "The Met의 CC0·공개 도메인 미술 자료를 장면 목적에 맞게 찾고 출처와 함께 비교·보관해요.",
        "Search, compare, and save verified CC0 public-domain artworks from The Met with sources.",
      )}
      heroAside={heroItem ? (
        <figure className="relative min-h-60 self-stretch overflow-hidden rounded-3xl border border-line bg-panel">
          <AssetImage fit="cover" eager item={heroItem} className="absolute inset-0 h-full w-full" />
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-scrim/70 via-scrim/25 to-transparent" />
          <figcaption className="absolute inset-x-0 bottom-0 p-4 text-on-scrim [word-break:keep-all] sm:p-5">
            <span className="inline-flex min-h-7 items-center gap-1 rounded-full bg-accent px-2.5 text-xs font-bold text-on-accent">
              <Compass size={12} aria-hidden="true" /> 대표작 · 공개 검증 완료
            </span>
            <p className="mt-2 break-words text-base font-bold leading-snug">{heroItem.title}</p>
            <p className="mt-1 text-xs leading-5 text-on-scrim/80">
              {heroItem.creator || "제작자 미상"}
              {heroItem.asset?.department ? ` · ${heroItem.asset.department}` : ""}
            </p>
          </figcaption>
        </figure>
      ) : undefined}
    >
      <AtelierPageVisualHero
        testId="reference-assets-atelier-hero"
        imageSrc={REFERENCE_ASSETS_HERO.src}
        imageAlt={bt(REFERENCE_ASSETS_HERO.altKo, REFERENCE_ASSETS_HERO.altEn)}
        eyebrow={bt(REFERENCE_ASSETS_HERO.eyebrowKo, REFERENCE_ASSETS_HERO.eyebrowEn)}
        title={bt(REFERENCE_ASSETS_HERO.titleKo, REFERENCE_ASSETS_HERO.titleEn)}
        subtitle={bt(REFERENCE_ASSETS_HERO.subtitleKo, REFERENCE_ASSETS_HERO.subtitleEn)}
        chips={REFERENCE_ASSETS_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("리서치 데스크 원화 · 오디오 브리핑", "Research desk showcase & audio briefing")}
        disclosureCount={2}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {RESEARCH_DESK_SHOWCASE ? (
            <figure className="m-0 flex flex-col overflow-hidden rounded-xl border border-line bg-card">
              <img
                src={RESEARCH_DESK_SHOWCASE.src}
                alt={bt(RESEARCH_DESK_SHOWCASE.titleKo, RESEARCH_DESK_SHOWCASE.titleEn)}
                width={RESEARCH_DESK_SHOWCASE.width}
                height={RESEARCH_DESK_SHOWCASE.height}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full object-cover"
              />
              <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-fg [word-break:keep-all]">
                <span className="font-semibold">
                  {bt(RESEARCH_DESK_SHOWCASE.titleKo, RESEARCH_DESK_SHOWCASE.titleEn)}
                </span>
                <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {bt(RESEARCH_DESK_SHOWCASE.tagKo, RESEARCH_DESK_SHOWCASE.tagEn)}
                </span>
              </figcaption>
            </figure>
          ) : null}
          {ECOSYSTEM_AUDIO_GUIDE ? (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
                  <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                    {bt(ECOSYSTEM_AUDIO_GUIDE.badgeKo, ECOSYSTEM_AUDIO_GUIDE.badgeEn)}
                  </span>
                </div>
                <p className="m-0 text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                </p>
                <p className="m-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                  {bt(
                    "CC0·공개 도메인 확인 자료만 미리 보고, 선택한 도판은 출처 표기와 함께 CSV로 내려받을 수 있어요.",
                    "Preview verified CC0 and public-domain plates only, then export selected citations as CSV.",
                  )}
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  data-testid="reference-assets-audio-toggle"
                  aria-pressed={heroAudioOpen}
                  onClick={() => setHeroAudioOpen((prev) => !prev)}
                  className={`${HERO_MEDIA_BTN} ${heroAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                >
                  {heroAudioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                  <span>{heroAudioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 브리핑 듣기", "Listen to briefing")}</span>
                </button>
                {heroAudioOpen ? (
                  <audio
                    data-testid="reference-assets-guide-audio"
                    controls
                    preload="none"
                    src={ECOSYSTEM_AUDIO_GUIDE.src}
                    aria-label={bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
                      srcLang="ko"
                      label={bt("한국어 자막", "Korean captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </AtelierPageVisualHero>

      <PageExtra>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="레퍼런스 아틀라스 특징">
          <li><CountBadge><ShieldCheck size={14} aria-hidden="true" /> 공개 이용 검증</CountBadge></li>
          <li><CountBadge><Filter size={14} aria-hidden="true" /> 장면 목적 필터</CountBadge></li>
          <li><CountBadge><Scale size={14} aria-hidden="true" /> 최대 4개 비교</CountBadge></li>
          <li><CountBadge><Tags size={14} aria-hidden="true" /> 저장 자료 {savedItems.length}개</CountBadge></li>
        </ul>
      </PageExtra>
      <PageExtra><ProviderStatus provider="met" /></PageExtra>

      <SearchWorkspace
        draft={draft}
        setDraft={setDraft}
        advancedOpen={advancedOpen}
        setAdvancedOpen={setAdvancedOpen}
        recent={recent}
        onSubmit={() => runSearch()}
        onExample={(query) => runSearch({ ...draft, query })}
        onResetFilters={() => setDraft((current) => ({ ...defaultReferenceSearchState(), query: current.query }))}
        onRecent={(entry) => setParams(new URLSearchParams(entry.params))}
        onClearRecent={() => {
          setRecent([]);
          writeRecentSearches([]);
        }}
      />
      {search.query ? <TranslatedQueryNotice state={translated} /> : null}

      {!search.query && view.mode === "results" ? <SearchLensGrid onSelect={(next) => runSearch(next)} /> : null}

      {showControls ? (
        <>
          <ResultControls
            search={search}
            view={view}
            itemCount={result?.items.length ?? 0}
            total={result?.total}
            savedCount={savedItems.length}
            facets={facets}
            onView={updateView}
            onExportMarkdown={() => downloadText("toonstudio-reference-sources.md", attributionMarkdown(savedItems))}
            onExportJson={exportJson}
          />
        </>
      ) : null}

      <div aria-live="polite" aria-atomic="true" className="space-y-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
        {loading ? <p role="status" className="inline-flex items-center gap-2"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> 공개 이용 조건과 작품 메타데이터를 확인하고 있어요…</p> : null}
        {formError ? <p role="alert" className="font-semibold text-fg">{formError}</p> : null}
        {requestError ? <p role="alert" className="font-semibold text-fg">{requestError}</p> : null}
        {!loading && result?.message && view.mode === "results" ? <p><Info className="mr-1 inline size-4" aria-hidden="true" /> {result.message}</p> : null}
        {result?.status === "partial" ? <p>일부 상세 응답은 제외했지만 확인된 자료는 계속 사용할 수 있어요.</p> : null}
      </div>

      {requestError ? (
        <button type="button" className={`${RESOURCE_BUTTON} gap-2`} onClick={() => setRetry((value) => value + 1)}>
          <RotateCcw size={15} aria-hidden="true" /> {resourceStatusText("resources.status.referenceAssets.retry", "다시 시도")}
        </button>
      ) : null}

      {loading && view.mode === "results" ? <ResultSkeleton density={view.density} /> : null}

      {!loading && visibleItems.length > 0 ? (
        <div className={gridClass} aria-label="창작 레퍼런스 결과">
          {visibleItems.map((item) => (
            <AssetCard
              key={item.id}
              item={item}
              density={view.density}
              saved={savedIds.has(item.id)}
              compared={comparison.some((candidate) => candidate.id === item.id)}
              savingDisabled={savingDisabled}
              onOpen={(trigger) => openDetail(item, trigger)}
              onToggleSaved={() => toggleSaved(item)}
              onToggleCompare={() => toggleComparison(item)}
            />
          ))}
        </div>
      ) : null}

      {!loading && view.mode === "saved" && savedItems.length === 0 ? (
        <EmptyState title={resourceStatusText("resources.status.referenceAssets.savedEmpty", "아직 저장한 레퍼런스가 없어요")} description={resourceStatusText("resources.status.referenceAssets.savedEmptyDescription", "검색 결과에서 북마크 버튼을 누르면 공개 이용 정보와 출처를 함께 이 브라우저의 연구 보드에 보관해요.")} />
      ) : null}

      {!loading && sourceItems.length > 0 && visibleItems.length === 0 ? (
        <EmptyState
          title={resourceStatusText("resources.status.referenceAssets.filteredEmpty", "현재 결과 필터와 일치하는 자료가 없어요")}
          description={resourceStatusText("resources.status.referenceAssets.filteredEmptyDescription", "결과 내 검색어나 문화권·분류 필터를 줄이면 다시 표시돼요.")}
          action={<button type="button" className={`${RESOURCE_BUTTON} gap-2`} onClick={() => updateView({ within: "", department: "", culture: "", classification: "" })}><RotateCcw size={15} aria-hidden="true" /> {resourceStatusText("resources.status.referenceAssets.clearResultFilters", "결과 필터 초기화")}</button>}
        />
      ) : null}

      {!loading && !requestError && view.mode === "results" && search.query && result && result.items.length === 0 ? (
        <EmptyState
          title={resourceStatusText("resources.status.referenceAssets.verifiedEmpty", "검증해 표시할 자료를 찾지 못했어요")}
          description={resourceStatusText("resources.status.referenceAssets.verifiedEmptyDescription", "검색 후보가 있어도 공개 도메인 표시나 안전한 이미지가 확인되지 않으면 제외돼요. 더 넓은 키워드나 다른 부서로 다시 검색해 보세요.")}
          action={<button type="button" className={`${RESOURCE_BUTTON} gap-2`} onClick={() => setAdvancedOpen(true)}><SlidersHorizontal size={15} aria-hidden="true" /> {resourceStatusText("resources.status.referenceAssets.adjustSearch", "검색 조건 조정")}</button>}
        />
      ) : null}

      {!search.query && view.mode === "results" ? <AtelierReferenceMoodboardGallery /> : null}

      {!search.query && view.mode === "results" ? (
        <SiteDisclosure
          icon={ShieldCheck}
          title="고르는 기준"
          badge={3}
        >
          <div className="grid gap-4 [word-break:keep-all] md:grid-cols-3">
            <div>
              <ShieldCheck className="size-5 text-accent" aria-hidden="true" />
              <h3 className="mt-3 font-bold text-fg">권리 상태 우선</h3>
              <p className="mt-2 text-sm leading-6 text-fg-2">공개 도메인·CC0와 안전한 Met 이미지 호스트가 확인된 결과만 화면에 남겨요.</p>
            </div>
            <div>
              <Tags className="size-5 text-accent" aria-hidden="true" />
              <h3 className="mt-3 font-bold text-fg">메타데이터 기반 탐색</h3>
              <p className="mt-2 text-sm leading-6 text-fg-2">부서, 문화권, 시대, 오브젝트 유형, 재료와 태그를 장면 설계의 단서로 사용해요.</p>
            </div>
            <div>
              <Scale className="size-5 text-accent" aria-hidden="true" />
              <h3 className="mt-3 font-bold text-fg">비교 후 저장</h3>
              <p className="mt-2 text-sm leading-6 text-fg-2">최대 네 작품을 나란히 비교하고 선택한 자료만 출처와 함께 연구 보드로 넘겨요.</p>
            </div>
          </div>
        </SiteDisclosure>
      ) : null}

      {!loading && view.mode === "results" && result && (result.status === "ready" || result.status === "partial") ? (
        <nav className="flex items-center justify-center gap-4 [word-break:keep-all]" aria-label="레퍼런스 검색 결과 페이지">
          <button
            type="button"
            className={`${RESOURCE_BUTTON} gap-2`}
            disabled={search.page <= 1}
            onClick={() => replaceUrl({ ...search, page: search.page - 1 }, { ...view, within: "", department: "", culture: "", classification: "" })}
          >
            <ChevronLeft size={16} aria-hidden="true" /> 이전
          </button>
          <span className="min-w-24 text-center text-sm font-semibold tabular-nums text-fg-2">{search.page} / 20 페이지</span>
          <button
            type="button"
            className={`${RESOURCE_BUTTON} gap-2`}
            disabled={!result.hasMore || search.page >= 20}
            onClick={() => replaceUrl({ ...search, page: search.page + 1 }, { ...view, within: "", department: "", culture: "", classification: "" })}
          >
            다음 <ChevronRight size={16} aria-hidden="true" />
          </button>
        </nav>
      ) : null}

      <LocalSaveNotice error={error} writable={writable} saving={saving} />

      {comparison.length > 0 ? (
        <aside className="sticky bottom-[var(--site-float-base,1rem)] z-40 mx-auto flex max-w-4xl flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-canvas/95 p-3 shadow-2xl [word-break:keep-all]" aria-label="레퍼런스 비교 선택">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Scale size={17} aria-hidden="true" /></span>
            {comparison.map((item) => (
              <button key={item.id} type="button" onClick={(event) => openDetail(item, event.currentTarget)} className="flex min-h-11 min-w-40 max-w-52 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel p-2 text-left">
                <AssetImage item={item} className="size-10 shrink-0 rounded-lg p-1" />
                <span className="min-w-0 truncate text-xs font-semibold text-fg">{item.title}</span>
              </button>
            ))}
          </div>
          <span className="text-xs font-bold tabular-nums text-fg-3">{comparison.length}/{MAX_COMPARISON}</span>
          <button
            type="button"
            className={`${RESOURCE_BUTTON} gap-2`}
            onClick={() => downloadText("toonstudio-reference-comparison.csv", buildReferenceAssetsCsv(comparison, savedIds), "text/csv;charset=utf-8")}
          >
            <Download size={15} aria-hidden="true" /> 비교 CSV
          </button>
          <button type="button" className={`${RESOURCE_BUTTON} gap-2 border-accent bg-accent text-on-accent hover:bg-accent-2`} disabled={comparison.length < 2} onClick={(event) => {
            setCompareReturnFocus(event.currentTarget);
            setCompareOpen(true);
          }}>
            <Scale size={15} aria-hidden="true" /> 비교하기
          </button>
          <button type="button" className={RESOURCE_BUTTON} onClick={() => setComparison([])}>비우기</button>
        </aside>
      ) : null}

      {detail ? (
        <ReferenceDetailDialog
          key={detail.id}
          item={detail}
          saved={savedIds.has(detail.id)}
          savingDisabled={savingDisabled}
          returnFocus={detailReturnFocus}
          onClose={() => setDetail(null)}
          onToggleSaved={() => toggleSaved(detail)}
          onSimilar={runSimilarSearch}
        />
      ) : null}

      {compareOpen && comparison.length >= 2 ? (
        <ReferenceComparisonDialog
          items={comparison}
          returnFocus={compareReturnFocus}
          onClose={() => setCompareOpen(false)}
          onRemove={(id) => {
            setComparison((items) => items.filter((item) => item.id !== id));
            if (comparison.length <= 2) setCompareOpen(false);
          }}
          onOpenDetail={(item) => {
            setCompareOpen(false);
            openDetail(item, null);
          }}
        />
      ) : null}
    </ResourceLayout>
  );
}
