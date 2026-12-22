import { ArrowRight, ChevronDown, ChevronRight, MessageSquareText, PenLine, Rocket, Save, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { ManualCategoryIcon } from "./ManualCategoryIcon";
import { ManualCrossToolTranslator, ManualFiveStageCompass } from "./ManualInteractiveWorkbench";
import { ManualPipelineCompassSection } from "./ManualPipelineCompassSection";
import { ManualRolePlaybookAndXray } from "./ManualRolePlaybookAndXray";
import { MANUAL_CROSS_TOOL_CONCEPTS, preserveManualReturnQuery } from "./manual-workbench-model";
import { MANUAL_CATEGORIES, type ManualArticle } from "./studio-manual-data";
import {
  findManualCategory,
  highlightManualText,
  manualArticleHref,
  manualArticlesInCategory,
  searchManual,
} from "./studio-manual-search";

const ART_ROOT = "/brand/illustrated-20260928";

const CATEGORY_DOMAIN_PIGMENT: Readonly<Record<string, "draw" | "3d" | "character" | "market" | "collab">> = {
  start: "character",
  drawing: "draw",
  comic: "market",
  three: "3d",
  "ai-tools": "collab",
  output: "collab",
  help: "3d",
};

const QUICK_START: readonly { readonly id: string; readonly icon: LucideIcon; readonly ko: string; readonly en: string; readonly detailKo: string; readonly detailEn: string }[] = [
  { id: "getting-started", icon: Rocket, ko: "작업 준비", en: "Set up", detailKo: "캔버스를 열고 연습 문서 만들기", detailEn: "Open a canvas and a practice file" },
  { id: "brushes", icon: PenLine, ko: "그리기", en: "Draw", detailKo: "브러시 고르고 시험 획 긋기", detailEn: "Pick a brush and test strokes" },
  { id: "lettering", icon: MessageSquareText, ko: "대사 넣기", en: "Add dialogue", detailKo: "말풍선과 읽기 순서 확인", detailEn: "Balloons and reading order" },
  { id: "save-recovery", icon: Save, ko: "안전하게 보관", en: "Keep it safe", detailKo: "저장 상태와 백업 확인", detailEn: "Check saves and backups" },
];

function HighlightedText({ text, query }: { readonly text: string; readonly query: string }) {
  return (
    <>
      {highlightManualText(text, query).map((segment, index) => segment.match
        ? <mark key={index} className="manual-mark">{segment.text}</mark>
        : <span key={index}>{segment.text}</span>)}
    </>
  );
}

function ResultCard({
  article,
  query,
  onNavigate,
  currentSearch,
}: {
  readonly article: ManualArticle;
  readonly query: string;
  readonly onNavigate: () => void;
  readonly currentSearch: string;
}) {
  const bt = useBilingual("StudioManualPage.result");
  const category = findManualCategory(article.category);
  return (
    <Link
      className="manual-result"
      to={preserveManualReturnQuery(manualArticleHref(article.id), currentSearch)}
      onClick={onNavigate}
    >
      <span className="manual-result-icon" aria-hidden="true"><ManualCategoryIcon categoryId={article.category} size={18} /></span>
      <span className="manual-result-copy">
        <span className="manual-eyebrow">{category ? bt(category.title, category.titleEn) : article.category}</span>
        <strong lang="ko"><HighlightedText text={article.title} query={query} /></strong>
        <span lang="ko"><HighlightedText text={article.summary} query={query} /></span>
      </span>
      <ChevronRight size={18} className="manual-result-arrow" aria-hidden="true" />
    </Link>
  );
}

export function ManualSearchResults({
  query,
  category,
  onReset,
  onPickQuery,
  onNavigate,
  suggestions,
  currentSearch = "",
}: {
  readonly query: string;
  readonly category: string;
  readonly onReset: () => void;
  readonly onPickQuery: (query: string) => void;
  readonly onNavigate: () => void;
  readonly suggestions: readonly string[];
  readonly currentSearch?: string;
}) {
  const bt = useBilingual("StudioManualPage.results");
  const articles = searchManual(query, category);
  return (
    <section aria-labelledby="manual-results-title" className="manual-results">
      <div className="manual-results-heading">
        <h2 id="manual-results-title">{bt("검색 결과", "Search results")}</h2>
        <p role="status">{bt(`${articles.length}개 문서`, `${articles.length} articles`)}</p>
      </div>
      {articles.length > 0 ? (
        <div className="manual-result-list">
          {articles.map((article) => (
            <ResultCard
              key={article.id}
              article={article}
              query={query}
              onNavigate={onNavigate}
              currentSearch={currentSearch}
            />
          ))}
        </div>
      ) : (
        <div className="manual-empty">
          <Search size={22} aria-hidden="true" />
          <h3>{bt("검색 결과가 없어요", "No matching articles")}</h3>
          <p>{bt("짧은 기능 이름이나 다른 표현으로 찾아보세요.", "Try a shorter feature name or another word.")}</p>
          <div className="manual-chips" aria-label={bt("추천 검색어", "Suggested searches")}>
            {suggestions.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => onPickQuery(suggestion)}>{suggestion}</button>
            ))}
          </div>
          <button type="button" className="manual-secondary" onClick={onReset}>{bt("전체 문서 보기", "Show all articles")}</button>
        </div>
      )}
    </section>
  );
}

