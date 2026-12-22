import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision, formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  Check,
  Clock3,
  Database,
  Download,
  Film,
  GitCompareArrows,
  Link2,
  Play,
  Plug,
  Presentation,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";

import { AboutSectionNav } from "./AboutSectionNav";
import {
  buildTechnologyHubCsv,
  downloadTechnologyHubCsv,
  parseTechHubStatusParam,
} from "./technology-hub-csv";
import { EngineeringArchitectureDiagram } from "./technology/EngineeringArchitectureDiagram";
import { EngineeringChapterLibrary } from "./technology/EngineeringChapterLibrary";
import { EngineeringHubStatusStrip } from "./technology/EngineeringHubStatusStrip";
import {
  EngineeringHubStart,
  EngineeringReadingFlow,
  EngineeringReadingRoutes,
  EngineeringTrackHub,
} from "./technology/EngineeringReadingRoutes";
import { ENGINEERING_ATLAS_CATEGORIES } from "./technology/engineering-atlas-types";
import { ENGINEERING_MAP_META } from "./technology/engineering-map-types";
import {
  ENGINEERING_STATUS_META,
  type EngineeringStatus,
} from "./technology/engineering-story-content";
import { usePublishedEngineeringChapters } from "./technology/engineering-technology-hooks";
import { TECHNOLOGY_SUMMARY_INDEX } from "./technology/engineering-technology-index";
import {
  ENGINEERING_PATH_PAGES,
  findEngineeringPage,
  type EngineeringPageEntry,
  type EngineeringPageId,
} from "./technology/engineering-tech-pages";
import {
  EngineeringStatusBadge,
  EngineeringTechNav,
} from "./technology/EngineeringStoryUi";
import { HardwareAccelerationEvidenceSection } from "./technology/HardwareAccelerationEvidenceSection";
import { RoleWorkflowVisualizerSection } from "./technology/RoleWorkflowVisualizerSection";
import { TechnologyStackShowcase } from "./technology/TechnologyStackShowcase";
import { TechnologyInteractiveShowcaseSection } from "./technology/interactive-showcase/TechnologyInteractiveShowcaseSection";

import Link from "@/shared/navigation/router-link";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { PageShell } from "@/shared/components/layout/PageShell";
import { cx } from "@/shared/lib/cx";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("TechnologyPage", ko, en);

const SHOWN_STATUSES = ["live", "configured", "experimental", "documented"] as const satisfies readonly EngineeringStatus[];

const STORY_READING_MINUTES = findEngineeringPage("story").readingMinutes ?? 0;
const DECK_TALK_MINUTES = findEngineeringPage("deck").talkMinutes ?? 0;

const RESOURCE_PAGE_IDS = ["glossary", "drawing-compare", "references", "licenses", "videos"] as const satisfies readonly EngineeringPageId[];
const RESOURCE_PAGES: readonly EngineeringPageEntry[] = RESOURCE_PAGE_IDS.map((id) => findEngineeringPage(id));
const TOUR_TECH_VIDEO_BRIEF = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[3];
const TOUR_TECH_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[3];

function pageMeta(page: EngineeringPageEntry): string {
  if (page.readingMinutes) {
    return formatI18nTemplate(String(bi("읽기 약 {value0}분", "About {value0} min read")), { value0: page.readingMinutes });
  }
  if (page.talkMinutes) {
    return formatI18nTemplate(String(bi("발표 {value0}분", "{value0}-minute talk")), { value0: page.talkMinutes });
  }
  return "";
}

