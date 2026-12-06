import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowLeft, ArrowRight, Boxes, Check, ClipboardCheck, Compass, Cpu, Download, FileText, LayoutGrid, Link2, Network, Palette, PanelsTopLeft, Presentation, Save, Search, type LucideIcon } from "lucide-react";

import { DocumentToneSurface } from "./document-tone-surface";
import { AboutSectionNav } from "./AboutSectionNav";
import {
  buildWebtoonWorkflowCsv,
  downloadWebtoonWorkflowCsv,
  parseWorkflowQueryParam,
} from "./webtoon-workflow-csv";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { HeroBlock } from "@/shared/components/layout";
import { Container } from "@/shared/components/section";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  AboutJourneyPager,
  IntroActions,
  IntroNote,
  IntroSectionHeading,
  IntroStepStrip,
  type IntroStep,
} from "@/domains/marketing/public/intro-primitives";
import { IntroTabs, type IntroTabApi } from "@/domains/marketing/public/intro-tabs";
import { INTRO_PAGE, INTRO_SCROLL_MARGIN, INTRO_SECTION } from "@/domains/marketing/public/intro-tokens";
import {
  WORKFLOW_HANDOFFS,
  WORKFLOW_STAGES,
  WORKFLOW_STAGE_ANCHORS,
  workflowStageClip,
  type WorkflowStage,
  type WorkflowStageId,
} from "@/domains/marketing/public/workflow-stages";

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

function focusStageTitle(id: WorkflowStageId) {
  window.requestAnimationFrame(() => document.getElementById(`workflow-stage-title-${id}`)?.focus({ preventScroll: true }));
}

