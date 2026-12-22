import { ArrowRight, BookOpen, ChevronDown, Compass, Focus, Headphones, Play, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ChangeEvent, SyntheticEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { RESOURCE_BUTTON } from "./navigation";
import { ProviderStatus } from "./ProviderStatus";
import { ResearchCategoryTiles, ResearchRecipeRail } from "./ResearchCatalog";
import { ResearchCoverageMap } from "./ResearchCoverageMap";
import { ResearchFocusPanel, ResearchNextActionCard } from "./ResearchFocusPanel";
import { ResearchSceneStudy } from "./ResearchSceneStudy";
import { ResearchSearchPanel } from "./ResearchSearchPanel";
import { ResearchSynthesisBoard } from "./ResearchSynthesisBoard";
import { ResearchWorkflowVisualGrid } from "./ResearchWorkflowVisualGrid";
import {
  buildResearchBriefMarkdown,
  researchNextAction,
  researchSearchHref,
  resourceLicenseLabel,
  sourceFreshness,
  summarizeResearchWorkspace,
} from "./research-dashboard";
import type { ResearchSearchMode } from "./research-dashboard";
import {
  recordResearchSearch,
  researchDeskBriefContext,
} from "./research-desk-session";
import { buildResearchNotebookMarkdown } from "./research-notebook";
import { MaterialSentencePanel } from "./material-hub/MaterialSentencePanel";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { SavedBoard } from "./SavedBoard";
import { useResearchDeskSession } from "./useResearchDeskSession";
import { useResearchNotebook } from "./useResearchNotebook";
import { downloadText, useCreatorWorkspace } from "./workspace";

import { SiteSectionTabs, SiteTabPanel, type SiteSectionTab } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabAnchors, useSiteTabs } from "@/domains/legal/public/site-tabs";
import { SiteRail } from "@/domains/legal/public/site-rail";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

import type { CreatorResource } from "@/shared/lib/creator-resources";

import { attributionMarkdown, deadlineLabel, parseWorkspace } from "@/shared/lib/creator-resources";

const SCOPE = "domains.creator.resources.CreatorHubPage";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);

type DeskTab = "overview" | "focus" | "notes" | "board" | "materials";
const DESK_TABS: readonly DeskTab[] = ["overview", "focus", "notes", "board", "materials"];
const TAB_PREFIX = "research-desk";

/** 예전 섹션 앵커(공유 링크·다음 행동)를 해당 탭으로 연다. */
const HASH_TABS: Readonly<Record<string, DeskTab>> = {
  "#workspace-overview": "overview",
  "#research-coverage": "overview",
  "#research-focus": "focus",
  "#research-synthesis": "notes",
  "#saved-board": "board",
  "#research-export": "board",
};

const STARTER_ART_SRC = "/assets/site-experience/site-art-v1/cards/nb-planning-storylab-640.webp";
const RESEARCH_HUB_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["research-hub"];
const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (guide) => guide.id === "guide-ecosystem-research-fandom",
);
const HERO_AUDIO_BTN =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface CreatorHubPageProps {
  /**
   * 앱 계층이 주입하는 선택 기능. 문장 허브에서 사용자가 "AI로 다듬기"를 눌렀을 때만 호출된다.
   * 풀어쓸 수 없으면 null 을 돌려주고, 그러면 규칙 기반 해석을 그대로 둔다.
   */
  readonly refineMaterialSentence?: (sentence: string, signal: AbortSignal) => Promise<string | null>;
}

