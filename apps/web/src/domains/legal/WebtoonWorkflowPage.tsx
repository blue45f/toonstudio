import { useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Boxes, Check, ClipboardCheck, Cpu, Download, FileText, FolderKanban, LayoutGrid, Link2, Network, Palette, PanelsTopLeft, Presentation, Save, Search, type LucideIcon } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import type { WebtoonStageId } from "@/shared/navigation/webtoon-stages";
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
  const { pathname, hash } = useLocation();
  const [query, setQuery] = useState(() => parseWorkflowQueryParam(searchParams.get("q")));
  const [copiedStage, setCopiedStage] = useState<WebtoonStageId | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  useDocumentTitle(bi("웹툰 제작 과정 · 기획부터 저장과 연재까지", "Webtoon production workflow · From planning to release"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyLink = async (stage: WebtoonStageId) => {
    if (typeof window === "undefined") return;
    const shareUrl = new URL(window.location.origin);
    shareUrl.pathname = pathname;
    shareUrl.search = searchParams.toString();
    shareUrl.searchParams.set("stage", stage);
    if (query.trim()) shareUrl.searchParams.set("q", query.trim());
    else shareUrl.searchParams.delete("q");
    if (!(hash in WORKFLOW_STAGE_ANCHORS)) shareUrl.hash = hash;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(shareUrl.href);
      setCopiedStage(stage);
    } catch {
      setCopiedStage(null);
      setCopyFailed(true);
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

  const more = (stage: WebtoonStageId): MoreItem[] => [
    {
      label: copiedStage === stage ? bi("주소 복사됨", "Link copied") : bi("제작 과정 주소 복사", "Copy workflow link"),
      icon: copiedStage === stage ? Check : Link2,
      onSelect: () => void handleCopyLink(stage),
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
          <p aria-live="polite" className={copyFailed ? "mt-2 text-sm text-fg-2" : "sr-only"}>
            {copyFailed ? bi("주소를 복사하지 못했어요. 클립보드 권한을 확인하고 다시 시도해 주세요.", "Could not copy the link. Check clipboard permissions and try again.")
              : copiedStage ? bi("제작 과정 주소를 복사했어요.", "Workflow link copied.") : ""}
          </p>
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

        <div className="mt-6">
          <AtelierPageVisualHero
            {...resolveAtelierClarityHeroLocale("five-stage-workflow", locale)}
            disclosureLabel={undefined}
            testId="workflow-visual-hero"
          />
        </div>

        <AboutSectionNav variant="compact" className="mt-6" />
        <AboutJourneyPager current="/about/workflow" className="mt-2" />
      </Container>
    </DocumentToneSurface>
  );
}
