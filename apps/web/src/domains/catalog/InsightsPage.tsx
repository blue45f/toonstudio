import { catalogStatusText } from "./catalog-status-i18n";
import { completeInsights, isEmptyInsights, serializeInsightsBomCsv, summarizeInsights } from "./insights-data";
import type { InsightsResponse } from "./insights-data";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { toast } from "@/shared/lib/toast-store";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { AreaChart } from "./insights-components/area-chart";
import { BarList } from "./insights-components/bar-list";
import { CompareSplit } from "./insights-components/compare-split";
import { Donut } from "./insights-components/donut";
import { InsightsExecutiveAudioVisualHud } from "./insights-components/InsightsExecutiveAudioVisualHud";
import { Panel } from "./insights-components/panel";
import { LoadErrorLine } from "@/shared/components/feedback/load-error-line";
import { TagCloud } from "./insights-components/tag-cloud";

import { ArrowRight, Copy, Download, Film, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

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
import Link from "@/shared/navigation/router-link";
import { useApiResource } from "@/platform/use-api-resource";

/** 막대로 크게 보일 태그 수. 나머지는 접어 둔다. */
const TAG_BARS = 10;

const INSIGHTS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["catalog-insights"];
const INSIGHTS_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-catalog-reading")
  ?? NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[0];
const INSIGHTS_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const INSIGHTS_VIDEO_CAPTIONS_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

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
    <SceneHead scene="surveyor" size="strip" title={b("통계", "Stats")} titleId="insights-title" corner={<SiteContextualSubNav pathnameOverride="/insights" />} className="mb-4" />
  );
}