function WorkflowStagePanel({ stage, index, api }: {
  readonly stage: WorkflowStage;
  readonly index: number;
  readonly api: IntroTabApi<WorkflowStageId>;
}) {
  const bi = useBilingualLocalizer(SCOPE);
  const copy = bi(stage.ko, stage.en);
  const Icon = stage.icon;
  const clip = workflowStageClip(stage.id);
  const previous = WORKFLOW_STAGES[index - 1];
  const next = WORKFLOW_STAGES[index + 1];
  const go = (target: WorkflowStage) => {
    api.select(target.id);
    focusStageTitle(target.id);
  };
  return (
    <article id={`workflow-stage-${index + 1}`} className={`grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-center lg:gap-10 ${INTRO_SCROLL_MARGIN} ${clip ? "relative isolate" : ""}`}>
      {clip ? (
        <>
          <video
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
            tabIndex={-1}
            src={clip.src}
            width={clip.width}
            height={clip.height}
            className="absolute inset-0 -z-10 h-full w-full object-cover opacity-40 motion-reduce:hidden"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-br from-panel/85 via-panel/70 to-panel/45"
          />
        </>
      ) : null}
      <div className="relative min-w-0 lg:order-2">
        <WorkflowIllustration kind={stage.art} decorative sizes="(max-width: 1023px) calc(100vw - 32px), 24rem" />
      </div>
      <div className="relative min-w-0">
        <p className="flex items-center gap-2 text-sm font-bold text-accent">
          <Icon size={17} aria-hidden="true" />
          {bi(`단계 ${index + 1} / ${WORKFLOW_STAGES.length}`, `Stage ${index + 1} of ${WORKFLOW_STAGES.length}`)}
        </p>
        <h3 id={`workflow-stage-title-${stage.id}`} tabIndex={-1} className="mt-2 text-balance break-keep text-2xl font-bold tracking-tight text-fg focus-visible:outline-none">{copy.title}</h3>
        <p className="mt-2 break-keep text-base font-semibold leading-7 text-fg">{copy.summary}</p>
        <p className="mt-2 max-w-2xl break-keep text-base leading-7 text-fg-2">{copy.body}</p>
        <ul className="mt-4 flex flex-wrap gap-2" aria-label={bi("이 단계의 결과물", "Stage outputs")}>
          {copy.outputs.map((output) => (
            <li key={output} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line/70 bg-panel/60 px-3 text-sm font-semibold text-fg-2">
              <Check size={14} className="text-accent" aria-hidden="true" />{output}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link href={stage.href} className={buttonClass({ size: "lg", className: "min-h-11 w-full whitespace-normal text-center sm:w-auto" })}>
            {copy.cta}<ArrowRight size={17} aria-hidden="true" />
          </Link>
          {previous ? (
            <button type="button" onClick={() => go(previous)} className={buttonClass({ variant: "quiet", size: "lg", className: "min-h-11 px-3 text-fg-2" })}>
              <ArrowLeft size={16} aria-hidden="true" />{bi("이전", "Back")}
            </button>
          ) : null}
          {next ? (
            <button type="button" onClick={() => go(next)} className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11 whitespace-normal text-center" })}>
              {bi("다음 단계", "Next stage")}<ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {clip ? (
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-scrim/45 px-2.5 py-1 text-xs font-bold text-on-scrim">
            <Compass size={13} aria-hidden="true" />
            {bi("생성형 AI 배경 영상", "AI-generated backdrop")}
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function WebtoonWorkflowPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseWorkflowQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);
  const eyebrow = (text: string) => translateCurrentStaticSourceText(SCOPE, "en", text);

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

  const tabs = WORKFLOW_STAGES.map((stage, index) => ({
    id: stage.id,
    icon: stage.icon,
    label: `${index + 1} · ${bi(stage.ko, stage.en).tab}`,
  }));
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

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className={INTRO_PAGE}>
        <HeroBlock
          eyebrow="WORKFLOW · IDEA TO RELEASE"
          title={bi("웹툰은 한 번에 그려지지 않습니다.", "A webtoon is not drawn in a single step.")}
          lede={bi("기획에서 연재 운영까지 일곱 단계로 나뉩니다. 지금 있는 단계를 골라 바로 시작할 수 있습니다.", "Seven stages from planning to release. Pick the one you are in and start there.")}
          actions={(
            <IntroActions
              primary={{ href: "/story-lab", label: bi("기획부터 시작하기", "Start with planning") }}
              secondary={{ href: "/studio/new", label: bi("새 작품 만들기", "Create a new work"), icon: Palette }}
            />
          )}
        />

        <AboutSectionNav variant="compact" className="mt-4" />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
          <label className="relative flex min-w-[200px] flex-1 items-center">
            <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
            <input
              type="search"
              data-testid="workflow-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={bi("역할·인수인계 검색 (스토리, 콘티, 작화, 편집…)", "Filter role handoffs")}
              aria-label={bi("제작 과정 인수인계 검색", "Filter workflow handoffs")}
              className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="workflow-copy-link"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("제작 과정 주소 복사", "Copy workflow link")}
            </button>
            <button
              type="button"
              data-testid="workflow-export-csv"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
            >
              <Download size={14} aria-hidden="true" />
              {bi("7단계 공정 CSV", "Export 7-stage CSV")}
            </button>
          </div>
        </div>

        <section className="pb-8 pt-8 sm:pb-12 sm:pt-12" aria-labelledby="workflow-all-stages-title">
          <IntroSectionHeading
            id="workflow-all-stages-title"
            eyebrow={eyebrow("THE SEVEN-STAGE FLOW")}
            title={bi("기획에서 연재 운영까지, 단계를 누르면 자세히 볼 수 있습니다.", "From planning to release. Tap a stage.")}
          />
          <IntroTabs
            tabs={tabs}
            fallback="plan"
            label={bi("웹툰 제작 7단계", "Seven production stages")}
            idPrefix="workflow-stage"
            param="stage"
            anchors={WORKFLOW_STAGE_ANCHORS}
            mount="all"
            className="mt-5"
            tabsClassName="[&_button]:min-h-11"
            panelClassName="mt-4 rounded-[1.75rem] border border-line/70 bg-panel/45 p-4 sm:p-6 lg:p-8"
          >
            {(id, api) => {
              const index = WORKFLOW_STAGES.findIndex((stage) => stage.id === id);
              const stage = WORKFLOW_STAGES[index];
              return stage ? <WorkflowStagePanel stage={stage} index={index} api={api} /> : null;
            }}
          </IntroTabs>
        </section>

        <section className={INTRO_SECTION} aria-labelledby="workflow-handoff-title">
          <IntroSectionHeading
            id="workflow-handoff-title"
            eyebrow={eyebrow("WHEN ROLES ARE SEPARATE")}
            title={bi("스토리와 그림 담당이 달라도 흐름은 이어집니다.", "The flow continues even when story and art are different people.")}
          />
          <IntroStepStrip steps={handoffs} label={bi("역할별 인수인계", "Role handoffs")} className="mt-5" />
          <IntroNote
            icon={Save}
            className="mt-5"
            action={(
              <Link href="/studio" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-accent hover:text-accent-2">
                {bi("내 작업으로 이동", "Go to My work")}<ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          >
            {bi("마지막 행동은 '게시'가 아니라 '안전하게 남기기'입니다. 저장이 기본이고, 공개는 그다음에 고르는 단계입니다.", "The last action is safe keeping, not mandatory publishing. Saving is the default; publishing is an optional next step.")}
          </IntroNote>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1" aria-label={bi("더 알아보기", "Learn more")}>
            {MORE_LINKS.map((link) => {
              const Icon = link.icon;
              return (
                <li key={link.href}>
                  <Link href={link.href} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-fg-2 hover:text-fg">
                    <Icon size={15} className="text-accent" aria-hidden="true" />{bi(link.ko, link.en)}<ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <AboutJourneyPager current="/about/workflow" className="mt-2" />
      </Container>
    </DocumentToneSurface>
  );
}
