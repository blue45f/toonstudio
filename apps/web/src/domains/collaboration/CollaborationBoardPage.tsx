import { ArrowRight, ArrowUp, Bookmark, Check, ChevronDown, Compass, FileText, Handshake, LayoutList, Megaphone, Paintbrush, PenLine, Plus, RefreshCw, Search, Send, ShieldCheck, SlidersHorizontal, Table2, UsersRound, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { CSSProperties } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS, collaborationDeadline } from "@toonstudio/contracts/collaboration";

import { CollaborationActiveFilterBar } from "./CollaborationActiveFilterBar";
import { CollaborationCrewDivisionPlanner } from "./CollaborationCrewDivisionPlanner";
import { CollaborationInstantQuoteMatcherSuite } from "./CollaborationInstantQuoteMatcherSuite";
import { CollaborationMarketVisualBar } from "./CollaborationMarketVisualBar";
import { JobTile } from "./JobTile";
import { CollaborationQuickMatchStrip } from "./CollaborationQuickMatchStrip";
import { CollaborationTopicSubteamHuddleSuite } from "./CollaborationTopicSubteamHuddleSuite";
import { CollaborationVisualHeroStrip } from "./CollaborationVisualHeroStrip";
import { CollaborationWorkflowCards } from "./CollaborationWorkflowCards";
import { MmorpgRecruitmentPlazaPanel } from "./hiring/MmorpgRecruitmentPlazaPanel";
import { StudioSecurityRbacPanel } from "./StudioSecurityRbacPanel";
import {
  COLLABORATION_ADVANCED_SUITES,
  applyQuickMatchToSearchParams,
  clearCollaborationQuickMatchParams,
  type CollaborationAdvancedSuiteId,
  type CollaborationQuickMatchScenario,
} from "./collaboration-quick-match";
import { CollaborationCard, CollaborationRow, CollaborationSafety, CollabLogin, CollabNotice, collabButton, collabInput } from "./collaboration-ui";
import { collaborationRoleBilingualLabel } from "../creator/public/production-labels";

import type { CollaborationList, CollaborationPost } from "@toonstudio/contracts/collaboration";

import Link from "@/shared/navigation/router-link";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { collaborationClient } from "@/platform/collaboration-client";
import { getApiErrorMessage } from "@/platform/api";
import { Container } from "@/shared/components/section";
import { HorizontalScrollRail } from "@/shared/components/HorizontalScrollRail";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid } from "@/shared/components/scene/PictureTile";
import { SCENE_NARROW } from "@/shared/components/scene/scene-breakpoint";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useApp } from "@/shared/lib/store";
import {
  useStudioUiExperienceLevel,
  type StudioUiExperienceLevel,
} from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";

const SCOPE = "domains.collaboration.CollaborationBoardPage";

