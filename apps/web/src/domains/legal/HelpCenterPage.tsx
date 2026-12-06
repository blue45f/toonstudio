import {
  Accessibility,
  ArrowRight,
  BookOpen,
  Check,
  CircleHelp,
  Compass,
  Database,
  Download,
  FileWarning,
  GraduationCap,
  Layers,
  LifeBuoy,
  Link2,
  Map as MapIcon,
  MessageSquarePlus,
  Search,
  ShieldCheck,
  Store,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { BrowserReadinessDiagnostics } from "./BrowserReadinessDiagnostics";
import {
  buildHelpCenterTopicsCsv,
  downloadHelpCenterCsv,
  parseHelpCenterQueryParam,
} from "./help-center-csv";
import { helpSearchTokens, rankHelpItems, rankRelatedScreens, type HelpSearchFields } from "./help-search";
import { SiteLinkCard } from "./public/site-link-card";
import { SitePageHeader } from "./public/site-page-header";
import { SITEMAP_DIRECTORY_ENTRIES } from "./site-directory-data";

import { MANUAL_PIPELINE_STAGES, manualArticleHref } from "@/domains/creator/public/studio-manual";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { searchUnifiedHelpSections } from "@/shared/components/unified-search-providers";
import { Container, Section } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

type Bilingual = readonly [ko: string, en: string];

interface HelpTopic {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly href: string;
  readonly title: Bilingual;
  readonly description: Bilingual;
  readonly keywords: Bilingual;
}

const TOPICS: readonly HelpTopic[] = [
  {
    id: "start",
    icon: BookOpen,
    href: "/studio/new",
    title: ["처음 시작하기", "Getting started"],
    description: ["무엇을 만들지 고르고 첫 작업을 바로 시작해요.", "Choose what to make and begin your first task quickly."],
    keywords: ["시작 만들기 프로젝트 새 작품", "start create project new work"],
  },
  {
    id: "studio",
    icon: Layers,
    href: "/studio/manual",
    title: ["Studio 사용법", "Using Studio"],
    description: ["캔버스, 레이어, 브러시, 말풍선, 3D, 내보내기를 찾아봐요.", "Learn canvas, layers, brushes, balloons, 3D and export."],
    keywords: ["스튜디오 캔버스 레이어 브러시 말풍선 3d 내보내기", "studio canvas layers brushes balloons 3d export"],
  },
  {
    id: "projects",
    icon: FileWarning,
    href: "/studio",
    title: ["프로젝트, 저장, 복구", "Projects, save & recovery"],
    description: ["최근 프로젝트, 로컬 초안, 버전, 백업과 복구 경로를 확인해요.", "Find recent projects, local drafts, versions, backup and recovery."],
    keywords: ["프로젝트 저장 동기화 복구 백업 오프라인", "project save sync recovery backup offline"],
  },
  {
    id: "market",
    icon: Store,
    href: "/market",
    title: ["소재와 사용권", "Assets & licenses"],
    description: ["소재의 호환성, 라이선스, 설치와 배포 방법을 확인해요.", "Understand compatibility, licenses, installation and distribution."],
    keywords: ["에셋 마켓 라이선스 사용권 설치 배포", "assets market license install publish"],
  },
  {
    id: "account",
    icon: UserRound,
    href: "/settings",
    title: ["계정과 내 데이터", "Account & data"],
    description: ["언어, 기록, 서재 데이터, 가져오기와 내보내기, 계정 설정을 관리해요.", "Manage language, history, library data, import/export and account."],
    keywords: ["계정 설정 데이터 서재 가져오기 내보내기 로그인", "account settings data library import export sign in"],
  },
  {
    id: "data",
    icon: Database,
    href: "/about/data",
    title: ["작품 데이터와 출처", "Story data & sources"],
    description: ["랭킹과 통계, 추정값이 어디에서 왔는지 확인해요.", "See where rankings, statistics and estimates come from."],
    keywords: ["데이터 출처 랭킹 통계 추정값", "data sources ranking stats estimated"],
  },
  {
    id: "rights",
    icon: ShieldCheck,
    href: "/copyright",
    title: ["저작권과 신고", "Copyright & reporting"],
    description: ["콘텐츠 권리, 공개 데이터 정책, 신고와 문의 경로를 확인해요.", "Review content rights, public-data policy, reports and contacts."],
    keywords: ["저작권 권리 신고 정책 개인정보", "copyright rights report policy privacy"],
  },
  {
    id: "sitemap",
    icon: MapIcon,
    href: "/sitemap",
    title: ["전체 기능 찾기", "Find every feature"],
    description: ["메뉴에서 못 찾은 화면을 목적별 사이트맵에서 찾아요.", "Find any screen in the purpose-based site directory."],
    keywords: ["사이트맵 메뉴 전체 기능 페이지 찾기", "sitemap menu all features pages find"],
  },
];

const POPULAR_TERMS: readonly Bilingual[] = [
  ["브러시", "brushes"],
  ["저장", "save"],
  ["말풍선", "balloons"],
  ["라이선스", "license"],
];

interface HelpQuestion {
  readonly question: Bilingual;
  readonly answer: Bilingual;
  readonly href: string;
  readonly link: Bilingual;
  readonly keywords: Bilingual;
}

const QUESTIONS: readonly HelpQuestion[] = [
  {
    question: ["웹툰 작업은 어디서 시작하나요?", "Where do I start a webtoon?"],
    answer: [
      "새로 만들기에서 만들고 싶은 작업을 고르세요. 도구가 낯설다면 Studio 사용법에서 캔버스, 레이어, 브러시, 말풍선 순서로 살펴볼 수 있어요.",
      "Choose what to make from Create. If the tools are new to you, the Studio manual walks through the canvas, layers, brushes and speech balloons.",
    ],
    href: "/studio/new",
    link: ["첫 작업 시작", "Start your first work"],
    keywords: ["시작 새 작품 만들기 처음", "start new work create first"],
  },
  {
    question: ["로컬 저장과 백업은 어떻게 다른가요?", "How does local saving differ from a backup?"],
    answer: [
      "로컬 작업은 지금 쓰는 기기와 브라우저에 저장돼요. 브라우저 데이터를 지우거나 기기를 바꾸기 전에 중요한 작업은 파일로 내보내 보관하세요. 로컬 복구가 클라우드 백업을 대신하지는 않아요.",
      "Local work is stored in your current browser and device. Export important work before clearing browser data or moving to another device. Local recovery does not replace a cloud backup.",
    ],
    href: "/studio/manual",
    link: ["저장·내보내기 안내", "Saving and export guide"],
    keywords: ["저장 백업 복구 내보내기 오프라인 사라짐", "save backup recovery export offline lost"],
  },
  {
    question: ["마켓 리소스를 작품에 사용해도 되나요?", "Can I use marketplace resources in my work?"],
    answer: [
      "소재마다 라이선스와 출처, 상업 이용과 수정, 재배포 조건을 먼저 확인하세요. 같은 마켓 안에서도 사용 조건은 소재마다 다를 수 있어요.",
      "Check each resource's license, source and terms for commercial use, modification and redistribution. Conditions can differ between resources.",
    ],
    href: "/market",
    link: ["리소스와 사용 조건 확인", "Explore resources and terms"],
    keywords: ["에셋 마켓 라이선스 사용권 상업 이용", "assets market license commercial use"],
  },
  {
    question: ["로그인이 안 되면 어떻게 하나요?", "What if I can't sign in?"],
    answer: [
      "로그인하지 않아도 작품 탐색과 이 기기에서의 로컬 편집은 바로 쓸 수 있어요. 로그인 창에서 연결 오류가 나면 서비스 상태를 먼저 확인하고, 계속되면 이용 문의로 알려 주세요.",
      "Browsing and local editing on this device work without signing in. If the sign-in window shows a connection error, check the service status first and contact support if it continues.",
    ],
    href: "/status",
    link: ["서비스 상태 확인", "Check service status"],
    keywords: ["로그인 계정 가입 비밀번호 인증", "sign in login account signup password"],
  },
];

const topicFields = (topic: HelpTopic): HelpSearchFields => ({
  primary: topic.title,
  secondary: [...topic.description, ...topic.keywords],
});

const questionFields = (entry: HelpQuestion): HelpSearchFields => ({
  primary: entry.question,
  secondary: [...entry.answer, ...entry.keywords],
});

export function HelpCenterPage() {
  const bt = useBilingual("HelpCenterPage");
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseHelpCenterQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultId = useId();

  const applyQuery = useCallback(
    (nextValue: string) => {
      setQuery(nextValue);
      const next = new URLSearchParams(searchParams);
      if (nextValue.trim()) {
        next.set("q", nextValue.trim());
      } else {
        next.delete("q");
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const clearSearch = useCallback(() => {
    applyQuery("");
    searchInputRef.current?.focus({ preventScroll: true });
  }, [applyQuery]);

  const tokens = helpSearchTokens(query);
  const searching = tokens.length > 0;
  const filtered = rankHelpItems(TOPICS, topicFields, tokens);
  const matchedQuestions = searching ? rankHelpItems(QUESTIONS, questionFields, tokens) : [];
  const unifiedHelp = searching ? searchUnifiedHelpSections(query) : null;
  const manualResults = unifiedHelp?.manual.items ?? [];
  const courseResults = unifiedHelp?.courses.items ?? [];
  const related = searching
    ? rankRelatedScreens(SITEMAP_DIRECTORY_ENTRIES, tokens, new Set(filtered.map((topic) => topic.href)))
    : [];
  const [faqOpenOverrides, setFaqOpenOverrides] = useState<Record<string, boolean>>({});
  const faqFiltered = matchedQuestions.length > 0;
  useEffect(() => {
    setFaqOpenOverrides({});
  }, [faqFiltered]);
  const questions = faqFiltered ? matchedQuestions : QUESTIONS;
  const nothingFound = searching && filtered.length === 0 && related.length === 0 && matchedQuestions.length === 0 && manualResults.length === 0 && courseResults.length === 0;
  const searchLabel = bt("도움말 검색", "Search help");
  const resultGroups = [
    { id: "topics", label: bt("도움말 주제", "Help topics"), count: filtered.length },
    { id: "screens", label: bt("관련 화면", "Related screens"), count: related.length },
    { id: "manual", label: bt("매뉴얼 문서", "Manual articles"), count: manualResults.length },
    { id: "courses", label: bt("강좌", "Courses"), count: courseResults.length },
    { id: "questions", label: bt("자주 묻는 질문", "Frequently asked questions"), count: matchedQuestions.length },
  ].filter((group) => group.count > 0);
  const resultTargetClass = "scroll-mt-24 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70";
  const focusResults = (id: string) => {
    const target = document.getElementById(`${resultId}-${id}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start", behavior: "instant" });
  };

  const handleCopyHelpLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportHelpCsv = () => {
    const topicRows = filtered.map((topic) => ({
      id: topic.id,
      title: bt(...topic.title),
      description: bt(...topic.description),
      href: topic.href,
    }));
    const faqRows = questions.map((entry) => ({
      question: bt(...entry.question),
      answer: bt(...entry.answer),
      href: entry.href,
    }));
    downloadHelpCenterCsv(
      `toonstudio-help-center-${locale}.csv`,
      buildHelpCenterTopicsCsv(topicRows, faqRows, locale),
    );
  };

  useDocumentTitle(bt("도움말", "Help Center"));

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <SitePageHeader
        size="hero"
        icon={LifeBuoy}
        eyebrow={bt("도움말", "Help")}
        title={bt("막힌 곳을 풀고, 다음 컷으로.", "Get unstuck. Draw the next panel.")}
        description={bt(
          "메뉴 이름을 몰라도 괜찮아요. 하고 싶은 일이나 문제를 검색하면 관련 기능과 안내로 이어 드려요.",
          "You do not need to know the menu name. Search for a task or problem and jump to the right feature or guide.",
        )}
      >
        <label
          data-own-control-size=""
          className="flex min-h-12 max-w-2xl items-center gap-2 rounded-xl border border-line-strong bg-card/90 pl-4 pr-1.5 focus-within:border-accent/55 focus-within:ring-2 focus-within:ring-accent/25"
        >
          <Search size={18} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="sr-only">{searchLabel}</span>
          <input
            ref={searchInputRef}
            type="search"
            aria-label={searchLabel}
            value={query}
            onChange={(event) => applyQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query.length > 0) {
                event.preventDefault();
                clearSearch();
              }
            }}
            placeholder={bt("예: 저장이 안 돼요, 말풍선, 소재 라이선스", "e.g. save failed, speech balloon, asset license")}
            enterKeyHint="search"
            autoComplete="off"
            className="min-h-11 min-w-0 flex-1 bg-transparent py-2 text-sm text-fg outline-none placeholder:text-fg-3"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={clearSearch}
              aria-label={bt("검색어 초기화", "Clear search query")}
              className="inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-fg-2 transition-colors motion-reduce:transition-none hover:bg-raised hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </label>
        <div
          className="mt-3 flex flex-wrap gap-2"
          role="group"
          aria-label={bt("자주 찾는 도움말", "Popular help topics")}
          data-own-control-size=""
        >
          {POPULAR_TERMS.map((term) => {
            const label = bt(...term);
            const active = query === label;
            return (
              <button
                key={term[0]}
                type="button"
                onClick={() => applyQuery(query === label ? "" : label)}
                aria-pressed={active}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card/70 px-3.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2" data-own-control-size="">
          <button
            type="button"
            data-testid="help-center-copy-link"
            onClick={() => void handleCopyHelpLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card/70 px-3.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent"
          >
            {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copiedLink ? bt("검색 주소 복사됨", "Link copied") : bt("도움말 검색 주소 복사", "Copy help search link")}
          </button>
          <button
            type="button"
            data-testid="help-center-export-csv"
            onClick={handleExportHelpCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card/70 px-3.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent"
          >
            <Download size={14} aria-hidden="true" />
            {bt("도움말·FAQ CSV", "Export help & FAQ CSV")}
          </button>
        </div>
        {searching && !nothingFound ? (
          <nav
            aria-label={bt("검색 결과 바로가기", "Jump to search results")}
            className="mt-5 max-w-2xl border-t border-line pt-4"
            data-own-control-size=""
          >
            <p className="mb-2 text-xs font-semibold text-fg-2">
              {bt("찾은 결과로 바로 이동", "Jump to matching results")}
            </p>
            <ul className="flex flex-wrap gap-2">
              {resultGroups.map((group) => (
                <li key={group.id} className="min-w-0 max-w-full">
                  <button
                    type="button"
                    aria-controls={`${resultId}-${group.id}`}
                    onClick={() => focusResults(group.id)}
                    className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-line bg-card/70 px-3 py-2 text-left text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">{group.label}</span>{" "}
                    <span className="rounded-md bg-accent-soft px-1.5 py-0.5 tabular-nums text-accent">{group.count}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </SitePageHeader>

      <Section
        className="mt-10 sm:mt-12 [overflow-wrap:anywhere]"
        title={<span id={`${resultId}-topics`} tabIndex={-1} className={resultTargetClass}>{bt("도움말 주제", "Help topics")}</span>}
        desc={
          searching
            ? formatI18nTemplate(bt("‘{v0}’와 관련된 주제, 화면, 질문, 매뉴얼 문서, 강좌예요.", "Topics, screens, questions, manual articles and courses related to ‘{v0}’."), { v0: query.trim() })
            : bt("주제를 누르면 관련 화면이나 안내로 바로 이동해요.", "Each topic opens the related screen or guide.")
        }
      >
        <p className="sr-only" aria-live="polite">
          {searching
            ? formatI18nTemplate(bt("주제 {v0}개 · 관련 화면 {v1}개 · 질문 {v2}개 · 매뉴얼 {v3}개 · 강좌 {v4}개", "{v0} topics · {v1} related screens · {v2} questions · {v3} manual articles · {v4} courses"), {
              v0: filtered.length,
              v1: related.length,
              v2: matchedQuestions.length,
              v3: manualResults.length,
              v4: courseResults.length,
            })
            : `${filtered.length} ${bt("개 주제", "topics")}`}
        </p>
        {filtered.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2 sm:gap-3 lg:grid-cols-4">
            {filtered.map((topic) => (
              <SiteLinkCard
                key={topic.id}
                layout="tile"
                href={topic.href}
                icon={topic.icon}
                title={bt(...topic.title)}
                description={bt(...topic.description)}
                cta={bt("관련 화면 열기", "Open related screen")}
              />
            ))}
          </div>
        ) : !nothingFound ? (
          <div
            data-own-control-size=""
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line bg-panel/40 px-4 py-3 text-xs leading-5 text-fg-2"
          >
            <p>
              {bt("주제에서는 찾지 못했어요. 아래 관련 화면과 매뉴얼 문서, 강좌, 자주 묻는 질문을 확인해 보세요.", "No topic matched. Check the related screens, manual articles, courses and questions below.")}
            </p>
            <button
              type="button"
              onClick={clearSearch}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              {bt("검색어 지우기", "Clear search")}
            </button>
          </div>
        ) : (
          <div data-own-control-size="">
            <ActionableEmptyState
              icon={CircleHelp}
              art="search"
              title={bt("일치하는 주제를 찾지 못했어요.", "No matching help topic found.")}
              description={bt("다른 표현으로 검색하거나 전체 기능 찾기에서 화면을 골라 보세요.", "Try another phrase or pick a screen from the full directory.")}
              primary={{ href: "/sitemap", label: bt("전체 기능 찾기", "Find every feature") }}
            >
              <button
                type="button"
                onClick={clearSearch}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {bt("검색어 지우기", "Clear search")}
              </button>
            </ActionableEmptyState>
          </div>
        )}

        {related.length > 0 ? (
          <div className="mt-8">
            <h3 id={`${resultId}-screens`} tabIndex={-1} className={`flex items-center gap-2 text-sm font-bold text-fg ${resultTargetClass}`}>
              <Compass size={16} className="text-accent" aria-hidden="true" />
              {bt("관련 화면", "Related screens")}
            </h3>
            <p className="mt-1 text-xs text-fg-3">{bt("전체 기능 목록(사이트맵)에서 검색어와 이름·설명이 맞는 화면이에요.", "Screens from the full site directory whose name or description matches.")}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {related.map((entry) => (
                <SiteLinkCard
                  key={entry.href}
                  layout="compact"
                  href={entry.href}
                  icon={Compass}
                  title={bt(entry.label.ko, entry.label.en)}
                  description={bt(entry.description.ko, entry.description.en)}
                />
              ))}
            </div>
          </div>
        ) : null}

        {manualResults.length > 0 ? (
          <div className="mt-8">
            <h3 id={`${resultId}-manual`} tabIndex={-1} className={`flex items-center gap-2 text-sm font-bold text-fg ${resultTargetClass}`}>
              <BookOpen size={16} className="text-accent" aria-hidden="true" />
              {bt("매뉴얼 문서", "Manual articles")}
            </h3>
            <p className="mt-1 text-xs text-fg-3">{bt("인앱 매뉴얼 본문에서 찾은 문서예요. 문서를 열면 읽은 기능을 관련 작업 공간에서 바로 실행할 수 있어요.", "Articles from the in-app manual. Open one to run what you read in its workspace right away.")}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {manualResults.map((item) => (
                <SiteLinkCard
                  key={item.id}
                  layout="compact"
                  href={item.href}
                  icon={BookOpen}
                  title={item.title}
                  description={item.description}
                />
              ))}
            </div>
          </div>
        ) : null}

        {courseResults.length > 0 ? (
          <div className="mt-8">
            <h3 id={`${resultId}-courses`} tabIndex={-1} className={`flex items-center gap-2 text-sm font-bold text-fg ${resultTargetClass}`}>
              <GraduationCap size={16} className="text-accent" aria-hidden="true" />
              {bt("강좌", "Courses")}
            </h3>
            <p className="mt-1 text-xs text-fg-3">{bt("검색어와 맞는 배우기 강좌예요. 읽고 바로 실습으로 이어갈 수 있어요.", "Learning courses that match your search. Read one and continue straight into practice.")}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {courseResults.map((item) => (
                <SiteLinkCard
                  key={item.id}
                  layout="compact"
                  href={item.href}
                  icon={GraduationCap}
                  title={item.title}
                  description={item.description}
                />
              ))}
            </div>
          </div>
        ) : null}
      </Section>

      {!searching ? (
        <Section
          className="mt-12 sm:mt-14"
          title={bt("한눈에 따라가는 5단계 웹툰 완성 공정", "5-stage webtoon production roadmap")}
          desc={bt("지금 맡은 공정 단계를 누르면 꼭 확인해야 할 체크리스트와 인앱 매뉴얼로 바로 이어져요.", "Open any stage to check its readiness steps and jump into the matching guide.")}
        >
          <ol
            data-testid="help-center-pipeline-roadmap"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            {MANUAL_PIPELINE_STAGES.map((stage) => (
              <li key={stage.id} className="flex">
                <Link
                  href={manualArticleHref(stage.primaryArticleId)}
                  className="group flex min-h-11 w-full flex-col justify-between rounded-2xl border border-line bg-card/80 p-4 transition-colors motion-reduce:transition-none hover:border-accent/55 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]"
                >
                  <div>
                    <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-accent">
                      {stage.stepNumber}
                    </span>
                    <strong className="mt-2 block text-sm font-bold text-fg group-hover:text-accent">
                      {bt(stage.shortLabel.ko, stage.shortLabel.en)}
                    </strong>
                    <p className="mt-1.5 text-xs leading-relaxed text-fg-2">
                      {bt(stage.goal.ko, stage.goal.en)}
                    </p>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                    {bt("공정 가이드 보기", "Read stage guide")}
                    <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      <Section
        className="mt-12 sm:mt-14"
        title={<span id={`${resultId}-questions`} tabIndex={-1} className={resultTargetClass}>{bt("작업을 시작하기 전에", "Before you start drawing")}</span>}
        desc={
          faqFiltered
            ? bt("검색어와 관련된 질문을 펼쳐 두었어요.", "Questions related to your search are expanded.")
            : bt("자주 묻는 질문을 먼저 정리했어요.", "The questions people ask most.")
        }
      >
        <div className="divide-y divide-line border-y border-line">
          {questions.map((entry) => {
            const isOpen = faqOpenOverrides[entry.href] ?? faqFiltered;
            return (
              <details
                key={entry.href}
                open={isOpen}
                onToggle={(event) => {
                  const nextOpen = event.currentTarget.open;
                  setFaqOpenOverrides((prev) =>
                    prev[entry.href] === nextOpen ? prev : { ...prev, [entry.href]: nextOpen },
                  );
                }}
                className="group py-5"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
                  {bt(...entry.question)}
                  <span aria-hidden="true" className="text-accent transition-transform motion-reduce:transition-none group-open:rotate-90">›</span>
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-fg-2 [word-break:keep-all]">{bt(...entry.answer)}</p>
                <Link href={entry.href} className="mt-2 inline-flex min-h-11 min-w-11 items-center gap-2 rounded-lg px-1 text-xs font-bold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
                  {bt(...entry.link)}
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </details>
            );
          })}
        </div>
      </Section>

      <Section
        className="mt-12 sm:mt-14"
        title={bt("그래도 해결되지 않았다면", "Still need a hand?")}
        desc={bt("상황을 알려 주시면 확인 후 안내해 드려요.", "Tell us what happened and we'll follow up.")}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <SiteLinkCard
            layout="compact"
            href="/feedback"
            icon={MessageSquarePlus}
            title={bt("제보·제안 보내기", "Send feedback")}
            description={bt("오류나 불편한 점을 알려 주세요.", "Report a bug or friction point.")}
          />
          <SiteLinkCard
            layout="compact"
            href="/support"
            icon={LifeBuoy}
            title={bt("이용 문의", "Contact support")}
            description={bt("계정, 결제, 이용 문제를 문의해요.", "Ask about accounts, billing or usage.")}
          />
          <SiteLinkCard
            layout="compact"
            href="/accessibility"
            icon={Accessibility}
            title={bt("접근성 안내", "Accessibility")}
            description={bt("키보드·화면 읽기 지원 범위를 확인해요.", "See keyboard and screen reader support.")}
          />
        </div>
      </Section>

      <BrowserReadinessDiagnostics />
    </Container>
  );
}
