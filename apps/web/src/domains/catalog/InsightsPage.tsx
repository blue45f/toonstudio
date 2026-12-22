import { catalogStatusText } from "./catalog-status-i18n";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { AreaChart } from "./insights-components/area-chart";
import { BarList } from "./insights-components/bar-list";
import { CompareSplit } from "./insights-components/compare-split";
import { Donut } from "./insights-components/donut";
import { InsightsExecutiveAudioVisualHud } from "./insights-components/InsightsExecutiveAudioVisualHud";
import { Panel } from "./insights-components/panel";
import { TagCloud } from "./insights-components/tag-cloud";

import { ArrowRight, Check, Copy, Download, Film, Headphones, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { getInsightsData } from "@/shared/lib/server/insights";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { CountUp } from "@/shared/components/count-up";
import { Container } from "@/shared/components/section";
import { SectionArt } from "@/shared/components/section-art";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { Badge } from "@/shared/components/ui/chip";
import { DistributionBars, GenreSpectrum, MeterBar } from "@/shared/components/ui/spectrum-bar";
import { genreColor } from "@/shared/lib/genre-color";
import { TYPE_LABEL } from "@/shared/lib/taxonomy";
import { formatCount, formatFull } from "@/shared/lib/utils";
import { ErrorState } from "@/shared/components/feedback/error-state";
import Link from "@/shared/navigation/router-link";
import { useApiResource } from "@/platform/use-api-resource";

type InsightsData = Awaited<ReturnType<typeof getInsightsData>>;

const INSIGHTS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["catalog-insights"];
const INSIGHTS_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-catalog-reading")
  ?? NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[0];
const INSIGHTS_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const INSIGHTS_VIDEO_CAPTIONS_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

function escapeCsvField(raw: string | number): string {
  const str = String(raw).replace(/\r?\n/g, " ");
  return /[",]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function serializeInsightsBomCsv(data: InsightsData): string {
  const lines: string[] = [
    ["Section", "Item", "Count", "SecondaryMetric"].join(","),
    ...data.genreRows.map((row) =>
      ["Genre", row.genre, row.count, row.rating.toFixed(2)].map(escapeCsvField).join(","),
    ),
    ...data.platformRows.map((row) =>
      ["Platform", row.p.name, row.count, row.id].map(escapeCsvField).join(","),
    ),
    ["Medium", "Webtoon", data.wt.count, data.wt.rating.toFixed(2)].map(escapeCsvField).join(","),
    ["Medium", "Webnovel", data.wn.count, data.wn.rating.toFixed(2)].map(escapeCsvField).join(","),
  ];
  return `\uFEFF${lines.join("\n")}`;
}

function PanelAction({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="group inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel/70 px-3.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-accent-soft"
    >
      {label}
      <ArrowRight
        size={13}
        aria-hidden="true"
        className="transition-transform group-hover:translate-x-0.5"
      />
    </Link>
  );
}

function InsightsPageHeading() {
  const b = useBilingual("domains.catalog.InsightsPage");
  return (
    <header className="mb-4 max-w-xl">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
        {b("작품 트렌드", "Story trends")}
      </h1>
      <p className="mt-1 text-sm leading-relaxed text-fg-2">
        {b("수록작의 장르·플랫폼·평점·가격·영상화 현황을 모았어요.", "Genre, platform, rating, pricing and adaptation figures across the catalog.")}
      </p>
    </header>
  );
}

export function InsightsPage() {
  useBilingualI18nRevision();
  const b = useBilingual("domains.catalog.InsightsPage");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [exportedCsv, setExportedCsv] = useState(false);
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const { data, loading, error, reload } = useApiResource<InsightsData>(
    "/api/insights",
    catalogStatusText("catalog.status.insights.loadFailed", "인사이트 데이터를 불러오지 못했어요.")
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (loading) {
    return (
      <Container size="wide" className="py-6">
        <InsightsPageHeading />
        <div className="skeleton h-40 rounded-2xl" />
      </Container>
    );
  }

  if (error || !data) {
    return (
      <Container size="wide" className="py-6">
        <InsightsPageHeading />
        <ErrorState title={catalogStatusText("catalog.status.insights.loadFailed", "인사이트 데이터를 불러오지 못했어요.")} message={error} onRetry={reload} />
      </Container>
    );
  }

  if (data.total === 0) {
    return (
      <Container size="wide" className="py-6">
        <InsightsPageHeading />
        <section className="rounded-xl border border-dashed border-line bg-panel p-4" aria-live="polite">
          <h2 className="font-bold text-fg [word-break:keep-all]">{b("아직 집계할 작품이 없어요", "No works to summarize yet")}</h2>
          <p className="mt-1 text-sm text-fg-2 [word-break:keep-all]">{b("작품이 수록되면 장르·평점·플랫폼 통계를 확인할 수 있어요.", "Genre, rating and platform statistics will appear when works are available.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={reload} className="min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent">{b("집계 다시 불러오기", "Reload statistics")}</button>
            <Link href="/discover" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent focus-visible:outline-2 focus-visible:outline-accent">{b("작품 탐색", "Discover works")}</Link>
          </div>
        </section>
      </Container>
    );
  }

  const {
    total,
    genreRows,
    topGenre,
    bestRatedGenre,
    wt,
    wn,
    platformRows,
    topPlatform,
    platformTotal,
    yearPoints,
    peakYear,
    distTotal,
    distSum,
    weightedAvg,
    fourPlusPct,
    pricingTotal,
    pricingSegments,
    freeShare,
    webnovelsCount,
    adaptedNovelsCount,
    adaptPct,
    tags,
    trendingTop,
    completionTop,
  } = data;

  const betterType = wn.rating >= wt.rating ? "webnovel" : "webtoon";
  const topTag = [...tags].sort((a, b) => b.count - a.count)[0]?.tag;

  const handleCopySummary = async () => {
    const genrePart = topGenre && bestRatedGenre
      ? `- 최다 장르: ${topGenre.genre} (${topGenre.count}작) / 최고 평점 장르: ${bestRatedGenre.genre} (${bestRatedGenre.rating.toFixed(2)})`
      : `- 활성 장르: ${genreRows.length}개`;
    const platformPart = topPlatform
      ? `- 최다 플랫폼: ${topPlatform.p.name} (${topPlatform.count}작) / 가중 평균 평점: ${weightedAvg.toFixed(2)}`
      : `- 연재 플랫폼: ${platformTotal}곳 / 가중 평균 평점: ${weightedAvg.toFixed(2)}`;
    const summaryLines = [
      `[ToonStudio 작품 트렌드 요약] 총 ${total}작 · ${genreRows.length}개 장르 · ${platformTotal}개 플랫폼`,
      genrePart,
      platformPart,
      `- 원작 웹툰화 비율: ${Math.round(adaptPct)}% (${adaptedNovelsCount}/${webnovelsCount}) · 트렌드·완독률·몰입 지수는 추정값(≈)`,
    ].join("\n");
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopyState("failed");
      return;
    }
    try {
      await navigator.clipboard.writeText(summaryLines);
      setCopyState("copied");
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2200);
    } catch {
      setCopyState("failed");
    }
  };

  const handleExportCsv = () => {
    const csv = serializeInsightsBomCsv(data);
    try {
      if (typeof URL.createObjectURL === "function") {
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "toonstudio-catalog-insights.csv";
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setExportedCsv(true);
    } catch {
      setExportedCsv(false);
    }
  };

  return (
    <div>
      <section className="border-b border-line">
        <Container size="wide" className="py-6">
          <SceneHead scene="bars" size="strip" title={b("통계", "Stats")} titleId="insights-title" corner={<SiteContextualSubNav pathnameOverride="/insights" />} />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <details className="text-xs text-fg-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-fg-2">{b("데이터 기준", "Data basis")}</summary>
              <p className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{b("장르, 평점, 플랫폼은 수집한 실데이터이고, 트렌드, 완독률, 몰입 지수는 추정값(≈)이에요.", "Genres, ratings and platforms use collected data; trends, completion and immersion are estimates (≈).")}</p>
            </details>
            <div data-testid="insights-quick-actions" className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="insights-copy-summary-btn"
                onClick={() => void handleCopySummary()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
              >
                {copyState === "copied" ? <Check size={14} className="text-good" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>
                  {copyState === "copied"
                    ? b("요약 복사됨", "Summary copied")
                    : copyState === "failed"
                      ? b("복사 권한을 확인해 주세요", "Clipboard unavailable")
                      : b("핵심 지표 요약 복사", "Copy key summary")}
                </span>
              </button>
              <button
                type="button"
                data-testid="insights-export-csv-btn"
                onClick={handleExportCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
              >
                {exportedCsv ? <Check size={14} className="text-good" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                <span>{exportedCsv ? b("CSV 준비됨", "CSV ready") : b("집계 표 CSV 저장", "Export CSV")}</span>
              </button>
              <Link
                href="/research/open-data"
                data-testid="insights-open-data-bridge"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/35 bg-accent-soft/40 px-3.5 text-xs font-semibold text-accent transition-colors hover:border-accent/60 hover:bg-accent-soft"
              >
                <span>{b("오픈 데이터 연구실", "Open Data Lab")}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <dl className="mt-7 flex flex-wrap items-center gap-x-8 gap-y-3">
            {[
              { value: total, label: b("수록 작품", "Catalog works") },
              { value: genreRows.length, label: b("활성 장르", "Active genres") },
              { value: platformTotal, label: b("연재 플랫폼", "Platforms") },
              { value: distSum, display: formatFull(distSum), label: b("집계 평가 수", "Ratings counted") },
            ].map((item) => (
              <div key={item.label} className="flex items-baseline gap-2">
                <dt className="order-2 text-xs text-fg-3">{item.label}</dt>
                <dd className="order-1 numeral text-2xl text-fg tabular-nums">
                  {"display" in item && item.display ? (
                    item.display
                  ) : (
                    <CountUp value={item.value} separator />
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <InsightsExecutiveAudioVisualHud
            totalWorks={total}
            webtoonCount={wt.count}
            webnovelCount={wn.count}
            fourPlusPct={fourPlusPct}
            freeSharePct={freeShare}
            adaptPct={adaptPct}
            topGenreName={topGenre?.genre}
          />
        </Container>
      </section>

      <Container size="wide" className="py-5 sm:py-6">
        <div className="mb-5">
          <AtelierPageVisualHero
            testId="insights-atelier-visual-hero"
            imageSrc={INSIGHTS_HERO.src}
            imageAlt={b(INSIGHTS_HERO.altKo, INSIGHTS_HERO.altEn)}
            eyebrow={b(INSIGHTS_HERO.eyebrowKo, INSIGHTS_HERO.eyebrowEn)}
            title={b(INSIGHTS_HERO.titleKo, INSIGHTS_HERO.titleEn)}
            subtitle={b(INSIGHTS_HERO.subtitleKo, INSIGHTS_HERO.subtitleEn)}
            chips={INSIGHTS_HERO.chips.map((chip) => ({
              label: b(chip.labelKo, chip.labelEn),
              value: b(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={b("트렌드 동영상 개요 · 오디오 브리핑", "Trend video overview & audio briefing")}
            disclosureCount={2}
          >
            <p className="m-0">
              {b(
                "장르 분포·평점 흐름·가격 모델 차트를 읽기 전에 짧은 동영상 개요나 오디오 브리핑을 선택해 재생할 수 있어요.",
                "Play the short video walkthrough or audio briefing on demand alongside the genre, rating, and pricing charts.",
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {INSIGHTS_VIDEO_OVERVIEW ? (
                <button
                  type="button"
                  data-testid="insights-video-brief-toggle"
                  aria-pressed={heroVideoOpen}
                  onClick={() => setHeroVideoOpen((open) => !open)}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                    heroVideoOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                  }`}
                >
                  {heroVideoOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                  <Film size={14} aria-hidden="true" className="shrink-0" />
                  <span>
                    {heroVideoOpen
                      ? b("동영상 개요 닫기", "Close video overview")
                      : `${b(INSIGHTS_VIDEO_OVERVIEW.titleKo, INSIGHTS_VIDEO_OVERVIEW.titleEn)} (${INSIGHTS_VIDEO_OVERVIEW.durationLabel})`}
                  </span>
                </button>
              ) : null}
              {INSIGHTS_AUDIO_GUIDE ? (
                <button
                  type="button"
                  data-testid="insights-audio-guide-toggle"
                  aria-pressed={heroAudioOpen}
                  onClick={() => setHeroAudioOpen((open) => !open)}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                    heroAudioOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                  }`}
                >
                  {heroAudioOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                  <Headphones size={14} aria-hidden="true" className="shrink-0" />
                  <span>
                    {heroAudioOpen
                      ? b("오디오 가이드 닫기", "Close audio guide")
                      : b(INSIGHTS_AUDIO_GUIDE.titleKo, INSIGHTS_AUDIO_GUIDE.titleEn)}
                  </span>
                </button>
              ) : null}
            </div>
            {heroVideoOpen && INSIGHTS_VIDEO_OVERVIEW ? (
              <video
                controls
                playsInline
                preload="none"
                poster={INSIGHTS_VIDEO_OVERVIEW.posterSrc}
                src={INSIGHTS_VIDEO_OVERVIEW.videoSrc}
                aria-label={b(INSIGHTS_VIDEO_OVERVIEW.titleKo, INSIGHTS_VIDEO_OVERVIEW.titleEn)}
                className="aspect-video w-full max-w-md rounded-lg border border-line bg-card"
              >
                <track
                  kind="captions"
                  src={INSIGHTS_VIDEO_CAPTIONS_SRC}
                  srcLang="ko"
                  label={b("한국어 자막", "Korean captions")}
                  default
                />
              </video>
            ) : null}
            {heroAudioOpen && INSIGHTS_AUDIO_GUIDE ? (
              <audio
                controls
                preload="none"
                src={INSIGHTS_AUDIO_GUIDE.src}
                aria-label={b(INSIGHTS_AUDIO_GUIDE.titleKo, INSIGHTS_AUDIO_GUIDE.titleEn)}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={INSIGHTS_AUDIO_GUIDE.captionsSrc}
                  srcLang="ko"
                  label={b("한국어 자막", "Korean captions")}
                  default
                />
              </audio>
            ) : null}
          </AtelierPageVisualHero>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
          <Panel
            className="lg:col-span-3 lg:row-span-2"
            title={b("장르 분포 & 평균 평점", "Genre mix & average rating")}
            aside={<Badge tone="neutral">{b(`${genreRows.length}개 장르`, `${genreRows.length} genres`)}</Badge>}
            insight={
              topGenre && bestRatedGenre ? (
b(
                  `${topGenre.genre}가 ${topGenre.count}작으로 가장 두텁고, 평점은 ${bestRatedGenre.genre}(${bestRatedGenre.rating.toFixed(2)})가 가장 높아요.`,
                  `${topGenre.genre} is the largest genre with ${topGenre.count} works; ${bestRatedGenre.genre} rates highest at ${bestRatedGenre.rating.toFixed(2)}.`,
                )
              ) : (
                b("장르별 집계 데이터가 준비되는 대로 분포를 보여 드려요.", "The genre breakdown will appear once the data is ready.")
              )
            }
            action={
              topGenre ? (
                <PanelAction
                  href={`/explore?genre=${encodeURIComponent(topGenre.genre)}`}
                  label={b(`${topGenre.genre} 작품 탐색하기`, `Explore ${topGenre.genre}`)}
                />
              ) : (
                <PanelAction href="/explore" label={b("작품 탐색하기", "Explore works")} />
              )
            }
          >
            <BarList
              max={topGenre?.count ?? 1}
              valueFormat={(value) => `${value}`}
              items={genreRows.map((row) => ({
                label: row.genre,
                value: row.count,
                color: genreColor(row.genre, 0.7),
                dot: true,
                meta: `★ ${row.rating.toFixed(2)}`,
              }))}
            />
          </Panel>

          <Panel
            className="lg:col-span-3"
            title={b("웹툰 vs 웹소설", "Webtoon vs webnovel")}
            insight={
b(
                `평균 평점은 ${wn.rating >= wt.rating ? "웹소설" : "웹툰"}이, 평균 조회는 ${wn.views >= wt.views ? "웹소설" : "웹툰"}이 더 높아요.`,
                `${wn.rating >= wt.rating ? "Webnovels" : "Webtoons"} lead on average rating; ${wn.views >= wt.views ? "webnovels" : "webtoons"} have more average views.`,
              )
            }
            action={
              <PanelAction
                href={`/explore?types=${betterType}`}
                label={b(`${TYPE_LABEL[betterType]} 작품 보기`, "See these works")}
              />
            }
          >
            <CompareSplit
              aName={TYPE_LABEL.webtoon}
              bName={TYPE_LABEL.webnovel}
              aColor="var(--color-cool)"
              bColor="var(--color-accent)"
              aCount={wt.count}
              bCount={wn.count}
              metrics={[
                { label: b("평균 평점", "Average rating"), a: wt.rating.toFixed(2), b: wn.rating.toFixed(2), aRaw: wt.rating, bRaw: wn.rating },
                { label: b("평균 조회", "Average views"), a: formatCount(wt.views), b: formatCount(wn.views), aRaw: wt.views, bRaw: wn.views },
                { label: b("몰입 지수", "Immersion index"), a: wt.binge.toFixed(0), b: wn.binge.toFixed(0), aRaw: wt.binge, bRaw: wn.binge },
              ]}
            />
          </Panel>

          <Panel
            className="lg:col-span-3"
            title={b("원작 → 웹툰 파이프라인", "Novel to webtoon pipeline")}
            insight={
b(
                `웹소설 ${webnovelsCount}작 중 ${adaptedNovelsCount}작이 웹툰으로 재탄생했어요. 원작 추적이 곧 차기 화제작 예측이에요.`,
                `${adaptedNovelsCount} of ${webnovelsCount} webnovels have been adapted into webtoons. Tracking originals is how we spot the next hit.`,
              )
            }
            action={
              <PanelAction href="/explore?adaptedOnly=true" label={b("웹툰화된 원작 찾기", "Find adapted originals")} />
            }
          >
            <div className="flex items-end gap-3">
              <span className="numeral text-[3.4rem] leading-none text-accent">
                <CountUp value={Math.round(adaptPct)} />
              </span>
              <span className="numeral mb-1.5 text-xl text-fg-3">%</span>
              <span className="mb-2 text-sm text-fg-3">{b("웹툰화 비율", "Adaptation rate")}</span>
            </div>
            <MeterBar
              className="mt-4"
              value={adaptedNovelsCount}
              max={webnovelsCount}
              label={b("웹툰화된 웹소설", "Adapted webnovels")}
              suffix={` / ${webnovelsCount}`}
            />
          </Panel>

          <Panel
            className="lg:col-span-2"
            title={b("플랫폼 지형도", "Platform landscape")}
            insight={
              topPlatform ? (
b(
                  `${topPlatform.p.name}이 ${topPlatform.count}작으로 최다 수록. 한 작품이 여러 플랫폼에 걸쳐 있어요.`,
                  `${topPlatform.p.name} carries the most works (${topPlatform.count}). Many works span several platforms.`,
                )
              ) : (
                b("연재 플랫폼 분포 데이터가 준비되는 대로 표시해요.", "The platform breakdown will appear once the data is ready.")
              )
            }
            action={
              topPlatform ? (
                <PanelAction
                  href={`/explore?platforms=${encodeURIComponent(topPlatform.id)}`}
                  label={b(`${topPlatform.p.name} 작품 보기`, `See works on ${topPlatform.p.name}`)}
                />
              ) : (
                <PanelAction href="/explore" label={b("작품 탐색하기", "Explore works")} />
              )
            }
          >
            <BarList
              max={topPlatform?.count ?? 1}
              items={platformRows.map((row) => ({
                label: row.p.short,
                value: row.count,
                color: row.p.color,
                dot: true,
              }))}
            />
          </Panel>

          <Panel
            className="lg:col-span-2"
            title={b("연도별 신작 추이", "New works by year")}
            insight={
              peakYear ? (
b(
                  `${peakYear.label}년 ${peakYear.value}작으로 정점. 수록작 분포가 시장 팽창기의 흔적을 보여줘요.`,
                  `Peaked in ${peakYear.label} with ${peakYear.value} works — the catalog still shows the market's expansion years.`,
                )
              ) : (
                b("연도별 집계 데이터가 준비되는 대로 추이를 보여 드려요.", "The yearly trend will appear once the data is ready.")
              )
            }
            action={<PanelAction href="/explore?sort=newest" label={b("최신작 탐색하기", "Explore the newest")} />}
          >
            <AreaChart
              points={yearPoints}
              color="var(--color-accent)"
              label={peakYear ? b(`연도별 신작 추이: ${peakYear.label}년 ${peakYear.value}작으로 정점`, `New works by year: peaked in ${peakYear.label} with ${peakYear.value}`) : b("연도별 신작 추이", "New works by year")}
            />
          </Panel>

          <Panel
            className="lg:col-span-2"
            title={b("전체 평점 분포", "Rating distribution")}
            aside={
              <div className="text-right">
                <div className="numeral text-2xl text-accent tabular-nums">{weightedAvg.toFixed(2)}</div>
                <div className="text-xs text-fg-3">{b("가중 평균", "Weighted average")}</div>
              </div>
            }
            insight={
b(
                `${formatFull(distSum)}건의 평가 중 4점 이상이 ${fourPlusPct.toFixed(0)}%. 큐레이션된 인덱스답게 분포가 상단에 쏠려 있어요.`,
                `${fourPlusPct.toFixed(0)}% of ${formatFull(distSum)} ratings are 4 or higher — as expected from a curated index, the distribution leans high.`,
              )
            }
            action={<PanelAction href="/ranking?axis=rating" label={b("평점 랭킹 보기", "See rating ranking")} />}
          >
            <DistributionBars dist={distTotal} />
          </Panel>

          <Panel
            className="lg:col-span-3"
            title={b("가격 모델 분포", "Pricing models")}
            insight={
b(
                `작품-채널 조합 ${pricingTotal}건 중 무료·기다무 진입로가 ${freeShare.toFixed(0)}%예요.`,
                `Free or wait-free entry covers ${freeShare.toFixed(0)}% of ${pricingTotal} title-channel combinations.`,
              )
            }
            action={
              <PanelAction href="/explore?pricing=free,wait-free" label={b("무료·기다무 작품 찾기", "Find free and wait-free works")} />
            }
          >
            <Donut
              segments={pricingSegments}
              center={
                <>
                  <span className="numeral text-2xl text-fg tabular-nums">{pricingTotal}</span>
                  <span className="text-xs text-fg-3">{b("작품-채널 조합", "Title-channel pairs")}</span>
                </>
              }
            />
          </Panel>

          <Panel className="lg:col-span-3" title={b("독자 코드 TOP", "Top reader tags")} insight={b("태그는 검색과 추천의 공통 언어로 사용돼요.", "Tags are the shared language of search and recommendations.")}
            action={
              topTag ? (
                <PanelAction
                  href={`/explore?tag=${encodeURIComponent(topTag)}`}
                  label={b(`#${topTag} 작품 찾기`, `Find #${topTag} works`)}
                />
              ) : undefined
            }
          >
            <TagCloud tags={tags.slice(0, 28)} />
          </Panel>

          <Panel className="lg:col-span-3" title={b("급상승 신호 상위작", "Rising-signal leaders")} aside={<Badge tone="neutral">{b("추정", "Estimate")}</Badge>} insight={b("랭킹의 급상승 축과 함께 읽으면 현재 시장의 온도를 빠르게 볼 수 있어요.", "Read alongside the trending axis to gauge the market right now.")}
            action={<PanelAction href="/ranking?axis=trending" label={b("급상승 랭킹 보기", "See trending ranking")} />}
          >
            <BarList
              max={trendingTop[0]?.stats.trendingScore ?? 1}
              items={trendingTop.map((title) => ({
                label: title.title,
                value: Math.round(title.stats.trendingScore),
                color: genreColor(title.genres[0], 0.7),
                dot: true,
                meta: title.genres[0],
              }))}
            />
          </Panel>

          <Panel className="lg:col-span-3" title={b("완독률 상위작", "Completion-rate leaders")} aside={<Badge tone="neutral">{b("추정", "Estimate")}</Badge>} insight={b("정주행 만족도가 높은 작품은 장기 추천에서 더 높은 가중치를 받아요.", "Works readers finish earn more weight in long-term recommendations.")}
            action={<PanelAction href="/ranking?axis=binge" label={b("몰입작 랭킹 보기", "See immersion ranking")} />}
          >
            <BarList
              max={completionTop[0]?.stats.completionRate ?? 1}
              valueFormat={(value) => `${value}%`}
              items={completionTop.map((title) => ({
                label: title.title,
                value: Math.round(title.stats.completionRate),
                color: genreColor(title.genres[0], 0.7),
                dot: true,
                meta: title.genres[0],
              }))}
            />
          </Panel>
        </div>
        <SiteDisclosure title={b("데이터 안내 · 장르 스펙트럼", "Data guide and genre spectrum")} className="mt-5">
          <p className="text-sm leading-relaxed text-fg-2">{b("수록작 전체의 장르·플랫폼·평점·가격·어댑테이션을 집계한 독자용 대시보드예요.", "A reader dashboard summarizing catalog genres, platforms, ratings, pricing and adaptations.")}</p>
          <SectionArt image="explore" className="mt-4 hidden aspect-[16/10] max-w-sm rounded-xl border border-line object-cover lg:block" />
          <div className="mt-7 max-w-xl">
            <GenreSpectrum
              genres={genreRows.map((row) => row.genre)}
              height={10}
              interactive
              label={b(`수록작 장르 스펙트럼 (${genreRows.length}개 장르)`, `Catalog genre spectrum (${genreRows.length} genres)`)}
            />
            <p className="mt-2 text-xs text-fg-3">
              {b("바 위에 커서를 올리면 그 지점의 장르가 표시돼요.", "Hover over the bar to see the genre at that point.")}
            </p>
          </div>
        </SiteDisclosure>
      </Container>
    </div>
  );
}