const categories = [
  { type: "team", label: "팀원 모집", enLabel: "Hire teammates", icon: UsersRound, scene: "crew" },
  { type: "commission", label: "작업 의뢰", enLabel: "Commission work", icon: Handshake, scene: "baton" },
  { type: "available", label: "작업자 홍보", enLabel: "Promote yourself", icon: Megaphone, scene: "brushes" },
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
// 필터 시트의 분야 칩: 공정 칩 다섯 + 나머지 분야(러프·밑색·3D 모델·모션·기타). 분야 선택은 이 칩 한 곳이다.
const ROLE_FILTER_CHIPS: readonly { readonly role: string; readonly labelKo: string; readonly labelEn: string }[] = [
  ...PROCESS_ROLE_CHIPS,
  ...Object.entries(COLLABORATION_ROLES)
    .filter(([role]) => !PROCESS_ROLE_CHIPS.some((chip) => chip.role === role))
    .map(([role, text]) => {
      const label = collaborationRoleBilingualLabel(role);
      return { role, labelKo: label?.ko ?? text, labelEn: label?.en ?? text };
    }),
];

const VIEW_ICONS = { all: LayoutList, plaza: Compass, mine: FileText, applied: Send, saved: Bookmark } as const;
const VIEW_SCENES = { all: "pinboard", plaza: "gathering", mine: "flyers", applied: "mail", saved: "shells" } as const satisfies Record<keyof typeof VIEW_ICONS, SceneId>;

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

const isBoardView = (value: string): value is keyof typeof views => value in views;

const VIEW_SWITCH_ID = "collab-view-switch";
const PLAZA_VIEW_ID = "collab-suite-plaza";
const LIST_ID = "collaboration-list";
const FILTER_SHEET_ID = "collab-filter-sheet";
const VIEW_SWITCH_SCROLL_MARGIN = "scroll-mt-3";
const DISCLOSURE_SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-sm font-semibold text-fg-2 transition-[color] duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden";
const DISCLOSURE_CHEVRON_CLASS =
  "shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none";
const ADVANCED_SUITE_HUB_ANCHORS = new Set([
  "collaboration-advanced-suites-hub",
  "collaboration-advanced-suites-title",
  "collab-advanced-tools",
]);
/** 불러오기가 이 시간 안에 끝나지 않으면 골격을 멈추고 실패 상태로 바꾼다. */
export const COLLABORATION_LIST_TIMEOUT_MS = 8000;

function resolveTargetedAdvancedSuite(
  hash: string,
  params: URLSearchParams,
): { readonly openHub: boolean; readonly suiteId: CollaborationAdvancedSuiteId | null } {
  const normalizedHash = hash.replace(/^#/, "").trim().toLowerCase();
  const requestedParam = (params.get("suite") || params.get("tool") || "").trim().toLowerCase();
  for (const candidate of [normalizedHash, requestedParam]) {
    if (!candidate) continue;
    const matched = COLLABORATION_ADVANCED_SUITES.find(
      (suite) =>
        suite.id !== "recruitment-plaza" &&
        (suite.id.toLowerCase() === candidate || suite.anchorId.toLowerCase() === candidate),
    );
    if (matched) return { openHub: true, suiteId: matched.id };
    if (ADVANCED_SUITE_HUB_ANCHORS.has(candidate)) return { openHub: true, suiteId: null };
  }
  return { openHub: false, suiteId: null };
}
const FILTER_KEYS = ["role", "payType", "workMode", "status"] as const;
// 골격의 빛 지나감은 세 번만(약 6.6초) 돌고 멈춘다. 입력 없이 끝없이 도는 움직임을 두지 않는다(그 뒤로도 회색 골격은 불러오는 동안 남는다).
const SKELETON_STYLE = { "--animate-shimmer": "shimmer 2.2s cubic-bezier(0.4, 0, 0.2, 1) 3" } as CSSProperties;

// 진입 스크롤은 보기 전환 줄을 사이트 머리 바로 아래(0.75rem)에 세운다. 전역 규칙
// `[data-site-experience] #main-content [id]`가 scroll-margin-top을 머리 높이 + 20px로 덮으므로 인라인으로 이긴다.
const VIEW_SWITCH_STYLE: CSSProperties = { scrollMarginTop: "0.75rem" };
// 광장 작업대 높이 식의 --plaza-top-offset = 위 여백(0.75rem) + 보기 줄(2.75rem + 안 보이는 아래 선 1px) + 광장 위 간격(0.75rem).
const PLAZA_VIEW_STYLE = { "--plaza-top-offset": "calc(4.25rem + 1px)" } as CSSProperties;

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
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [compare, setCompare] = useState(false);
  const narrow = useMediaQuery(SCENE_NARROW);
  function setParams(next: URLSearchParams) {
    const hash = location.hash === "#plaza" && next.get("view") !== "plaza" ? "" : location.hash;
    navigate({ pathname: location.pathname, search: next.toString(), hash }, { state: location.state });
  }
  const view = params.get("view") || "all";
  const isPlazaView = view === "plaza" || location.hash === "#plaza";
  const type = params.get("type") || "all";
  const activeRole = params.get("role") || "all";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFilterFocus = useRef<HTMLButtonElement | null>(null);
  const filterSheetRef = useRef<HTMLDivElement>(null);
  const filterSheetTitleId = useId();
  const activeFilterCount = FILTER_KEYS.filter((key) => { const value = params.get(key); return Boolean(value && value !== "all"); }).length;
  const suiteTarget = resolveTargetedAdvancedSuite(location.hash, params);
  const toolsContextKey = `${experienceLevel}:${suiteTarget.openHub ? "1" : "0"}:${suiteTarget.suiteId ?? ""}`;
  const [toolsToggleOverride, setToolsToggleOverride] = useState<{
    readonly contextKey: string;
    readonly open: boolean;
  } | null>(null);
  const advancedToolsOpen =
    toolsToggleOverride && toolsToggleOverride.contextKey === toolsContextKey
      ? toolsToggleOverride.open
      : isExpert || suiteTarget.openHub;
  const [suiteOverrides, setSuiteOverrides] = useState<{
    readonly targetId: CollaborationAdvancedSuiteId | null;
    readonly map: Partial<Readonly<Record<CollaborationAdvancedSuiteId, boolean>>>;
  }>(() => ({ targetId: suiteTarget.suiteId, map: {} }));
  const isSuiteOpen = (suiteId: CollaborationAdvancedSuiteId): boolean => {
    if (suiteOverrides.targetId === suiteTarget.suiteId && typeof suiteOverrides.map[suiteId] === "boolean") {
      return suiteOverrides.map[suiteId];
    }
    return suiteTarget.suiteId === suiteId;
  };
  const viewLabel = (key: keyof typeof views) => bt(views[key], viewsEn[key]);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params); next.delete("cursor");
    if (!value || (value === "all" && key !== "status")) next.delete(key);
    else next.set(key, value);
    if (key === "view") next.delete("status");
    setParams(next);
  }
  function clearSingleFilter(key: string) {
    const next = new URLSearchParams(params);
    next.delete(key);
    next.delete("cursor");
    setParams(next);
  }
  // 폰에서는 필터 단추가 공고 보기 목록 안에 있다. 닫으면 연 단추로 초점을 돌려준다.
  function closeFilters() {
    // 닫힌 DOM이 커밋된 뒤 실제로 열었던 단추로 돌아간다.
    restoreFilterFocus.current = filterButtonRef.current ?? document.getElementById(VIEW_SWITCH_ID)?.querySelector("button") ?? null;
    setFiltersOpen(false);
  }
  function handleSelectQuickMatch(scenario: CollaborationQuickMatchScenario) {
    setParams(applyQuickMatchToSearchParams(params, scenario));
  }
  function handleResetQuickMatch() {
    setParams(clearCollaborationQuickMatchParams(params));
  }
  function handleOpenPlazaView() {
    if (isPlazaView) {
      scrollPlazaViewIntoPlace();
      return;
    }
    change("view", "plaza");
  }
  function handleToggleSuite(suiteId: CollaborationAdvancedSuiteId, open: boolean) {
    setSuiteOverrides((prev) => {
      const baseMap = prev.targetId === suiteTarget.suiteId ? prev.map : {};
      if (baseMap[suiteId] === open) return prev;
      return { targetId: suiteTarget.suiteId, map: { ...baseMap, [suiteId]: open } };
    });
  }
  // 필터 시트의 첫 초점과 Escape, 닫힌 뒤 복원을 같은 레이아웃 커밋에서 처리한다.
  useLayoutEffect(() => {
    if (!filtersOpen) {
      const target = restoreFilterFocus.current;
      restoreFilterFocus.current = null;
      // 이동으로 단추가 사라졌거나 사용자가 다른 조작에 초점을 두었다면 빼앗지 않는다.
      if (target?.isConnected && (document.activeElement === document.body || document.activeElement === target)) target.focus();
      return;
    }
    restoreFilterFocus.current = null;
    const sheet = filterSheetRef.current;
    if (!sheet) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      closeFilters();
    };
    sheet.addEventListener("keydown", handleKeyDown);
    // 첫 초점을 받는 순간부터 Escape가 작동해야 한다.
    sheet.focus();
    return () => sheet.removeEventListener("keydown", handleKeyDown);
  }, [filtersOpen]);
  const prevIsPlazaViewRef = useRef(false);
  useEffect(() => {
    const enteredPlaza = !prevIsPlazaViewRef.current && isPlazaView;
    prevIsPlazaViewRef.current = isPlazaView;
    if (enteredPlaza) scrollPlazaViewIntoPlace();
  }, [isPlazaView]);
  // 볼 공고와 종류를 한 목록에서 고른다. 고른 종류를 다시 누르면 풀린다.
  const activeCategory = isPlazaView ? undefined : categories.find((category) => category.type === type);
  const activeView = isPlazaView ? "plaza" : isBoardView(view) ? view : "all";
  const viewText = activeCategory
    ? [...(activeView === "all" ? [] : [viewLabel(activeView)]), bt(activeCategory.label, activeCategory.enLabel)].join(" · ")
    : viewLabel(activeView);
  function browseAll() {
    const next = new URLSearchParams(params);
    for (const key of ["view", "type", "cursor", ...(view === "all" ? [] : ["status"])]) next.delete(key);
    setParams(next);
  }
  function chooseCategory(category: string) {
    const next = new URLSearchParams(params); next.delete("cursor");
    if (isPlazaView) next.delete("view");
    if (activeCategory?.type === category) next.delete("type");
    else next.set("type", category);
    setParams(next);
  }
  const filterInMenu = narrow && !isPlazaView;
  const viewItems: MoreItem[] = [
    { id: "all", label: viewLabel("all"), icon: VIEW_ICONS.all, scene: VIEW_SCENES.all, active: activeView === "all" && !activeCategory, onSelect: browseAll },
    ...categories.map((category) => ({
      id: category.type, label: bt(category.label, category.enLabel), icon: category.icon, scene: category.scene,
      active: activeCategory?.type === category.type, onSelect: () => chooseCategory(category.type),
    })),
    { id: "plaza", label: viewLabel("plaza"), icon: VIEW_ICONS.plaza, scene: VIEW_SCENES.plaza, active: isPlazaView, onSelect: handleOpenPlazaView },
    ...(userId ? (["mine", "applied", "saved"] as const).map((key) => ({
      id: key, label: viewLabel(key), icon: VIEW_ICONS[key], scene: VIEW_SCENES[key], active: activeView === key, onSelect: () => change("view", key),
    })) : []),
    // 폰은 단추 하나로 모은다. 고른 조건은 검색 칸 아래 표식으로 따로 보인다.
    ...(filterInMenu ? [{
      id: "filter", label: activeFilterCount > 0 ? `${bt("필터", "Filters")} ${activeFilterCount}` : bt("필터", "Filters"),
      icon: SlidersHorizontal, active: filtersOpen, opensPanel: true, onSelect: () => (filtersOpen ? closeFilters() : setFiltersOpen(true)),
    }] : []),
  ];

  const renderSuiteDisclosure = (
    suite: (typeof COLLABORATION_ADVANCED_SUITES)[number],
  ) => {
    const isOpen = isSuiteOpen(suite.id);
    const panelId = `${suite.anchorId}-panel`;
    return (
      <div
        key={suite.id}
        id={suite.anchorId}
        data-testid={`collab-suite-disclosure-${suite.id}`}
        data-open={isOpen ? "true" : "false"}
        className="collab-suite-disclosure"
      >
        <button
          type="button"
          data-testid={`collab-suite-jump-${suite.id}`}
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => handleToggleSuite(suite.id, !isOpen)}
          className={cn(
            "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-[background-color,color] duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]",
            isOpen ? "rounded-t-xl" : "rounded-xl",
          )}
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-semibold text-fg">{bt(suite.labelKo, suite.labelEn)}</span>
            <span className="text-xs font-normal text-fg-3">{bt(suite.summaryKo, suite.summaryEn)}</span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              "shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none",
              isOpen && "rotate-180",
            )}
          />
        </button>
        <div id={panelId} hidden={!isOpen} className="collab-suite-disclosure__body">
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
      </div>
    );
  };
  // 구인 광장 줄: 다른 보기에서는 광장 보기로 데려가는 진입, 광장 보기에서는 "지금 보는 곳" 표시(누르면 보기 전환 줄로 옮긴다).
  const renderPlazaSuiteRow = (
    suite: (typeof COLLABORATION_ADVANCED_SUITES)[number],
  ) => (
    <button
      key={suite.id}
      type="button"
      data-testid={`collab-suite-jump-${suite.id}`}
      aria-current={isPlazaView ? "true" : undefined}
      onClick={handleOpenPlazaView}
      className="collab-suite-link min-h-11 text-left transition-[border-color,background-color] duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-sm font-semibold text-fg">{bt(suite.labelKo, suite.labelEn)}</span>
        <span className="text-xs font-normal text-fg-3">{isPlazaView ? bt("지금 보는 중", "You're here") : bt(suite.summaryKo, suite.summaryEn)}</span>
      </span>
      {isPlazaView
        ? <Check size={16} aria-hidden="true" className="shrink-0 text-accent" />
        : <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-fg-3" />}
    </button>
  );
  return <Container size="wide" data-ui-experience={experienceLevel} className="gig-board py-6 sm:py-8">
    <SceneHead
      scene={isPlazaView ? "crew" : "pinboard"}
      size="strip"
      title={bt("구인", "Gigs")}
      titleId="collaboration-title"
      corner={<SiteContextualSubNav pathnameOverride="/collaborate" />}
      action={isPlazaView
        ? { label: bt("작업실 찾기", "Find a studio"), icon: ArrowRight, to: "/studio" }
        : { label: bt("올리기", "Post"), icon: Plus, to: "/collaborate/new" }}
      moreLabel={bt("더보기", "More")}
      more={[
        ...(isPlazaView ? [{ label: bt("올리기", "Post"), icon: Plus, to: "/collaborate/new" }] : []),
        { label: bt("조건 검색", "Advanced search"), icon: SlidersHorizontal, to: "/collaborate/positions" },
        { label: bt("구인 관리", "Recruiting"), icon: UsersRound, to: "/team/recruiting" },
        { label: bt("작가 찾기", "Portfolios"), icon: Paintbrush, to: "/collaborate/gallery" },
        { label: bt("창작 쇼케이스", "Creator showcase"), icon: ArrowRight, to: "/showcase" },
      ]}
    />
    {isPlazaView ? <p className="mb-0 mt-3 text-sm text-fg-2 [word-break:keep-all]">{bt("대화는 광장 전체 또는 공고에 공개돼요.", "Messages are visible to the whole plaza or the listing.")}</p> : null}
    {isPlazaView ? null : <CollaborationVisualHeroStrip variant="board" activeFilterCount={activeFilterCount} />}
    {isPlazaView ? null : (
      <CollaborationWorkflowCards
        activeCategoryType={activeCategory?.type}
        onChooseCategory={chooseCategory}
      />
    )}
    <section id="collaboration-results" className="mt-6 scroll-mt-24" aria-label={isPlazaView ? bt("구인·의뢰 보기", "Gigs views") : bt("공고 검색과 필터", "Post search and filters")}>
      <div id={VIEW_SWITCH_ID} style={VIEW_SWITCH_STYLE} className={`border-b border-transparent ${VIEW_SWITCH_SCROLL_MARGIN}`}>
        <MoreMenu label={bt("공고 보기", "Browse")} text={viewText} items={viewItems} className="h-11!" />
      </div>
      {isPlazaView ? (
        <div id={PLAZA_VIEW_ID} data-testid="collab-plaza-view" className="mt-3" style={PLAZA_VIEW_STYLE}><div id="plaza"><MmorpgRecruitmentPlazaPanel /></div></div>
      ) : (
        <>
          <form role="search" className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); change("q", String(new FormData(event.currentTarget).get("q") || "").trim()); }}>
            <div className="relative min-w-0 flex-1"><Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" /><input key={params.get("q") || ""} name="q" type="search" aria-label={bt("공고 검색어", "Post search keyword")} maxLength={100} defaultValue={params.get("q") || ""} placeholder={bt("제목·작업 소개 검색", "Search titles and descriptions")} className={cn(collabInput, "peer mt-0 pl-9 pr-11")} />
              <button className="absolute right-0 top-0 grid size-11 min-h-11 place-items-center rounded-xl text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none peer-placeholder-shown:hidden" type="submit" aria-label={bt("검색", "Search")}><ArrowRight size={17} aria-hidden="true" /></button></div>
            {filterInMenu ? null : <button ref={filterButtonRef} type="button" aria-expanded={filtersOpen} aria-controls={FILTER_SHEET_ID} data-testid="collab-filter-toggle" onClick={() => setFiltersOpen((open) => !open)} className={cn(collabButton, "min-h-11 shrink-0 px-3", filtersOpen || activeFilterCount > 0 ? "border-accent" : "")}>
              <SlidersHorizontal size={17} aria-hidden="true" className={activeFilterCount > 0 ? "text-accent" : undefined} />
              <span>{bt("필터", "Filters")}</span>
              {activeFilterCount > 0 ? <span className="tabular-nums text-accent"><span className="sr-only">{bt("적용 ", "applied ")}</span>{activeFilterCount}</span> : null}
            </button>}
          </form>
          {filtersOpen ? (
            <div id={FILTER_SHEET_ID} role="region" aria-labelledby={filterSheetTitleId} data-testid="collab-filter-sheet" ref={filterSheetRef} tabIndex={-1} className="mt-3 scroll-mt-20 rounded-2xl border border-line bg-panel px-4 pb-4 focus-visible:outline-2 focus-visible:outline-accent max-md:max-h-[65svh] max-md:overflow-y-auto max-md:overscroll-contain">
              <div className="sticky top-0 z-10 -mx-4 mb-2 flex items-center justify-between gap-2 rounded-t-2xl bg-panel py-2 pl-4 pr-2">
                <h2 id={filterSheetTitleId} className="m-0 text-base font-semibold [word-break:keep-all]">{bt("필터", "Filters")}</h2>
                <button type="button" onClick={closeFilters} className="grid size-11 min-h-11 place-items-center rounded-xl text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none" aria-label={bt("닫기", "Close")}><X size={18} aria-hidden="true" /></button>
              </div>
              <PictureGrid min={narrow ? "5rem" : "6.5rem"} label={bt("작업 분야로 거르기", "Filter by role")}>
                {ROLE_FILTER_CHIPS.map((chip) => (
                  <JobTile
                    key={chip.role}
                    job={chip.role === "all" ? "" : COLLABORATION_ROLES[chip.role as keyof typeof COLLABORATION_ROLES]}
                    label={bt(chip.labelKo, chip.labelEn)}
                    selected={activeRole === chip.role}
                    onSelect={() => change("role", activeRole === chip.role ? "all" : chip.role)}
                  />
                ))}
              </PictureGrid>
              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-3">{([
                ["payType", "보수 방식", COLLABORATION_PAY], ["workMode", "작업 방식", COLLABORATION_MODES], ["status", "모집 상태", COLLABORATION_STATUS],
              ] as const).map(([key, label, options]) => <label key={key} className="text-xs font-medium text-fg-2 [word-break:keep-all]">{bt(label, EN_LABELS[label] ?? label)}<select aria-label={bt(label, EN_LABELS[label] ?? label)} className={collabInput} value={params.get(key) || (key === "status" && view === "all" ? "open" : "all")} onChange={(event) => change(key, event.target.value)}><option value="all">{bt("전체", "All")}</option>{Object.entries(options).map(([value, text]) => <option key={value} value={value}>{bt(String(text), EN_LABELS[String(text)] ?? String(text))}</option>)}</select></label>)}</div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => setParams(clearCollaborationQuickMatchParams(params))} className="min-h-11 rounded-lg px-2 text-sm text-fg-2 underline underline-offset-4 transition-colors duration-150 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">{bt("필터 초기화", "Reset filters")}</button>
              </div>
            </div>
          ) : null}
          <CollaborationActiveFilterBar params={params} view={view} onClearFilter={clearSingleFilter} />
        </>
      )}
    </section>
    {isPlazaView ? null : <CollaborationQuickMatchStrip params={params} picking={filtersOpen} onSelectScenario={handleSelectQuickMatch} onResetFilters={handleResetQuickMatch} listAnchorId={LIST_ID} />}
    {isPlazaView ? null : view !== "all" && !userId ? <CollabLogin /> : (
      <CollaborationResults
        key={`${(() => { const base = new URLSearchParams(params); base.delete("cursor"); return base.toString(); })()}:${userId || "guest"}`}
        params={params}
        userId={userId}
        compare={compare}
        experienceLevel={experienceLevel}
        isExpert={isExpert}
        onCompare={setCompare}
        onNext={(cursor) => { const next = new URLSearchParams(params); next.set("cursor", cursor); setParams(next); }}
        onResetCursor={() => clearSingleFilter("cursor")}
      />
    )}
    <details data-testid="collab-guidelines-disclosure" className="group mt-10 border-t border-line pt-2">
      <summary className={DISCLOSURE_SUMMARY_CLASS}>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={15} aria-hidden="true" className="shrink-0 text-accent" />
          {bt("안전 약속 · 협업 수칙", "Safety & workflow rules")}
        </span>
        <ChevronDown size={16} aria-hidden="true" className={DISCLOSURE_CHEVRON_CLASS} />
      </summary>
      <div className="space-y-3 pb-1 pt-2">
        <p className="gig-privacy [word-break:keep-all]"><ShieldCheck size={15} aria-hidden="true" />{bt("지원 연락처 비공개 · 보수 조건 명시 · 결제 중개 없음", "Application contacts stay private · pay terms required · no payment brokering")}</p>
        <CollaborationSafety />
      </div>
    </details>
    <details
      data-testid="collab-advanced-tools-disclosure"
      className="group mt-10 border-t border-line pt-2"
      open={advancedToolsOpen}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        if (nextOpen === advancedToolsOpen) return;
        setToolsToggleOverride({ contextKey: toolsContextKey, open: nextOpen });
      }}
    >
      <summary className={DISCLOSURE_SUMMARY_CLASS}>
        <span className="inline-flex items-center gap-2">
          <span>{bt("협업 도구", "Collaboration tools")}</span>
          <span
            data-testid="collab-advanced-tools-count"
            className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums"
          >
            {COLLABORATION_ADVANCED_SUITES.length}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={DISCLOSURE_CHEVRON_CLASS} />
      </summary>
      <section aria-labelledby="collaboration-advanced-suites-title" data-testid="collaboration-advanced-suites-hub" className="pb-2 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="collaboration-advanced-suites-title" className="text-base font-semibold text-fg [word-break:keep-all]">{bt("공정·견적·권한 도구", "Crew, quote & access tools")}</h2>
          {isPlazaView ? null : <a href={`#${LIST_ID}`} className="collab-qm-jump-btn min-h-11 transition-[border-color,background-color,color] duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><ArrowUp size={14} aria-hidden="true" /><span>{bt("공고 목록으로", "Back to posts")}</span></a>}
        </div>
        <div className="mt-4 space-y-3">
          {COLLABORATION_ADVANCED_SUITES.map((suite) => suite.id === "recruitment-plaza" ? renderPlazaSuiteRow(suite) : renderSuiteDisclosure(suite))}
        </div>
      </section>
    </details>
    <details data-testid="collab-aux-links-disclosure" className="group mt-10 border-t border-line pt-2">
      <summary className={DISCLOSURE_SUMMARY_CLASS}>
        <span className="inline-flex items-center gap-2">
          <span>{bt("다음 작업 · 관련 이동", "Next steps & related pages")}</span>
          <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">5</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={DISCLOSURE_CHEVRON_CLASS} />
      </summary>
      <div className="pb-2 pt-3">
        <p className="m-0 text-xs text-fg-3 [word-break:keep-all]">{bt("합의 후 작업실과 연재 관리로 이어집니다.", "Continue in studio and production.")}</p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          <Link href="/studio" className={collabButton}>{bt("내 작업", "My work")}</Link>
          <Link href="/production" className={collabButton}>{bt("연재 관리", "Manage series")}</Link>
          <Link href="/market" className={collabButton}>{bt("마켓", "Asset market")}</Link>
          <Link href="/community" className={collabButton}>{bt("커뮤니티", "Community")}</Link>
          <Link href="/opportunities" className={collabButton}>{bt("공모·기회", "Contests")}</Link>
        </div>
      </div>
    </details>
  </Container>;
}
function TemplateLinks() {
  const bt = useBilingual(SCOPE);
  return <SiteDisclosure title={bt("작성 예시로 시작", "Start from an example")} icon={PenLine} badge={<span className="tabular-nums">{templates.length}</span>} className="w-full text-left">
    <div className="flex flex-wrap gap-2">
      {templates.map((template) => <Link key={template.kind} href={`/collaborate/new?template=${template.kind}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-sm font-medium text-fg-2 transition-[border-color,color] duration-150 hover:border-accent/60 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"><PenLine size={14} aria-hidden="true" />{bt(template.label, template.enLabel)}</Link>)}
    </div>
  </SiteDisclosure>;
}
function CollaborationUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  const bt = useBilingual(SCOPE);
  return <SceneEmpty role="alert" scene="lost" text={bt("공고 목록을 지금 불러올 수 없어요", "Can't load posts right now")}
    action={{ label: bt("다시 불러오기", "Reload"), icon: RefreshCw, onSelect: onRetry }}>
    <p className="sr-only">{message}</p>
    <TemplateLinks />
  </SceneEmpty>;
}
/** 서버가 돌려준 모집 상태를 따르고 마감일이 없는 공고끼리는 원래 순서를 지킨다. */
function deadlineKey(post: CollaborationPost) {
  if (post.hidden || post.expired || post.status !== "open") return Number.MAX_SAFE_INTEGER;
  return collaborationDeadline(post.details.deadline) ?? Number.MAX_SAFE_INTEGER - 1;
}

function CollaborationResults({
  params,
  userId,
  compare,
  experienceLevel,
  isExpert,
  onCompare,
  onNext,
  onResetCursor,
}: {
  params: URLSearchParams;
  userId: string | null;
  compare: boolean;
  experienceLevel: StudioUiExperienceLevel;
  isExpert: boolean;
  onCompare: (next: boolean) => void;
  onNext: (cursor: string) => void;
  onResetCursor: () => void;
}) {
  const bt = useBilingual(SCOPE);
  const [data, setData] = useState<CollaborationList | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0); const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [soonest, setSoonest] = useState(false);
  const [statsToggleOverride, setStatsToggleOverride] = useState<{
    readonly level: StudioUiExperienceLevel;
    readonly open: boolean;
  } | null>(null);
  const statsOpen =
    statsToggleOverride && statsToggleOverride.level === experienceLevel
      ? statsToggleOverride.open
      : isExpert;
  const byDeadline = compare && soonest;
  const listings = data && byDeadline
    ? [...data.items].sort((left, right) => deadlineKey(left) - deadlineKey(right))
    : data?.items ?? [];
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
    // 서버가 끝내 답하지 않으면 골격을 계속 돌리지 않고 실패 상태로 넘긴다(응답을 지어내지 않는다).
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      setError(bt("서버가 응답하지 않아요.", "The server isn't responding."));
      setLoadingMore(false);
    }, COLLABORATION_LIST_TIMEOUT_MS);
    void collaborationClient.list(Object.fromEntries(listQuery), controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      setData((previous) => {
        if (!shouldAppend || !previous) return value;
        const merged = [...new Map([...previous.items, ...value.items].map((item) => [item.id, item])).values()];
        return { ...value, items: merged };
      });
      setError("");
    }).catch(async (reason: unknown) => {
      if (timedOut || controller.signal.aborted) return;
      const message = await getApiErrorMessage(reason, bt("공고를 불러오지 못했어요.", "Couldn't load posts."));
      if (!controller.signal.aborted) setError(message);
    }).finally(() => {
      clearTimeout(timer);
      if (!controller.signal.aborted) setLoadingMore(false);
    });
    return () => { clearTimeout(timer); controller.abort(); };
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
  return <section id={LIST_ID} aria-label={bt("공고 목록", "Post list")} aria-busy={!data && !error} className="mt-6">
    {notice && <div className="mb-4"><CollabNotice>{notice}</CollabNotice></div>}
    {error && !data && <CollaborationUnavailable message={error} onRetry={() => { setError(""); setRefresh((value) => value + 1); }} />}
    {error && data && <div className="mb-4"><CollabNotice error>{error}<button type="button" onClick={() => setRefresh((value) => value + 1)} className={`${collabButton} ml-3`}>{bt("다시 불러오기", "Reload")}</button></CollabNotice></div>}
    {!data && !error && <div role="status" aria-label={bt("공고를 불러오는 중", "Loading posts")} style={SKELETON_STYLE} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className={cn("rounded-2xl border border-line bg-panel p-5", index >= 2 && "hidden md:block", index >= 4 && "xl:block md:hidden")} aria-hidden="true">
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
      <div className="gig-result-tools">
        <p role="status" className={cn("tabular-nums [word-break:keep-all]", data.items.length ? undefined : "sr-only")}>{byDeadline
          ? bt(`불러온 공고 ${data.items.length}개 · 모집 마감일순`, `${data.items.length} loaded posts · nearest deadlines first`)
          : bt(`불러온 공고 ${data.items.length}개 · 최신 등록순`, `${data.items.length} loaded posts · newest first`)}</p>
        {data.items.length > 0 && (
          <div role="group" aria-label={bt("공고 표시 방식", "Post layout")}>
            <button type="button" aria-pressed={!compare} onClick={() => onCompare(false)} className="min-h-11 rounded-lg transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">
              <LayoutList size={16} aria-hidden="true" />{bt("요약 보기", "Summaries")}
            </button>
            <button type="button" aria-pressed={compare} onClick={() => onCompare(true)} className="min-h-11 rounded-lg transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">
              <Table2 size={16} aria-hidden="true" />{bt("조건 비교", "Compare terms")}
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {activeCursor ? <button type="button" onClick={onResetCursor} className="inline-flex min-h-11 items-center rounded-lg px-1 text-xs font-semibold text-fg-2 underline underline-offset-4 transition-colors duration-150 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">{bt("처음 목록으로", "Back to first page")}</button> : null}
          {data.canModerate && <Link href="/collaborate/moderation" className="inline-flex min-h-11 items-center text-accent underline transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]">{bt("신고 검토", "Review reports")}</Link>}
        </div>
      </div>
      {data.items.length > 0 ? (
        <details
          data-testid="collab-stats-disclosure"
          className="group mb-4 border-t border-line pt-2"
          open={statsOpen}
          onToggle={(event) => {
            const nextOpen = event.currentTarget.open;
            if (nextOpen === statsOpen) return;
            setStatsToggleOverride({ level: experienceLevel, open: nextOpen });
          }}
        >
          <summary className={DISCLOSURE_SUMMARY_CLASS}>
            <span className="inline-flex items-center gap-2">
              <span>{bt("공고 분포 · 조건 요약", "Listing mix summary")}</span>
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                {listings.length}
              </span>
            </span>
            <ChevronDown size={16} aria-hidden="true" className={DISCLOSURE_CHEVRON_CLASS} />
          </summary>
          <div className="pt-2">
            <CollaborationMarketVisualBar posts={listings} />
          </div>
        </details>
      ) : null}
      {data.items.length && compare ? (
        <HorizontalScrollRail
          ariaLabel={bt("공고 조건 비교", "Compare post terms")}
          trackClassName="gig-comparison"
          controlsPlacement="header"
          prevLabel={bt("이전 조건 보기", "Show previous terms")}
          nextLabel={bt("다음 조건 보기", "Show next terms")}
          stepRatio={0.56}
          wheelToHorizontal={false}
          dragToScroll={false}
          showProgress={false}
          showHint={false}
        >
          <table>
            <caption className="sr-only">{bt("불러온 공고의 작업 조건", "Work terms for loaded posts")}</caption>
            <thead>
              <tr>
                <th scope="col">{bt("공고 · 작성자", "Post and author")}</th>
                <th scope="col" aria-sort={byDeadline ? "ascending" : "none"}>
                  <button type="button" aria-pressed={byDeadline} onClick={() => setSoonest(!soonest)} className="min-h-11 rounded-lg transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">
                    {bt("마감일순", "By deadline")}
                    <ChevronDown size={15} aria-hidden="true" className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", byDeadline && "rotate-180")} />
                  </button>
                </th>
                <th scope="col">{bt("분야 · 유형", "Role and type")}</th>
                <th scope="col">{bt("보수", "Pay")}</th>
                <th scope="col">{bt("작업 방식 · 도구", "Mode and tools")}</th>
                <th scope="col">{bt("저장", "Save")}</th>
              </tr>
            </thead>
            <tbody>
              {listings.map((post) => (
                <CollaborationRow key={post.id} post={post} busy={busy} onSave={() => { void save(post.id, post.saved); }} />
              ))}
            </tbody>
          </table>
        </HorizontalScrollRail>
      ) : data.items.length ? (
        <div className="gig-grid">
          {listings.map((post) => (
            <CollaborationCard key={post.id} post={post} busy={busy} onSave={() => { void save(post.id, post.saved); }} />
          ))}
        </div>
      ) : <SceneEmpty
        scene="noticeboard"
        text={bt("조건에 맞는 공고가 아직 없어요.", "No posts match these filters yet.")}
        action={{ label: bt("필터 초기화", "Reset filters"), to: "/collaborate" }}
      ><TemplateLinks /></SceneEmpty>}
      {data.hasMore && data.nextCursor && <div className="mt-6 text-center"><button type="button" disabled={loadingMore} className={cn(collabButton, "min-h-11")} onClick={() => { appendNextRef.current = true; onNext(data.nextCursor ?? ""); }}>{loadingMore ? bt("불러오는 중…", "Loading…") : bt("다음 공고 보기", "Show more posts")}<ArrowRight size={16} aria-hidden="true" /></button></div>}
    </>}
  </section>;
}
