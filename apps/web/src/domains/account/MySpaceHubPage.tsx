import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  BellRing,
  BookOpen,
  ChartColumn,
  Check,
  ChevronRight,
  Clock3,
  Coins,
  Crown,
  FileSpreadsheet,
  Film,
  Images,
  KeyRound,
  Layers,
  Library,
  Link2,
  Mail,
  Search,
  Settings,
  Store,
  UserRound,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { MySpaceDailyPulseRibbon } from "./MySpaceDailyPulseRibbon";
import { MySpaceVaultAndRestBar } from "./MySpaceVaultAndRestBar";
import { buildMySpaceSummaryCsv } from "./my-space-summary-csv";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import {
  creatorDestinationLabel,
  creatorRecentDestinationDescription,
  getCreatorContinuityServerSnapshot,
  getCreatorContinuitySnapshot,
  subscribeCreatorContinuity,
} from "@/shared/lib/creator-continuity";
import { useI18n } from "@/shared/lib/i18n";
import { useApp, useHydrated } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("MySpaceHubPage", ko, en);

type MySpaceCategory = "all" | "reader" | "creator" | "account";
const VALID_CATEGORIES: readonly MySpaceCategory[] = ["all", "reader", "creator", "account"];

function isMySpaceCategory(value: string): value is MySpaceCategory {
  return (VALID_CATEGORIES as readonly string[]).includes(value);
}

