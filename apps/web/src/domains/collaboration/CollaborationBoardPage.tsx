import { ArrowRight, ArrowUp, BriefcaseBusiness, ChevronDown, CloudOff, Compass, Paintbrush, PenLine, Plus, RefreshCw, Search, ShieldCheck, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS } from "../../../../../packages/core/src/collaboration";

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
import { SHOWCASE_COLLABORATION_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { collaborationClient } from "@/platform/collaboration-client";
import { getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import {
  workflowIllustrationSource,
  workflowIllustrationSources,
} from "@/shared/components/site-experience/workflow-illustration";
import { useApp } from "@/shared/lib/store";

const SCOPE = "domains.collaboration.CollaborationBoardPage";

const categories = [
  { type: "team", label: "팀원 모집", enLabel: "Hire teammates", description: "이야기를 오래 함께 만들 동료", enDescription: "Long-term creative partners", icon: UsersRound },
  { type: "commission", label: "작업 의뢰", enLabel: "Commission work", description: "이번 회차에 필요한 전문 작업", enDescription: "Specialist help for this episode", icon: BriefcaseBusiness },
  { type: "available", label: "작업자 홍보", enLabel: "Promote yourself", description: "나의 작업 스타일과 가능 일정", enDescription: "Your style and availability", icon: Paintbrush },
] as const;
/** 작성 예시로 바로 시작하는 링크. 편집기는 저장된 초안이 없을 때만 예시를 채운다. */
const templates = [
  { kind: "ink", label: "선화 보조 의뢰", enLabel: "Line-art help" },
  { kind: "background", label: "배경 작업 의뢰", enLabel: "Background work" },
  { kind: "team", label: "팀원 모집", enLabel: "Team hiring" },
] as const;
const views = { all: "전체 공고", plaza: "실시간 구인 광장", mine: "내 공고", applied: "지원한 공고", saved: "저장한 공고" } as const;
const viewsEn = { all: "All posts", plaza: "Live sourcing plaza", mine: "My posts", applied: "Applied", saved: "Saved" } as const;

const PROCESS_ROLE_CHIPS = [
  { role: "all", labelKo: "전체", labelEn: "All roles" },
  { role: "ink", labelKo: "선화·펜선", labelEn: "Line art & inking" },
  { role: "color", labelKo: "채색·밑색", labelEn: "Coloring & flats" },
  { role: "background", labelKo: "3D·배경", labelEn: "3D & backgrounds" },
  { role: "story", labelKo: "콘티·스토리", labelEn: "Storyboard & story" },
  { role: "lettering", labelKo: "식자·후보정", labelEn: "Lettering & retouch" },
] as const;

// 작업 분야 이름표는 제작 공정과의 정본 매핑표(production-labels의 COLLABORATION_ROLE_PROCESS_MAP)가 맡는다.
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

export function CollaborationBoardPage() {
  const bt = useBilingual(SCOPE);
  useDocumentTitle(bt("구인·의뢰 · 웹툰을 함께 완성하는 곳", "Gigs & commissions · where webtoons get finished together"));
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "all";
  const isPlazaView = view === "plaza" || location.hash === "#plaza";
  const type = params.get("type") || "all";
  const activeRole = params.get("role") || "all";
  const [binaryLockMode, setBinaryLockMode] = useState<"anchorpoint-perforce" | "diversion-branch" | "rbac-18layer">("anchorpoint-perforce");
  const [proofingMode, setProofingMode] = useState<"syncsketch-ziflow" | "loupe-onionskin" | "smartling-glossary">("syncsketch-ziflow");
  const [openSuites, setOpenSuites] = useState<Readonly<Record<CollaborationAdvancedSuiteId, boolean>>>(() => ({
    "crew-planner": false,
    "instant-quote": false,
    "topic-huddle": false,
    "recruitment-plaza": true,
    "security-rbac": true,
  }));
  const viewLabel = (key: keyof typeof views) => bt(views[key], viewsEn[key]);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params); next.delete("cursor");
    if (value === "all" && key !== "status") next.delete(key); else next.set(key, value);
    if (key === "view") next.delete("status");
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
    if (typeof document !== "undefined") {
      const target = document.getElementById(anchorId);
      if (typeof target?.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
    }
  }
  function handleOpenPlazaView() {
    change("view", "plaza");
    handleJumpToSuite("recruitment-plaza", "collab-suite-plaza");
  }
  function handleToggleSuite(suiteId: CollaborationAdvancedSuiteId, open: boolean) {
    setOpenSuites((prev) => (prev[suiteId] === open ? prev : { ...prev, [suiteId]: open }));
  }
  const prevIsPlazaViewRef = useRef(isPlazaView);
  useEffect(() => {
    const switchedToPlaza = !prevIsPlazaViewRef.current && isPlazaView;
    prevIsPlazaViewRef.current = isPlazaView;
    if (!isPlazaView) return;
    setOpenSuites((prev) => (prev["recruitment-plaza"] ? prev : { ...prev, "recruitment-plaza": true }));
    if (switchedToPlaza && typeof document !== "undefined") {
      const target = document.getElementById("collab-suite-plaza");
      if (typeof target?.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
    }
  }, [isPlazaView]);
  // 게스트에게는 전체 공고와 실시간 구인 광장을 공개 노출하고, 내 공고/지원/저장은 로그인 전용으로 유지한다.
  const visibleViews = userId
    ? Object.entries(views)
    : Object.entries(views).filter(([key]) => key === "all" || key === "plaza");
  const plazaSuite = COLLABORATION_ADVANCED_SUITES.find((suite) => suite.id === "recruitment-plaza");
  const renderSuiteDisclosure = (
    suite: (typeof COLLABORATION_ADVANCED_SUITES)[number],
    index: number,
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
          <span className="tabular-nums text-xs font-bold text-accent">
            {String(index + 1).padStart(2, "0")}
          </span>
          <span className="text-sm font-bold text-fg">
            {bt(suite.labelKo, suite.labelEn)}
          </span>
          <span className="text-xs font-normal text-fg-3">
            {bt(suite.summaryKo, suite.summaryEn)}
          </span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="collab-suite-disclosure__body">
        {suite.id === "crew-planner" ? (
          <CollaborationCrewDivisionPlanner onSelectRoleFilter={(role) => change("role", role)} />
        ) : suite.id === "instant-quote" ? (
          <CollaborationInstantQuoteMatcherSuite onApplyRoleFilter={(role) => change("role", role)} />
        ) : suite.id === "topic-huddle" ? (
          <CollaborationTopicSubteamHuddleSuite />
        ) : suite.id === "recruitment-plaza" ? (
          <MmorpgRecruitmentPlazaPanel />
        ) : (
          <StudioSecurityRbacPanel />
        )}
      </div>
    </details>
  );
  return <Container size="wide" className="py-8 sm:py-12">
    <SiteContextualSubNav pathnameOverride="/collaborate" className="mb-5" />
    <header className="relative isolate overflow-hidden rounded-3xl border border-accent/25 bg-[oklch(0.09_0.025_265)] p-6 sm:p-10">
      {/* 첫 화면 무대 — 작업 카드 인계 장면(워크플로 아트)을 배경으로 깔고 전경을 종속시킨다.
          스크림은 공용 헤더 배너와 같은 남색 문법이다. */}
      <div aria-hidden="true" className="absolute inset-0">
        <img
          src={workflowIllustrationSource("collaborate", 960)}
          srcSet={workflowIllustrationSources("collaborate")}
          sizes="(max-width: 768px) 100vw, 1240px"
          alt=""
          decoding="async"
          draggable={false}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: "50% 30%" }}
        />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,oklch(0.09_0.025_265/0.95)_0%,oklch(0.09_0.025_265/0.82)_38%,oklch(0.09_0.025_265/0.45)_68%,oklch(0.09_0.025_265/0.22)_100%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(78deg,oklch(0.09_0.025_265/0.45)_0%,transparent_58%)]" />
      </div>
      <div className="relative">
      <p className="text-xs font-semibold text-white/80">{bt("팀원 모집·협업", "Team hiring & collaboration")}</p>
      <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-5xl">{bt("다음 회차, 함께 완성할 사람을 찾으세요", "Find the person to finish the next episode with")}</h1>
      <p className="mt-4 max-w-2xl text-base leading-8 text-white/80">{bt("콘티부터 선화·채색·배경·3D까지. 팀원 모집, 보조 작업 의뢰, 작업자 포트폴리오를 한곳에서 연결해요. 공고 등록과 지원은 무료예요.", "From storyboards to line art, color, backgrounds, and 3D. Hire teammates, commission work, and browse portfolios in one place. Posting and applying are free.")}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/collaborate/new" className={collabPrimary}><Plus size={17} aria-hidden="true" />{bt("모집 글 올리기", "Post a gig")}</Link>
        <button type="button" data-testid="collab-hero-plaza-btn" onClick={handleOpenPlazaView} className={collabButton}><Compass size={17} aria-hidden="true" />{bt("실시간 글로벌 광장 입장", "Enter global sourcing plaza")}</button>
        <a href="#collaboration-results" className={collabButton}><Search size={17} aria-hidden="true" />{bt("공고 둘러보기", "Browse posts")}</a>
      </div>
      <nav aria-label={bt("구인·의뢰 보조 메뉴", "Gigs auxiliary menu")} className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <Link href="/collaborate/positions" className="min-h-11 content-center font-semibold text-accent underline-offset-4 hover:underline">{bt("조건 상세 검색", "Advanced search")}</Link>
        <Link href="/team/recruiting" className="min-h-11 content-center font-semibold text-white/75 underline-offset-4 hover:text-white hover:underline">{bt("인재·지원 관리", "Talent & applications")}</Link>
        <Link href="/collaborate/gallery" className="min-h-11 content-center font-semibold text-white/75 underline-offset-4 hover:text-white hover:underline">{bt("포트폴리오 전시", "Portfolio gallery")}</Link>
        <Link href="/showcase" className="inline-flex min-h-11 items-center gap-1 font-semibold text-white/75 underline-offset-4 hover:text-white hover:underline">{bt("창작 갤러리", "Creator gallery")}<ArrowRight size={16} aria-hidden="true" /></Link>
      </nav>
      <p className="mt-5 flex items-center gap-2 text-xs text-white/85"><ShieldCheck size={15} aria-hidden="true" />{bt("지원 연락처 비공개 · 보수 조건 명시 · 결제 중개 없음", "Application contacts stay private · pay terms required · no payment brokering")}</p>
      </div>
    </header>
    <CollaborationQuickMatchStrip
      params={params}
      onSelectScenario={handleSelectQuickMatch}
      onResetFilters={handleResetQuickMatch}
    />
    <div className="mt-6 grid gap-3 sm:grid-cols-3">{categories.map(({ type: category, label, enLabel, description, enDescription, icon: Icon }) => <button key={category} type="button" aria-pressed={type === category} onClick={() => change("type", type === category ? "all" : category)} className={`flex min-h-24 items-center gap-4 rounded-2xl border p-5 text-left transition-colors ${type === category ? "border-accent bg-accent/10" : "border-line bg-panel hover:border-accent/50"}`}><Icon size={25} className="shrink-0 text-accent" aria-hidden="true" /><span className="font-semibold text-fg">{bt(label, enLabel)}<span className="mt-1 block text-xs font-normal text-fg-3">{bt(description, enDescription)}</span></span></button>)}</div>
    <section id="collaboration-results" className="mt-8 scroll-mt-24" aria-label={bt("공고 검색과 필터", "Post search and filters")}>
      {visibleViews.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={bt("협업 보기 전환", "Switch collaboration view")}>
          {visibleViews.map(([key]) => {
            const pressed = key === "plaza" ? isPlazaView : view === key && !isPlazaView;
            return (
              <button
                key={key}
                type="button"
                data-testid={`collab-view-tab-${key}`}
                aria-pressed={pressed}
                onClick={() => (key === "plaza" ? handleOpenPlazaView() : change("view", key))}
                className={`${collabButton} ${pressed ? "border-accent text-accent" : ""}`}
              >
                {viewLabel(key as keyof typeof views)}
              </button>
            );
          })}
        </div>
      ) : null}
      {isPlazaView ? (
        <div
          id="plaza"
          data-testid="collab-plaza-focus-banner"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/40 bg-accent-soft/50 px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <span className="font-semibold">
            {bt(
              "실시간 글로벌 인력 소싱 광장 모드가 열렸어요. 아래 2D 아바타 광장에서 동남아·글로벌 어시와 바로 매칭해 보세요.",
              "Global sourcing plaza mode is active. Match with nearby studios and remote assistants in the 2D plaza below.",
            )}
          </span>
          <button
            type="button"
            onClick={() => handleJumpToSuite("recruitment-plaza", "collab-suite-plaza")}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 font-semibold text-on-accent sm:min-h-8"
          >
            {bt("광장 패드로 이동", "Jump to plaza floor")}
          </button>
        </div>
      ) : null}
      {isPlazaView && plazaSuite ? (
        <div className="mt-4">{renderSuiteDisclosure(plazaSuite, 0)}</div>
      ) : null}
      <div
        role="group"
        aria-label={bt("웹툰 공정별 어시스턴트·파트너 원클릭 필터", "Webtoon stage assistant & partner quick filter")}
        data-collaboration-role-chips="true"
        className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel/70 p-3"
      >
        <span className="mr-1 text-xs font-semibold text-fg-3">
          {bt("공정별 빠른 필터:", "Stage role filter:")}
        </span>
        {PROCESS_ROLE_CHIPS.map((chip) => {
          const selected = activeRole === chip.role;
          return (
            <button
              key={chip.role}
              type="button"
              aria-pressed={selected}
              data-collab-role-chip={chip.role}
              onClick={() => change("role", selected && chip.role !== "all" ? "all" : chip.role)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                selected
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-canvas text-fg-2 hover:border-accent/50 hover:text-fg"
              }`}
            >
              {bt(chip.labelKo, chip.labelEn)}
            </button>
          );
        })}
      </div>
      <form className="mt-5 flex gap-2" onSubmit={(event) => { event.preventDefault(); change("q", String(new FormData(event.currentTarget).get("q") || "").trim()); }}>
        <label className="min-w-0 flex-1"><span className="sr-only">{bt("공고 검색어", "Post search keyword")}</span><input key={params.get("q") || ""} name="q" type="search" maxLength={100} defaultValue={params.get("q") || ""} placeholder={bt("제목·작업 소개를 한글로 검색하세요", "Search titles and descriptions")} className={`${collabInput} mt-0`} /></label><button className={collabButton} type="submit"><Search size={17} aria-hidden="true" />{bt("검색", "Search")}</button>
      </form>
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
    </section>
    {view !== "all" && view !== "plaza" && !userId ? <CollabLogin /> : <CollaborationResults key={`${params.toString()}:${userId || "guest"}`} params={params} userId={userId} onNext={(cursor) => { const next = new URLSearchParams(params); next.set("cursor", cursor); setParams(next); }} />}
    <details className="mt-8 rounded-2xl border border-line bg-panel/60 px-4 py-1 open:pb-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
        <span>{bt("협업 버전·검수 방식 안내", "Version control & review guide")}</span>
        <span className="text-xs font-normal text-fg-3">{bt("원본 잠금 · 권한 분리 · 수정 확인", "File lock · role access · review")}</span>
      </summary>
      <section
        data-testid="collaborate-rea-interactive-vcs-sla-bar"
        aria-label={bt("공동작업 잠금·검수·용어집 구성 미리보기", "Collaboration Lock, Proofing & Glossary Configuration Preview")}
        className="mt-2 border-t border-line/70 pt-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("바이너리 잠금 및 VCS 모드", "Binary Lock & VCS Mode")}>
            <span className="font-semibold text-fg-2">{bt("파일·레이어 관리:", "File & layer lock:")}</span>
            {([
              { id: "anchorpoint-perforce", ko: "원본 파일(.clip·.psd·.blend) 단독 잠금", en: "Exclusive source file lock (.clip/.psd/.blend)" },
              { id: "diversion-branch", ko: "작업자별 클라우드 스냅샷 분기", en: "Per-artist cloud snapshot branch" },
              { id: "rbac-18layer", ko: "직무별 레이어 편집 권한 분리", en: "Role-based layer editing permissions" },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`collaborate-rea-vcs-${item.id}`}
                aria-pressed={binaryLockMode === item.id}
                onClick={() => setBinaryLockMode(item.id)}
                className={`inline-flex min-h-11 min-w-11 items-center rounded-xl px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  binaryLockMode === item.id
                    ? "bg-accent text-on-accent"
                    : "border border-line bg-canvas text-fg-2 hover:border-accent/45"
                }`}
              >
                {bt(item.ko, item.en)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("검수 및 다국어 용어집 게이트", "Proofing & Glossary Gate")}>
            <span className="font-semibold text-fg-2">{bt("검수·용어집:", "Review & glossary:")}</span>
            {([
              { id: "syncsketch-ziflow", ko: "컷별 수정 지시·승인 확인", en: "Per-panel redline & approval check" },
              { id: "loupe-onionskin", ko: "전·후 레이어 겹쳐보기 비교", en: "Before/after onion-skin comparison" },
              { id: "smartling-glossary", ko: "다국어 고유명사 용어집 고정", en: "Multilingual glossary lock" },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`collaborate-rea-proofing-${item.id}`}
                aria-pressed={proofingMode === item.id}
                onClick={() => setProofingMode(item.id)}
                className={`inline-flex min-h-11 min-w-11 items-center rounded-xl px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  proofingMode === item.id
                    ? "bg-accent text-on-accent"
                    : "border border-line bg-canvas text-fg-2 hover:border-accent/45"
                }`}
              >
                {bt(item.ko, item.en)}
              </button>
            ))}
          </div>
        </div>
        <p data-testid="collaborate-rea-active-vcs-summary" className="mt-2.5 text-[11px] font-medium text-fg-2">
          {bt(
            `구성 미리보기: ${binaryLockMode === "anchorpoint-perforce" ? "대용량 원본 파일 단독 잠금" : binaryLockMode === "diversion-branch" ? "작업자별 스냅샷 분기·병합" : "세부 직무별 레이어 편집 권한 분리"} · ${proofingMode === "syncsketch-ziflow" ? "컷별 수정 지시 및 승인 확인" : proofingMode === "loupe-onionskin" ? "전·후 레이어 비교 검수" : "다국어 세계관 고유명사 용어집 고정"} · 실제 편집 권한은 프로젝트의 계정·직군·공정 정책을 따라요.`,
            `Configuration preview: ${binaryLockMode} + ${proofingMode} · Editing access follows the project's account, role and stage policies.`,
          )}
        </p>
      </section>
    </details>
    <div
      data-testid="collaborate-rea-tracks"
      className="mt-5 grid gap-2.5 sm:grid-cols-3"
    >
      {SHOWCASE_COLLABORATION_TRACKS.map((track) => {
        const cleanBadge = track.id === "portfolio-curation"
          ? bt("포트폴리오", "Portfolio")
          : track.id === "team-recruiting"
            ? bt("구인·팀 매칭", "Jobs & matching")
            : bt("공모·피칭", "Contests & pitch");
        return (
          <Link
            key={track.id}
            href={track.route}
            className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-panel/70 px-4 py-3 text-left transition-colors hover:border-accent/50"
          >
            <div className="min-w-0">
              <span className="inline-block rounded bg-raised px-1.5 py-0.5 text-[11px] font-semibold text-fg-2">
                {cleanBadge}
              </span>
              <p className="mt-1 truncate text-xs font-semibold text-fg">{track.label}</p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-accent">{track.ctaLabel} →</span>
          </Link>
        );
      })}
    </div>
    <section
      aria-labelledby="collaboration-advanced-suites-title"
      data-testid="collaboration-advanced-suites-hub"
      className="collab-suite-hub mt-10"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-accent [word-break:keep-all]">
            {bt("고급 협업·운영 도구", "Advanced collaboration & ops tools")}
          </p>
          <h2
            id="collaboration-advanced-suites-title"
            className="mt-1 text-lg font-bold text-fg [word-break:keep-all]"
          >
            {bt("필요한 도구만 펼쳐서 바로 이동하세요", "Expand only the tools you need")}
          </h2>
          <p className="mt-1 text-xs leading-6 text-fg-3 [word-break:keep-all]">
            {bt(
              "분업 계산기·견적·토픽 허들은 필요할 때 펼쳐 보고, 실시간 구인 광장과 권한 관리는 바로 조작할 수 있어요.",
              "Open crew, quote, and huddle planners on demand; live recruitment and RBAC controls stay ready below.",
            )}
          </p>
        </div>
        <a
          href="#collaboration-results"
          className="collab-qm-jump-btn [word-break:keep-all]"
        >
          <ArrowUp size={14} aria-hidden="true" />
          <span>{bt("공고 목록으로", "Back to posts")}</span>
        </a>
      </div>

      <nav
        aria-label={bt("협업 고급 도구 빠른 이동", "Quick jump to collaboration tools")}
        className="mt-4 flex flex-wrap gap-2"
      >
        {COLLABORATION_ADVANCED_SUITES.map((suite, index) => (
          <button
            key={suite.id}
            type="button"
            data-testid={`collab-suite-jump-${suite.id}`}
            onClick={() => handleJumpToSuite(suite.id, suite.anchorId)}
            className="collab-qm-jump-btn [word-break:keep-all]"
          >
            <span className="tabular-nums text-[11px] text-fg-3">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span>{bt(suite.labelKo, suite.labelEn)}</span>
          </button>
        ))}
      </nav>

      <div className="mt-4 space-y-4">
        {COLLABORATION_ADVANCED_SUITES.filter(
          (suite) => !(isPlazaView && suite.id === "recruitment-plaza"),
        ).map((suite, index) => renderSuiteDisclosure(suite, isPlazaView ? index + 1 : index))}
      </div>
    </section>
    <div className="mt-10 grid gap-5 lg:grid-cols-2"><CollaborationSafety /><section className="rounded-2xl border border-line bg-panel p-5"><p className="text-xs font-semibold text-accent">{bt("협업에서 제작까지", "From collaboration to production")}</p><h2 className="mt-2 text-lg font-semibold text-fg">{bt("동료를 만나고, 내 작업으로 이어가세요", "Meet collaborators, keep building your own work")}</h2><p className="mt-3 text-sm leading-7 text-fg-2">{bt("갤러리에서 작업 스타일을 확인하고, 공고에서 범위와 조건을 합의하세요. 지원만으로 스튜디오의 비공개 작업 권한이 생기지는 않아요.", "Check styles in the gallery, agree on scope and terms in posts. Applying doesn't grant private studio access.")}</p><div className="mt-4 flex flex-wrap gap-3"><Link href="/studio" className={collabButton}>{bt("내 작업", "My work")}</Link><Link href="/production" className={collabButton}>{bt("제작 관리", "Production")}</Link><Link href="/market" className={collabButton}>{bt("마켓", "Asset market")}</Link><Link href="/community" className={collabButton}>{bt("커뮤니티", "Community")}</Link></div></section></div>
  </Container>;
}
function TemplateLinks() {
  const bt = useBilingual(SCOPE);
  return <div className="flex flex-wrap items-center gap-2">
    <span className="text-xs font-semibold text-fg-3">{bt("작성 예시로 시작", "Start from an example")}</span>
    {templates.map((template) => <Link key={template.kind} href={`/collaborate/new?template=${template.kind}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><PenLine size={14} aria-hidden="true" />{bt(template.label, template.enLabel)}</Link>)}
  </div>;
}
/** 목록을 불러오지 못했을 때: 이유와 재시도, 그리고 기다리는 동안 할 수 있는 일을 함께 보여 준다. */
function CollaborationUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  const bt = useBilingual(SCOPE);
  return <section role="alert" aria-labelledby="collaboration-unavailable-title" className="rounded-3xl border border-warn/35 bg-gradient-to-br from-warn/10 via-panel to-panel p-6 sm:p-8">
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
function CollaborationResults({ params, userId, onNext }: { params: URLSearchParams; userId: string | null; onNext: (cursor: string) => void }) {
  const bt = useBilingual(SCOPE);
  const [data, setData] = useState<CollaborationList | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0); const [busy, setBusy] = useState(false);
  const query = params.toString();
  useEffect(() => {
    const controller = new AbortController();
    const listQuery = new URLSearchParams(query);
    if (listQuery.get("view") === "plaza") listQuery.delete("view");
    void collaborationClient.list(Object.fromEntries(listQuery), controller.signal).then((value) => { if (!controller.signal.aborted) { setData(value); setError(""); } }).catch(async (reason: unknown) => { const message = await getApiErrorMessage(reason, bt("공고를 불러오지 못했어요.", "Couldn't load posts.")); if (!controller.signal.aborted) setError(message); });
    return () => controller.abort();
  }, [query, refresh, bt]);
  async function save(id: string, saved: boolean) {
    if (!userId) { setNotice(bt("로그인 후 공고를 저장할 수 있어요. 상단의 계정 메뉴를 이용해 주세요.", "Sign in to save posts. Use the account menu above.")); return; }
    if (busy) return; setBusy(true);
    try { await collaborationClient.save(id, !saved); setRefresh((value) => value + 1); setNotice(saved ? bt("저장을 취소했어요.", "Removed from saved.") : bt("내 계정에 공고를 저장했어요.", "Saved to your account.")); }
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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-fg-3"><p>{bt(`이 페이지의 공고 ${data.items.length}개 · 최신 등록순`, `${data.items.length} posts on this page · newest first`)}</p>{data.canModerate && <Link href="/collaborate/moderation" className="text-accent underline">{bt("신고 검토", "Review reports")}</Link>}</div>
      {data.items.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.items.map((post) => <CollaborationCard key={post.id} post={post} busy={busy} onSave={() => { void save(post.id, post.saved); }} />)}</div> : <ActionableEmptyState
        icon={UsersRound}
        art="search"
        title={bt("조건에 맞는 공고가 아직 없어요.", "No posts match these filters yet.")}
        description={bt("조건을 바꿔보거나, 첫 동료를 찾는 공고를 직접 등록해 보세요. 선화 보조·배경 의뢰·팀원 모집 작성 예시가 준비되어 있어요.", "Try different filters, or post your own gig to find your first collaborator. Templates for line-art help, background commissions, and team hiring are ready.")}
        primary={{ href: "/collaborate/new", label: bt("첫 공고 작성하기", "Post your first gig") }}
        secondary={{ href: "/collaborate", label: bt("필터 초기화", "Reset filters") }}
      ><TemplateLinks /></ActionableEmptyState>}
      {data.hasMore && data.nextCursor && <div className="mt-6 text-center"><button type="button" className={collabButton} onClick={() => onNext(data.nextCursor ?? "")}>{bt("다음 공고 보기", "Show more posts")}<ArrowRight size={16} aria-hidden="true" /></button></div>}
    </>}
  </section>;
}
