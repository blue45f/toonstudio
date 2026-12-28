import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight, Boxes, Check, ChevronDown, ClipboardCheck, Cpu, Download, FileText, FolderKanban, LayoutGrid, Link2, Network, Palette, PanelsTopLeft, Presentation, Save, Search, type LucideIcon } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { GoogleVidsWalkthroughDock } from "@/shared/components/GoogleVidsWalkthroughDock";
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

const PRODUCTION_FLOW_STEPS = [
  { step: "1", href: "/create", titleKo: "기획·콘티", titleEn: "Story & boards", descKo: "이야기 구상과 컷 배치를 먼저 잡아요.", descEn: "Outline scenes and panel beats first.", ctaKo: "기획 시작", ctaEn: "Start plan" },
  { step: "2", href: "/studio", titleKo: "그리기·채색", titleEn: "Draw & color", descKo: "캔버스에서 선화와 채색을 이어가요.", descEn: "Draw lines and color on canvas.", ctaKo: "캔버스 열기", ctaEn: "Open canvas" },
  { step: "3", href: "/studio/assets/characters/new", titleKo: "3D·캐릭터", titleEn: "3D & characters", descKo: "인물 비율과 참고 포즈를 세워 둬요.", descEn: "Set character ratios and pose refs.", ctaKo: "캐릭터 만들기", ctaEn: "Build character" },
  { step: "4", href: "/studio/assets/audio", titleKo: "식자·오디오", titleEn: "Lettering & audio", descKo: "대사 호흡과 어울리는 소리를 챙겨요.", descEn: "Pair dialogue pacing with sound.", ctaKo: "오디오 열기", ctaEn: "Open audio" },
  { step: "5", href: "/production", titleKo: "검수·공개", titleEn: "Review & publish", descKo: "출고 전 점검을 마치고 공개해요.", descEn: "Run preflight checks before release.", ctaKo: "출고 허브", ctaEn: "Publish hub" },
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
        <nav
          aria-label={bi("웹툰 제작 5단계 바로가기", "5-step production flow")}
          data-testid="workflow-quick-flow"
          className="mb-5"
        >
          <ol className="m-0 grid list-none gap-2.5 p-0 sm:grid-cols-2 lg:grid-cols-5">
            {PRODUCTION_FLOW_STEPS.map((item) => (
              <li
                key={item.step}
                className="flex flex-col justify-between gap-2.5 rounded-2xl border border-line bg-panel/60 p-3"
              >
                <div className="min-w-0">
                  <p className="m-0 flex items-center gap-1.5 text-sm font-semibold text-fg [word-break:keep-all]">
                    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold tabular-nums text-accent">
                      {item.step}
                    </span>
                    <span>{bi(item.titleKo, item.titleEn)}</span>
                  </p>
                  <p className="m-0 mt-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                    {bi(item.descKo, item.descEn)}
                  </p>
                </div>
                <Link
                  to={item.href}
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "min-h-11 w-full justify-between px-3 text-xs font-semibold [word-break:keep-all]",
                  })}
                >
                  <span>{bi(item.ctaKo, item.ctaEn)}</span>
                  <ArrowRight size={14} aria-hidden="true" className="shrink-0" />
                </Link>
              </li>
            ))}
          </ol>
        </nav>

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

        <details
          data-testid="workflow-vids-walkthrough-fold"
          className="group mt-4 rounded-2xl border border-line bg-panel/60 [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span>{bi("10초 제작 흐름 미리보기", "10-second workflow preview")}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-accent transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="border-t border-line p-4">
            <GoogleVidsWalkthroughDock videoId="vids-workflow-5steps" />
          </div>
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
