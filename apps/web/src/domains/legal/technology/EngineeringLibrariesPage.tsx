import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { EngineeringPicker } from "./EngineeringPicker";
import { EngineeringLibrariesOverview } from "./EngineeringLibrariesOverview";
import { EngineeringLibraryArea } from "./EngineeringLibraryArea";
import { EngineeringLongformLayout, type EngineeringTocGroup } from "./EngineeringLongform";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";
import { downloadEngineeringLibrariesCsv } from "./engineering-libraries-csv";
import { LIBRARY_GUIDE_AREAS } from "./engineering-library-guide-content";
import { LIBRARY_AREA_GROUPS, type LibraryAreaGroup } from "./engineering-library-guide-groups";
import type { LibraryGuideArea } from "./engineering-library-guide-types";
import { csvItem } from "./engineering-page-menu";
import type { LocalizedText } from "./engineering-story-content";
import { useEngineeringLocale } from "./use-engineering-locale";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringLibrariesPage", ko, en);

const text = (value: LocalizedText): string => bi(value.ko, value.en);

const BODY_ID = "engineering-libraries-body";

type LibraryAreaGroupId = LibraryAreaGroup["id"];

interface GroupedAreas {
  readonly group: LibraryAreaGroup;
  readonly areas: readonly LibraryGuideArea[];
}

function parseGroupFilter(raw: string | null): "all" | LibraryAreaGroupId {
  if (!raw || raw === "all") return "all";
  return LIBRARY_AREA_GROUPS.some((g) => g.id === raw) ? (raw as LibraryAreaGroupId) : "all";
}

const GROUP_SCENES: Readonly<Record<LibraryAreaGroupId, SceneId>> = { screen: "draw", share: "together", tools: "engine" };

function groupAreas(areas: readonly LibraryGuideArea[]): readonly GroupedAreas[] {
  return LIBRARY_AREA_GROUPS.map((group) => ({
    group,
    areas: group.areaIds.flatMap((id) => areas.filter((area) => area.id === id)),
  })).filter((entry) => entry.areas.length > 0);
}

export function EngineeringLibrariesPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedGroup, setSelectedGroup] = useState<"all" | LibraryAreaGroupId>(() => parseGroupFilter(searchParams.get("group")));

  useDocumentTitle(bi("주요 라이브러리와 선택 이유 · ToonStudio", "Main libraries and why we chose them · ToonStudio"));

  const updateGroup = (nextGroup: "all" | LibraryAreaGroupId) => {
    setSelectedGroup(nextGroup);
    const next = new URLSearchParams(searchParams);
    if (nextGroup === "all") next.delete("group");
    else next.set("group", nextGroup);
    setSearchParams(next, { replace: true });
  };

  const allGroups = groupAreas(LIBRARY_GUIDE_AREAS);
  const visibleGroups = selectedGroup === "all" ? allGroups : allGroups.filter((item) => item.group.id === selectedGroup);
  const visibleAreas = visibleGroups.flatMap((entry) => entry.areas);
  const tocGroups: readonly EngineeringTocGroup[] = visibleGroups.map(({ group, areas }) => ({
    id: group.id,
    label: text(group.label),
    items: areas.map((area) => ({ id: area.id, label: text(area.title), marker: String(area.number) })),
  }));
  const libraryCount = LIBRARY_GUIDE_AREAS.reduce((count, area) => count + area.libraries.length, 0);

  return (
    <EngineeringPageFrame pageId="libraries" more={[csvItem(() => downloadEngineeringLibrariesCsv(visibleAreas, locale))]}>
      <EngineeringPageIntro
        pageId="libraries"
        title={bi("무엇으로 만들었고, 왜 그것을 골랐는지", "What it is built with, and why we chose it")}
        description={bi(
          "브러시 엔진, VRM 캐릭터, 3D, 협업, 저장, AI까지 여덟 영역의 주요 라이브러리를 소개합니다. 먼저 구조를 왜 이렇게 나눴는지, 그다음 왜 이 라이브러리를 골랐는지를 풀었고, 문서에서 근거를 찾지 못한 이유는 쓰지 않았습니다.",
          "The main libraries in eight areas, from brush engines and VRM characters to 3D, collaboration, storage and AI. Each area first explains why the structure was split this way, then why each library was chosen, and reasons we could not find in the documents are not written.",
        )}
      />

      <EngineeringLibrariesOverview
        areaCount={LIBRARY_GUIDE_AREAS.length}
        libraryCount={libraryCount}
        diagramCount={LIBRARY_GUIDE_AREAS.length}
        onOpenArea={() => { if (selectedGroup !== "all") updateGroup("all"); }}
      />

      <EngineeringPicker
        className="mt-6"
        label={bi("영역 묶음 필터", "Area group filter")}
        value={selectedGroup}
        onSelect={(id) => updateGroup(selectedGroup === id ? "all" : id)}
        options={[
          { id: "all", label: bi("전체", "All"), count: LIBRARY_GUIDE_AREAS.length },
          ...allGroups.map(({ group, areas }) => ({ id: group.id, label: text(group.label), count: areas.length, scene: GROUP_SCENES[group.id] })),
        ]}
      />

      <EngineeringLongformLayout groups={tocGroups} bodyId={BODY_ID} tocLabel={bi("영역 이동", "Move between areas")}>
        <div className="grid gap-8">
          {visibleGroups.map(({ group, areas }) => (
            <div key={group.id} id={`libraries-group-${group.id}`} className="grid scroll-mt-36 gap-2">
              <h2 className="text-lg font-bold text-fg">{text(group.label)}</h2>
              {areas.map((area) => (
                <EngineeringLibraryArea key={area.id} area={area} groupLabel={`${text(group.label)} · ${text(group.hint)}`} />
              ))}
            </div>
          ))}
        </div>
      </EngineeringLongformLayout>
    </EngineeringPageFrame>
  );
}
