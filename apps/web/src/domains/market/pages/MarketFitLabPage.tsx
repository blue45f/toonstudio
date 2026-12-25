import {
  CheckCircle2,
  CircleAlert,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { MarketFitScenePreview } from "../components/MarketFitScenePreview";
import { MarketFitVisualHeroStrip } from "../components/MarketFitVisualHeroStrip";
import { MarketFitVisualSummaryBar } from "../components/MarketFitVisualSummaryBar";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketProductionProfileEditor } from "../components/MarketProductionProfileEditor";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCard } from "../components/MarketResourceCard";
import { StaleNoticeBar } from "../components/StaleNoticeBar";
import { useMarketProductionProfile } from "../hooks/use-market-production-profile";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";
import {
  evaluateAndSortMarketProductionRecords,
  marketProductionFitReasonLine,
  marketProductionFitSearchText,
  type MarketProductionFitStatus,
  type MarketProductionProfile,
} from "../models/market-production-fit";
import { buildMarketFitReportCsv } from "../models/market-fit-report-csv";

import {
  activeProjectIdFromLocation,
  readActiveProjectContext,
  resolveActiveProjectStudioTarget,
} from "@/domains/creator/public/active-project-context";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import {
  ATELIER_ULTRA_PAGE_HEROES_24,
  NOTEBOOKLM_ATLAS_COMICS_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useCampus } from "@/shared/components/spatial-campus/campus-context";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS,
  CreatorMarketplaceResourcePublisherQuerySchema,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";

const PAGE_SIZE = 20;
const FIT_HERO = ATELIER_ULTRA_PAGE_HEROES_24["market-fit-workbench"];

export type FitFilter = "all" | MarketProductionFitStatus;
type FitRigPresetId =
  | "ipad-m2-webgpu"
  | "wacom-cintiq-desktop"
  | "vrm-humanoid-rig"
  | "c2pa-commercial-audit";

const RIG_PRESET_PATCH: Readonly<Record<FitRigPresetId, Partial<Omit<MarketProductionProfile, "version">>>> = {
  "ipad-m2-webgpu": {
    engine: "webgpu",
  },
  "wacom-cintiq-desktop": {
    engine: "canvas2d",
    deliveryPolicy: "self-contained",
  },
  "vrm-humanoid-rig": {
    engine: "three",
  },
  "c2pa-commercial-audit": {
    usage: "commercial",
    aiPolicy: "exclude",
    provenancePolicy: "original-only",
    deliveryPolicy: "self-contained",
    attributionSupported: true,
  },
};

function matchesFitSlug(
  item: { readonly id: string; readonly packageId: string },
  slug: string,
): boolean {
  return item.id === slug || item.packageId === slug || item.packageId.endsWith(`/${slug}`);
}

function parseFitFilter(raw: string | null): FitFilter {
  return raw === "ready" || raw === "review" || raw === "blocked" ? raw : "all";
}

function filterClass(active: boolean): string {
  return cn(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-3 text-xs font-medium transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
    active
      ? "border-accent/60 bg-accent-soft text-fg"
      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
  );
}