function PathCard({ page, last }: { readonly page: EngineeringPageEntry; readonly last: boolean }) {
  const Icon = page.icon;
  const deck = page.id === "deck";
  return (
    <li className="relative flex">
      <Link
        href={page.href}
        className={cx(
          "group flex w-full flex-col gap-4 rounded-xl border p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          deck
            ? "border-line-strong bg-card hover:bg-raised"
            : "border-line bg-card hover:border-line-strong hover:bg-raised",
        )}
      >
        <span className="flex items-center justify-between gap-3">
          <span className="font-display text-sm font-bold tabular-nums text-fg-3" aria-hidden="true">
            {page.step}
          </span>
          <Icon size={20} className="text-fg-3" aria-hidden="true" />
        </span>
        <span className="grid gap-2">
          <span className="text-lg font-bold text-fg">
            <span className="sr-only">{formatI18nTemplate(String(bi("{value0}단계 ", "Step {value0} ")), { value0: page.step ?? "" })}</span>
            {bi(page.label.ko, page.label.en)}
          </span>
          <span className="text-sm leading-6 text-fg-2">{bi(page.purpose.ko, page.purpose.en)}</span>
        </span>
        <span className="mt-auto flex items-center justify-between gap-3 border-t border-line/60 pt-3 text-xs font-bold text-fg-3">
          <span className="inline-flex items-center gap-1.5">
            {deck ? <Presentation size={13} aria-hidden="true" /> : <Clock3 size={13} aria-hidden="true" />}
            {pageMeta(page)}
          </span>
          <span className="inline-flex items-center gap-1 text-fg-2">
            {deck ? bi("발표하기", "Present") : bi("열기", "Open")}
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </span>
      </Link>
      {!last ? (
        <ArrowRight
          size={18}
          className="absolute -right-[1.05rem] top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-canvas text-fg-3 xl:block"
          aria-hidden="true"
        />
      ) : null}
    </li>
  );
}

