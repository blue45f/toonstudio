import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Boxes, Database, Download, Film, Info, Play, Plug, Presentation, Route, Search } from "lucide-react";

import { DocumentToneSurface } from "./document-tone-surface";
import {
  buildTechnologyHubCsv,
  downloadTechnologyHubCsv,
  parseTechHubStatusParam,
} from "./technology-hub-csv";
import { EngineeringArchitectureDiagram } from "./technology/EngineeringArchitectureDiagram";
import { EngineeringChapterLibrary } from "./technology/EngineeringChapterLibrary";
import { EngineeringDiagramFrame } from "./technology/EngineeringDiagramFrame";
import { EngineeringFold } from "./technology/EngineeringFold";
import { EngineeringHubLookup } from "./technology/EngineeringHubLookup";
import { EngineeringHubStatusStrip } from "./technology/EngineeringHubStatusStrip";
import {
  EngineeringHubStart,
  EngineeringReadingFlow,
  EngineeringReadingRoutes,
  EngineeringTrackHub,
} from "./technology/EngineeringReadingRoutes";
import { EngineeringStatusBar } from "./technology/EngineeringStatusBar";
import { EngineeringTalkPath } from "./technology/EngineeringTalkPath";
import { HUB_DOCUMENT_TILES } from "./technology/engineering-hub-tiles";
import { ARCHITECTURE_GUIDE_OVERVIEW } from "./technology/engineering-architecture-guide-overview";
import { countByStatus } from "./technology/engineering-status-counts";
import { copyAddressItem, relatedItems } from "./technology/engineering-page-menu";
import type { EngineeringStatus } from "./technology/engineering-story-content";
import { usePublishedEngineeringChapters } from "./technology/engineering-technology-hooks";
import { TECHNOLOGY_SUMMARY_INDEX } from "./technology/engineering-technology-index";
import { ENGINEERING_PATH_PAGES, findEngineeringPage } from "./technology/engineering-tech-pages";
import { HardwareAccelerationEvidenceSection } from "./technology/HardwareAccelerationEvidenceSection";
import { RoleWorkflowVisualizerSection } from "./technology/RoleWorkflowVisualizerSection";
import { TechnologyStackShowcase } from "./technology/TechnologyStackShowcase";
import { TechnologyInteractiveShowcaseSection } from "./technology/interactive-showcase/TechnologyInteractiveShowcaseSection";

import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-horizon-media-packs";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("TechnologyPage", ko, en);

const SHOWN_STATUSES = ["live", "configured", "experimental", "documented"] as const satisfies readonly EngineeringStatus[];
const STORY_READING_MINUTES = findEngineeringPage("story").readingMinutes ?? 0;
const TOUR_TECH_VIDEO_BRIEF = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[3];
const TOUR_TECH_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[3];

