import { ArrowRight, ArrowUp, BriefcaseBusiness, ChevronDown, CloudOff, Compass, Paintbrush, PenLine, Plus, RefreshCw, Search, ShieldCheck, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS } from "../../../../../packages/core/src/collaboration";

import { CollaborationActiveFilterBar } from "./CollaborationActiveFilterBar";
import { CollaborationCrewDivisionPlanner } from "./CollaborationCrewDivisionPlanner";
import { CollaborationInstantQuoteMatcherSuite } from "./CollaborationInstantQuoteMatcherSuite";
import { CollaborationQuickMatchStrip } from "./CollaborationQuickMatchStrip";
import { CollaborationTopicSubteamHuddleSuite } from "./CollaborationTopicSubteamHuddleSuite";
import { MmorpgRecruitmentPlazaPanel } from "./hiring/MmorpgRecruitmentPlazaPanel";
import { StudioSecurityRbacPanel } from "./StudioSecurityRbacPanel";
import {
  COLLABORATION_ADVANCED_SUITES,
  applyQuickMatchToSearchParams,
  clearCollaborationQuickMatchParams,
  type CollaborationAdvancedSuiteId,
  type CollaborationQuickMatchScenario,
} from "./collaboration-quick-match";
import { CollaborationCard, CollaborationSafety, CollabLogin, CollabNotice, collabButton, collabInput, collabPrimary } from "./collaboration-ui";
import { collaborationRoleBilingualLabel } from "../creator/public/production-labels";

import type { CollaborationList } from "../../../../../packages/core/src/collaboration";

import Link from "@/shared/navigation/router-link";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { collaborationClient } from "@/platform/collaboration-client";
import { getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import { useApp } from "@/shared/lib/store";

const SCOPE = "domains.collaboration.CollaborationBoardPage";

const categories = [
  { type: "team", label: "팀원 모집", enLabel: "Hire teammates", description: "이야기를 오래 함께 만들 동료", enDescription: "Long-term creative partners", icon: UsersRound },
  { type: "commission", label: "작업 의뢰", enLabel: "Commission work", description: "이번 회차에 필요한 전문 작업", enDescription: "Specialist help for this episode", icon: BriefcaseBusiness },
  { type: "available", label: "작업자 홍보", enLabel: "Promote yourself", description: "나의 작업 스타일과 가능 일정", enDescription: "Your style and availability", icon: Paintbrush },
] as const;
const templates = [
  { kind: "ink", label: "선화 보조 의뢰", enLabel: "Line-art help" },
  { kind: "background", label: "배경 작업 의뢰", enLabel: "Background work" },
  { kind: "team", label: "팀원 모집", enLabel: "Team hiring" },
] as const;
const views = { all: "전체 공고", plaza: "구인 광장", mine: "내 공고", applied: "지원한 공고", saved: "저장한 공고" } as const;
const viewsEn = { all: "All posts", plaza: "Recruiting plaza", mine: "My posts", applied: "Applied", saved: "Saved" } as const;

const PROCESS_ROLE_CHIPS = [
  { role: "all", labelKo: "전체", labelEn: "All roles" },
  { role: "ink", labelKo: "선화·펜선", labelEn: "Line art & inking" },
  { role: "color", labelKo: "채색·밑색", labelEn: "Coloring & flats" },
  { role: "background", labelKo: "3D·배경", labelEn: "3D & backgrounds" },
  { role: "story", labelKo: "콘티·스토리", labelEn: "Storyboard & story" },
  { role: "lettering", labelKo: "식자·후보정", labelEn: "Lettering & retouch" },
] as const;

const EN_LABELS: Record<string, string> = {
  "유료": "Paid",
  "금액 협의": "Negotiable",
  "수익 배분": "Revenue share",
  "자율 무보수 협업": "Unpaid volunteer collab",
  "원격": "Remote",
  "대면": "On-site",
  "혼합": "Hybrid",
  "모집 중": "Open",
  "진행 중": "In progress",
  "마감": "Closed",
  "작업 분야": "Role",
  "보수 방식": "Pay",
  "작업 방식": "Work mode",
  "모집 상태": "Status",
};

const VIEW_SWITCH_ID = "collab-view-switch";
const PLAZA_VIEW_ID = "collab-suite-plaza";
const VIEW_SWITCH_SCROLL_MARGIN = "scroll-mt-3";

function scrollToAnchor(anchorId: string) {
  if (typeof document === "undefined") return;
  const target = document.getElementById(anchorId);
  if (target && typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "instant", block: "start" });
  }
}

