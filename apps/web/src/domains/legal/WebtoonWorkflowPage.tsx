import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Boxes, Check, ClipboardCheck, Cpu, Download, FileText, FolderKanban, LayoutGrid, Link2, Network, Palette, PanelsTopLeft, Presentation, Save, Search, type LucideIcon } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { AboutJourneyPager, IntroStepStrip, type IntroStep } from "@/domains/marketing/public/intro-primitives";
import { INTRO_PAGE } from "@/domains/marketing/public/intro-tokens";
import { StageCutBuilder } from "@/domains/marketing/public/stage-cut-builder";
import { WORKFLOW_HANDOFFS, WORKFLOW_STAGES, WORKFLOW_STAGE_ANCHORS } from "@/domains/marketing/public/workflow-stages";

import { AboutSectionNav } from "./AboutSectionNav";
import { DocumentToneSurface } from "./document-tone-surface";
import { buildWebtoonWorkflowCsv, downloadWebtoonWorkflowCsv, parseWorkflowQueryParam } from "./webtoon-workflow-csv";

const SCOPE = "domains.legal.WebtoonWorkflowPage";

const HANDOFF_ICONS: Readonly<Record<(typeof WORKFLOW_HANDOFFS)[number]["id"], LucideIcon>> = {
  story: FileText,
  board: PanelsTopLeft,
  art: Palette,
  edit: ClipboardCheck,
};

const MORE_LINKS = [
  { href: "/features", icon: LayoutGrid, ko: "전체 기능 보기", en: "All features at a glance" },
  { href: "/about/technology/architecture", icon: Network, ko: "기술 아키텍처 해설", en: "Architecture guide" },
  { href: "/about/technology/story", icon: Cpu, ko: "기술 제작 스토리", en: "Engineering story" },
  { href: "/about/technology/deck", icon: Presentation, ko: "기술 발표 모드", en: "Engineering presentation mode" },
  { href: "/about/technology/atlas", icon: Boxes, ko: "기술 도감", en: "Technology atlas" },
] as const;

export function WebtoonWorkflowPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseWorkflowQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useDocumentTitle(bi("웹툰 제작 과정 · 기획부터 저장과 연재까지", "Webtoon production workflow · From planning to release"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const next = new URLSearchParams(searchParams);
    if (query.trim()) next.set("q", query.trim());
    else next.delete("q");
    const qs = next.toString();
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
    downloadWebtoonWorkflowCsv(
      `toonstudio-webtoon-workflow-${locale}.csv`,
      buildWebtoonWorkflowCsv(WORKFLOW_STAGES, WORKFLOW_HANDOFFS, locale),
    );
  };

  const normalizedQuery = query.trim().toLowerCase();
  const handoffs: readonly IntroStep[] = WORKFLOW_HANDOFFS
    .filter((role) =>
      !normalizedQuery ||
      `${role.ko.title} ${role.ko.detail} ${role.en.title} ${role.en.detail}`
        .toLowerCase()
        .includes(normalizedQuery),
    )
    .map((role) => {
      const copy = bi(role.ko, role.en);
      return { id: role.id, icon: HANDOFF_ICONS[role.id], title: copy.title, detail: copy.detail };
    });

  const more: MoreItem[] = [
    {
      label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("제작 과정 주소 복사", "Copy workflow link"),
      icon: copiedLink ? Check : Link2,
      onSelect: () => void handleCopyLink(),
    },
    { label: bi("제작 단계 표 받기 (CSV)", "Export 5-stage CSV"), icon: Download, onSelect: handleExportCsv },
    { label: bi("내 작업으로 이동", "Go to My work"), to: "/studio", icon: FolderKanban },
    ...MORE_LINKS.map((link) => ({ label: bi(link.ko, link.en), to: link.href, icon: link.icon })),
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className={INTRO_PAGE}>
        <div className="stage-cut-bleed">
          <StageCutBuilder
            titleId="workflow-title"
            title={bi("한 화가 되기까지", "Making an episode")}
            more={more}
            anchors={WORKFLOW_STAGE_ANCHORS}
            footnote={(
              <span className="inline-flex items-center gap-2">
                <Save size={16} aria-hidden="true" />
                {bi("저장·내보내기만으로는 공개되지 않아요.", "Saving and exporting keep your pages private.")}
              </span>
            )}
          />
        </div>

        {/* 역할별 인수인계는 한 번 눌러 펼친다. 검색어가 주소에 있으면 펼친 채로 연다. */}
        <details className="stage-cut-more" open={query.trim() ? true : undefined}>
          <summary className="stage-cut-more__summary">{bi("팀에 건네기", "Team handoffs")}</summary>
          <section className="mt-3" aria-labelledby="workflow-handoff-title">
            <h2 id="workflow-handoff-title" className="sr-only">{bi("다음 사람에게 무엇을 건넬까요?", "What does your teammate need next?")}</h2>
            <label className="relative flex items-center">
              <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                data-testid="workflow-search"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                placeholder={bi("역할로 찾기 (콘티, 작화, 편집 등)", "Filter role handoffs")}
                aria-label={bi("제작 과정 인수인계 검색", "Filter workflow handoffs")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
              />
            </label>
            {handoffs.length > 0 ? (
              <IntroStepStrip steps={handoffs} label={bi("역할별 인수인계", "Role handoffs")} className="mt-4" />
            ) : (
              <div role="status" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-fg-2">
                {bi("일치하는 역할이 없어요.", "No roles match your search.")}
                <button type="button" className={buttonClass({ variant: "quiet", className: "min-h-11" })} onClick={() => updateQuery("")}>
                  {bi("모든 역할 보기", "Show all roles")}
                </button>
              </div>
            )}
          </section>
        </details>

        <AboutSectionNav className="mt-6" />
        <AboutJourneyPager current="/about/workflow" className="mt-2" />
      </Container>
    </DocumentToneSurface>
  );
}