export function CreatorHubPage({ refineMaterialSentence }: CreatorHubPageProps = {}) {
  useBilingualI18nRevision();
  const bt = useBilingual("CreatorHubPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const navigate = useNavigate();
  const { hash, search } = useLocation();
  const sourceToolsRef = useRef<HTMLDetailsElement>(null);
  // Router의 pushState는 네이티브 fragment 공개를 수행하지 않으므로 이 안내 안의 앵커만 연다.
  useEffect(() => {
    if (!hash) return;
    let targetId: string;
    try { targetId = decodeURIComponent(hash.slice(1)); } catch { return; }
    const target = document.getElementById(targetId);
    const tools = sourceToolsRef.current;
    if (!target || !tools?.contains(target)) return;
    tools.open = true;
    target.scrollIntoView?.({ block: "start", behavior: "auto" });
  }, [hash]);
  const {
    workspace,
    update: updateWorkspace,
    restore,
    readSnapshot,
    ready,
    writable,
    saving,
    error,
  } = useCreatorWorkspace();
  const {
    session: researchSession,
    update: updateResearchSession,
    reset: resetResearchSession,
    ready: researchSessionReady,
    writable: researchSessionWritable,
    error: researchSessionError,
  } = useResearchDeskSession();
  const {
    notebook: researchNotebook,
    update: updateResearchNotebook,
    restore: restoreResearchNotebook,
    reset: resetResearchNotebook,
    ready: researchNotebookReady,
    writable: researchNotebookWritable,
    error: researchNotebookError,
  } = useResearchNotebook();
  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({ ids: DESK_TABS, fallback: new URLSearchParams(search).has("mq") ? "materials" : "overview", param: "view" });
  const [providerStatusOpen, setProviderStatusOpen] = useState(false);
  // 예전 공유 링크(#research-coverage)는 접힌 "자세히" 안의 근거 공백 지도를 가리키므로 펼친 채로 연다.
  const [checksOpen, setChecksOpen] = useState(() => hash === "#research-coverage");
  // 첫 방문 안내는 작업 탭을 가리지 않도록 접고, 사용자가 펼친 선택은 유지한다.
  const [guideOpen, setGuideOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const [starterArtFailed, setStarterArtFailed] = useState(false);
  const [restoreMode, setRestoreMode] = useState<"merge" | "replace">("merge");
  const [restoring, setRestoring] = useState(false);
  const [importNotice, setImportNotice] = useState("");
  const summary = useMemo(() => summarizeResearchWorkspace(workspace), [workspace]);
  const nextAction = useMemo(() => researchNextAction(summary), [summary]);
  const briefContext = useMemo(() => researchDeskBriefContext(researchSession), [researchSession]);
  const recentItems = workspace.saved.slice(-3).reverse();
  // 아직 아무것도 하지 않은 첫 방문에는 0으로 채운 통계 대신 다음 행동만 보여 준다.
  const briefIsEmpty = !workspace.saved.length && summary.storyCompleted === 0 && !researchSession.title
    && !researchSession.question && !researchSession.context && !researchSession.history.length && !researchNotebook.entries.length;

  const { openAnchor } = useSiteTabAnchors(HASH_TABS, activeTab, selectTab);

  const launchSearch = useCallback((mode: ResearchSearchMode, query: string) => {
    updateResearchSession((session) => recordResearchSearch(session, mode, query));
    navigate(researchSearchHref(mode, query));
  }, [navigate, updateResearchSession]);

  // 문장 허브에서 고른 자료를 기존 검색 화면과 같은 규칙으로 장면 보드에 담거나 뺀다.
  const toggleSavedResource = useCallback((item: CreatorResource) => {
    void updateWorkspace((value) => {
      const remove = value.saved.some((saved) => saved.id === item.id);
      return { ...value, saved: remove ? value.saved.filter((saved) => saved.id !== item.id) : [...value.saved, item] };
    });
  }, [updateWorkspace]);

  const exportResearchBrief = () => {
    const brief = buildResearchBriefMarkdown(workspace, new Date(), briefContext);
    const synthesis = buildResearchNotebookMarkdown(researchNotebook, workspace.saved);
    downloadText("toonstudio-research-brief.md", [brief, synthesis].filter(Boolean).join("\n\n"));
  };

  const importBackup = async (file: File | undefined) => {
    if (!file || restoring || saving) return;
    setRestoring(true);
    const mode = restoreMode;
    try {
      if (file.size > 1_000_000) throw new Error(tx("1 MB 이하의 백업을 선택하세요."));
      const raw = await file.text();
      parseWorkspace(raw);
      const expectedRaw = mode === "replace" ? readSnapshot() : undefined;
      const question = mode === "merge"
        ? tx("현재 자료와 작성한 기획서는 유지하고, 백업의 새 자료·빈 기획 항목·체크 항목을 합칠까요?")
        : tx("현재 창작 보드·기획서·체크리스트를 모두 이 백업으로 대체할까요? 먼저 현재 보드를 백업하는 것을 권장해요.");
      if (!window.confirm(question)) return;
      if (await restore(raw, mode, expectedRaw)) {
        setImportNotice(tx(mode === "merge" ? "현재 작업을 유지하고 백업을 합쳤어요." : "백업으로 보드를 대체했어요."));
      }
    } catch (cause) {
      setImportNotice(cause instanceof Error ? cause.message : tx("백업을 읽지 못했어요."));
    } finally {
      setRestoring(false);
    }
  };

  const deskTabs: readonly SiteSectionTab<DeskTab>[] = [
    { id: "materials", label: bt("장면으로 찾기", "Find a scene") },
    { id: "overview", label: bt("진행 현황", "Progress") },
    { id: "focus", label: bt("리서치 초점", "Focus") },
    { id: "notes", label: bt("판단 노트", "Notes"), badge: researchNotebook.entries.length || undefined },
    { id: "board", label: bt("저장 보드", "Saved board"), badge: summary.savedCount || undefined },
  ];

  return <ResourceLayout
    title={tx("창작 리서치 데스크")}
    intro={bt("장면에 맞는 자료를 찾고, 출처와 함께 저장하세요.", "Find materials for your scene and save them with their sources.")}
    width="wide"
    menu={false}
    heroContent={<div hidden={activeTab === "materials"}><ResearchSearchPanel active={activeTab !== "materials"} session={researchSession} onSessionChange={updateResearchSession} onSearch={launchSearch} /></div>}
    heroAside={<ResearchSceneStudy />}
  >
    <LocalSaveNotice error={error} writable={writable} saving={saving} />

    <AtelierPageVisualHero
      testId="research-hub-atelier-hero"
      imageSrc={RESEARCH_HUB_HERO.src}
      imageAlt={bt(RESEARCH_HUB_HERO.altKo, RESEARCH_HUB_HERO.altEn)}
      eyebrow={bt(RESEARCH_HUB_HERO.eyebrowKo, RESEARCH_HUB_HERO.eyebrowEn)}
      title={bt(RESEARCH_HUB_HERO.titleKo, RESEARCH_HUB_HERO.titleEn)}
      subtitle={bt(RESEARCH_HUB_HERO.subtitleKo, RESEARCH_HUB_HERO.subtitleEn)}
      chips={RESEARCH_HUB_HERO.chips.map((chip) => ({
        label: bt(chip.labelKo, chip.labelEn),
        value: bt(chip.valueKo, chip.valueEn),
      }))}
      disclosureLabel={bt("리서치 데스크 오디오 브리핑 · 활용 안내", "Research desk audio briefing & guide")}
      disclosureCount={1}
    >
      <p className="m-0">
        {bt(
          "장면 검색, 초점 고정, 판단 노트, 출처 보드를 브라우저 로컬 영역에서 이어 작업하고 마크다운 브리프로 내보낼 수 있어요.",
          "Work across scene search, pinned focus, judgement notes, and source boards locally, then export a Markdown brief.",
        )}
      </p>
      {ECOSYSTEM_AUDIO_GUIDE ? (
        <div className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                {bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
              </span>
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-accent">
                {bt(ECOSYSTEM_AUDIO_GUIDE.badgeKo, ECOSYSTEM_AUDIO_GUIDE.badgeEn)}
              </span>
            </div>
            <button
              type="button"
              data-testid="research-hub-audio-toggle"
              aria-pressed={heroAudioOpen}
              onClick={() => setHeroAudioOpen((prev) => !prev)}
              className={`${HERO_AUDIO_BTN} ${heroAudioOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
            >
              {heroAudioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              <span>{heroAudioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 브리핑 듣기", "Listen to briefing")}</span>
            </button>
          </div>
          {heroAudioOpen ? (
            <audio
              data-testid="research-hub-guide-audio"
              controls
              preload="none"
              src={ECOSYSTEM_AUDIO_GUIDE.src}
              aria-label={bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={bt("한국어 자막", "Korean captions")}
                default
              />
            </audio>
          ) : null}
        </div>
      ) : null}
    </AtelierPageVisualHero>

    <section id="research-workspace" data-spectrum-domain="3d" className="scroll-mt-24 space-y-5" aria-labelledby="research-workspace-title">
      <h2 id="research-workspace-title" className="sr-only">{bt("내 리서치 작업공간", "My research workspace")}</h2>
      <SiteSectionTabs tabs={deskTabs} value={activeTab} onChange={selectTab} label={bt("리서치 데스크 작업 영역", "Research desk workspace")} idPrefix={TAB_PREFIX} className="research-desk-tabs" />
      {briefIsEmpty && <details className="group border-b border-line pb-1" open={guideOpen} onToggle={(event: SyntheticEvent<HTMLDetailsElement>) => setGuideOpen(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          {bt("장면으로 시작하기 · 처음이면 이 3단계로", "Start from a scene · first time? Follow these 3 steps")}
          <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-180" />
        </summary>
        <ol data-own-control-size="" className="research-first-steps grid gap-3 pt-2 pb-4 sm:grid-cols-3">
          <li className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs font-medium text-accent tabular-nums">01</p>
            <p className="mt-1 font-semibold">{bt("장면 고르기", "Pick a scene")}</p>
            <p className="mt-1 text-sm leading-6 text-fg-2 break-keep">{bt("장면 이름과 이번에 확인할 질문 하나를 적어요.", "Name the scene and write one question you want to answer.")}</p>
            <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => selectTab("focus")}>{bt("리서치 초점 적기 →", "Write your research focus →")}</button>
          </li>
          <li className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs font-medium text-accent tabular-nums">02</p>
            <p className="mt-1 font-semibold">{bt("자료 찾기", "Find sources")}</p>
            <p className="mt-1 text-sm leading-6 text-fg-2 break-keep">{bt("장면을 한 문장으로 검색하고, 출처와 이용조건을 확인한 자료를 저장해요.", "Describe the scene in a sentence. Check the source and usage terms before saving.")}</p>
            <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-accent" onClick={() => selectTab("materials")}>{bt("장면으로 자료 찾기 →", "Find material by scene →")}</button>
          </li>
          <li className="rounded-xl border border-line bg-panel p-4">
            <p className="text-xs font-medium text-accent tabular-nums">03</p>
            <p className="mt-1 font-semibold">{bt("노트에 붙이기", "Attach it to a note")}</p>
            <p className="mt-1 text-sm leading-6 text-fg-2 break-keep">{bt("저장한 자료를 붙이고 구도나 소품에 어떻게 쓸지 남겨요.", "Attach a saved source and note how it will shape your framing or props.")}</p>
            <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => selectTab("notes")}>{bt("판단 노트 열기 →", "Open judgement notes →")}</button>
          </li>
        </ol>
      </details>}

      <SiteTabPanel idPrefix={TAB_PREFIX} id="materials" active={activeTab === "materials"} mounted={isMounted("materials")}>
        <div className={activeTab === "materials" ? "ink-cascade" : undefined}>
          <MaterialSentencePanel saved={workspace.saved} saveDisabled={!ready || !writable || saving} onToggleSaved={toggleSavedResource} refineSentence={refineMaterialSentence} />
        </div>
      </SiteTabPanel>
      <SiteTabPanel idPrefix={TAB_PREFIX} id="overview" active={activeTab === "overview"} mounted={isMounted("overview")} className="space-y-5">
        <div className={activeTab === "overview" ? "ink-cascade space-y-5" : "space-y-5"}>
        <ResearchNextActionCard action={nextAction} summary={summary} onAnchor={openAnchor} />
        {briefIsEmpty ? (
          <section
            id="workspace-overview"
            data-testid="research-visual-starter-card"
            data-spectrum-domain="3d"
            aria-label={bt("리서치 시작 카드", "Research starter card")}
            className="atelier-chromatic-card scroll-mt-24 grid gap-4 p-4 sm:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] sm:items-center sm:p-5"
          >
            <div className="atelier-emblem-stage relative aspect-video w-full overflow-hidden">
              {starterArtFailed ? (
                <div className="flex h-full w-full items-center justify-center bg-panel text-fg-2">
                  <Compass size={22} aria-hidden="true" />
                </div>
              ) : (
                <img
                  src={STARTER_ART_SRC}
                  alt={bt("창작 리서치 데스크 스타터 아트워크", "Creative research desk starter artwork")}
                  width={640}
                  height={360}
                  loading="lazy"
                  decoding="async"
                  onError={() => setStarterArtFailed(true)}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="min-w-0 space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-panel px-2.5 py-0.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                <span aria-hidden="true" className="size-2 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                {bt("첫 리서치 스타터", "First research starter")}
              </span>
              <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
                {bt("자료를 저장하거나 리서치 초점·기획을 적으면 저장 자료·기획·마감 현황이 여기에 쌓여요.", "Save a source or write a focus or plan and your progress will build up here.")}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-spectrum-domain="draw"
                  onClick={() => selectTab("materials")}
                  className="atelier-kinetic-pill min-h-11 px-3.5 text-xs font-semibold [word-break:keep-all]"
                >
                  <Compass size={14} aria-hidden="true" />
                  <span>{bt("장면 문장으로 찾기", "Find by scene sentence")}</span>
                </button>
                <button
                  type="button"
                  data-spectrum-domain="character"
                  onClick={() => selectTab("focus")}
                  className="atelier-kinetic-pill min-h-11 px-3.5 text-xs font-semibold [word-break:keep-all]"
                >
                  <Focus size={14} aria-hidden="true" />
                  <span>{bt("리서치 초점 고정", "Pin research focus")}</span>
                </button>
                <Link
                  to="/research/assets"
                  data-spectrum-domain="3d"
                  className="atelier-kinetic-pill ink-arrow min-h-11 px-3.5 text-xs font-semibold [word-break:keep-all]"
                >
                  <BookOpen size={14} aria-hidden="true" />
                  <span>{bt("고증 자료실 열기", "Open reference archive")}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        ) : <>
          <SurfaceTelemetryAudioHud
            testId="creator-hub-telemetry-hud"
            title={bt("리서치 근거·권리 분포", "Research evidence & rights mix")}
            summaryBadge={bt(`제공처 ${summary.providerCount}곳`, `${summary.providerCount} providers`)}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "cc0", label: bt("CC0 확인", "CC0 verified"), value: summary.publicDomainCount, tone: "good" },
              { id: "review", label: bt("조건 확인", "Terms check"), value: summary.rightsReviewCount, tone: "warn" },
              { id: "story", label: bt("기획 항목", "Story fields"), value: summary.storyCompleted, tone: "accent" },
              { id: "notes", label: bt("작성 노트", "Desk notes"), value: researchNotebook.entries.length, tone: "cool" },
            ]}
          />
          <section id="workspace-overview" className="scroll-mt-24" aria-labelledby="workspace-overview-title">
            <h3 id="workspace-overview-title" className="sr-only">{tx("리서치 상태 요약")}</h3>
            <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <div className="rounded-xl border border-line bg-panel p-4"><dt className="text-sm text-fg-2">{tx("저장한 자료")}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.savedCount}<span className="ml-1 text-sm font-medium text-fg-2">{tx("개")}</span></dd></div>
              <div className="rounded-xl border border-line bg-panel p-4"><dt className="text-sm text-fg-2">{tx("자료 제공처")}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.providerCount}<span className="ml-1 text-sm font-medium text-fg-2">{tx("곳")}</span></dd></div>
              <div className="rounded-xl border border-line bg-panel p-4"><dt className="text-sm text-fg-2">{tx("작성한 기획")}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.storyCompleted}<span className="mx-1 text-sm font-medium text-fg-2">/</span><span className="text-lg text-fg-2">{summary.storyTotal}</span></dd></div>
              <div className="rounded-xl border border-line bg-panel p-4"><dt className="text-sm text-fg-2">{tx("다가오는 마감")}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{summary.upcomingDeadlineCount}<span className="ml-1 text-sm font-medium text-fg-2">{tx("개")}</span></dd><dd className="mt-1 truncate text-sm text-fg-2">{summary.nearestDeadline ? `${tx(deadlineLabel(summary.nearestDeadline.deadline))} · ${summary.nearestDeadline.title}` : tx("확인된 예정 마감 없음")}</dd></div>
            </dl>
          </section>
          {recentItems.length ? <section className="space-y-3 pt-2" aria-labelledby="recent-research-title">
            <header data-own-control-size="" className="flex items-end justify-between gap-4"><div><p className="text-xs font-medium text-accent">{tx("최근 저장")}</p><h3 id="recent-research-title" className="mt-1 text-lg font-semibold">{tx("다시 볼 자료")}</h3></div><button type="button" className="inline-flex min-h-11 items-center text-sm font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => selectTab("board")}>{tx("전체 보드 점검")} →</button></header>
            <div data-ink-stagger="panel" className="grid grid-cols-1 sm:grid-cols-3 gap-3">{recentItems.map((item) => {
              const freshness = sourceFreshness(item);
              return <article key={item.id} className="ink-frame min-w-0 overflow-hidden rounded-xl border border-line bg-panel">
                {item.imageUrl && <div className="ink-cover ink-sheen aspect-[4/3] overflow-hidden border-b border-line bg-card"><img src={item.imageUrl} alt="" width={480} height={360} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" /></div>}
                <div className="p-3"><p className="truncate text-xs text-accent">{tx(resourceLicenseLabel(item.license))}</p><h4 className="mt-1 line-clamp-2 break-words text-sm font-semibold">{item.title}</h4><p className={`mt-1 text-xs ${freshness.needsReview ? "font-medium text-fg" : "text-fg-2"}`}>{tx(freshness.label)}</p><a className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{tx("원문 다시 보기 ↗")}</a></div>
              </article>;
            })}</div>
          </section> : null}
        </>}
        <details className="group border-t border-line pt-1" open={checksOpen} onToggle={(event: SyntheticEvent<HTMLDetailsElement>) => setChecksOpen(event.currentTarget.open)}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            {bt("리서치 흐름·근거 공백·출처 점검 자세히", "Flow, evidence gaps and source checks")}
            <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-180" />
          </summary>
          <div className="space-y-6 pt-3 pb-4">
            <SiteRail label={tx("리서치 권장 흐름")} columns="sm:grid-cols-2 xl:grid-cols-4">
              {summary.stages.map((stage, index) => <article key={stage.id} className={`flex w-full flex-col rounded-xl border p-4 ${stage.status === "current" ? "border-accent bg-accent-soft" : "border-line bg-panel"}`}>
                <div className="flex items-center justify-between gap-3"><span className="text-xs font-medium text-accent tabular-nums">0{index + 1}</span><span className="text-xs font-medium text-fg-2">{stage.status === "complete" ? tx("완료") : stage.status === "current" ? tx("지금 단계") : tx("다음 단계")}</span></div>
                <h4 className="mt-2 font-semibold">{tx(stage.label)}</h4>
                <p className="mt-1 flex-1 text-sm leading-6 text-fg-2">{tx(stage.description)}</p>
                <p className="mt-2 text-xs font-medium text-fg">{formatI18nTemplate(tx("기준 · {v0}"), { v0: tx(stage.criterion) })}</p>
              </article>)}
            </SiteRail>
            <div id="research-coverage" className="scroll-mt-24"><ResearchCoverageMap summary={summary} onAnchor={openAnchor} /></div>
            <section className="space-y-3 border-t border-line pt-5" aria-labelledby="research-rights-title">
              <header><p className="text-xs font-medium text-accent">{tx("출처·이용조건")}</p><h3 id="research-rights-title" className="mt-1 text-lg font-semibold">{tx("보드 점검")}</h3></header>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                <div className="rounded-lg border border-line bg-panel p-3"><dt className="text-xs text-fg-2">{tx("CC0로 확인된 자료")}</dt><dd className="mt-1 font-semibold tabular-nums">{formatI18nTemplate(tx("{v0}개"), { v0: summary.publicDomainCount })}</dd></div>
                <div className="rounded-lg border border-line bg-panel p-3"><dt className="text-xs text-fg-2">{tx("원문 이용조건 확인 필요")}</dt><dd className="mt-1 font-semibold tabular-nums">{formatI18nTemplate(tx("{v0}개"), { v0: summary.rightsReviewCount })}</dd></div>
                <div className="rounded-lg border border-line bg-panel p-3"><dt className="text-xs text-fg-2">{tx("조회일 재확인 권장")}</dt><dd className="mt-1 font-semibold tabular-nums">{formatI18nTemplate(tx("{v0}개"), { v0: summary.staleCount })}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-2" aria-label={tx("저장 자료 제공처 분포")}>
                {summary.providerBreakdown.map((entry) => <span key={entry.provider} className="rounded-md border border-line bg-panel px-2.5 py-1 text-xs tabular-nums">{formatI18nTemplate(tx("{v0} · {v1}"), { v0: entry.label, v1: entry.count })}</span>)}
                {!summary.providerBreakdown.length && <span className="text-sm text-fg-2">{tx("저장 자료가 생기면 제공처 분포가 표시돼요.")}</span>}
              </div>
              <p className="text-xs leading-5 text-fg-2">{tx("지원공고는 7일, 도서·미술 메타데이터는 제공처별 90~180일을 기준으로 재확인을 권장해요. 이는 원문 변경 가능성을 알리는 작업 기준이에요.")}</p>
            </section>
            <details className="border-t border-line pt-3" onToggle={(event: SyntheticEvent<HTMLDetailsElement>) => setProviderStatusOpen(event.currentTarget.open)}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{tx("데이터 제공처 연결 상태와 한계 확인")}</summary>
              <p className="mt-2 text-sm leading-6 text-fg-2">{tx("검색 전에 인증키 설정 여부를 확인할 수 있어요. 실제 연결 성공·이용권한·잔여 쿼터는 각 검색 결과와 원문에서 판단해야 해요.")}</p>
              {providerStatusOpen && <div className="mt-4"><ProviderStatus /></div>}
            </details>
          </div>
        </details>
        </div>
      </SiteTabPanel>

      <SiteTabPanel idPrefix={TAB_PREFIX} id="focus" active={activeTab === "focus"} mounted={isMounted("focus")}>
        <div id="research-focus" className={`scroll-mt-24 ${activeTab === "focus" ? "ink-cascade" : ""}`}>
          <ResearchFocusPanel
            session={researchSession}
            sessionReady={researchSessionReady}
            sessionWritable={researchSessionWritable}
            sessionError={researchSessionError}
            onSessionChange={updateResearchSession}
            onSessionReset={resetResearchSession}
          />
        </div>
      </SiteTabPanel>

      <SiteTabPanel idPrefix={TAB_PREFIX} id="notes" active={activeTab === "notes"} mounted={isMounted("notes")}>
        <div className={activeTab === "notes" ? "ink-cascade" : undefined}>
        <ResearchSynthesisBoard
          notebook={researchNotebook}
          resources={workspace.saved}
          ready={researchNotebookReady}
          writable={researchNotebookWritable}
          error={researchNotebookError}
          onChange={updateResearchNotebook}
          onReset={resetResearchNotebook}
          onRestore={restoreResearchNotebook}
          onInvestigate={(query) => launchSearch(researchSession.lastMode, query)}
        />
        </div>
      </SiteTabPanel>

      <SiteTabPanel idPrefix={TAB_PREFIX} id="board" active={activeTab === "board"} mounted={isMounted("board")} className="space-y-6">
        <div className={activeTab === "board" ? "ink-cascade space-y-6" : "space-y-6"}>
        <SavedBoard items={workspace.saved} disabled={!ready || !writable || saving} onRemove={(id) => {
          void updateWorkspace((value) => ({ ...value, saved: value.saved.filter((item) => item.id !== id) }));
        }} />
        <section id="research-export" data-own-control-size="" className="scroll-mt-24 space-y-4 border-t border-line pt-6" aria-labelledby="research-export-title">
          <header><p className="text-xs font-medium text-accent">{tx("휴대·복구 가능한 기록")}</p><h3 id="research-export-title" className="mt-1 text-xl font-semibold">{tx("내보내기와 백업")}</h3><p className="mt-1.5 text-sm text-fg-2">{tx("브리프·출처 문서(MD)로 내보내거나 작업공간 전체를 JSON으로 백업하세요.")}</p></header>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className={RESOURCE_BUTTON} disabled={briefIsEmpty} onClick={exportResearchBrief}>{tx("리서치 브리프 내보내기")}</button>
            <button type="button" className={RESOURCE_BUTTON} disabled={!workspace.saved.length} onClick={() => downloadText("toonstudio-sources.md", attributionMarkdown(workspace.saved))}>{tx("출처 목록 내보내기")}</button>
            <button type="button" className={RESOURCE_BUTTON} onClick={() => downloadText("toonstudio-creator-board.json", JSON.stringify(workspace, null, 2), "application/json")}>{tx("자료·기획서 백업")}</button>
          </div>
          <details className="rounded-xl border border-line bg-panel p-4">
            <summary className="cursor-pointer text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{tx("백업 가져오기 · 합치기 또는 완전 대체")}</summary>
            <div className="mt-4 space-y-4 border-t border-line pt-4">
              <p className="text-sm leading-6 text-fg-2">{tx("기본값은 현재 자료와 작성한 기획을 유지하는 안전한 합치기예요. 완전 대체는 확인 후에만 실행돼요.")}</p>
              <label htmlFor="creator-board-replace" className="flex min-h-11 items-center gap-3 text-sm">
                <input id="creator-board-replace" type="checkbox" disabled={!ready || !writable || restoring || saving} className="size-5" checked={restoreMode === "replace"} onChange={(event: ChangeEvent<HTMLInputElement>) => setRestoreMode(event.target.checked ? "replace" : "merge")} />
                {tx("현재 보드를 유지하지 않고 백업으로 완전히 대체")}
              </label>
              <label htmlFor="creator-board-import" className="block text-sm font-medium">{restoreMode === "merge" ? tx("백업 합치기 · 현재 자료와 작성한 기획서 유지") : tx("백업 대체 · 현재 작업이 변경돼요")}
                <input id="creator-board-import" className="mt-2 block max-w-full text-sm" type="file" disabled={!ready || !writable || restoring || saving} accept="application/json,.json" onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  void importBackup(event.target.files?.[0]);
                  event.target.value = "";
                }} />
              </label>
              <p role="status" className="text-sm text-fg-2">{importNotice}</p>
            </div>
          </details>
        </section>
        </div>
      </SiteTabPanel>
    </section>

    <details className="group border-t border-line pt-2" data-research-tools-disclosure="true" ref={sourceToolsRef}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        {bt("자료 도구·공정별 추천 펼치기", "Browse source tools and stage recommendations")}
        <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform motion-reduce:transition-none motion-safe:transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-8 pt-4 pb-2">
        <section
          data-testid="research-surface-distinction"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4"
          aria-label={bt("리서치 표면 안내", "Which research surface am I on?")}
        >
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2 [word-break:keep-all]">
            <strong className="inline-flex items-center rounded-full bg-panel px-2.5 py-0.5 text-xs font-semibold text-fg">
              {bt("여기는 리서치 데스크", "This is the Research Desk")}
            </strong>
            <span>{bt("장면 고증·출처 저장·판단 노트 공간", "Scene sourcing, provenance & notes")}</span>
          </p>
          <Link
            to="/research/catalog"
            data-spectrum-domain="collab"
            className="atelier-kinetic-pill ink-arrow inline-flex min-h-11 items-center gap-1 px-3.5 text-xs font-semibold [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {bt("작품 메타데이터를 비교하려면 작품 리서치 랩으로 →", "Compare title metadata in the Catalog Research Lab →")}
          </Link>
        </section>
        <ResearchWorkflowVisualGrid />
        <ResearchCategoryTiles summary={summary} />
        <ResearchRecipeRail />
      </div>
    </details>
  </ResourceLayout>;
}