const COPY = {
  ko: {
    title: "내 공간",
    body: "프로젝트, 공개한 작품, 서재, 소재, 활동과 설정을 따로 찾지 않아도 돼요. 내 공간에서 필요한 화면으로 바로 이동하세요.",
    syncLocal: "지금 기록은 주로 이 브라우저에 보관돼요. 로그인하면 지원되는 데이터는 계정과 이어져요.",
    syncAccount: "로그인한 계정과 이 브라우저의 작업을 이어서 쓸 수 있어요. 프로젝트별 저장 위치는 각 작업공간에서 확인하세요.",
    section: "바로가기",
    filterLabel: "내 공간 역할별 보기",
    chooseBody: "독자, 창작, 계정 중 목적을 고르면 그에 맞는 바로가기만 보여 드려요.",
    roleDescriptions: { reader: "서재, 감상 기록, 구독", creator: "프로젝트, 작품, 소재, 수익", account: "프로필, 메시지, 설정, AI 연결" },
    searchLabel: "내 공간 바로가기 필터",
    searchPlaceholder: "바로가기 이름·설명 찾기",
    searchToggleShort: "검색",
    searchToggleOpen: "바로가기 검색 열기",
    searchToggleClose: "바로가기 검색 닫기",
    copyLinkLabel: "주소 복사",
    copiedLinkLabel: "복사됨",
    exportCsvLabel: "활동·목록 CSV",
    filterEmptyTitle: "선택한 조건에 맞는 바로가기가 없어요 (0건)",
    filterEmptyBody: "검색어나 역할 필터를 초기화하면 전체 바로가기 14개를 다시 볼 수 있어요.",
    filterResetAction: "전체 보기로 돌아가기",
    recentFallbackTitle: "최근 작업 공간",
    recentFallbackBody: "이전에 열었던 화면으로 바로 이동해요.",
    justNow: "방금 전",
    filters: [
      ["all", "전체"],
      ["reader", "읽기"],
      ["creator", "창작"],
      ["account", "계정·AI"],
    ] as const,
    guideTitle: "내 데이터가 어디에 있는지 헷갈린다면",
    guideBody: "브라우저 기록, 계정 데이터, 스튜디오 작품은 보관하는 곳이 달라요. 이것만 기억하면 돼요.",
    guideSteps: [
      "스튜디오 작품의 저장, 복구, 공유 상태는 작품 목록에서 확인해요.",
      "작품 감상 기록과 컬렉션은 내 서재에서 관리해요.",
      "설치한 소재와 관심 소재는 마켓의 내 소재에서 관리해요.",
    ],
    continueTitle: "가장 최근 작업부터 이어가세요",
    continueAction: "이어서 작업",
    revisitTitle: "최근에 보던 곳으로 돌아가기",
    revisitAction: "이어서 보기",
    allProjects: "모든 작품",
    emptyTitle: "아직 이어 갈 스튜디오 작업이 없어요",
    emptyBody: "새 작품을 만들거나 기존 파일을 가져오세요. 먼저 살펴보고 싶다면 실제 제작 흐름과 분리된 샘플 프로젝트를 열 수 있어요.",
    createAction: "작품 시작하기",
    importAction: "기존 파일 가져오기",
    sampleAction: "10분 샘플로 보기",
    quickTitle: "바로 확인할 것",
    quickActions: [
      ["알림", "협업 요청과 프로젝트 변경을 확인", "/notifications"],
      ["팀 초대 · 협업 검수", "공동 작업 룸 초대와 역할 권한, 수정 이력 확인", "/production"],
      ["학습", "막힌 제작 단계의 실습을 이어가기", "/learn"],
    ],
    destinations: [
      ["작품 목록", "최근 작품, 이 브라우저의 초안, 공유 작업, 버전과 복구", "/studio", "creator"],
      ["공개한 작품", "공개한 창작물과 시리즈, 작성자 활동", "/me?tab=posts", "creator"],
      ["내 서재", "읽고 싶음, 읽는 중, 완독, 평가, 컬렉션", "/library", "reader"],
      ["내 소재", "설치하거나 보관한 스튜디오 소재와 관심 소재", "/market/library", "creator"],
      ["내 활동", "리뷰, 읽기 상태, 컬렉션 등 활동 요약", "/me?tab=activity", "reader"],
      ["프로필", "이름, 소개, 아바타와 공개 프로필", "/me?tab=profile", "account"],
      ["메시지", "작품 피드백, 협업 제안과 비공개 문의", "/messages", "account"],
      ["설정", "언어, 기록, 필터, 데이터 가져오기·내보내기", "/settings", "account"],
      ["AI 연결 설정", "캐릭터 토크·스튜디오 보조용 내 AI 키 직접 연결 관리", "/settings/ai", "account"],
      ["포인트·정산", "소재 구매 포인트 지갑과 판매, 컷츠 리워드 내역", "/account/points", "creator"],
      ["창작자 수익·멤버십", "후원, 멤버십, 선공개, 마켓 수익 집계와 후원 등급 설정", "/creator/revenue", "creator"],
      ["구독 중인 멤버십", "내가 후원·구독 중인 창작자 멤버십과 혜택 관리", "/memberships", "reader"],
      ["뉴스레터 구독·발송", "구독 중인 작가 소식지 관리와 새 화 뉴스레터 발송", "/newsletter", "reader"],
      ["홍보 영상 스튜디오", "작품 티저와 트레일러 영상 제작, 홍보 게시판 연결", "/showcase/promo", "creator"],
    ] as const,
  },
  en: {
    title: "My Space",
    body: "You should not have to hunt separately for projects, published work, library data, assets, activity and settings. My Space connects the next destination directly.",
    syncLocal: "Current history is primarily stored in this browser. Sign in to continue supported data with your account.",
    syncAccount: "Continue with your signed-in account and work available in this browser. Check each workspace for project-specific storage details.",
    section: "Shortcuts",
    filterLabel: "Filter My Space by role",
    chooseBody: "Choose reading, creating or account tasks to see the destinations you need.",
    roleDescriptions: { reader: "Library, reading history and subscriptions", creator: "Projects, works, assets and earnings", account: "Profile, messages, settings and AI connections" },
    searchLabel: "Filter My Space destinations",
    searchPlaceholder: "Find by destination name or description",
    searchToggleShort: "Search",
    searchToggleOpen: "Open destination search",
    searchToggleClose: "Close destination search",
    copyLinkLabel: "Copy link",
    copiedLinkLabel: "Copied",
    exportCsvLabel: "Summary CSV",
    filterEmptyTitle: "No destinations match the selected filter (0 results)",
    filterEmptyBody: "Reset the search or role filter to view all 14 destinations again.",
    filterResetAction: "Show all destinations",
    recentFallbackTitle: "Recent workspace",
    recentFallbackBody: "Return directly to the screen you opened earlier.",
    justNow: "Just now",
    filters: [
      ["all", "All"],
      ["reader", "Reading"],
      ["creator", "Creating"],
      ["account", "Account & AI"],
    ] as const,
    guideTitle: "If you are unsure where your data lives",
    guideBody: "Browser history, account data and Studio works are kept in different places. Remember these three rules.",
    guideSteps: [
      "Check save, recovery and sharing state for Studio works in your works list.",
      "Manage reading history and collections in My Library.",
      "Manage installed and bookmarked assets in Market > My Assets.",
    ],
    continueTitle: "Continue from your most recent work",
    continueAction: "Continue working",
    revisitTitle: "Return to where you left off",
    revisitAction: "Continue browsing",
    allProjects: "All works",
    emptyTitle: "There is no Studio work to continue yet",
    emptyBody: "Create a new work or bring in an existing file. You can also open the isolated sample project to inspect the complete production flow first.",
    createAction: "Start a work",
    importAction: "Import an existing file",
    sampleAction: "Explore the 10-minute sample",
    quickTitle: "Check next",
    quickActions: [
      ["Notifications", "Review collaboration requests and project changes", "/notifications"],
      ["Team invites & review", "Check co-work invites, role permissions and revision history", "/production"],
      ["Learning", "Continue a hands-on lesson for a blocked production step", "/learn"],
    ],
    destinations: [
      ["Works list", "Recent works, drafts in this browser, shared work, versions and recovery", "/studio", "creator"],
      ["Published works", "Published creator works, series and author activity", "/me?tab=posts", "creator"],
      ["My library", "Want to read, reading, completed, ratings and collections", "/library", "reader"],
      ["My assets", "Installed and saved Studio assets plus bookmarked assets", "/market/library", "creator"],
      ["My activity", "Reviews, reading states, collections and activity summary", "/me?tab=activity", "reader"],
      ["Profile", "Name, bio, avatar and public profile", "/me?tab=profile", "account"],
      ["Messages", "Private feedback, collaboration proposals and inquiries", "/messages", "account"],
      ["Settings", "Language, history, filters and data import/export", "/settings", "account"],
      ["AI connection", "Manage your own AI keys for Character Talk and Studio", "/settings/ai", "account"],
      ["Points & rewards", "Asset point wallet, sales and Cuts reward history", "/account/points", "creator"],
      ["Creator revenue & tiers", "Track tips, memberships, early access and market revenue", "/creator/revenue", "creator"],
      ["My memberships", "Manage your active creator memberships and supporter perks", "/memberships", "reader"],
      ["Newsletters", "Manage author newsletter subscriptions and send episode updates", "/newsletter", "reader"],
      ["Promo video studio", "Create work teasers and trailers and share to the promo board", "/showcase/promo", "creator"],
    ] as const,
  },
} as const;

