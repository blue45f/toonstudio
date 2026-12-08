import { ArrowRight, Check, Download, Link2, Network, Search } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildEngineeringArchitectureCsv,
  downloadEngineeringArchitectureCsv,
  parseArchitectureQueryParam,
} from "./engineering-architecture-csv";
import { ArchitectureSectionStrip, type ArchitectureNavItem } from "./EngineeringArchitectureNav";
import { EngineeringArchitectureOverview } from "./EngineeringArchitectureOverview";
import { EngineeringArchitectureSection } from "./EngineeringArchitectureSection";
import { EngineeringPageFrame, EngineeringPageIntro, EngineeringStatusBadge } from "./EngineeringStoryUi";
import { ARCHITECTURE_GUIDE_SECTIONS } from "./engineering-architecture-guide-content";
import {
  ARCHITECTURE_GUIDE_GROUPS,
  type ArchitectureGuideGroup,
  type ArchitectureGuideSection,
} from "./engineering-architecture-guide-types";
import type { LocalizedText } from "./engineering-story-content";
import { useOpenGuideDetailsForPrint } from "./use-open-guide-details-for-print";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringArchitecturePage", ko, en);

const text = (value: LocalizedText): string => bi(value.ko, value.en);

const BODY_ID = "engineering-architecture-body";

interface GroupedSections {
  readonly group: ArchitectureGuideGroup;
  readonly sections: readonly ArchitectureGuideSection[];
}

