import {
  Accessibility,
  ArrowRight,
  BookOpen,
  Check,
  CircleHelp,
  Compass,
  Database,
  Download,
  GraduationCap,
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
  const [copiedLink, setCopiedLink] = useState(false);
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
    { label: copiedLink ? bt("검색 주소 복사됨", "Link copied") : bt("검색 주소 복사", "Copy search link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyHelpLink() },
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
      <div className="mx-auto mt-6 max-w-5xl px-4 pb-8">
        <AtelierPageVisualHero
          {...resolveAtelierHorizonHeroLocale("help-center", lang)}
          testId="help-center-hero"
        />
      </div>
    </>
  );
}