export function InsightsPage() {
  useBilingualI18nRevision();
  const b = useBilingual("domains.catalog.InsightsPage");
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const { data, loading, error, reload } = useApiResource<InsightsResponse>(
    "/api/insights",
    catalogStatusText("catalog.status.insights.loadFailed", "인사이트 데이터를 불러오지 못했어요.")
  );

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
        <LoadErrorLine title={catalogStatusText("catalog.status.insights.loadFailed", "인사이트 데이터를 불러오지 못했어요.")} detail={error} onRetry={reload} />
      </Container>
    );
  }

  const view = completeInsights(data);
  if (isEmptyInsights(view)) {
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

  const { total, genreRows, topGenre, medium, platforms, years, ratings, pricing, adaptation, tags, trendingTop, completionTop } = view;
  const wt = medium?.wt;
  const wn = medium?.wn;
  const betterType = medium && medium.wn.rating >= medium.wt.rating ? "webnovel" : "webtoon";
  const rankedTags = [...tags].sort((a, b) => b.count - a.count);
  const topTag = rankedTags[0]?.tag;
  const facts = [
    { value: total, label: b("수록 작품", "Catalog works") },
    { value: genreRows.length || null, label: b("활성 장르", "Active genres") },
    { value: platforms?.total ?? null, label: b("연재 플랫폼", "Platforms") },
    { value: ratings?.sum ?? null, label: b("집계 평가 수", "Ratings counted") },
  ];

  const handleCopySummary = async () => {
    const summaryLines = summarizeInsights(view);
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      toast(b("복사 권한을 확인해 주세요", "Clipboard unavailable"), { tone: "error" });
      return;
    }
    try {
      await navigator.clipboard.writeText(summaryLines);
      toast(b("요약을 복사했어요", "Summary copied"), { tone: "success" });
    } catch {
      toast(b("복사 권한을 확인해 주세요", "Clipboard unavailable"), { tone: "error" });
    }
  };

  const handleExportCsv = () => {
    const csv = serializeInsightsBomCsv(view);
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
      toast(b("CSV를 저장했어요", "CSV saved"), { tone: "success" });
    } catch {
      toast(b("CSV를 저장하지 못했어요", "Couldn't save the CSV"), { tone: "error" });
    }
  };

  return (
    <div>
      <section>
        <Container size="wide" className="pt-6">
          <SceneHead scene="surveyor" size="strip" title={b("통계", "Stats")} titleId="insights-title" corner={<SiteContextualSubNav pathnameOverride="/insights" />}
            moreLabel={b("더보기", "More")}
            more={[
              { id: "copy", label: b("핵심 지표 요약 복사", "Copy key summary"), icon: Copy, onSelect: () => void handleCopySummary() },
              { id: "csv", label: b("집계 표 CSV 저장", "Export CSV"), icon: Download, onSelect: handleExportCsv },
              { id: "open-data", label: b("오픈 데이터 연구실", "Open Data Lab"), icon: ArrowRight, to: "/research/open-data" },
            ]}
          />
          <PageExtra>
            <dl className="flex flex-wrap items-center gap-x-8 gap-y-3">
              {facts.map((item) => item.value === null ? null : (
                <div key={item.label} className="flex items-baseline gap-2">
                  <dt className="order-2 text-xs text-fg-3">{item.label}</dt>
                  <dd className="order-1 numeral text-2xl text-fg tabular-nums">{formatFull(item.value)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{view.hasEstimates
              ? b("장르, 평점, 플랫폼은 수집한 실데이터이고, 트렌드, 완독률, 몰입 지수는 추정값(≈)이에요.", "Genres, ratings and platforms use collected data; trends, completion and immersion are estimates (≈).")
              : b("모두 수집한 실데이터예요.", "All figures come from collected data.")}</p>
            <InsightsExecutiveAudioVisualHud
              totalWorks={total}
              webtoonCount={wt?.count ?? null}
              webnovelCount={wn?.count ?? null}
              fourPlusPct={ratings?.fourPlusPct ?? null}
              freeSharePct={pricing?.freeShare ?? null}
              adaptPct={adaptation?.pct ?? null}
              topGenreName={topGenre?.genre}
            />
          </PageExtra>
        </Container>
      </section>

      <Container size="wide" className="pb-6 pt-3">
        <div>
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
          {topGenre ? (
            <Panel
              className="lg:col-span-3 lg:row-span-2"
              title={b("장르 분포 & 평균 평점", "Genre mix & average rating")}
              action={
                <PanelAction
                  href={`/explore?genre=${encodeURIComponent(topGenre.genre)}`}
                  label={b(`${topGenre.genre} 작품 탐색하기`, `Explore ${topGenre.genre}`)}
                />
              }
            >
              <BarList
                max={topGenre.count}
                valueFormat={formatFull}
                trackClassName="h-4"
                items={genreRows.map((row) => ({
                  label: row.genre,
                  value: row.count,
                  color: genreColor(row.genre, 0.7),
                  meta: row.rating > 0 ? `★ ${row.rating.toFixed(2)}` : undefined,
                }))}
              />
            </Panel>
          ) : null}
          {topTag ? (
            <Panel
              className="lg:col-span-3"
              title={b("독자 코드 TOP", "Top reader tags")}
              action={
                <PanelAction
                  href={`/explore?tag=${encodeURIComponent(topTag)}`}
                  label={b(`#${topTag} 작품 찾기`, `Find #${topTag} works`)}
                />
              }
            >
              <BarList
                valueFormat={formatFull}
                trackClassName="h-4"
                items={rankedTags.slice(0, TAG_BARS).map((row) => ({ label: `#${row.tag}`, value: row.count, color: genreColor(row.tag, 0.7) }))}
              />
              {rankedTags.length > TAG_BARS ? (
                <details className="mt-3">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-2">{b("태그 더 보기", "More tags")}</summary>
                  <TagCloud tags={rankedTags.slice(TAG_BARS, TAG_BARS + 28)} className="mt-2" />
                </details>
              ) : null}
            </Panel>
          ) : null}
          {ratings ? (
            <Panel
              className="lg:col-span-3"
              title={b("전체 평점 분포", "Rating distribution")}
              aside={
                <div className="text-right">
                  <div className="numeral text-2xl text-accent tabular-nums">{ratings.average.toFixed(2)}</div>
                  <div className="text-xs text-fg-3">{b("가중 평균", "Weighted average")}</div>
                </div>
              }
              insight={b(`4점 이상 ${ratings.fourPlusPct.toFixed(0)}%`, `${ratings.fourPlusPct.toFixed(0)}% rated 4 or higher`)}
              action={<PanelAction href="/ranking?axis=rating" label={b("평점 랭킹 보기", "See rating ranking")} />}
            >
              <DistributionBars dist={ratings.dist} />
            </Panel>
          ) : null}
          {medium ? (
            <Panel
              className="lg:col-span-3"
              title={b("웹툰 vs 웹소설", "Webtoon vs webnovel")}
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
                aCount={medium.wt.count}
                bCount={medium.wn.count}
                metrics={[
                  { label: b("평균 평점", "Average rating"), a: medium.wt.rating.toFixed(2), b: medium.wn.rating.toFixed(2), aRaw: medium.wt.rating, bRaw: medium.wn.rating },
                  { label: b("평균 조회", "Average views"), a: formatCount(medium.wt.views), b: formatCount(medium.wn.views), aRaw: medium.wt.views, bRaw: medium.wn.views },
                  { label: b("몰입 지수", "Immersion index"), a: medium.wt.binge.toFixed(0), b: medium.wn.binge.toFixed(0), aRaw: medium.wt.binge, bRaw: medium.wn.binge },
                ]}
              />
            </Panel>
          ) : null}
          {adaptation ? (
            <Panel
              className="lg:col-span-3"
              title={b("원작 → 웹툰 파이프라인", "Novel to webtoon pipeline")}
              action={
                <PanelAction href="/explore?adaptedOnly=true" label={b("웹툰화된 원작 찾기", "Find adapted originals")} />
              }
            >
              <div className="flex items-end gap-3">
                <span className="numeral text-[3.4rem] leading-none text-accent">
                  <CountUp value={Math.round(adaptation.pct)} />
                </span>
                <span className="numeral mb-1.5 text-xl text-fg-3">%</span>
                <span className="mb-2 text-sm text-fg-3">{b("웹툰화 비율", "Adaptation rate")}</span>
              </div>
              <MeterBar
                className="mt-4"
                value={adaptation.adapted}
                max={adaptation.novels}
                label={b("웹툰화된 웹소설", "Adapted webnovels")}
                suffix={` / ${adaptation.novels}`}
              />
            </Panel>
          ) : null}
          {platforms ? (
            <Panel
              className="lg:col-span-2"
              title={b("플랫폼 지형도", "Platform landscape")}
              action={
                <PanelAction
                  href={`/explore?platforms=${encodeURIComponent(platforms.top.id)}`}
                  label={b(`${platforms.top.p.name} 작품 보기`, `See works on ${platforms.top.p.name}`)}
                />
              }
            >
              <BarList
                max={platforms.top.count}
                items={platforms.rows.map((row) => ({
                  label: row.p.short,
                  value: row.count,
                  color: row.p.color,
                  dot: true,
                }))}
              />
            </Panel>
          ) : null}
          {years ? (
            <Panel
              className="lg:col-span-2"
              title={b("연도별 신작 추이", "New works by year")}
              action={<PanelAction href="/explore?sort=newest" label={b("최신작 탐색하기", "Explore the newest")} />}
            >
              <AreaChart
                points={years.points}
                color="var(--color-accent)"
                label={b(`연도별 신작 추이: ${years.peak.label}년 ${years.peak.value}작으로 정점`, `New works by year: peaked in ${years.peak.label} with ${years.peak.value}`)}
              />
            </Panel>
          ) : null}
          {pricing ? (
            <Panel
              className="lg:col-span-2"
              title={b("가격 모델 분포", "Pricing models")}
              insight={b(`무료·기다무 ${pricing.freeShare.toFixed(0)}%`, `Free or wait-free ${pricing.freeShare.toFixed(0)}%`)}
              action={
                <PanelAction href="/explore?pricing=free,wait-free" label={b("무료·기다무 작품 찾기", "Find free and wait-free works")} />
              }
            >
              <Donut
                segments={pricing.segments}
                center={
                  <>
                    <span className="numeral text-2xl text-fg tabular-nums">{pricing.total}</span>
                    <span className="text-xs text-fg-3">{b("작품-채널 조합", "Title-channel pairs")}</span>
                  </>
                }
              />
            </Panel>
          ) : null}
          {trendingTop.length > 0 ? (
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
          ) : null}
          {completionTop.length > 0 ? (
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
          ) : null}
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
