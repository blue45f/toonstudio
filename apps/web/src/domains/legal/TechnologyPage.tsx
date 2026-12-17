import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision, formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowDown, ArrowRight, BookOpen, Check, Database, Download, Film, GitCompareArrows, Link2, Play, Plug, Scale } from "lucide-react";

import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import "@/domains/marketing/public/intro-panels.css";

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
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { PageShell } from "@/shared/components/layout/PageShell";
import { cx } from "@/shared/lib/cx";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("TechnologyPage", ko, en);

const SHOWN_STATUSES = ["live", "configured", "experimental", "documented"] as const satisfies readonly EngineeringStatus[];


const RESOURCE_PAGE_IDS = ["glossary", "drawing-compare", "references", "licenses", "videos"] as const satisfies readonly EngineeringPageId[];
const RESOURCE_PAGES: readonly EngineeringPageEntry[] = RESOURCE_PAGE_IDS.map((id) => findEngineeringPage(id));

function pageMeta(page: EngineeringPageEntry): string {
  if (page.readingMinutes) {
    return formatI18nTemplate(String(bi("읽기 약 {value0}분", "About {value0} min read")), { value0: page.readingMinutes });
  }
  if (page.talkMinutes) {
    return formatI18nTemplate(String(bi("발표 {value0}분", "{value0}-minute talk")), { value0: page.talkMinutes });
  }
  return "";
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
  const engineeringChapters = usePublishedEngineeringChapters();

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

  const more: MoreItem[] = [
    { label: bi("발표 모드 열기", "Open presentation mode"), to: "/about/technology/deck", icon: Play },
    { label: bi("전체 제작 과정 보기", "Read the full story"), to: "/about/technology/story", icon: BookOpen },
    { label: bi("경쟁 비교", "Compare tools"), to: "/about/compare", icon: GitCompareArrows },
    { label: bi("외부 도구 연결", "Connect other tools"), to: "/integrations", icon: Plug },
    { label: bi("9분 18초 제품 투어", "9-minute 18-second product tour"), to: "/product-tour", icon: Film },
    { label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("기술 허브 주소 복사", "Copy hub link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyHubLink() },
    { label: bi("기술 챕터·동선 CSV", "Export chapters CSV"), icon: Download, onSelect: handleExportHubCsv },
    { label: bi("라이선스 확인", "Review licenses"), to: "/about/technology/licenses", icon: Scale },
    { label: bi("데이터 출처", "Data sources"), to: "/about/data", icon: Database },
  ];

  const scrollToDiagram = () => {
    const target = document.getElementById("engineering-architecture-title");
    target?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  const titleList = (
    label: string,
    items: readonly { readonly href: string; readonly label: string; readonly note?: string }[],
  ) => (
    <ul className="intro-links" aria-label={label}>
      {items.map((item) => (
        <li key={item.href}>
          <Link href={item.href}>{item.label}{item.note ? <span className="ml-auto text-xs text-fg-3">{item.note}</span> : <ArrowRight size={13} className="ml-auto" aria-hidden="true" />}</Link>
        </li>
      ))}
    </ul>
  );

  return (
    <PageShell surfaceKind="explanation">
      <div className="intro-page">
        <SceneHead
          scene="engine"
          title={bi("기술", "Technology")}
          titleId="technology-title"
          corner={<AboutSectionNav />}
          action={{ label: bi("살펴보기", "Explore"), onSelect: scrollToDiagram, icon: ArrowDown }}
          more={more}
          moreLabel={bi("더보기", "More")}
        />

        <section aria-labelledby="engineering-architecture-title">
          <h2 id="engineering-architecture-title" tabIndex={-1} className="mb-3 text-xl font-bold text-fg">
            {bi("한눈에 보는 구조", "The structure")}
          </h2>
          <div className="rounded-lg border border-line bg-panel p-3 sm:p-5">
            <EngineeringArchitectureDiagram />
          </div>
          <details className="intro-more mt-3">
            <summary>{bi("근거 자료", "Sources")}</summary>
            <p className="intro-more__body text-xs leading-6 text-fg-3">
              DEPLOY.md · deploy/cloudflare-realtime/wrangler.jsonc · docs/operations/infrastructure-map.md
            </p>
          </details>
        </section>

        <section aria-labelledby="engineering-path-title">
          <h2 id="engineering-path-title" className="mb-3 text-xl font-bold text-fg">{bi("기술 글", "Articles")}</h2>
          <ol className="intro-links" aria-label={bi("발표 동선", "Talk path")}>
            {ENGINEERING_PATH_PAGES.map((page) => (
              <li key={page.id}>
                <Link href={page.href}><span className="tabular-nums text-fg-3">{page.step}</span>{bi(page.label.ko, page.label.en)}<span className="ml-auto text-xs text-fg-3">{pageMeta(page)}</span></Link>
              </li>
            ))}
          </ol>
          <div className="mt-3 grid gap-3">
            <details className="intro-more">
              <summary>{bi("도감·지도", "Atlas & maps")}</summary>
              <div className="intro-more__body">
                {titleList(bi("기술 도감", "Tech atlas"), ENGINEERING_ATLAS_CATEGORIES.map((category) => ({ href: `/about/technology/atlas?category=${category.id}`, label: bi(category.label.ko, category.label.en) })))}
                {titleList(bi("지도로 비교하기", "Compare with maps"), ENGINEERING_MAP_META.map((map) => ({ href: `/about/technology/atlas#map-${map.id}`, label: bi(map.label.ko, map.label.en) })))}
                {titleList(bi("더 찾아볼 자료", "More resources"), RESOURCE_PAGES.map((page) => ({ href: page.href, label: bi(page.label.ko, page.label.en) })))}
              </div>
            </details>
            <details className="intro-more">
              <summary>{bi("챕터 상태", "Chapter status")}</summary>
              <div className="intro-more__body">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-labelledby="engineering-status-title">
                  <h3 id="engineering-status-title" className="sr-only">{bi("챕터 상태", "Chapter status")}</h3>
                  {SHOWN_STATUSES.map((status) => {
                    const selected = activeStatus === status;
                    return (
                      <button key={status} type="button" data-testid={`tech-hub-status-${status}`} aria-pressed={selected} onClick={() => handleToggleStatus(status)}
                        title={bi(ENGINEERING_STATUS_META[status].description.ko, ENGINEERING_STATUS_META[status].description.en)}
                        className={cx("flex min-h-11 items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left active:translate-y-px", selected ? "border-accent ring-2 ring-accent/40" : "border-line hover:border-line-strong")}>
                        <EngineeringStatusBadge status={status} />
                        <span className="font-display text-xl font-bold tabular-nums text-fg">{statusCounts[status] ?? 0}</span>
                      </button>
                    );
                  })}
                </div>
                <EngineeringChapterLibrary />
              </div>
            </details>
            <details className="intro-more">
              <summary>{bi("읽는 길", "Reading routes")}</summary>
              <div className="intro-more__body">
                <EngineeringTrackHub />
                <EngineeringHubStart />
                <EngineeringReadingRoutes />
                <EngineeringReadingFlow />
                <EngineeringTechNav />
              </div>
            </details>
            <details className="intro-more">
              <summary>{bi("직접 만져 보기", "Try it")}</summary>
              <div className="intro-more__body">
                <TechnologyStackShowcase />
                <RoleWorkflowVisualizerSection />
                <HardwareAccelerationEvidenceSection />
                <TechnologyInteractiveShowcaseSection />
                <EngineeringHubStatusStrip />
              </div>
            </details>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