export function MarketFitLabPage() {
  const t = useBilingual("MarketFitLabPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const i18nT = useT();
  const fitTranslate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) =>
      values ? i18nT(key, values, fallback) : i18nT(key, fallback),
    [i18nT],
  );
  const marketFitDescription = t(
    "현재 제작 환경과 소재 사양을 대조해 웹툰 리소스의 Studio 버전, 렌더러, 사용권, AI 공개, 출처와 전달 방식을 사전점검하세요.",
    "Pre-check webtoon resources against your current production environment and asset specifications: Studio version, renderer, license, AI disclosure, provenance, and delivery method.",
  );
  const FILTERS: readonly {
    readonly id: FitFilter;
    readonly label: string;
    readonly icon: typeof ShieldCheck;
  }[] = [
    { id: "all", label: t("전체", "All"), icon: ShieldCheck },
    { id: "ready", label: t("조건 일치", "Matches"), icon: CheckCircle2 },
    { id: "review", label: t("확인 필요", "Needs review"), icon: CircleAlert },
    { id: "blocked", label: t("차단", "Blocked"), icon: ShieldX },
  ];
  const campus = useCampus();
  const location = useLocation();
  const fitBasePath = location.pathname === "/market/fit" ? "/market/fit" : "/market/fit-lab";
  const [searchParams, setSearchParams] = useSearchParams();
  const activeProjectId = activeProjectIdFromLocation(fitBasePath, searchParams.toString())
    ?? (typeof window === "undefined" ? null : readActiveProjectContext(window.sessionStorage));
  const activeTarget = useMemo(() => resolveActiveProjectStudioTarget(activeProjectId), [activeProjectId]);
  const initialSlug = searchParams.get("slug");
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [fitFilter, setFitFilter] = useState<FitFilter>(() => parseFitFilter(searchParams.get("status")));
  const [previewId, setPreviewId] = useState<string | null>(initialSlug);
  const [rigPreset, setRigPreset] = useState<FitRigPresetId | null>(null);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);
  const { profile, updateProfile, resetProfile, persistenceAvailable } =
    useMarketProductionProfile();
  const page = useMarketResources({ limit: PAGE_SIZE, sort: "newest" });

  useEffect(() => {
    setSearch(searchParams.get("q") ?? "");
    setFitFilter(parseFitFilter(searchParams.get("status")));
    setPreviewId(searchParams.get("slug"));
  }, [searchParams]);

  const syncUrlParams = (patch: { status?: FitFilter; q?: string; slug?: string | null }) => {
    const next = new URLSearchParams(searchParams);
    const nextStatus = patch.status ?? fitFilter;
    const nextQ = patch.q ?? search;
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    if (patch.slug !== undefined) {
      if (patch.slug) next.set("slug", patch.slug);
      else next.delete("slug");
    }
    setSearchParams(next, { replace: true });
  };

  const starterPreviewMatch = useMemo(() => {
    if (!previewId) return null;
    if (page.items.some((item) => matchesFitSlug(item, previewId))) return null;
    return CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => matchesFitSlug(item, previewId)) ?? null;
  }, [page.items, previewId]);

  const missingPreviewSlug = useMemo(() => {
    if (!previewId) return undefined;
    if (page.items.some((item) => matchesFitSlug(item, previewId))) {
      return undefined;
    }
    if (starterPreviewMatch) {
      return undefined;
    }
    return CreatorMarketplaceResourcePublisherQuerySchema.safeParse(previewId).success
      ? previewId
      : undefined;
  }, [page.items, previewId, starterPreviewMatch]);
  const deepLinkedDetail = useMarketResourceDetail(missingPreviewSlug);
  const candidateItems = useMemo(() => {
    let next = page.items;
    if (starterPreviewMatch && !next.some((item) => item.id === starterPreviewMatch.id)) {
      next = [starterPreviewMatch, ...next];
    }
    if (deepLinkedDetail.record && !next.some((item) => item.id === deepLinkedDetail.record?.id)) {
      next = [deepLinkedDetail.record, ...next];
    }
    return next;
  }, [deepLinkedDetail.record, page.items, starterPreviewMatch]);

  const requestedSlugNotFound = Boolean(
    previewId
      && !page.loading
      && !deepLinkedDetail.loading
      && !candidateItems.some((item) => matchesFitSlug(item, previewId)),
  );

  const effectiveProfile = useMemo<MarketProductionProfile>(
    () => (rigPreset ? { ...profile, ...RIG_PRESET_PATCH[rigPreset] } : profile),
    [profile, rigPreset],
  );

  useDocumentTitle(t("제작 적합성 랩", "Production Fit Lab"));
  useMetaDescription(marketFitDescription);
  usePageSocialMeta({
    canonicalPath: "/market/fit",
    title: t("제작 적합성 랩 · 툰스튜디오", "Production Fit Lab · ToonStudio"),
    description: marketFitDescription,
  });

  const evaluated = useMemo(
    () => evaluateAndSortMarketProductionRecords(candidateItems, effectiveProfile, fitTranslate),
    [candidateItems, effectiveProfile, fitTranslate],
  );
  const counts = useMemo(
    () => ({
      all: evaluated.length,
      ready: evaluated.filter((item) => item.evaluation.status === "ready").length,
      review: evaluated.filter((item) => item.evaluation.status === "review").length,
      blocked: evaluated.filter((item) => item.evaluation.status === "blocked").length,
    }),
    [evaluated],
  );
  const normalizedSearch = search.trim().toLocaleLowerCase("ko-KR");
  const visible = useMemo(
    () =>
      evaluated.filter(({ record, evaluation }) => {
        if (fitFilter !== "all" && evaluation.status !== fitFilter) return false;
        return (
          normalizedSearch.length === 0 ||
          marketProductionFitSearchText(record).includes(normalizedSearch)
        );
      }),
    [evaluated, fitFilter, normalizedSearch],
  );
  const visibleRecords = useMemo(
    () => visible.map((entry) => entry.record),
    [visible],
  );
  const selectedFit =
    (previewId
      ? evaluated.find((item) => matchesFitSlug(item.record, previewId))
      : undefined) ??
    visible[0] ??
    evaluated[0];

  const handleExportCsv = () => {
    if (visible.length === 0) return;
    const csv = buildMarketFitReportCsv(visible, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-fit-lab-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const focusPreview = () => {
    const node = previewSectionRef.current;
    if (!node || typeof node.scrollIntoView !== "function") return;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  const activeFilterLabel = `${FILTERS.find((filter) => filter.id === fitFilter)?.label ?? ""} ${counts[fitFilter]}`;
  // 불러온 소재가 하나도 없으면 찾거나 거를 것도 없다.
  const nothingToSift = !page.loading && !page.error && counts.all === 0 && !search && fitFilter === "all";

  return (
    <div>
      <Container size="wide" className="py-4 sm:py-6">
        <SceneHead
          scene="figure"
          size="strip"
          title={t("소재 맞춤", "Material fit")}
          corner={<MarketNavHeader className="mb-0" />}
          moreLabel={t("더보기", "More")}
          more={[
            { label: t("소재 찾기", "Find materials"), icon: Search, to: "/market/browse" },
            { label: t("나란히 비교", "Compare"), icon: GitCompareArrows, to: "/market/compare" },
            { id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: visible.length === 0 },
          ]}
        />
        <MarketFitVisualHeroStrip
          variant="fit-lab"
          totalCount={counts.all}
          readyCount={counts.ready}
        />
        <PageExtra>
          <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t(
              "내 원고 환경과 소재 사양을 대조해 조건 일치 · 확인 필요 · 차단 순으로 검증해요.",
              "Verify resources against your studio environment and asset specifications before importing.",
            )}
          </p>
          <MarketFitVisualSummaryBar counts={counts} isKo={isKo} />
          <p className="m-0 text-sm leading-6 text-fg-2">
            {t(
              "서버의 최신순 페이지 안에서 제작 적합성을 다시 계산해요. 더 보기를 누르면 다음 서버 페이지도 같은 기준으로 재정렬해요.",
              "Production fit is recalculated within the server's newest-first page. Pressing “load more” re-sorts the next server page by the same criteria.",
            )}
          </p>
          <AtelierDockedMediaDeck
            ko={isKo}
            heroPreview={{ src: FIT_HERO.src, alt: isKo ? FIT_HERO.altKo : FIT_HERO.altEn }}
            overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[0]}
            visualCard={NOTEBOOKLM_ATLAS_COMICS_4[0]}
            testIdPrefix="market-fit-media"
          />
        </PageExtra>
        <SurfaceTelemetryAudioHud
          testId="market-fit-telemetry-hud"
          locale={isKo ? "ko" : "en"}
          title={t("제작 적합성 판정 분포", "Production fit evaluation mix")}
          summaryBadge={t(`표시 ${visible.length}/${counts.all}건`, `${visible.length}/${counts.all} shown`)}
          className="mb-5"
          segments={[
            { id: "ready", label: t("조건 일치", "Ready"), value: counts.ready, tone: "good" },
            { id: "review", label: t("확인 필요", "Needs review"), value: counts.review, tone: "accent" },
            { id: "blocked", label: t("차단", "Blocked"), value: counts.blocked, tone: counts.blocked > 0 ? "warn" : "muted" },
          ]}
        />

        <SiteDisclosure
          title={t("내 조건", "My setup")}
          icon={SlidersHorizontal}
          badge={(
            <span className="numeral tnum text-sm font-semibold text-fg-3">
              {rigPreset ? "7+1" : "7"}
            </span>
          )}
          className="mt-5"
        >
        <MarketProductionProfileEditor
          profile={effectiveProfile}
          onChange={(patch) => {
            if (rigPreset !== null) setRigPreset(null);
            updateProfile(patch);
          }}
          onReset={() => {
            setRigPreset(null);
            resetProfile();
          }}
          persistenceAvailable={persistenceAvailable}
          className="border-0 bg-transparent p-0 sm:p-0"
        />

        <section
          aria-label={t(
            "기기·렌더 성능 호환 점검",
            "Hardware & Render Pipeline Compatibility Check",
          )}
          data-testid="market-fit-rea-benchmark-bar"
          className="mt-5 rounded-[14px] border border-line bg-panel p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg [word-break:keep-all]">
              {t(
                "기기·렌더 성능 호환 점검",
                "Hardware & Render Pipeline Compatibility Check",
              )}
            </span>
            <span
              data-testid="market-fit-rea-benchmark-status"
              className="rounded-[6px] border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-medium tabular-nums text-accent [word-break:keep-all]"
            >
              {rigPreset === null
                ? t("기본 내 조건 적용 중 · 기준을 누르면 즉시 재판정해요", "Using your custom setup · pick a preset to re-evaluate")
                : rigPreset === "ipad-m2-webgpu"
                  ? t("iPad Pro M2 8GB · WebGPU 호환 기준 적용 중", "iPad Pro M2 8GB · WebGPU filter active")
                  : rigPreset === "wacom-cintiq-desktop"
                    ? t("Cintiq Pro 24 · Canvas 2D · 독립 패키지 기준 적용 중", "Cintiq Pro 24 · Canvas 2D · self-contained filter active")
                    : rigPreset === "vrm-humanoid-rig"
                      ? t("VRM 1.0 · Three.js 3D 리깅 호환 기준 적용 중", "VRM 1.0 · Three.js rig filter active")
                      : t("상업 연재 · 비AI · 원본 · 독립 패키지 기준 적용 중", "Commercial · No-AI · original · self-contained filter active")}
            </span>
          </div>
          <div
            className="mt-2.5 flex flex-wrap gap-1.5"
            role="group"
            aria-label={t("하드웨어 및 파이프라인 벤치마크 프리셋", "Hardware and pipeline benchmark presets")}
          >
            {(
              [
                ["ipad-m2-webgpu", t("iPad Pro M2 (고해상도 웹툰·선화)", "iPad Pro M2 (Hi-res Webtoon & Lineart)")],
                ["wacom-cintiq-desktop", t("Cintiq Pro 24 (24,000px · 350DPI CMYK)", "Cintiq Pro 24 (24,000px · 350DPI CMYK)")],
                ["vrm-humanoid-rig", t("3D 캐릭터 · 표정·관절 포즈", "3D Character · Expression & Joint Pose")],
                ["c2pa-commercial-audit", t("C2PA · No-AI 상업 연재 감리", "C2PA · No-AI Commercial Audit")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`market-fit-rea-preset-${id}`}
                aria-pressed={rigPreset === id}
                onClick={() => setRigPreset((current) => (current === id ? null : id))}
                className={filterClass(rigPreset === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
        </SiteDisclosure>

        {requestedSlugNotFound ? (
          <p role="status" className="mt-4 rounded-[10px] border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {t(
              "요청한 소재를 찾지 못해 현재 목록의 첫 소재를 보여주고 있어요.",
              "Could not find the requested resource, showing the first item from the current list instead.",
            )}
          </p>
        ) : null}

        {!page.loading && selectedFit ? (
          <div ref={previewSectionRef} className="mt-6 scroll-mt-6">
            <MarketFitScenePreview
              record={selectedFit.record}
              evaluation={selectedFit.evaluation}
              activeProjectId={activeTarget?.projectId ?? activeProjectId}
              activeProjectTitle={activeTarget?.projectTitle ?? null}
              studioTargetHref={campus?.returnHref ?? activeTarget?.documentHref ?? null}
              returnPath={fitBasePath}
            />
          </div>
        ) : null}

        <section aria-labelledby="market-fit-results-title" className="mt-5">
          <h2 id="market-fit-results-title" className="sr-only">{t("맞춤 결과", "Fit results")}</h2>
          <p className="sr-only" aria-live="polite">
            {t(
              `${visible.length}개 표시 · 서버 결과 ${counts.all}개`,
              `Showing ${visible.length} · ${counts.all} server results`,
            )}
          </p>

          {nothingToSift ? null : (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="relative">
              <label htmlFor="market-fit-search" className="sr-only">
                {t("불러온 마켓 결과 안에서 검색", "Search within the loaded market results")}
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3"
                aria-hidden="true"
              />
              <input
                id="market-fit-search"
                type="search"
                value={search}
                onChange={(event) => {
                  const next = event.target.value;
                  setSearch(next);
                  syncUrlParams({ q: next });
                }}
                maxLength={CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS}
                placeholder={t(
                  "이름·태그·렌더러",
                  "Name, tag, renderer",
                )}
                className="min-h-11 w-full appearance-none rounded-[9px] border border-line bg-card pl-9 pr-11 text-sm text-fg outline-none transition-colors duration-150 placeholder:text-fg-3 focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-search-cancel-button]:hidden"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    syncUrlParams({ q: "" });
                  }}
                  aria-label={t("검색어 지우기", "Clear search")}
                  className="absolute right-0.5 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-[8px] text-fg-3 transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <MoreMenu
              label={`${t("제작 적합성 상태 필터", "Production fit status filter")}: ${activeFilterLabel}`}
              text={`${activeFilterLabel}`}
              items={FILTERS.map((filter) => ({
                id: filter.id,
                label: `${filter.label} ${counts[filter.id]}`,
                icon: filter.icon,
                active: fitFilter === filter.id,
                onSelect: () => {
                  setFitFilter(filter.id);
                  syncUrlParams({ status: filter.id });
                },
              }))}
            />
          </div>
          )}

          {page.stale ? (
            <StaleNoticeBar
              savedAt={page.staleSavedAt ?? undefined}
              onRetry={page.reload}
              className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[10px] border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2"
            />
          ) : null}

          {page.loading ? (
            <>
              <p role="status" className="sr-only">
                {t("마켓 리소스를 불러오는 중이에요.", "Loading market resources.")}
              </p>
              <div
                className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                aria-hidden="true"
              >
                {Array.from({ length: 8 }, (_, index) => (
                  <div
                    key={index}
                    className="overflow-hidden rounded-[14px] border border-line bg-card"
                  >
                    <div className="skeleton aspect-[16/10] w-full" />
                    <div className="space-y-2 p-4">
                      <div className="skeleton h-4 w-4/5" />
                      <div className="skeleton h-3 w-1/2" />
                      <div className="skeleton h-6 w-2/3" />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : page.error ? (
            <div
              role="status"
              className="mt-5 rounded-[16px] border border-warn/40 bg-warn/10 p-8 text-center"
            >
              <p className="text-sm font-semibold text-fg">
                {t("서버 마켓을 불러오지 못했어요", "Could not load the server market")}
              </p>
              <p className="mt-1 text-sm text-fg-2">{page.error}</p>
              <button
                type="button"
                onClick={page.reload}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "mt-4 min-h-11 gap-1.5 rounded-[8px]",
                })}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {t("다시 시도", "Try again")}
              </button>
            </div>
          ) : visible.length === 0 ? (
            <div className="mt-8 text-center">
              {counts.all === 0
                ? <StatePicture art="search" title={t("아직 맞춰 볼 소재가 없어요", "No materials to check yet")} />
                : <h3 className="m-0 text-base font-semibold text-fg-2">{t("맞는 소재가 없어요", "Nothing matches")}</h3>}
              {search || fitFilter !== "all" ? <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFitFilter("all");
                  syncUrlParams({ status: "all", q: "" });
                }}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "mt-4 min-h-11 rounded-[8px]",
                })}
              >
                {t("조건 지우기", "Clear filters")}
              </button> : null}
            </div>
          ) : (
            <div
              key={fitFilter}
              data-ink-stagger="panel"
              className="ink-cascade mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              {visible.map(({ record, evaluation }) => {
                const reason = marketProductionFitReasonLine(evaluation);
                const ReasonIcon =
                  reason.tone === "ready"
                    ? CheckCircle2
                    : reason.tone === "review"
                      ? CircleAlert
                      : ShieldX;
                const reasonIconClass =
                  reason.tone === "ready"
                    ? "text-good"
                    : reason.tone === "review"
                      ? "text-warn"
                      : "text-bad";
                const selected = selectedFit?.record.id === record.id;
                return (
                  <div key={record.id} className="flex flex-col gap-2">
                    <MarketResourceCard
                      record={record}
                      onQuickPreview={setQuickPreviewRecord}
                      className="flex-1"
                    />
                    <div className="flex items-start justify-between gap-2 px-0.5">
                      <p className="flex min-w-0 items-start gap-1.5 text-xs leading-relaxed text-fg-2">
                        <ReasonIcon
                          className={cn("mt-0.5 size-3.5 shrink-0", reasonIconClass)}
                          aria-hidden="true"
                        />
                        <span className="line-clamp-2">{reason.text}</span>
                      </p>
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={selected
                          ? t(
                            `${record.name} 장면에 올려보는 중`,
                            `${record.name} on scene`,
                          )
                          : t(
                            `${record.name} 장면에 올려보기`,
                            `Preview ${record.name} on a scene`,
                          )}
                        onClick={() => {
                          setPreviewId(record.id);
                          syncUrlParams({ slug: record.id });
                          focusPreview();
                        }}
                        className={cn(
                          "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-[8px] border px-2.5 text-xs font-medium transition-colors duration-150",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                          selected
                            ? "border-accent/60 bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        <Layers className="size-3.5" aria-hidden="true" />
                        {selected ? t("올려보는 중", "On scene") : t("올려보기", "Preview")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {page.loadMoreError ? (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-warn"
            >
              <span>{page.loadMoreError}</span>
              <button
                type="button"
                onClick={page.loadMore}
                className="min-h-11 rounded-[8px] border border-warn/35 bg-warn/10 px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warn/50"
              >
                {t("다시 불러오기", "Reload")}
              </button>
            </div>
          ) : null}

          {page.hasMore && !page.stale && !page.loadMoreError ? (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={page.loadMore}
                disabled={page.loadingMore}
                className={buttonClass({
                  variant: "outline",
                  size: "md",
                  className: "min-h-11 min-w-36 gap-1.5 rounded-[9px]",
                })}
              >
                {page.loadingMore ? (
                  <RefreshCw className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                ) : null}
                {page.loadingMore
                  ? t("불러오는 중", "Loading")
                  : t("서버 결과 더 보기", "Load more server results")}
              </button>
            </div>
          ) : null}
        </section>
      </Container>
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={visibleRecords}
        onPreview={setQuickPreviewRecord}
        returnTo={`${fitBasePath}${location.search}`}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </div>
  );
}
