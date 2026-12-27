import {
  Accessibility,
  ArrowRight,
  BookOpen,
  ChevronDown,
  CircleHelp,
  Compass,
  Database,
  Download,
  GraduationCap,
  ImageOff,
  LifeBuoy,
  Link2,
  Map as MapIcon,
  MessageSquarePlus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { HelpAnswer } from "./help-center/HelpAnswer";
import { QUESTIONS, TOPICS, questionFields, topicFields } from "./help-center/help-content";
import { HELP_TILES, findHelpTile } from "./help-center/help-tiles";
import {
  buildHelpCenterTopicsCsv,
  downloadHelpCenterCsv,
  parseHelpCenterQueryParam,
} from "./help-center-csv";
import { helpSearchTokens, rankHelpItems, rankRelatedScreens } from "./help-search";
import { SiteLinkCard } from "./public/site-link-card";
import { SITEMAP_DIRECTORY_ENTRIES } from "./site-directory-data";
import { copyPageAddress } from "./copy-page-address";

import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { searchUnifiedHelpSections } from "@/shared/components/unified-search-providers";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import "./help-center/help-center.css";

const RESULT_TARGET = "help-results__target";

/**
 * `/help` — 검색 하나와 그림 타일 여덟 장. 타일을 고르면 첫 줄이 해결 방법인 답이 열리고,
 * 그 자리로 바로 가는 단추가 곁에 있다. 주소 복사·CSV·문의 경로는 ⋯ 안에 있다.
 */
export function HelpCenterPage() {
  const bt = useBilingual("HelpCenterPage");
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseHelpCenterQueryParam(searchParams.get("q")));
  const [heroFailed, setHeroFailed] = useState(false);
  const [faqShelfOpen, setFaqShelfOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultId = useId();
  const answerId = `${resultId}-answer`;
  const tile = findHelpTile(searchParams.get("topic"));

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

  const pickTile = (id: string) => {
    const next = new URLSearchParams(searchParams);
    if (searchParams.get("topic") === id) next.delete("topic");
    else next.set("topic", id);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  useEffect(() => {
    if (!tile) return;
    const target = document.getElementById(answerId);
    target?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [answerId, tile]);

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
  const nothingFound = searching && filtered.length === 0 && related.length === 0 && matchedQuestions.length === 0 && manualResults.length === 0 && courseResults.length === 0;
  const searchLabel = bt("도움말 검색", "Search help");
  const resultGroups = [
    { id: "topics", label: bt("도움말 주제", "Help topics"), count: filtered.length },
    { id: "screens", label: bt("관련 화면", "Related screens"), count: related.length },
    { id: "manual", label: bt("매뉴얼 문서", "Manual articles"), count: manualResults.length },
    { id: "courses", label: bt("강좌", "Courses"), count: courseResults.length },
    { id: "questions", label: bt("자주 묻는 질문", "Frequently asked questions"), count: matchedQuestions.length },
  ].filter((group) => group.count > 0);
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
    await copyPageAddress(shareUrl);
  };

  const handleExportHelpCsv = () => {
    const topicRows = filtered.map((topic) => ({
      id: topic.id,
      title: bt(...topic.title),
      description: bt(...topic.description),
      href: topic.href,
    }));
    const faqRows = (matchedQuestions.length > 0 ? matchedQuestions : QUESTIONS).map((entry) => ({
      question: bt(...entry.question),
      answer: bt(...entry.answer),
      href: entry.href,
    }));
    downloadHelpCenterCsv(
      `toonstudio-help-center-${locale}.csv`,
      buildHelpCenterTopicsCsv(topicRows, faqRows, locale),
    );
  };

  const more: MoreItem[] = [
    { label: bt("매뉴얼", "Manual"), to: "/studio/manual", icon: BookOpen },
    { label: bt("제보", "Report"), to: "/feedback", icon: MessageSquarePlus },
    { label: bt("이용 문의", "Contact support"), to: "/support", icon: LifeBuoy },
    { label: bt("접근성", "Accessibility"), to: "/accessibility", icon: Accessibility },
    { label: bt("전체 기능 찾기", "Find every feature"), to: "/sitemap", icon: MapIcon },
    { label: bt("데이터 출처", "Data sources"), to: "/about/data", icon: Database },
    { label: bt("저작권·신고", "Copyright & reports"), to: "/copyright", icon: ShieldCheck },
    { label: bt("검색 주소 복사", "Copy search link"), icon: Link2, onSelect: () => void handleCopyHelpLink() },
    { label: bt("도움말 CSV", "Help CSV"), icon: Download, onSelect: handleExportHelpCsv },
  ];

  const tileQuestion = tile?.questionHref ? QUESTIONS.find((entry) => entry.href === tile.questionHref) : undefined;

  useDocumentTitle(bt("도움말", "Help Center"));

  return (
    <>
      <div className="help-page">
      <SceneHead scene="reading" size="strip" title={bt("도움말", "Help")} more={more} moreLabel={bt("더보기", "More")} />

      <div className="help-search" role="search">
        <Search size={22} className="help-search__icon" aria-hidden="true" />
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
          placeholder={bt("무엇이 막혔나요?", "What's stuck?")}
          enterKeyHint="search"
          autoComplete="off"
          className="help-search__input"
        />
        {query.length > 0 ? (
          <button type="button" onClick={clearSearch} aria-label={bt("검색어 초기화", "Clear search query")} className="help-search__clear">
            <X size={20} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {searching ? (
        <section className="help-results" aria-label={bt("검색 결과", "Search results")}>
          <p className="sr-only" aria-live="polite">
            {formatI18nTemplate(bt("주제 {v0}개 · 관련 화면 {v1}개 · 질문 {v2}개 · 매뉴얼 {v3}개 · 강좌 {v4}개", "{v0} topics · {v1} related screens · {v2} questions · {v3} manual articles · {v4} courses"), {
              v0: filtered.length,
              v1: related.length,
              v2: matchedQuestions.length,
              v3: manualResults.length,
              v4: courseResults.length,
            })}
          </p>
          {!nothingFound ? (
            <>
            <SurfaceTelemetryAudioHud
              testId="help-center-telemetry-hud"
              title={bt("통합 도움말 검색 분포", "Unified help search distribution")}
              locale={locale}
              className="mb-3"
              segments={[
                { id: "topics", label: bt("주제", "Topics"), value: filtered.length, tone: "good" },
                { id: "screens", label: bt("관련 화면", "Screens"), value: related.length, tone: "accent" },
                { id: "manual", label: bt("매뉴얼", "Manual"), value: manualResults.length, tone: "cool" },
                { id: "courses", label: bt("강좌", "Courses"), value: courseResults.length, tone: "good" },
                { id: "faq", label: bt("FAQ", "FAQ"), value: matchedQuestions.length, tone: "warn" },
              ]}
            />
            <nav aria-label={bt("검색 결과 바로가기", "Jump to search results")} className="help-results__jump">
              {resultGroups.map((group) => (
                <button key={group.id} type="button" aria-controls={`${resultId}-${group.id}`} onClick={() => focusResults(group.id)}>
                  <span>{group.label}</span> <span className="help-results__count">{group.count}</span>
                </button>
              ))}
            </nav>
            </>
          ) : null}

          {nothingFound ? (
            <ActionableEmptyState
              icon={CircleHelp}
              art="search"
              title={bt("일치하는 주제를 찾지 못했어요.", "No matching help topic found.")}
              description={bt("다른 말로 찾거나 전체 기능에서 고르세요.", "Try other words or pick from every feature.")}
              primary={{ href: "/sitemap", label: bt("전체 기능 찾기", "Find every feature") }}
            >
              <button type="button" onClick={clearSearch} className="help-results__clear">
                {bt("검색어 지우기", "Clear search")}
              </button>
            </ActionableEmptyState>
          ) : null}

          {filtered.length > 0 ? (
            <div className="help-results__group">
              <h2 id={`${resultId}-topics`} tabIndex={-1} className={RESULT_TARGET}>{bt("도움말 주제", "Help topics")}</h2>
              <div className="help-results__grid">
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
            </div>
          ) : null}

          {related.length > 0 ? (
            <div className="help-results__group">
              <h3 id={`${resultId}-screens`} tabIndex={-1} className={RESULT_TARGET}><Compass size={18} aria-hidden="true" />{bt("관련 화면", "Related screens")}</h3>
              <div className="help-results__grid">
                {related.map((entry) => (
                  <SiteLinkCard key={entry.href} layout="compact" href={entry.href} icon={Compass} title={bt(entry.label.ko, entry.label.en)} description={bt(entry.description.ko, entry.description.en)} />
                ))}
              </div>
            </div>
          ) : null}

          {manualResults.length > 0 ? (
            <div className="help-results__group">
              <h3 id={`${resultId}-manual`} tabIndex={-1} className={RESULT_TARGET}><BookOpen size={18} aria-hidden="true" />{bt("매뉴얼 문서", "Manual articles")}</h3>
              <div className="help-results__grid">
                {manualResults.map((item) => (
                  <SiteLinkCard key={item.id} layout="compact" href={item.href} icon={BookOpen} title={item.title} description={item.description} />
                ))}
              </div>
            </div>
          ) : null}

          {courseResults.length > 0 ? (
            <div className="help-results__group">
              <h3 id={`${resultId}-courses`} tabIndex={-1} className={RESULT_TARGET}><GraduationCap size={18} aria-hidden="true" />{bt("강좌", "Courses")}</h3>
              <div className="help-results__grid">
                {courseResults.map((item) => (
                  <SiteLinkCard key={item.id} layout="compact" href={item.href} icon={GraduationCap} title={item.title} description={item.description} />
                ))}
              </div>
            </div>
          ) : null}

          {matchedQuestions.length > 0 ? (
            <div className="help-results__group">
              <h3 id={`${resultId}-questions`} tabIndex={-1} className={RESULT_TARGET}><CircleHelp size={18} aria-hidden="true" />{bt("자주 묻는 질문", "Frequently asked questions")}</h3>
              <div className="help-results__faq">
                {matchedQuestions.map((entry) => (
                  <details key={entry.href} open className="help-answer__faq">
                    <summary>{bt(...entry.question)}</summary>
                    <p>{bt(...entry.answer)}</p>
                    <Link href={entry.href} className="help-results__faq-link">
                      {bt(...entry.link)}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </details>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <>
          <PictureGrid min="clamp(9.5rem, 20vw, 15rem)" label={bt("도움말 주제", "Help topics")} className="help-tiles">
            {HELP_TILES.map((entry) => (
              <PictureTile
                key={entry.id}
                scene={entry.scene}
                label={bt(...entry.label)}
                selected={tile?.id === entry.id}
                onSelect={() => pickTile(entry.id)}
              />
            ))}
          </PictureGrid>
          {tile ? (
            <HelpAnswer
              key={tile.id}
              id={answerId}
              tile={tile}
              {...(tileQuestion ? { question: { question: bt(...tileQuestion.question), answer: bt(...tileQuestion.answer) } } : {})}
            />
          ) : null}
        </>
      )}
      </div>
      <section
        aria-label={bt("도움말 화실 안내", "Atelier help guide")}
        className="mx-auto mt-2 max-w-[var(--site-content-max,82.5rem)] space-y-4 px-[var(--site-page-gutter,1.5rem)] pb-8 [word-break:keep-all]"
      >
        <div
          data-testid="help-center-atelier-card"
          className="grid overflow-hidden rounded-2xl border border-line bg-card md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]"
        >
          <div className="relative aspect-video w-full overflow-hidden bg-raised">
            {heroFailed ? (
              <div
                role="img"
                aria-label={bt("햇빛 드는 창가 책상에 정리된 도움말 참고서", "Organized reference books on a sunlit studio desk")}
                className="flex size-full flex-col items-center justify-center gap-1.5 bg-raised px-4 text-center text-xs font-medium text-fg-2"
              >
                <ImageOff size={20} aria-hidden="true" className="text-fg-3" />
                <span>{bt("도움말 책상", "Help desk")}</span>
              </div>
            ) : (
              <img
                src="/brand/atelier-page-heroes/help-center-hero.webp"
                alt={bt("햇빛 드는 창가 책상에 정리된 도움말 참고서와 따뜻한 차", "Reference books and warm tea on a sunlit wooden studio desk")}
                width={960}
                height={540}
                loading="lazy"
                decoding="async"
                onError={() => setHeroFailed(true)}
                className="size-full object-cover"
              />
            )}
          </div>
          <div className="flex flex-col justify-between gap-4 p-5">
            <div className="space-y-1.5">
              <h2 className="m-0 text-lg font-bold tracking-tight text-fg [text-wrap:balance]">
                {bt("막힌 곳이 있으면 천천히 찾아봐요", "Take a calm look when something gets stuck")}
              </h2>
              <p className="m-0 text-sm leading-6 text-fg-2">
                {bt(
                  "위 그림 타일을 누르거나 검색하면 바로 해결 방법과 이동 단추가 열려요.",
                  "Tap a tile above or search to jump straight to the fix.",
                )}
              </p>
            </div>
            <nav
              aria-label={bt("자주 찾는 도움 경로", "Quick help paths")}
              className="flex flex-wrap gap-2"
            >
              <Link
                href="/studio/new"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 text-xs font-semibold text-fg no-underline transition-[background-color,color,transform] duration-150 hover:bg-accent-soft hover:text-accent active:scale-[0.98] motion-reduce:transition-none"
              >
                <span>{bt("처음 시작하기", "First steps")}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <Link
                href="/studio/manual/save-recovery"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 text-xs font-semibold text-fg no-underline transition-[background-color,color,transform] duration-150 hover:bg-accent-soft hover:text-accent active:scale-[0.98] motion-reduce:transition-none"
              >
                <span>{bt("저장·복구 안내", "Save & recovery")}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <Link
                href="/status"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 text-xs font-semibold text-fg no-underline transition-[background-color,color,transform] duration-150 hover:bg-accent-soft hover:text-accent active:scale-[0.98] motion-reduce:transition-none"
              >
                <span>{bt("서비스 상태", "Service status")}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </nav>
          </div>
        </div>

        {!searching ? (
          <details
            data-testid="help-center-faq-shelf"
            open={faqShelfOpen}
            onToggle={(event) => setFaqShelfOpen(event.currentTarget.open)}
            className="group border-t border-line pt-2"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-[color] duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <CircleHelp size={16} aria-hidden="true" className="shrink-0 text-accent" />
                <span>{bt("자주 묻는 질문 모아보기", "Frequently asked questions")}</span>
                <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                  {QUESTIONS.filter((entry) => entry.href !== tileQuestion?.href).length}
                </span>
              </span>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            {faqShelfOpen ? (
              <ul className="m-0 list-none divide-y divide-line/60 px-1 pb-2 pt-1">
                {QUESTIONS.filter((entry) => entry.href !== tileQuestion?.href).map((entry) => (
                  <li key={entry.href} className="py-3">
                    <p className="m-0 text-sm font-bold text-fg">{bt(...entry.question)}</p>
                    <p className="m-0 mt-1 text-sm leading-6 text-fg-2">{bt(...entry.answer)}</p>
                    <Link
                      href={entry.href}
                      className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-accent no-underline hover:underline"
                    >
                      <span>{bt(...entry.link)}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </details>
        ) : null}

        <AtelierPageVisualHero
          {...resolveAtelierHorizonHeroLocale("help-center", lang)}
          testId="help-center-hero"
        />
      </section>
    </>
  );
}