/** `/about/technology`: 모든 기술 문서를 그림으로 고르고, 읽는 길과 자세한 자료는 접어 둔다. */
export function TechnologyPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  // 상태로 걸러 들어온 사람에게만 펼쳐 둔다. 안에서 거르기를 바꿔도 접기는 그대로 있다.
  const [libraryOpen] = useState(() => new URLSearchParams(searchParams).has("status"));
  const [activeStatus, setActiveStatus] = useState<"all" | EngineeringStatus>(
    () => parseTechHubStatusParam(searchParams.get("status")),
  );
  const engineeringChapters = usePublishedEngineeringChapters();
  const chapterCount = engineeringChapters.length || TECHNOLOGY_SUMMARY_INDEX.storyChapterCount;
  const statusCounts: Partial<Record<EngineeringStatus, number>> =
    engineeringChapters.length > 0
      ? countByStatus(engineeringChapters)
      : TECHNOLOGY_SUMMARY_INDEX.chapterStatusCounts;

  const handleSelectStatus = (nextStatus: "all" | EngineeringStatus) => {
    setActiveStatus(nextStatus);
    const next = new URLSearchParams(searchParams);
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    setSearchParams(next, { replace: true });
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
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className="py-4 sm:py-6">
        <div className="mx-auto grid min-w-0 max-w-5xl gap-6 pb-12">
          <SceneHead
            scene="clocktower"
            size="strip"
            title={bi("기술", "Engineering")}
            action={{ label: bi("발표 모드", "Presentation"), icon: Presentation, to: "/about/technology/deck" }}
            moreLabel={bi("더보기", "More")}
            more={[
              {
                ...copyAddressItem(`/about/technology${activeStatus === "all" ? "" : `?status=${activeStatus}`}`),
                label: bi("기술 허브 주소 복사", "Copy hub link"),
              },
              { label: bi("기술 챕터·동선 CSV", "Export chapters CSV"), icon: Download, onSelect: handleExportHubCsv },
              { label: bi("외부 도구 연결", "Connect other tools"), icon: Plug, to: "/integrations" },
              { label: bi("제품 투어", "Product tour"), icon: Play, to: "/product-tour" },
              { label: bi("데이터 출처", "Data sources"), icon: Database, to: "/about/data" },
              ...relatedItems(),
            ]}
          />
          <PageExtra>
            <p className="text-sm font-bold text-fg">
              {bi("브라우저에서 웹툰 제작 스튜디오를 만들기까지.", "How we built a webtoon production studio in the browser.")}
            </p>
            <p className="text-sm leading-7 text-fg-2">
              {bi(
                "ToonStudio의 구조와 쓰인 재료, 그렇게 고른 이유, 실패했을 때 돌아가는 길을 적었습니다.",
                "How ToonStudio is built: the structure, the materials, the reasons behind each choice and the fallbacks when something fails.",
              )}
            </p>
            <p className="text-xs font-bold text-fg-3">
              {formatI18nTemplate(String(bi("챕터 {value0}개 · 전체 읽기 약 {value1}분", "{value0} chapters · about {value1} min in total")), {
                value0: chapterCount,
                value1: STORY_READING_MINUTES,
              })}
            </p>
          </PageExtra>

          <PictureGrid label={bi("기술 문서", "Engineering documents")}>
            {HUB_DOCUMENT_TILES.map((tile) => (
              <PictureTile key={tile.to} label={bi(tile.label.ko, tile.label.en)} scene={tile.scene} to={tile.to} />
            ))}
          </PictureGrid>

          <section aria-labelledby="engineering-architecture-title" className="min-w-0">
            <h2 id="engineering-architecture-title" className="sr-only">
              {bi("원본은 기기에, 원장은 서버에, 실시간은 엣지에", "Sources on the device, ledgers on the server, realtime at the edge")}
            </h2>
            <EngineeringDiagramFrame brief diagram={ARCHITECTURE_GUIDE_OVERVIEW.diagram} />
          </section>

          <div className="grid gap-3">
            <EngineeringFold id="reading-routes" titleId="engineering-reading-fold" title={bi("읽는 길", "Reading routes")} icon={Route} bodyClassName="grid gap-10">
              <EngineeringHubStart />
              <EngineeringReadingRoutes />
              <EngineeringReadingFlow />
              <EngineeringTalkPath />
              <EngineeringTrackHub />
              <EngineeringHubLookup />
            </EngineeringFold>

            <EngineeringFold
              id="engineering-library"
              titleId="engineering-library-fold"
              title={bi("제작 기록", "Build log")}
              badge={chapterCount}
              icon={Search}
              open={libraryOpen}
              bodyClassName="grid gap-8"
            >
              <EngineeringHubStatusStrip />
              <div>
                <EngineeringStatusBar
                  label={bi("챕터 상태", "Chapter status")}
                  statuses={SHOWN_STATUSES}
                  counts={statusCounts}
                  value={activeStatus}
                  onSelect={handleSelectStatus}
                  testIdPrefix="tech-hub-status-"
                />
                <p className="mt-2 text-sm leading-7 text-fg-2">
                  {bi("코드가 있다는 이유만으로 운영 기능이라고 부르지 않습니다.", "Code existence alone does not make a capability live.")}
                </p>
              </div>
              <EngineeringChapterLibrary status={activeStatus} />
            </EngineeringFold>

            <EngineeringFold id="engineering-inside" titleId="engineering-inside-fold" title={bi("안쪽 들여다보기", "Look inside")} icon={Boxes} bodyClassName="grid gap-10">
              <section aria-labelledby="engineering-map-title">
                <h3 id="engineering-map-title" className="text-lg font-bold text-fg">{bi("데이터가 사는 곳", "Where data lives")}</h3>
                <p className="mt-1.5 max-w-3xl text-sm leading-7 text-fg-2">
                  {bi(
                    "작업 종류마다 권위를 하나만 둡니다. 서버가 잠들어도 그림은 기기에 남고, 실시간 서버가 재시작돼도 원본은 잃지 않습니다.",
                    "Each workload has one authority. Drawings stay on the device while the server sleeps, and sources survive realtime restarts.",
                  )}
                </p>
                <div className="mt-4"><EngineeringArchitectureDiagram /></div>
                <p className="mt-3 text-xs leading-6 text-fg-3">
                  {bi(
                    "근거: DEPLOY.md, deploy/cloudflare-realtime/wrangler.jsonc, docs/operations/infrastructure-map.md",
                    "Sources: DEPLOY.md · deploy/cloudflare-realtime/wrangler.jsonc · docs/operations/infrastructure-map.md",
                  )}
                </p>
                <Link
                  href={findEngineeringPage("architecture").href}
                  className="inline-flex min-h-11 items-center text-sm font-bold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {bi("아키텍처 해설에서 자세히 보기", "More in the architecture guide")}
                </Link>
              </section>
              <TechnologyStackShowcase />
              <RoleWorkflowVisualizerSection />
              <HardwareAccelerationEvidenceSection />
              <TechnologyInteractiveShowcaseSection />
            </EngineeringFold>

            <EngineeringFold id="engineering-films" titleId="engineering-films-title" title={bi("영상으로 보기", "Watch")} icon={Film} bodyClassName="grid gap-4">
              {TOUR_TECH_VIDEO_BRIEF && TOUR_TECH_AUDIO_GUIDE ? (
                <figure className="m-0">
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
                  <figcaption className="mt-2 text-sm font-bold text-fg">
                    {locale === "ko" ? TOUR_TECH_VIDEO_BRIEF.titleKo : TOUR_TECH_VIDEO_BRIEF.titleEn}
                    <span className="ml-2 tabular-nums text-fg-3">{TOUR_TECH_VIDEO_BRIEF.durationLabel}</span>
                  </figcaption>
                </figure>
              ) : null}
              <p className="text-sm leading-7 text-fg-2">
                {bi(
                  "제품 투어에서 드로잉은 1분 48초, 3D 배경은 3분 48초, 협업과 제작 관리는 6분 48초에 시작합니다. 전체 길이는 9분 18초이고 한국어와 영어 자막이 있습니다.",
                  "In the product tour, drawing starts at 1:48, 3D sets at 3:48 and production at 6:48. It runs 9:18 with Korean and English captions.",
                )}
              </p>
              <Link
                href="/product-tour"
                className="inline-flex min-h-11 items-center gap-2 justify-self-start text-sm font-bold text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Play size={16} aria-hidden="true" />
                {bi("제품 투어 보기", "Watch the product tour")}
              </Link>
            </EngineeringFold>

            <EngineeringFold titleId="engineering-transparency-title" title={bi("공개하는 것과 지키는 것", "What we publish and protect")} icon={Info}>
              <p className="max-w-3xl text-sm leading-7 text-fg-2">
                {bi(
                  "데이터 위치와 외부 공급자, 지원 범위, 오픈소스, 실패했을 때의 경로는 설명합니다. API 키와 비공개 엔드포인트, 실제 계정 식별자, 서버 접근 정보는 예제와 자료에 넣지 않습니다.",
                  "Data location, external providers, support scope, open source and failure paths are explained. API keys, private endpoints, real account identifiers and server access details are excluded.",
                )}
              </p>
            </EngineeringFold>
          </div>
        </div>
      </Container>
    </DocumentToneSurface>
  );
}