/** 매뉴얼 첫 화면: 빠른 시작 4단계, 5단계 공정 나침반, 익숙한 개념 변환표, 분류별 카드. */
export function ManualHomeView({
  onNavigate,
  onPickQuery,
  currentSearch = "",
}: {
  readonly onNavigate: () => void;
  readonly onPickQuery?: (query: string) => void;
  readonly currentSearch?: string;
}) {
  const bt = useBilingual("StudioManualPage.home");
  return (
    <>
      <section className="manual-start" aria-labelledby="manual-start-title">
        <div className="manual-section-heading">
          <span className="manual-eyebrow">Quick start</span>
          <h2 id="manual-start-title">{bt("처음이라면, 한 컷부터.", "New here? Start with one panel.")}</h2>
          <p>{bt("도구를 전부 외우기보다 작은 작업 하나를 순서대로 완성해 보세요.", "Instead of memorizing every tool, finish one small task step by step.")}</p>
        </div>
        <ol className="manual-steps">
          {QUICK_START.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.id}>
                <Link
                  to={preserveManualReturnQuery(manualArticleHref(step.id), currentSearch)}
                  onClick={onNavigate}
                >
                  <span className="manual-step-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <Icon size={20} className="manual-step-icon" aria-hidden="true" />
                  <strong>{bt(step.ko, step.en)}</strong>
                  <span>{bt(step.detailKo, step.detailEn)}</span>
                  <ArrowRight size={16} className="manual-step-arrow" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <ManualFiveStageCompass
        currentSearch={currentSearch}
        onNavigate={onNavigate}
        onApplySearchKeyword={onPickQuery}
      />

      <section className="manual-atelier-showcase manual-no-print" aria-labelledby="manual-atelier-showcase-title">
        <div className="manual-section-heading">
          <span className="manual-eyebrow">Workflow illustration</span>
          <h2 id="manual-atelier-showcase-title">{bt("기획과 AI 초안 한눈에 보기", "Planning and AI drafts at a glance")}</h2>
          <p>{bt("이야기 지도로 기획하고 AI 디렉터에게 초안을 받는 흐름을 안내 그림으로 먼저 확인하세요.", "See how to plan on a story map and get drafts from the AI director, with guide illustrations.")}</p>
        </div>
        <div className="manual-atelier-showcase-grid">
          <Link
            to={preserveManualReturnQuery("/studio/storyworld", currentSearch)}
            onClick={onNavigate}
            className="manual-atelier-showcase-card"
          >
            <img
              src="/images/atelier-mindmap-story-stage.webp"
              alt={bt("마인드맵 스토리 기획과 세로 콘티 컷 연속성 안내 일러스트", "Mindmap story planning and vertical storyboard continuity illustration")}
              width={1376}
              height={768}
              loading="lazy"
              decoding="async"
            />
            <div className="manual-atelier-showcase-copy">
              <strong>{bt("마인드맵 · 스토리 연속성 · 콘티 컷", "Mindmap, continuity & story cuts")}</strong>
              <span>{bt("인물 관계와 회차 대본을 컷 카드·개연성 점검과 바로 잇습니다.", "Link character arcs and scripts directly to cut cards and plausibility checks.")}</span>
            </div>
          </Link>
          <Link
            to={preserveManualReturnQuery("/studio/ai-lab", currentSearch)}
            onClick={onNavigate}
            className="manual-atelier-showcase-card"
          >
            <img
              src="/images/atelier-ai-director-stage.webp"
              alt={bt("컷 구도 초안을 띄운 태블릿과 포즈 스케치가 놓인 책상 안내 그림", "Guide illustration of a desk with a tablet showing a shot draft and pose sketches")}
              width={1376}
              height={768}
              loading="lazy"
              decoding="async"
            />
            <div className="manual-atelier-showcase-copy">
              <strong>{bt("AI 디렉터 · 외부 AI 연결", "AI director & external AI")}</strong>
              <span>{bt("이야기·구도·번역 초안을 글로 받고, 어떤 AI가 연결됐는지 한 화면에서 확인합니다.", "Get written drafts for story, shots and translation, and see which AI is connected, on one screen.")}</span>
            </div>
          </Link>
        </div>
      </section>

      <ManualPipelineCompassSection onNavigate={onNavigate} currentSearch={currentSearch} />

      <ManualRolePlaybookAndXray onNavigate={onNavigate} />

      <details
        className="manual-translator-disclosure manual-no-print"
        data-testid="manual-translator-disclosure"
      >
        <summary className="manual-translator-disclosure-summary">
          <span>{bt("클립 스튜디오 · 포토샵 용어 변환표", "Clip Studio & Photoshop term translator")}</span>
          <span className="manual-translator-disclosure-meta">
            <span className="manual-translator-disclosure-count">
              {bt(`${MANUAL_CROSS_TOOL_CONCEPTS.length}개 개념`, `${MANUAL_CROSS_TOOL_CONCEPTS.length} concepts`)}
            </span>
            <ChevronDown size={16} aria-hidden="true" className="manual-translator-disclosure-chevron" />
          </span>
        </summary>
        <ManualCrossToolTranslator
          currentSearch={currentSearch}
          onNavigate={onNavigate}
          onApplySearchKeyword={onPickQuery}
        />
      </details>

      <section className="manual-category-section" aria-labelledby="manual-categories-title">
        <div className="manual-section-heading">
          <span className="manual-eyebrow">Browse by topic</span>
          <h2 id="manual-categories-title">{bt("기능별 매뉴얼", "Guides by topic")}</h2>
          <p>{bt("분류를 고르면 관련 문서와 바로 열 수 있는 작업 공간을 함께 볼 수 있어요.", "Each topic lists its articles and the workspace you can open right away.")}</p>
        </div>
        <nav className="manual-topic-pills manual-no-print" aria-label={bt("매뉴얼 주제 바로가기", "Jump to manual topics")}>
          {MANUAL_CATEGORIES.map((category) => (
            <a
              key={category.id}
              href={`#manual-topic-${category.id}`}
              data-manual-domain={CATEGORY_DOMAIN_PIGMENT[category.id] ?? "draw"}
              className="manual-topic-pill fx-press"
            >
              <ManualCategoryIcon categoryId={category.id} size={14} />
              <span>{bt(category.title, category.titleEn)}</span>
            </a>
          ))}
        </nav>
        <div className="manual-category-grid">
          {MANUAL_CATEGORIES.map((category) => {
            const articles = manualArticlesInCategory(category.id);
            const domain = CATEGORY_DOMAIN_PIGMENT[category.id] ?? "draw";
            return (
              <article key={category.id} id={`manual-topic-${category.id}`} data-manual-domain={domain} className="manual-category-card" aria-labelledby={`manual-category-${category.id}`}>
                <div className="manual-category-art">
                  <img
                    src={`${ART_ROOT}/${category.art}-320.webp`}
                    width={320}
                    height={319}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="manual-category-icon" aria-hidden="true"><ManualCategoryIcon categoryId={category.id} size={18} /></span>
                </div>
                <div className="manual-category-body">
                  <h3 id={`manual-category-${category.id}`}>{bt(category.title, category.titleEn)}</h3>
                  <p>{bt(category.description, category.descriptionEn)} · {bt(`${articles.length}개 문서`, `${articles.length} articles`)}</p>
                  <ul>
                    {articles.map((article) => (
                      <li key={article.id}>
                        <Link
                          to={preserveManualReturnQuery(manualArticleHref(article.id), currentSearch)}
                          onClick={onNavigate}
                          lang="ko"
                        >
                          {article.title}
                          <ChevronRight size={14} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