function scrollPlazaViewIntoPlace() {
  if (typeof document === "undefined") return;
  scrollToAnchor(document.getElementById(VIEW_SWITCH_ID) ? VIEW_SWITCH_ID : PLAZA_VIEW_ID);
}

export function CollaborationBoardPage() {
  const bt = useBilingual(SCOPE);
  useDocumentTitle(bt("구인·의뢰", "Gigs & commissions"));
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "all";
  const isPlazaView = view === "plaza" || location.hash === "#plaza";
  const type = params.get("type") || "all";
  const activeRole = params.get("role") || "all";
  const [openSuites, setOpenSuites] = useState<Readonly<Record<CollaborationAdvancedSuiteId, boolean>>>(() => ({
    "crew-planner": false,
    "instant-quote": false,
    "topic-huddle": false,
    "recruitment-plaza": false,
    "security-rbac": false,
  }));
  const viewLabel = (key: keyof typeof views) => bt(views[key], viewsEn[key]);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params); next.delete("cursor");
    if (value === "all" && key !== "status") next.delete(key); else next.set(key, value);
    if (key === "view") next.delete("status");
    setParams(next);
  }
  function clearSingleFilter(key: string) {
    const next = new URLSearchParams(params);
    next.delete(key);
    next.delete("cursor");
    setParams(next);
  }
  function handleSelectQuickMatch(scenario: CollaborationQuickMatchScenario) {
    setParams(applyQuickMatchToSearchParams(params, scenario));
  }
  function handleResetQuickMatch() {
    setParams(clearCollaborationQuickMatchParams(params));
  }
  function handleJumpToSuite(suiteId: CollaborationAdvancedSuiteId, anchorId: string) {
    setOpenSuites((prev) => (prev[suiteId] ? prev : { ...prev, [suiteId]: true }));
    scrollToAnchor(anchorId);
  }
  function handleOpenPlazaView() {
    if (isPlazaView) {
      scrollPlazaViewIntoPlace();
      return;
    }
    change("view", "plaza");
  }
  function handleBrowsePosts() {
    change("view", "all");
  }
  function handleToggleSuite(suiteId: CollaborationAdvancedSuiteId, open: boolean) {
    setOpenSuites((prev) => (prev[suiteId] === open ? prev : { ...prev, [suiteId]: open }));
  }
  const prevIsPlazaViewRef = useRef(false);
  useEffect(() => {
    const enteredPlaza = !prevIsPlazaViewRef.current && isPlazaView;
    prevIsPlazaViewRef.current = isPlazaView;
    if (enteredPlaza) scrollPlazaViewIntoPlace();
  }, [isPlazaView]);
  const visibleViews = userId
    ? Object.entries(views)
    : Object.entries(views).filter(([key]) => key === "all" || key === "plaza");

  const renderSuiteDisclosure = (
    suite: (typeof COLLABORATION_ADVANCED_SUITES)[number],
  ) => (
    <details
      key={suite.id}
      id={suite.anchorId}
      data-testid={`collab-suite-disclosure-${suite.id}`}
      className="collab-suite-disclosure group"
      open={openSuites[suite.id]}
      onToggle={(event) => handleToggleSuite(suite.id, event.currentTarget.open)}
    >
      <summary className="text-left [word-break:keep-all]">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-semibold text-fg">{bt(suite.labelKo, suite.labelEn)}</span>
          <span className="text-xs font-normal text-fg-3">{bt(suite.summaryKo, suite.summaryEn)}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="collab-suite-disclosure__body">
        {suite.id === "crew-planner" ? (
          <CollaborationCrewDivisionPlanner onSelectRoleFilter={(role) => change("role", role)} />
        ) : suite.id === "instant-quote" ? (
          <CollaborationInstantQuoteMatcherSuite onApplyRoleFilter={(role) => change("role", role)} />
        ) : suite.id === "topic-huddle" ? (
          <CollaborationTopicSubteamHuddleSuite />
        ) : (
          <StudioSecurityRbacPanel />
        )}
      </div>
    </details>
  );
  const renderPlazaSuiteRow = (
    suite: (typeof COLLABORATION_ADVANCED_SUITES)[number],
  ) => (
    <button
      key={suite.id}
      type="button"
      data-testid={`collab-suite-jump-${suite.id}`}
      onClick={handleOpenPlazaView}
      className="collab-suite-link text-left [word-break:keep-all]"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-sm font-semibold text-fg">{bt(suite.labelKo, suite.labelEn)}</span>
        <span className="text-xs font-normal text-fg-3">{bt(suite.summaryKo, suite.summaryEn)}</span>
      </span>
      <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-fg-3" />
    </button>
  );
  return <Container size="wide" className="py-8 sm:py-12">
    <SiteContextualSubNav pathnameOverride="/collaborate" className="mb-5" />
    <header className="rounded-2xl border border-line bg-panel p-5 shadow-[inset_0_2px_0_var(--spectrum-pigment-collab)] sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight text-fg [word-break:keep-all] sm:text-3xl">{bt("구인·의뢰", "Gigs & commissions")}</h1>
      <p className="mt-3 max-w-2xl text-sm leading-7 text-fg-2 [word-break:keep-all] sm:text-base">{isPlazaView
        ? bt("구인 광장은 보조 작가나 외주 파트너를 찾는 곳이에요. 대화는 광장 전체 또는 공고에 공개돼요. 팀끼리 작업하려면 내 작업에서 프로젝트의 가상 작업실을 열어요.", "Use the recruiting plaza to find assistants and freelancers. Messages are visible to the plaza or the listing. To work with your team, open the project's virtual studio from My work.")
        : bt("콘티·선화·채색·배경·3D 작업을 함께할 사람을 찾고, 내 작업을 알리는 공고를 올려요. 공고 등록과 지원은 무료예요.", "Find people for storyboards, line art, color, backgrounds and 3D, or post your own availability. Posting and applying are free.")}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/collaborate/new" data-testid="collab-hero-post-btn" className={isPlazaView ? collabButton : collabPrimary}><Plus size={17} aria-hidden="true" />{bt("공고 올리기", "Post a gig")}</Link>
        {isPlazaView ? (
          <button type="button" onClick={handleBrowsePosts} className={collabButton}><Search size={17} aria-hidden="true" />{bt("공고 둘러보기", "Browse posts")}</button>
        ) : (
          <a href="#collaboration-results" className={collabButton}><Search size={17} aria-hidden="true" />{bt("공고 둘러보기", "Browse posts")}</a>
        )}
        <button type="button" data-testid="collab-hero-plaza-btn" onClick={handleOpenPlazaView} className={collabButton}><Compass size={17} aria-hidden="true" />{bt("구인 광장 보기", "Open recruiting plaza")}</button>
      </div>
      <nav aria-label={bt("구인·의뢰 보조 메뉴", "Gigs auxiliary menu")} className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-sm">
        <Link href="/collaborate/positions" className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-2 underline-offset-4 hover:bg-raised hover:text-fg hover:underline">{bt("조건 상세 검색", "Advanced search")}</Link>
        <Link href="/team/recruiting" className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-2 underline-offset-4 hover:bg-raised hover:text-fg hover:underline">{bt("인재·지원 관리", "Talent & applications")}</Link>
        {isPlazaView ? <Link href="/studio" className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-2 underline-offset-4 hover:bg-raised hover:text-fg hover:underline">{bt("프로젝트 작업실 찾기", "Find a project studio")}</Link> : null}
        <Link href="/collaborate/gallery" className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-2 underline-offset-4 hover:bg-raised hover:text-fg hover:underline">{bt("포트폴리오 전시", "Portfolio gallery")}</Link>
        <Link href="/showcase" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-fg-2 underline-offset-4 hover:bg-raised hover:text-fg hover:underline">{bt("창작 갤러리", "Creator gallery")}<ArrowRight size={16} aria-hidden="true" /></Link>
      </nav>
      <p className="mt-3 flex items-center gap-2 text-xs text-fg-3"><ShieldCheck size={15} aria-hidden="true" />{bt("지원 연락처 비공개 · 보수 조건 명시 · 결제 중개 없음", "Application contacts stay private · pay terms required · no payment brokering")}</p>
    </header>
    {isPlazaView ? null : <CollaborationQuickMatchStrip params={params} onSelectScenario={handleSelectQuickMatch} onResetFilters={handleResetQuickMatch} />}
    {isPlazaView ? null : (
      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label={bt("공고 종류", "Post type")}>{categories.map(({ type: category, label, enLabel, description, enDescription, icon: Icon }) => <button key={category} type="button" aria-pressed={type === category} onClick={() => change("type", type === category ? "all" : category)} className={`${collabButton} ${type === category ? "border-accent text-accent" : ""}`}><Icon size={17} aria-hidden="true" />{bt(label, enLabel)}<span className="sr-only"> · {bt(description, enDescription)}</span></button>)}</div>
    )}
    <section id="collaboration-results" className={`${isPlazaView ? "mt-6" : "mt-8"} scroll-mt-24`} aria-label={isPlazaView ? bt("구인·의뢰 보기", "Gigs views") : bt("공고 검색과 필터", "Post search and filters")}>
      {visibleViews.length > 1 ? (
        <div id={VIEW_SWITCH_ID} className={`flex flex-wrap gap-2 ${VIEW_SWITCH_SCROLL_MARGIN}`} role="group" aria-label={bt("협업 보기 전환", "Switch collaboration view")}>
          {visibleViews.map(([key]) => {
            const pressed = key === "plaza" ? isPlazaView : view === key && !isPlazaView;
            return (
              <button key={key} type="button" data-testid={`collab-view-tab-${key}`} aria-pressed={pressed} onClick={() => (key === "plaza" ? handleOpenPlazaView() : change("view", key))} className={`${collabButton} ${pressed ? "border-accent text-accent" : ""}`}>
                {viewLabel(key as keyof typeof views)}
              </button>
            );
          })}
        </div>
      ) : null}
      {isPlazaView ? (
        <div id={PLAZA_VIEW_ID} data-testid="collab-plaza-view" className="mt-3"><div id="plaza"><MmorpgRecruitmentPlazaPanel /></div></div>
      ) : (
        <>
          <div role="group" aria-label={bt("작업 분야로 거르기", "Filter by role")} data-collaboration-role-chips="true" className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-fg-3">{bt("작업 분야", "Role")}</span>
            {PROCESS_ROLE_CHIPS.map((chip) => {
              const selected = activeRole === chip.role;
              return (
                <button key={chip.role} type="button" aria-pressed={selected} data-collab-role-chip={chip.role} onClick={() => change("role", selected && chip.role !== "all" ? "all" : chip.role)} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${selected ? "border-accent bg-accent/15 text-accent" : "border-line bg-canvas text-fg-2 hover:border-accent/50 hover:text-fg"}`}>
                  {bt(chip.labelKo, chip.labelEn)}
                </button>
              );
            })}
          </div>
          <form className="mt-5 flex gap-2" onSubmit={(event) => { event.preventDefault(); change("q", String(new FormData(event.currentTarget).get("q") || "").trim()); }}>
            <label className="min-w-0 flex-1"><span className="sr-only">{bt("공고 검색어", "Post search keyword")}</span><input key={params.get("q") || ""} name="q" type="search" maxLength={100} defaultValue={params.get("q") || ""} placeholder={bt("제목·작업 소개 검색", "Search titles and descriptions")} className={`${collabInput} mt-0`} /></label><button className={collabButton} type="submit"><Search size={17} aria-hidden="true" />{bt("검색", "Search")}</button>
          </form>
          <CollaborationActiveFilterBar params={params} view={view} onClearFilter={clearSingleFilter} />
          <details className="mt-4 rounded-2xl border border-line bg-panel/60 px-4 py-1 open:pb-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>{bt("상세 조건", "Detailed filters")}</span>
              <span className="text-xs font-normal text-fg-3">{bt("작업 분야 · 보수 · 방식 · 상태", "Role · pay · mode · status")}</span>
            </summary>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[
              ["role", "작업 분야", COLLABORATION_ROLES], ["payType", "보수 방식", COLLABORATION_PAY], ["workMode", "작업 방식", COLLABORATION_MODES], ["status", "모집 상태", COLLABORATION_STATUS],
            ].map(([key, label, options]) => <label key={String(key)} className="text-xs font-medium text-fg-2">{bt(String(label), EN_LABELS[String(label)] ?? String(label))}<select aria-label={bt(String(label), EN_LABELS[String(label)] ?? String(label))} className={collabInput} value={params.get(String(key)) || (key === "status" && view === "all" ? "open" : "all")} onChange={(event) => change(String(key), event.target.value)}><option value="all">{bt("전체", "All")}</option>{Object.entries(options).map(([value, text]) => { const roleLabel = String(key) === "role" ? collaborationRoleBilingualLabel(value) : null; return <option key={value} value={value}>{bt(roleLabel ? roleLabel.ko : String(text), roleLabel ? roleLabel.en : (EN_LABELS[String(text)] ?? String(text)))}</option>; })}</select></label>)}</div>
            <div className="mt-3 flex justify-end"><button type="button" onClick={() => setParams({})} className="min-h-11 text-sm text-fg-3 underline underline-offset-4">{bt("필터 초기화", "Reset filters")}</button></div>
          </details>
        </>
      )}
    </section>
    {isPlazaView ? null : view !== "all" && !userId ? <CollabLogin /> : <CollaborationResults key={`${(() => { const base = new URLSearchParams(params); base.delete("cursor"); return base.toString(); })()}:${userId || "guest"}`} params={params} userId={userId} onNext={(cursor) => { const next = new URLSearchParams(params); next.set("cursor", cursor); setParams(next); }} onResetCursor={() => clearSingleFilter("cursor")} />}
    <section aria-labelledby="collaboration-advanced-suites-title" data-testid="collaboration-advanced-suites-hub" className="collab-suite-hub mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="collaboration-advanced-suites-title" className="text-lg font-semibold text-fg [word-break:keep-all]">{bt("협업 도구", "Collaboration tools")}</h2>
          <p className="mt-1 text-xs leading-6 text-fg-3 [word-break:keep-all]">{bt("분업 계산, 견적, 회차별 대화방, 역할별 권한은 필요할 때 펼쳐 봐요. 구인 광장은 광장 보기로 열려요.", "Expand the workload planner, quotes, episode threads and permissions when you need them. The recruiting plaza opens as its own view.")}</p>
        </div>
        <a href="#collaboration-results" className="collab-qm-jump-btn [word-break:keep-all]"><ArrowUp size={14} aria-hidden="true" /><span>{bt("공고 목록으로", "Back to posts")}</span></a>
      </div>
      <nav aria-label={bt("협업 고급 도구 빠른 이동", "Quick jump to collaboration tools")} className="mt-4 flex flex-wrap gap-2">
        {COLLABORATION_ADVANCED_SUITES.map((suite) => (
          <button key={suite.id} type="button" data-testid={suite.id === "recruitment-plaza" ? "collab-suite-nav-recruitment-plaza" : `collab-suite-jump-${suite.id}`} onClick={() => (suite.id === "recruitment-plaza" ? handleOpenPlazaView() : handleJumpToSuite(suite.id, suite.anchorId))} className="collab-qm-jump-btn [word-break:keep-all]">
            <span>{bt(suite.labelKo, suite.labelEn)}</span>
          </button>
        ))}
      </nav>
      <div className="mt-4 space-y-4">
        {COLLABORATION_ADVANCED_SUITES.map((suite) => suite.id === "recruitment-plaza" ? renderPlazaSuiteRow(suite) : renderSuiteDisclosure(suite))}
      </div>
    </section>
    <div className="mt-10 grid gap-5 lg:grid-cols-2"><CollaborationSafety /><section className="rounded-2xl border border-line bg-panel p-5"><h2 className="text-lg font-semibold text-fg">{bt("함께 만든 뒤에", "After you team up")}</h2><p className="mt-3 text-sm leading-7 text-fg-2">{bt("갤러리에서 작업 스타일을 확인하고, 공고에서 범위와 조건을 합의하세요. 지원만으로 스튜디오의 비공개 작업 권한이 생기지는 않아요.", "Check styles in the gallery, agree on scope and terms in posts. Applying doesn't grant private studio access.")}</p><div className="mt-4 flex flex-wrap gap-3"><Link href="/studio" className={collabButton}>{bt("내 작업", "My work")}</Link><Link href="/production" className={collabButton}>{bt("제작 관리", "Production")}</Link><Link href="/market" className={collabButton}>{bt("마켓", "Asset market")}</Link><Link href="/community" className={collabButton}>{bt("커뮤니티", "Community")}</Link><Link href="/opportunities" className={collabButton}>{bt("공모·기회", "Contests")}</Link></div></section></div>
  </Container>;
}
function TemplateLinks() {
  const bt = useBilingual(SCOPE);
  return <div className="flex flex-wrap items-center gap-2">
    <span className="text-xs font-semibold text-fg-3">{bt("작성 예시로 시작", "Start from an example")}</span>
    {templates.map((template) => <Link key={template.kind} href={`/collaborate/new?template=${template.kind}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><PenLine size={14} aria-hidden="true" />{bt(template.label, template.enLabel)}</Link>)}
  </div>;
}
function CollaborationUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  const bt = useBilingual(SCOPE);
  return <section role="alert" aria-labelledby="collaboration-unavailable-title" className="rounded-2xl border border-warn/35 bg-panel p-5 sm:p-6">
    <CloudOff size={28} className="text-warn" aria-hidden="true" />
    <h2 id="collaboration-unavailable-title" className="mt-3 text-lg font-bold text-fg">{bt("공고 목록을 지금 불러올 수 없어요", "Can't load posts right now")}</h2>
    <p className="mt-2 max-w-2xl text-sm leading-7 text-fg-2">{message}</p>
    <div className="mt-5 flex flex-wrap gap-3">
      <button type="button" onClick={onRetry} className={collabPrimary}><RefreshCw size={16} aria-hidden="true" />{bt("다시 불러오기", "Reload")}</button>
      <Link href="/collaborate/gallery" className={collabButton}>{bt("포트폴리오 전시 보기", "Browse portfolios")}</Link>
    </div>
    <div className="mt-6 border-t border-line pt-5">
      <p className="mb-3 text-sm text-fg-2">{bt("기다리는 동안 공고를 미리 써 둘 수 있어요. 로그인하면 이 기기에 초안이 저장되고, 연결되면 올릴 수 있어요.", "Draft a post meanwhile. Signed in, the draft stays on this device until you can publish.")}</p>
      <TemplateLinks />
    </div>
  </section>;
}
function CollaborationResults({
  params,
  userId,
  onNext,
  onResetCursor,
}: {
  params: URLSearchParams;
  userId: string | null;
  onNext: (cursor: string) => void;
  onResetCursor: () => void;
}) {
  const bt = useBilingual(SCOPE);
  const [data, setData] = useState<CollaborationList | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0); const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const query = params.toString();
  const activeCursor = params.get("cursor") || "";
  const appendNextRef = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    const listQuery = new URLSearchParams(query);
    if (listQuery.get("view") === "plaza") listQuery.delete("view");
    const shouldAppend = appendNextRef.current && Boolean(activeCursor);
    appendNextRef.current = false;
    if (shouldAppend) setLoadingMore(true);
    void collaborationClient.list(Object.fromEntries(listQuery), controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      setData((previous) => {
        if (!shouldAppend || !previous) return value;
        const merged = [...new Map([...previous.items, ...value.items].map((item) => [item.id, item])).values()];
        return { ...value, items: merged };
      });
      setError("");
    }).catch(async (reason: unknown) => {
      const message = await getApiErrorMessage(reason, bt("공고를 불러오지 못했어요.", "Couldn't load posts."));
      if (!controller.signal.aborted) setError(message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingMore(false);
    });
    return () => controller.abort();
  }, [activeCursor, query, refresh, bt]);
  async function save(id: string, saved: boolean) {
    if (!userId) { setNotice(bt("로그인 후 공고를 저장할 수 있어요. 상단의 계정 메뉴를 이용해 주세요.", "Sign in to save posts. Use the account menu above.")); return; }
    if (busy) return; setBusy(true);
    try {
      await collaborationClient.save(id, !saved);
      setData((previous) => previous ? {
        ...previous,
        items: previous.items.map((item) => (item.id === id ? { ...item, saved: !saved } : item)),
      } : previous);
      setNotice(saved ? bt("저장을 취소했어요.", "Removed from saved.") : bt("내 계정에 공고를 저장했어요.", "Saved to your account."));
    }
    catch (reason) { setError(await getApiErrorMessage(reason, bt("저장에 실패했어요.", "Save failed."))); }
    finally { setBusy(false); }
  }
  return <section aria-label={bt("공고 목록", "Post list")} aria-busy={!data && !error} className="mt-6">
    {notice && <div className="mb-4"><CollabNotice>{notice}</CollabNotice></div>}
    {error && !data && <CollaborationUnavailable message={error} onRetry={() => { setError(""); setRefresh((value) => value + 1); }} />}
    {error && data && <div className="mb-4"><CollabNotice error>{error}<button type="button" onClick={() => setRefresh((value) => value + 1)} className={`${collabButton} ml-3`}>{bt("다시 불러오기", "Reload")}</button></CollabNotice></div>}
    {!data && !error && <div role="status" aria-label={bt("공고를 불러오는 중", "Loading posts")} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="rounded-2xl border border-line bg-panel p-5" aria-hidden="true">
          <div className="skeleton h-6 w-2/5 rounded-full" />
          <div className="skeleton mt-4 h-5 w-4/5 rounded-lg" />
          <div className="skeleton mt-2 h-5 w-3/5 rounded-lg" />
          <div className="skeleton mt-4 h-4 w-full rounded-lg" />
          <div className="skeleton mt-2 h-4 w-5/6 rounded-lg" />
          <div className="skeleton mt-6 h-4 w-1/3 rounded-lg" />
        </div>
      ))}
    </div>}
    {data && <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-fg-3">
        <p>{bt(`불러온 공고 ${data.items.length}개 · 최신 등록순`, `${data.items.length} loaded posts · newest first`)}</p>
        <div className="flex flex-wrap items-center gap-3">
          {activeCursor ? <button type="button" onClick={onResetCursor} className="inline-flex min-h-11 items-center text-xs font-semibold text-fg-2 underline underline-offset-4 hover:text-fg">{bt("처음 목록으로", "Back to first page")}</button> : null}
          {data.canModerate && <Link href="/collaborate/moderation" className="inline-flex min-h-11 items-center text-accent underline">{bt("신고 검토", "Review reports")}</Link>}
        </div>
      </div>
      {data.items.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.items.map((post) => <CollaborationCard key={post.id} post={post} busy={busy} onSave={() => { void save(post.id, post.saved); }} />)}</div> : <ActionableEmptyState
        icon={UsersRound}
        art="search"
        title={bt("조건에 맞는 공고가 아직 없어요.", "No posts match these filters yet.")}
        description={bt("조건을 바꿔보거나, 첫 동료를 찾는 공고를 직접 등록해 보세요. 선화 보조·배경 의뢰·팀원 모집 작성 예시가 준비되어 있어요.", "Try different filters, or post your own gig to find your first collaborator. Templates for line-art help, background commissions, and team hiring are ready.")}
        primary={{ href: "/collaborate/new", label: bt("첫 공고 작성하기", "Post your first gig") }}
        secondary={{ href: "/collaborate", label: bt("필터 초기화", "Reset filters") }}
      ><TemplateLinks /></ActionableEmptyState>}
      {data.hasMore && data.nextCursor && <div className="mt-6 text-center"><button type="button" disabled={loadingMore} className={collabButton} onClick={() => { appendNextRef.current = true; onNext(data.nextCursor ?? ""); }}>{loadingMore ? bt("불러오는 중…", "Loading…") : bt("다음 공고 보기", "Show more posts")}<ArrowRight size={16} aria-hidden="true" /></button></div>}
    </>}
  </section>;
}