export function TechnologyPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeStatus, setActiveStatus] = useState<"all" | EngineeringStatus>(
    () => parseTechHubStatusParam(searchParams.get("status")),
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [showVideoBrief, setShowVideoBrief] = useState(false);
  const engineeringChapters = usePublishedEngineeringChapters();
  const heroCopy = resolveAtelierHorizonHeroLocale("technology-overview", locale);

  const statusCounts =
    engineeringChapters.length > 0
      ? engineeringChapters.reduce<Partial<Record<EngineeringStatus, number>>>(
          (counts, chapter) => ({ ...counts, [chapter.status]: (counts[chapter.status] ?? 0) + 1 }),
          {},
        )
      : (TECHNOLOGY_SUMMARY_INDEX.chapterStatusCounts as Partial<Record<EngineeringStatus, number>>);

  const handleToggleStatus = (status: EngineeringStatus) => {
    const nextStatus = activeStatus === status ? "all" : status;
    setActiveStatus(nextStatus);
    const next = new URLSearchParams(searchParams);
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    setSearchParams(next, { replace: true });
  };

  const handleCopyHubLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (activeStatus !== "all") params.set("status", activeStatus);
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportHubCsv = () => {
    const chapters =
      activeStatus === "all"
        ? engineeringChapters
        : engineeringChapters.filter((ch) => ch.status === activeStatus);
    downloadTechnologyHubCsv(
      `toonstudio-technology-hub-${locale}.csv`,
      buildTechnologyHubCsv(ENGINEERING_PATH_PAGES, chapters, locale),
    );
  };

  useDocumentTitle(
    bi("ToonStudio 기술 소개 · 읽는 길과 발표 동선", "ToonStudio engineering · Reading routes and talk path"),
  );

  return (
    <PageShell surfaceKind="explanation">
      <header className="rounded-2xl border border-line bg-panel">
        <div className="px-6 py-6 sm:px-9 sm:py-7">
          <h1 className="max-w-3xl text-balance break-keep text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            {bi("브라우저에서 웹툰 제작 스튜디오를 만들기까지.", "How we built a webtoon production studio in the browser.")}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-fg-2 sm:text-base sm:leading-8">
            {bi(
              "ToonStudio의 구조와 쓰인 재료, 그렇게 고른 이유, 실패했을 때 돌아가는 길을 적었습니다.",
              "How ToonStudio is built: the structure, the materials, the reasons behind each choice and the fallbacks when something fails.",
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href="/about/technology/deck"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              <Play size={16} aria-hidden="true" />
              {bi("발표 모드 열기", "Open presentation mode")}
            </Link>
            <Link
              href="/about/technology/story"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card/70 px-4 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {bi("전체 제작 과정 보기", "Read the full story")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link
              href="/about/compare"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card/70 px-4 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <GitCompareArrows size={16} aria-hidden="true" />
              {bi("경쟁 비교", "Compare tools")}
            </Link>
            <Link
              href="/integrations"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card/70 px-4 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Plug size={16} aria-hidden="true" />
              {bi("외부 도구 연결", "Connect other tools")}
            </Link>
            <button
              type="button"
              data-testid="technology-hub-copy-link"
              onClick={() => void handleCopyHubLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card/70 px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("기술 허브 주소 복사", "Copy hub link")}
            </button>
            <button
              type="button"
              data-testid="technology-hub-export-csv"
              onClick={handleExportHubCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card/70 px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              <Download size={14} aria-hidden="true" />
              {bi("기술 챕터·동선 CSV", "Export chapters CSV")}
            </button>
            <p className="text-xs font-bold text-fg-3">
              {formatI18nTemplate(String(bi("챕터 {value0}개 · 전체 읽기 약 {value1}분", "{value0} chapters · about {value1} min in total")), {
                value0: engineeringChapters.length || TECHNOLOGY_SUMMARY_INDEX.storyChapterCount,
                value1: STORY_READING_MINUTES,
              })}
            </p>
          </div>
        </div>
      </header>

      <AboutSectionNav variant="compact" className="mt-5" />

      <div className="mt-5">
        <AtelierPageVisualHero
          {...heroCopy}
          testId="technology-overview-hero"
          actions={
            TOUR_TECH_VIDEO_BRIEF && TOUR_TECH_AUDIO_GUIDE ? (
              <div className="grid w-full gap-2 [word-break:keep-all]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="technology-overview-video-toggle"
                    aria-pressed={showVideoBrief}
                    onClick={() => setShowVideoBrief((open) => !open)}
                    className={cx(
                      "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      showVideoBrief
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:text-accent",
                    )}
                  >
                    {showVideoBrief ? (
                      <X size={15} aria-hidden="true" className="shrink-0" />
                    ) : (
                      <Film size={15} aria-hidden="true" className="shrink-0" />
                    )}
                    <span>
                      {showVideoBrief
                        ? bi("동영상 브리핑 닫기", "Close video brief")
                        : bi(
                            `한국어 동영상 브리핑 재생 (${TOUR_TECH_VIDEO_BRIEF.durationLabel})`,
                            `Play Korean video brief (${TOUR_TECH_VIDEO_BRIEF.durationLabel})`,
                          )}
                    </span>
                  </button>
                </div>
                {showVideoBrief ? (
                  <div className="overflow-hidden rounded-xl border border-line bg-panel p-2.5">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-fg-2">
                      <span className="font-semibold text-fg">
                        {locale === "ko" ? TOUR_TECH_VIDEO_BRIEF.titleKo : TOUR_TECH_VIDEO_BRIEF.titleEn}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums text-fg-3">
                        {TOUR_TECH_VIDEO_BRIEF.durationLabel}
                      </span>
                    </div>
                    <video
                      controls
                      preload="none"
                      playsInline
                      poster={TOUR_TECH_VIDEO_BRIEF.posterSrc}
                      src={TOUR_TECH_VIDEO_BRIEF.videoSrc}
                      aria-label={locale === "ko" ? TOUR_TECH_VIDEO_BRIEF.titleKo : TOUR_TECH_VIDEO_BRIEF.titleEn}
                      className="aspect-video w-full rounded-lg bg-canvas object-cover"
                    >
                      <track
                        kind="captions"
                        src={TOUR_TECH_AUDIO_GUIDE.captionsSrc}
                        srcLang="ko"
                        label={bi("한국어 자막", "Korean captions")}
                        default
                      />
                    </video>
                  </div>
                ) : null}
              </div>
            ) : undefined
          }
        />
      </div>

      <EngineeringTrackHub className="mt-6 sm:mt-8" />
      <EngineeringHubStart className="mt-10 sm:mt-12" />
      <EngineeringReadingRoutes className="mt-12 sm:mt-14" />
      <EngineeringReadingFlow className="mt-12 sm:mt-14" />

      <EngineeringTechNav className="mt-10" />

      <section className="mt-12 sm:mt-14" aria-labelledby="engineering-path-title">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h2 id="engineering-path-title" className="mt-3 text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bi("발표 동선: 이야기에서 발표까지 다섯 단계", "Talk path: five steps from story to presentation")}
            </h2>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-fg-2">
              {formatI18nTemplate(String(bi(
                "1~4단계에서 근거를 쌓고 5단계 발표 모드로 이어집니다. 발표 모드는 세미나 {value0}분이 기본이고, 요약 트랙과 강의 트랙, 도감 트랙도 고를 수 있습니다.",
                "Steps 1–4 build evidence leading into step 5 presentation mode (default {value0}-minute seminar plus brief, lecture and atlas tracks).",
              )), { value0: DECK_TALK_MINUTES })}
            </p>
          </div>
        </div>
        <ol className="mt-7 grid gap-3 md:grid-cols-2 xl:grid-cols-5 xl:gap-6">
          {ENGINEERING_PATH_PAGES.map((page, index) => (
            <PathCard key={page.id} page={page} last={index === ENGINEERING_PATH_PAGES.length - 1} />
          ))}
        </ol>
      </section>

      <section className="mt-12 sm:mt-16" aria-labelledby="engineering-architecture-title">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h2 id="engineering-architecture-title" className="mt-3 text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bi("원본은 기기에, 원장은 서버에, 실시간은 엣지에", "Sources on the device, ledgers on the server, realtime at the edge")}
            </h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-fg-2">
              {bi(
                "작업 종류마다 권위를 하나만 둡니다. 서버가 잠들어도 그림은 기기에 남고, 실시간 서버가 재시작돼도 원본은 잃지 않습니다.",
                "Each workload has one authority. Drawings stay on the device while the server sleeps, and sources survive realtime restarts.",
              )}
            </p>
          </div>
          <Link
            href={findEngineeringPage("architecture").href}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-4 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("아키텍처 해설에서 자세히 보기", "More in the architecture guide")}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-7 rounded-2xl border border-line bg-panel p-4 sm:p-6">
          <EngineeringArchitectureDiagram />
        </div>
        <p className="mt-3 text-xs leading-6 text-fg-3">
          {bi(
            "근거: DEPLOY.md, deploy/cloudflare-realtime/wrangler.jsonc, docs/operations/infrastructure-map.md. 구간별 설명은 아키텍처 해설에서 이어집니다.",
            "Sources: DEPLOY.md · deploy/cloudflare-realtime/wrangler.jsonc · docs/operations/infrastructure-map.md. Section details continue in the architecture guide.",
          )}
        </p>
      </section>

      <div className="mt-10">
        <TechnologyStackShowcase />
      </div>

      <RoleWorkflowVisualizerSection className="mt-12 sm:mt-14" />
      <HardwareAccelerationEvidenceSection className="mt-10 sm:mt-12" />

      <TechnologyInteractiveShowcaseSection className="mt-10 sm:mt-12" />

      <section className="pb-12 sm:pb-16" aria-labelledby="engineering-films-title">
        <h2 id="engineering-films-title" className="mt-3 text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
          {bi("실제 제품 화면으로 보는 기술", "See the technology in the real product")}
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-fg-2">
          {bi(
            "이 허브에서 설명하는 렌더러와 3D 배경, 협업 기능이 실제 서비스에서 어떻게 움직이는지는 제품 투어에서 챕터별로 볼 수 있습니다. 드로잉 챕터는 1분 48초, 3D 배경 챕터는 3분 48초, 협업과 제작 관리 챕터는 6분 48초에 시작하며 이 페이지의 기술 설명과 바로 이어집니다.",
            "The renderer, 3D sets and collaboration this hub explains can be watched chapter by chapter in the product tour. The drawing (1:48), 3D sets (3:48) and production (6:48) chapters continue directly from the explanations on this page.",
          )}
        </p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2" aria-label={bi("제품 영상과 연동 안내", "Product tour and integration guide")}>
          <li>
            <Link href="/product-tour" className="group grid h-full overflow-hidden rounded-xl border border-line bg-card transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
              <span className="relative block aspect-video overflow-hidden bg-panel">
                <img src="/brand/toonstudio-product-tour-poster.jpg" alt="" width={1280} height={720} loading="lazy" decoding="async" className="size-full object-cover" />
                <span className="absolute inset-0 grid place-items-center">
                  <span className="grid size-12 place-items-center rounded-full bg-canvas/85 text-fg"><Play size={20} fill="currentColor" aria-hidden="true" /></span>
                </span>
                <span className="absolute bottom-2 right-2 rounded-md bg-canvas/80 px-1.5 py-0.5 text-xs font-bold tabular-nums text-fg">9:18</span>
              </span>
              <span className="flex items-center justify-between gap-3 p-3.5">
                <span className="min-w-0">
                  <span className="block break-keep font-bold text-fg">{bi("9분 18초 제품 투어", "9-minute 18-second product tour")}</span>
                  <span className="mt-0.5 block break-keep text-sm text-fg-2">{bi("챕터 10개, 한국어와 영어 자막 · 짧은 하이라이트 포함", "10 chapters · KO/EN captions")}</span>
                </span>
                <ArrowRight size={17} className="shrink-0 text-accent transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
              </span>
            </Link>
          </li>
          <li>
            <Link href="/integrations" className="group flex h-full flex-col justify-between gap-4 rounded-xl border border-line bg-card p-5 transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-fg-2">
                  <Plug size={14} aria-hidden="true" />
                  {bi("외부 도구 연결", "Connect other tools")}
                </span>
                <h3 className="text-lg font-bold text-fg break-keep">
                  {bi("AI 에이전트·로컬 CLI·3D 브리지 바로 붙이기", "Connect AI agents, local CLI and 3D bridges")}
                </h3>
                <p className="text-sm leading-6 text-fg-2 break-keep">
                  {bi(
                    "Claude Desktop·Cursor·Antigravity MCP 스니펫 복사, Blender 5.3·Tripo·Meshy 3D 파이프라인, 비개발자용 /devices 원클릭 페어링과 PSD·CLIP·GLB·VRM 입출력 규격을 한 페이지로 정리했습니다.",
                    "Copy Claude Desktop, Cursor and Antigravity MCP snippets, trace the Blender 5.3/Tripo/Meshy 3D pipeline, pair companion devices without CLI, and check PSD/CLIP/GLB/VRM roundtrip specs.",
                  )}
                </p>
              </div>
              <span className="flex items-center justify-between gap-3 border-t border-line pt-3 text-sm font-bold text-fg-2">
                <span>{bi("연동 안내 열기", "Open integration guide")}</span>
                <ArrowRight size={17} className="shrink-0" aria-hidden="true" />
              </span>
            </Link>
          </li>
        </ul>
      </section>

      <section className="pb-12 sm:pb-16" aria-labelledby="engineering-atlas-title">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h2 id="engineering-atlas-title" className="mt-3 text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bi("쓰인 기술을 한 장씩: 기술 도감", "One card per technology: the tech atlas")}
            </h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-fg-2">
              {bi(
                "어느 단계에서든 꺼내 보는 찾아보기 도구입니다. 카드마다 도식으로 큰 그림을 먼저 보여 주고, 이어서 배경 지식, 서비스에서 쓰인 기능과 파일, 샘플 코드, 공식 참고 링크, 발표 보조 자료를 차례로 담았습니다. 발표 중에 질문이 나오면 여기서 바로 찾을 수 있습니다.",
                "The centre of the look-up tools you can reach for at any step. Each card starts with a diagram, then covers background, the features and files that use it, sample code, official references and talk aids. Open it straight from a question during the talk.",
              )}
            </p>
          </div>
          <Link
            href="/about/technology/atlas"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-4 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("도감 전체 열기", "Open the whole atlas")}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {ENGINEERING_ATLAS_CATEGORIES.map((category) => (
            <li key={category.id}>
              <Link
                href={`/about/technology/atlas?category=${category.id}`}
                className="group flex h-full flex-col gap-1.5 rounded-2xl border border-line/70 bg-card/60 p-4 transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="text-sm font-bold text-fg group-hover:text-accent">{bi(category.label.ko, category.label.en)}</span>
                <span className="text-xs leading-5 text-fg-3">{bi(category.description.ko, category.description.en)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <h3 className="mt-8 text-sm font-bold text-fg">{bi("지도로 비교하기", "Compare at a glance with maps")}</h3>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {ENGINEERING_MAP_META.map((map) => (
            <li key={map.id}>
              <Link
                href={`/about/technology/atlas#map-${map.id}`}
                className="group flex h-full flex-col gap-1.5 rounded-2xl border border-accent-2/35 bg-accent-2/10 p-4 transition-colors hover:border-accent-2/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="text-sm font-bold text-fg group-hover:text-accent">{bi(map.label.ko, map.label.en)}</span>
                <span className="text-xs leading-5 text-fg-2">{bi(map.question.ko, map.question.en)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <h3 className="mt-8 text-sm font-bold text-fg">{bi("더 찾아볼 자료", "Terms, drawing compare, references, rights and film")}</h3>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {RESOURCE_PAGES.map((page) => {
            const Icon = page.icon;
            return (
              <li key={page.id}>
                <Link
                  href={page.href}
                  className="group flex h-full items-start gap-3 rounded-2xl border border-line/70 bg-card/60 p-4 transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised/70 text-fg-3 transition-colors group-hover:text-[var(--spectrum-pigment-3d)]">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-fg">{bi(page.label.ko, page.label.en)}</span>
                    <span className="mt-1 block text-xs leading-5 text-fg-3">{bi(page.purpose.ko, page.purpose.en)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <EngineeringHubStatusStrip />

      <section className="py-12 sm:py-16" aria-labelledby="engineering-status-title">
        <div className="grid gap-8 lg:grid-cols-[0.72fr_1.28fr] lg:gap-14">
          <div>
            <h2 id="engineering-status-title" className="mt-4 max-w-lg text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bi("코드가 있다는 이유만으로 운영 기능이라고 부르지 않습니다.", "Code existence alone does not make a capability live.")}
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-7 text-fg-2">
              {formatI18nTemplate(String(bi(
                "챕터 {value0}개를 운영 경로, 설정 필요, 실험, 문서화의 네 단계로 나누고 코드나 테스트, 워크플로, 문서를 근거로 붙입니다. 아래 챕터 카드의 상태 배지도 이 기준을 따릅니다.",
                "{value0} chapters are labelled live, setup required, experimental or documented and connected to code, tests, workflows or documents. The status badges on the chapter cards below follow this rule.",
              )), { value0: engineeringChapters.length || TECHNOLOGY_SUMMARY_INDEX.storyChapterCount })}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {SHOWN_STATUSES.map((status) => {
              const selected = activeStatus === status;
              return (
                <button
                  key={status}
                  type="button"
                  data-testid={`tech-hub-status-${status}`}
                  aria-pressed={selected}
                  onClick={() => handleToggleStatus(status)}
                  className={cx(
                    "min-h-11 rounded-3xl border bg-card/65 p-5 text-left transition-colors",
                    selected ? "border-accent ring-2 ring-accent/40" : "border-line/70 hover:border-line-strong",
                  )}
                >
                  <EngineeringStatusBadge status={status} />
                  <p className="mt-5 font-display text-3xl font-bold tracking-tight text-fg">{statusCounts[status] ?? 0}</p>
                  <p className="mt-2 text-xs leading-6 text-fg-3">
                    {bi(ENGINEERING_STATUS_META[status].description.ko, ENGINEERING_STATUS_META[status].description.en)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <EngineeringChapterLibrary />

      <section
        className="mt-14 rounded-2xl border border-line bg-panel p-6 sm:mt-16 sm:p-8 lg:p-10"
        aria-labelledby="engineering-transparency-title"
      >
        <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <ShieldCheck size={24} className="text-accent" aria-hidden="true" />
            <h2 id="engineering-transparency-title" className="mt-3 max-w-3xl text-balance text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bi("판단에 필요한 근거는 공개하고, 공격에 도움이 되는 운영 비밀은 보호합니다.", "Publish evidence needed for judgment while protecting operational secrets.")}
            </h2>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-fg-2">
              {bi(
                "데이터 위치와 외부 공급자, 지원 범위, 오픈소스, 실패했을 때의 경로는 설명합니다. API 키와 비공개 엔드포인트, 실제 계정 식별자, 서버 접근 정보는 예제와 자료에 넣지 않습니다.",
                "Data location, external providers, support scope, open source and failure paths are explained. API keys, private endpoints, real account identifiers and server access details are excluded.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:max-w-sm lg:justify-end">
            <Link
              href="/about/technology/licenses"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2.5 text-sm font-bold text-fg-2 transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Scale size={15} aria-hidden="true" />
              {bi("라이선스 확인", "Review licenses")}
            </Link>
            <Link
              href="/about/data"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2.5 text-sm font-bold text-fg-2 transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Database size={15} aria-hidden="true" />
              {bi("데이터 출처", "Data sources")}
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
