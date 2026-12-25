import { Compass, Network } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildEngineeringArchitectureCsv,
  downloadEngineeringArchitectureCsv,
  parseArchitectureQueryParam,
} from "./engineering-architecture-csv";
import { EngineeringArchitectureOverview } from "./EngineeringArchitectureOverview";
import { EngineeringArchitectureSection } from "./EngineeringArchitectureSection";
import { EngineeringLongformLayout, type EngineeringTocGroup } from "./EngineeringLongform";
import { EngineeringSearchField } from "./EngineeringSearchField";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";
import { ARCHITECTURE_GUIDE_SECTIONS } from "./engineering-architecture-guide-content";
import {
  ARCHITECTURE_GUIDE_GROUPS,
  type ArchitectureGuideGroup,
  type ArchitectureGuideSection,
} from "./engineering-architecture-guide-types";
import { csvItem } from "./engineering-page-menu";
import type { LocalizedText } from "./engineering-story-content";

import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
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

function sectionSearchText(section: ArchitectureGuideSection): string {
  return [section.id, section.title.ko, section.title.en, section.question.ko, section.question.en, section.oneLine.ko, section.oneLine.en]
    .join(" ")
    .toLowerCase();
}

export function EngineeringArchitecturePage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [mapQuery, setMapQuery] = useState(() => parseArchitectureQueryParam(searchParams.get("q")));

  useDocumentTitle(bi("아키텍처 해설 · ToonStudio", "Architecture guide · ToonStudio"));

  const updateMapQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setMapQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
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

  const normalized = mapQuery.trim().toLowerCase();
  const visibleGroups = normalized
    ? groups
        .map(({ group, sections }) => ({ group, sections: sections.filter((section) => sectionSearchText(section).includes(normalized)) }))
        .filter((entry) => entry.sections.length > 0)
    : groups;
  const tocGroups: readonly EngineeringTocGroup[] = visibleGroups.map(({ group, sections }) => ({
    id: group.id,
    label: text(group.label),
    items: sections.map((section) => ({ id: section.id, label: text(section.title), marker: String(section.number) })),
  }));

  const atlasCount = new Set(ARCHITECTURE_GUIDE_SECTIONS.flatMap((section) => section.atlasIds)).size;
  const archHero = resolveAtelierUltraHeroLocale("eng-system-blueprint", locale);

  return (
    <EngineeringPageFrame
      pageId="architecture"
      more={[
        csvItem(handleExportCsv),
        { label: bi("인프라 구성도", "Infrastructure map"), icon: Network, to: "/about/technology/infrastructure" },
        { label: bi("독자 기술", "Exclusive capabilities"), icon: Compass, to: "/about/technology/exclusive-capabilities" },
      ]}
    >
      <EngineeringPageIntro
        pageId="architecture"
        title={bi("한 장으로 보는 ToonStudio 구조", "ToonStudio's structure on one page")}
        description={bi(
          "도식을 먼저 보고 쉬운 비유와 흐름 단계로 이해한 뒤, 필요하면 배경 지식과 쓰인 파일, 선택과 대가, 도감 카드로 내려갑니다. 상태 배지는 코드와 설정으로 확인한 현재 상태입니다.",
          "Start with the diagram, understand it through a plain analogy and the flow steps, then go down to background, the files that implement it, the choices and their costs, and the tech atlas cards. Status badges show what code and configuration confirm today.",
        )}
      />
      <AtelierPageVisualHero
        {...archHero}
        testId="eng-architecture-visual-hero"
        actions={(
          <AtelierDockedMediaDeck
            ko={locale !== "en"}
            heroPreview={{ src: archHero.imageSrc, alt: archHero.imageAlt }}
            reel={FLOW_ATELIER_SHOWCASE_REELS_10[5]}
            overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[2]}
            visualCard={NOTEBOOKLM_ATLAS_INFOGRAPHICS_4[2]}
            testIdPrefix="eng-arch-media"
          />
        )}
      />

      <EngineeringArchitectureOverview
        sectionCount={ARCHITECTURE_GUIDE_SECTIONS.length}
        diagramCount={ARCHITECTURE_GUIDE_SECTIONS.length}
        atlasCount={atlasCount}
      />

      <EngineeringSearchField
        className="mt-6"
        testId="architecture-map-search"
        label={bi("구간 찾기", "Find a section")}
        value={mapQuery}
        onChange={updateMapQuery}
      />

      <EngineeringLongformLayout groups={tocGroups} bodyId={BODY_ID} tocLabel={bi("구간 이동", "Move between sections")}>
        <div className="grid gap-8">
          {visibleGroups.map(({ group, sections }) => (
            <div key={group.id} id={`architecture-group-${group.id}`} className="grid scroll-mt-36 gap-2">
              <h2 className="text-lg font-bold text-fg">{text(group.label)}</h2>
              {sections.map((section) => (
                <EngineeringArchitectureSection
                  key={section.id}
                  section={section}
                  groupLabel={`${text(group.label)} · ${text(group.hint)}`}
                  open={normalized !== ""}
                />
              ))}
            </div>
          ))}
          {visibleGroups.length === 0 ? (
            <p className="py-10 text-center text-sm font-bold text-fg-2" role="status">{bi("맞는 구간이 없어요", "No matching sections")}</p>
          ) : null}
        </div>
      </EngineeringLongformLayout>
    </EngineeringPageFrame>
  );
}