const ICONS = [Layers, Images, Library, Store, BookOpen, UserRound, Mail, Settings, KeyRound, Coins, ChartColumn, Crown, Mail, Film] as const;
const QUICK_ICONS = [BellRing, Users, BookOpen] as const;

/** 바로가기를 묶는 순서 — 창작 도구가 먼저, 그다음 읽기와 계정. */
const GROUP_ORDER = ["reader", "creator", "account"] as const;

const ROW_LINK_CLASS =
  "flex min-h-11 items-start gap-3 rounded-[var(--site-control-radius)] px-2 py-2.5 transition-colors duration-150 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none";

function ShortcutRow({ href, icon: Icon, title, description }: {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
}) {
  return (
    <li>
      <Link href={href} className={ROW_LINK_CLASS}>
        <Icon size={16} strokeWidth={1.7} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-3" />
        <span className="min-w-0 flex-1 [word-break:keep-all]">
          <strong className="block text-sm font-semibold leading-snug text-fg">{title}</strong>
          <span className="mt-0.5 block text-xs leading-relaxed text-fg-2">{description}</span>
        </span>
      </Link>
    </li>
  );
}

function visitTimeLabel(value: number, locale: "ko" | "en"): string {
  if (!Number.isFinite(value) || value <= 0) return locale === "ko" ? COPY.ko.justNow : COPY.en.justNow;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return locale === "ko" ? COPY.ko.justNow : COPY.en.justNow;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

export function MySpaceHubPage() {
  useBilingualI18nRevision();

  const copy = bi(COPY.ko, COPY.en);
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  const hydrated = useHydrated();
  const { status: sessionStatus } = useSession();
  const reads = useApp((state) => state.reads);
  const ratings = useApp((state) => state.ratings);
  const collections = useApp((state) => state.collections);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const roleFilter = searchParams.get("role")?.trim().toLowerCase() || "all";
  const filterQuery = searchParams.get("q") ?? "";
  const [searchOpen, setSearchOpen] = useState<boolean>(() => Boolean(filterQuery));
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const chipRefs = useRef<Record<MySpaceCategory, HTMLButtonElement | null>>({
    all: null, reader: null, creator: null, account: null,
  });
  const continuity = useSyncExternalStore(
    subscribeCreatorContinuity,
    getCreatorContinuitySnapshot,
    getCreatorContinuityServerSnapshot,
  );

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);
  useDocumentTitle(bi("내 공간", "My Space"));

  const stats = hydrated
    ? [
        reads && typeof reads === "object" ? Object.keys(reads).length : 0,
        ratings && typeof ratings === "object" ? Object.keys(ratings).length : 0,
        Array.isArray(collections) ? collections.length : 0,
      ]
    : [0, 0, 0];
  const syncCopy = sessionStatus === "authenticated" ? copy.syncAccount : copy.syncLocal;
  const validRecentEntries = Array.isArray(continuity?.recent)
    ? continuity.recent.filter(
        (entry) => Boolean(entry && typeof entry.href === "string" && entry.href.trim().startsWith("/")),
      )
    : [];
  const recent = validRecentEntries.find((entry) => entry.id === "studio") ?? validRecentEntries[0] ?? null;

  const studioRecent = recent?.id === "studio";
  const recentTitle = recent ? (creatorDestinationLabel(recent.id, locale)?.trim() || copy.recentFallbackTitle) : "";
  const recentDescription = recent ? (creatorRecentDestinationDescription(recent, locale)?.trim() || copy.recentFallbackBody) : "";

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleDestinations = copy.destinations
    .map((entry, index) => ({ entry, icon: ICONS[index] }))
    .filter(({ entry }) => {
      const matchesRole = roleFilter === "all" || roleFilter === "choose" || entry[3] === roleFilter;
      if (!matchesRole) return false;
      if (!normalizedQuery) return true;
      return (
        entry[0].toLowerCase().includes(normalizedQuery)
        || entry[1].toLowerCase().includes(normalizedQuery)
        || entry[2].toLowerCase().includes(normalizedQuery)
      );
    });

  const activeFilterLabel = copy.filters.find(([id]) => id === roleFilter)?.[1] ?? copy.filters[0][1];
  const isFilterActive = (roleFilter !== "all" && roleFilter !== "choose") || normalizedQuery.length > 0;
  const showDestinations = roleFilter !== "choose" || normalizedQuery.length > 0;
  const showDestinationSearch = searchOpen || normalizedQuery.length > 0 || (showDestinations && visibleDestinations.length === 0);
  const orderedFilters = showDestinations ? copy.filters : [...copy.filters.slice(1), copy.filters[0]];

  function writeFilterParams(patch: Readonly<Record<string, string | null>>, replace = false) {
    const nextParams = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) nextParams.set(key, value);
      else nextParams.delete(key);
    }
    navigate({ pathname: location.pathname, search: nextParams.toString(), hash: location.hash }, {
      replace, state: location.state, preventScrollReset: true,
    });
  }

  function selectRoleFilter(nextRole: MySpaceCategory, focusChip = false) {
    writeFilterParams({ role: nextRole });
    if (focusChip) chipRefs.current[nextRole]?.focus();
  }

  function resetAllFilters() {
    setSearchOpen(false);
    writeFilterParams({ role: "all", q: null });
    chipRefs.current.all?.focus();
  }

  async function copyViewLink() {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    const writeText = navigator.clipboard?.writeText;
    if (typeof writeText !== "function") {
      setCopiedLink(false);
      return;
    }
    try {
      await writeText.call(navigator.clipboard, shareUrl);
      setCopiedLink(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  }

  function exportSummaryCsv() {
    const nowIso = new Date().toISOString();
    const csv = buildMySpaceSummaryCsv({
      exportedAt: nowIso,
      roleFilter,
      searchQuery: filterQuery,
      readsCount: stats[0] ?? 0,
      ratingsCount: stats[1] ?? 0,
      collectionsCount: stats[2] ?? 0,
      recentEntries: validRecentEntries,
      destinations: visibleDestinations.map((item) => item.entry),
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-my-space-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function onFilterChipKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      resetAllFilters();
      return;
    }
    if (event.key === "/") {
      event.preventDefault();
      event.stopPropagation();
      setSearchOpen(true);
      queueMicrotask(() => searchInputRef.current?.focus());
      return;
    }
    const order = copy.filters.map(([id]) => id);
    const currentIndex = isMySpaceCategory(roleFilter) ? order.indexOf(roleFilter) : 0;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      selectRoleFilter(order[(currentIndex + 1) % order.length] ?? "all", true);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      selectRoleFilter(order[(currentIndex - 1 + order.length) % order.length] ?? "all", true);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectRoleFilter("all", true);
    } else if (event.key === "End") {
      event.preventDefault();
      selectRoleFilter(order[order.length - 1] ?? "account", true);
    }
  }

  const chipClass = (active: boolean) => buttonClass({
    variant: "outline",
    size: "sm",
    className: cn(
      "h-auto min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! inline-flex items-center gap-1 px-3 py-1.5 text-xs leading-snug break-keep",
      active && "border-fg-2 bg-raised text-fg",
    ),
  });

  return (
    <Container size="wide" className="py-3 sm:py-6 lg:py-8">
      <div data-testid="my-space-hub-root" className="min-w-0 [overflow-wrap:anywhere]">
        <header data-my-space-header="true" className="pb-4">
          <h1 className="text-balance break-keep text-2xl font-bold tracking-tight text-fg sm:text-3xl">{copy.title}</h1>
        </header>

        <section
          aria-label={recent ? (studioRecent ? copy.continueTitle : copy.revisitTitle) : copy.emptyTitle}
          data-my-space-next-action="true"
        >
          {recent ? (
            <div className="grid gap-4 rounded-2xl border border-line bg-panel p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <h2 className="break-keep text-lg font-bold tracking-tight text-fg sm:text-2xl">
                  {studioRecent ? copy.continueTitle : copy.revisitTitle}
                </h2>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-fg-2">
                  <strong
                    data-testid="my-space-recent-title"
                    className="break-words [overflow-wrap:anywhere] font-semibold text-fg"
                  >
                    {recentTitle}
                  </strong>
                  <span aria-hidden="true" className="text-fg-3">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock3 size={13} aria-hidden="true" />
                    {visitTimeLabel(recent.visitedAt, locale)}
                  </span>
                </p>
                <p
                  data-testid="my-space-recent-description"
                  className="mt-1 break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-fg-2 sm:text-sm"
                >
                  {recentDescription}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={recent.href}
                  data-testid="my-space-primary-action"
                  className={buttonClass({ size: "md", className: "min-h-11 flex-1 px-5 sm:flex-none" })}
                >
                  {studioRecent ? copy.continueAction : copy.revisitAction}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link
                  href="/studio"
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 flex-1 px-4 sm:flex-none" })}
                >
                  {copy.allProjects}
                </Link>
              </div>
            </div>
          ) : (
            <ActionableEmptyState
              art="none"
              icon={Layers}
              title={copy.emptyTitle}
              description={copy.emptyBody}
              primary={{ href: "/create", label: copy.createAction }}
              secondary={{ href: "/studio/import", label: copy.importAction }}
              sample={{ href: "/production/projects/sample-project/overview", label: copy.sampleAction }}
              className="p-4 sm:p-6 [&_h2]:text-lg sm:[&_h2]:text-2xl [&_p]:mt-1 [&_p]:text-sm [&>div]:gap-3 [&>div>span]:hidden sm:[&>div>span]:grid"
            />
          )}
        </section>

        <MySpaceDailyPulseRibbon
          hydrated={hydrated}
          readsCount={stats[0] ?? 0}
          ratingsCount={stats[1] ?? 0}
          collectionsCount={stats[2] ?? 0}
          recentEntries={validRecentEntries}
          sessionStatus={sessionStatus}
          activeCategory={roleFilter}
          onSelectCategory={(nextRole) => selectRoleFilter(nextRole)}
        />

        <section className="mt-8 border-t border-line pt-5" aria-labelledby="my-space-destinations">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-2">
              <h2 id="my-space-destinations" className="text-base font-bold tracking-tight text-fg sm:text-lg">{copy.section}</h2>
              {isFilterActive ? (
                <p data-testid="my-space-filter-status" aria-live="polite" className="text-xs text-fg-2">
                  {`${activeFilterLabel} · ${visibleDestinations.length} / ${copy.destinations.length}`}
                </p>
              ) : null}
            </div>
            <div className={showDestinations ? "flex flex-wrap items-center gap-1.5" : "w-full space-y-3"}>
              {showDestinationSearch ? (
                <input
                  id="my-space-destination-search"
                  ref={searchInputRef}
                  type="search"
                  value={filterQuery}
                  onChange={(event) => writeFilterParams({ q: event.target.value }, true)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      resetAllFilters();
                    }
                  }}
                  aria-label={copy.searchLabel}
                  placeholder={copy.searchPlaceholder}
                  data-testid="my-space-destination-search"
                  className="min-h-11 min-w-0 flex-1 rounded-[var(--site-control-radius)] border border-line bg-card px-3.5 py-2 text-xs text-fg placeholder:text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-52 sm:flex-none"
                />
              ) : null}
              <div
                role="group"
                aria-label={copy.filterLabel}
                className={showDestinations ? "flex flex-wrap gap-1.5" : "grid w-full gap-2 sm:grid-cols-3"}
              >
                {orderedFilters.map(([id, label]) => (
                  <button
                    key={id}
                    ref={(node) => { chipRefs.current[id] = node; }}
                    type="button"
                    data-testid={`my-space-role-filter-${id}`}
                    aria-pressed={roleFilter === id}
                    onClick={() => selectRoleFilter(id)}
                    onKeyDown={onFilterChipKeyDown}
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: cn(roleFilter === id && "border-fg-2 bg-raised text-fg", showDestinations || id === "all"
                        ? "h-auto min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! max-w-full whitespace-normal px-3 py-1.5 text-center text-xs leading-snug"
                        : "h-auto min-h-11 min-w-11 [min-block-size:5rem]! flex-col items-start gap-1 whitespace-normal px-4 py-3 text-start text-sm"),
                    })}
                  >
                    <span>{label}</span>
                    {!showDestinations && id !== "all" ? <span className="text-xs font-normal text-fg-2">{copy.roleDescriptions[id]}</span> : null}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="my-space-search-toggle"
                aria-expanded={showDestinationSearch}
                aria-controls="my-space-destination-search"
                aria-label={showDestinationSearch ? copy.searchToggleClose : copy.searchToggleOpen}
                onClick={() => {
                  if (showDestinationSearch) {
                    setSearchOpen(false);
                    writeFilterParams({ q: null });
                  } else {
                    setSearchOpen(true);
                    queueMicrotask(() => searchInputRef.current?.focus());
                  }
                }}
                className={chipClass(showDestinationSearch)}
              >
                <Search size={13} aria-hidden="true" />
                <span>{copy.searchToggleShort}</span>
              </button>
              <button
                type="button"
                data-testid="my-space-copy-view-link"
                onClick={copyViewLink}
                className={chipClass(false)}
              >
                {copiedLink ? <Check size={13} className="text-good" aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
                <span>{copiedLink ? copy.copiedLinkLabel : copy.copyLinkLabel}</span>
              </button>
              <button
                type="button"
                data-testid="my-space-export-csv"
                onClick={exportSummaryCsv}
                className={chipClass(false)}
              >
                <FileSpreadsheet size={13} aria-hidden="true" />
                <span>{copy.exportCsvLabel}</span>
              </button>
            </div>
          </div>
          {!showDestinations ? <p className="mt-3 text-sm text-fg-2">{copy.chooseBody}</p> : visibleDestinations.length > 0 ? (
            <div data-testid="my-space-destination-results" className="mt-3 grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
              {GROUP_ORDER.map((group) => {
                const rows = visibleDestinations.filter(({ entry }) => entry[3] === group);
                if (rows.length === 0) return null;
                const groupLabel = copy.filters.find(([id]) => id === group)?.[1] ?? group;
                return (
                  <div key={group} className="min-w-0" data-my-space-group={group}>
                    <h3 className="px-2 text-xs font-semibold text-fg-3">{groupLabel}</h3>
                    <ul className="mt-1 divide-y divide-line">
                      {rows.map(({ entry: [title, body, href], icon }) => (
                        <ShortcutRow key={href} href={href} icon={icon} title={title} description={body} />
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              role="status"
              aria-live="polite"
              data-testid="my-space-filter-empty"
              className="mt-3 flex flex-col items-start justify-between gap-3 rounded-2xl border border-dashed border-line p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-fg">{copy.filterEmptyTitle}</p>
                <p className="mt-1 text-xs leading-5 text-fg-2">{copy.filterEmptyBody}</p>
              </div>
              <button
                type="button"
                data-testid="my-space-filter-reset"
                onClick={resetAllFilters}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "h-auto min-h-11 min-w-11 [min-block-size:2.75rem]! [min-inline-size:2.75rem]! shrink-0 px-4 py-2 text-xs font-semibold",
                })}
              >
                {copy.filterResetAction}
              </button>
            </div>
          )}
        </section>

        <section className="mt-8 border-t border-line pt-5" aria-labelledby="my-space-quick">
          <h2 id="my-space-quick" className="text-base font-bold tracking-tight text-fg sm:text-lg">{copy.quickTitle}</h2>
          <ul className="mt-2 grid divide-y divide-line md:grid-cols-3 md:gap-x-8 md:divide-y-0">
            {copy.quickActions.map(([title, body, href], index) => (
              <ShortcutRow key={href} href={href} icon={QUICK_ICONS[index] ?? BellRing} title={title} description={body} />
            ))}
          </ul>
        </section>

        <MySpaceVaultAndRestBar />

        <details
          data-testid="my-space-more-details"
          className="group mt-8 border-t border-line"
        >
          <summary
            data-testid="my-space-more-summary"
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-3 text-sm font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>{copy.guideTitle}</span>
            <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
          </summary>
          <div className="pb-4">
            <p className="max-w-2xl text-xs leading-5 text-fg-2">{copy.guideBody}</p>
            <ol className="mt-2 max-w-2xl list-decimal space-y-1 ps-5 text-xs leading-5 text-fg-2 marker:text-fg-3">
              {copy.guideSteps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="mt-3 max-w-2xl text-xs leading-5 text-fg-2">{copy.body}</p>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-fg-3" aria-live="polite">{syncCopy}</p>
            <SiteContextualSubNav pathnameOverride="/my" className="mt-3" />
          </div>
        </details>
      </div>
    </Container>
  );
}