function SectionMap({
  groups,
  query,
}: {
  readonly groups: readonly GroupedSections[];
  readonly query: string;
}) {
  const normalized = query.trim().toLowerCase();
  return (
    <section aria-labelledby="architecture-map-title" className="mt-10 grid gap-5">
      <h2 id="architecture-map-title" className="text-2xl font-bold tracking-tight text-fg">
        {bi("구간 바로가기", "Jump to a section")}
      </h2>
      <nav aria-label={bi("구간 바로가기", "Jump to a section")} className="grid gap-6">
        {groups.map(({ group, sections }) => {
          const filteredSections = normalized
            ? sections.filter((section) =>
                `${section.id} ${section.title.ko} ${section.title.en} ${section.question.ko} ${section.question.en} ${section.oneLine.ko} ${section.oneLine.en}`
                  .toLowerCase()
                  .includes(normalized),
              )
            : sections;
          if (!filteredSections.length) return null;
          return (
            <div key={group.id} className="grid gap-3">
              <p className="text-sm font-bold text-fg">
                {text(group.label)}
                <span className="ml-2 text-xs font-medium text-fg-3">{text(group.hint)}</span>
              </p>
              <ol className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {filteredSections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="group flex min-h-16 items-start gap-3 rounded-2xl border border-line/65 bg-card/65 p-3.5 transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft font-display text-base font-bold text-accent"
                      >
                        {section.number}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <span className="text-sm font-bold text-fg group-hover:text-accent">{text(section.title)}</span>
                          <EngineeringStatusBadge status={section.status} className="hidden sm:inline-flex" />
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-fg-3">{text(section.question)}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </nav>
    </section>
  );
}

export function EngineeringArchitecturePage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [mapQuery, setMapQuery] = useState(() => parseArchitectureQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useDocumentTitle(bi("아키텍처 해설 · ToonStudio", "Architecture guide · ToonStudio"));
  useOpenGuideDetailsForPrint(BODY_ID);

  const updateMapQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setMapQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyArchitectureLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (mapQuery.trim()) params.set("q", mapQuery.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportCsv = () => {
    downloadEngineeringArchitectureCsv(
      `toonstudio-architecture-guide-${locale}.csv`,
      buildEngineeringArchitectureCsv(ARCHITECTURE_GUIDE_SECTIONS, locale),
    );
  };

  const groups: readonly GroupedSections[] = ARCHITECTURE_GUIDE_GROUPS.map((group) => ({
    group,
    sections: ARCHITECTURE_GUIDE_SECTIONS.filter((section) => section.group === group.id),
  })).filter((entry) => entry.sections.length > 0);

  const navItems: readonly ArchitectureNavItem[] = groups.flatMap(({ group, sections }) =>
    sections.map((section) => ({ id: section.id, number: section.number, title: text(section.title), groupId: group.id })),
  );

  const atlasCount = new Set(ARCHITECTURE_GUIDE_SECTIONS.flatMap((section) => section.atlasIds)).size;

  return (
    <EngineeringPageFrame pageId="architecture">
      <EngineeringPageIntro
        pageId="architecture"
        eyebrow={bi("아키텍처 · 전체 구조 한눈에 보기", "ARCHITECTURE · THE BIG PICTURE")}
        title={bi("한 장으로 보는 ToonStudio 구조", "ToonStudio's structure on one page")}
        description={bi(
          "도식을 먼저 보고 쉬운 비유와 흐름 단계로 이해한 뒤, 필요하면 배경 지식과 쓰인 파일, 선택과 대가, 도감 카드로 내려갑니다. 상태 배지는 코드와 설정으로 확인한 현재 상태입니다.",
          "Start with the diagram, understand it through a plain analogy and the flow steps, then go down to background, the files that implement it, the choices and their costs, and the tech atlas cards. Status badges show what code and configuration confirm today.",
        )}
        aside={
          <div className="flex flex-wrap gap-2 lg:flex-col">
            <button
              type="button"
              data-testid="architecture-copy-link"
              onClick={() => void handleCopyArchitectureLink()}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("해설 주소 복사", "Copy guide link")}
            </button>
            <button
              type="button"
              data-testid="architecture-export-csv"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              <Download size={14} aria-hidden="true" />
              {bi("구간 요약 CSV", "Export sections CSV")}
            </button>
          </div>
        }
      />

      <EngineeringArchitectureOverview
        sectionCount={ARCHITECTURE_GUIDE_SECTIONS.length}
        diagramCount={ARCHITECTURE_GUIDE_SECTIONS.length}
        atlasCount={atlasCount}
      />

      <aside
        aria-label={bi("분산 인프라 시각 구성도 바로가기", "Distributed infrastructure blueprint shortcut")}
        className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-accent/35 bg-card/75 p-5 shadow-sm print:hidden"
      >
        <div className="grid gap-1">
          <p className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wide text-accent">
            <Network size={14} aria-hidden="true" />
            {bi("시각적 인프라 구성도 · 과금 보호", "Visual Infrastructure Blueprint · Budget Guard")}
          </p>
          <p className="text-base font-bold text-fg [word-break:keep-all]">
            {bi(
              "글로벌 엣지 ↔ 서울 코어 6-레인 분산 · BYOK AI 워터폴 · 850 GiB TURN 하드 차단 구성도",
              "Global edge to Seoul core 6-lane split, BYOK AI waterfall and 850 GiB TURN hard-stop blueprint",
            )}
          </p>
          <p className="text-sm text-fg-2 [word-break:keep-all]">
            {bi(
              "4종 인터랙티브 SVG 다이어그램과 노드 인스펙터, 실시간 과금 차단 시뮬레이터로 분산 인프라 구조를 바로 살펴볼 수 있습니다.",
              "Inspect 4 interactive SVG blueprints, node-level offload rules and a live quota guard simulator.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/about/technology/infrastructure"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-accent bg-accent px-4 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("인프라 구성도 열기", "Open infrastructure map")}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <Link
            href="/about/technology/exclusive-capabilities"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 text-sm font-bold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bi("독자 기술 · 신기능 보기", "Explore exclusive capabilities")}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </aside>

      <div className="mt-6 print:hidden">
        <label className="relative flex items-center">
          <Search size={15} className="pointer-events-none absolute left-3.5 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            data-testid="architecture-map-search"
            value={mapQuery}
            onChange={(event) => updateMapQuery(event.target.value)}
            placeholder={bi("바로가기 구간 검색 (WebGPU, OPFS, CRDT, 보안…)", "Filter jump cards (WebGPU, OPFS, CRDT…)")}
            aria-label={bi("구간 바로가기 검색", "Filter jump cards")}
            className="min-h-11 w-full rounded-2xl border border-line bg-card pl-10 pr-4 text-sm text-fg outline-none transition-colors focus:border-accent"
          />
        </label>
      </div>

      <SectionMap groups={groups} query={mapQuery} />

      <div id={BODY_ID} className="mt-10 grid gap-8">
        <ArchitectureSectionStrip items={navItems} bodyId={BODY_ID} />
        <div className="grid gap-14">
          {groups.map(({ group, sections }) => (
            <div key={group.id} className="grid gap-8">
              <header id={`architecture-group-${group.id}`} className="scroll-mt-36">
                <h2 className="text-2xl font-bold tracking-tight text-fg">
                  {text(group.label)}
                  <span className="ml-3 text-base font-bold text-fg-3">{sections.length}</span>
                </h2>
                <p className="mt-1.5 max-w-3xl text-sm leading-7 text-fg-2">{text(group.hint)}</p>
              </header>
              {sections.map((section) => (
                <EngineeringArchitectureSection key={section.id} section={section} groupLabel={text(group.label)} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </EngineeringPageFrame>
  );
}
