import { BookMarked, BookOpen, Check, Copy, Download, Lightbulb, Search, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import {
  ENGINEERING_GLOSSARY,
  GLOSSARY_CATEGORIES,
  type GlossaryCategoryId,
} from "./engineering-glossary-content";
import { downloadEngineeringGlossaryCsv } from "./engineering-glossary-csv";
import { GLOSSARY_LINK_PAGE_LABELS, buildGlossaryLinkMapFromStory, resolveGlossaryLink, type GlossaryLinkTarget } from "./engineering-glossary-links";
import { isTechnologyTestEnvironment, loadTechnologyDataset } from "./engineering-technology-loader";
import { EngineeringKeySummary, EngineeringMetaChip } from "./EngineeringLongform";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";
import { useEngineeringLocale } from "./use-engineering-locale";

import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringGlossaryPage", ko, en);

const CATEGORY_BY_ID = new Map(GLOSSARY_CATEGORIES.map((category) => [category.id, category]));

function parseGlossaryCategory(raw: string | null): "all" | GlossaryCategoryId {
  if (!raw || raw === "all") return "all";
  return CATEGORY_BY_ID.has(raw as GlossaryCategoryId) ? (raw as GlossaryCategoryId) : "all";
}

function buildLinksByTerm(
  lookup: (id: string) => GlossaryLinkTarget | undefined,
): ReadonlyMap<string, readonly GlossaryLinkTarget[]> {
  return new Map(ENGINEERING_GLOSSARY.map((term) => [
    term.id,
    term.chapters.flatMap((id): GlossaryLinkTarget[] => {
      const target = lookup(id);
      return target ? [target] : [];
    }),
  ]));
}

const SYNC_LINKS_BY_TERM = buildLinksByTerm(resolveGlossaryLink);

function useGlossaryTermLinks(): ReadonlyMap<string, readonly GlossaryLinkTarget[]> {
  const [linksByTerm, setLinksByTerm] = useState<ReadonlyMap<string, readonly GlossaryLinkTarget[]>>(
    () => SYNC_LINKS_BY_TERM,
  );
  useEffect(() => {
    if (isTechnologyTestEnvironment()) return undefined;
    let cancelled = false;
    void loadTechnologyDataset("story")
      .then((story) => {
        if (cancelled) return;
        const map = buildGlossaryLinkMapFromStory(story);
        setLinksByTerm(buildLinksByTerm((id) => map.get(id)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return linksByTerm;
}

function useAtlasCardNames(): ReadonlyMap<string, string> | null {
  const [names, setNames] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import("./engineering-atlas-content")
      .then(async ({ ENGINEERING_ATLAS_ENTRIES }) => {
        const entries =
          ENGINEERING_ATLAS_ENTRIES.length > 0 || isTechnologyTestEnvironment()
            ? ENGINEERING_ATLAS_ENTRIES
            : (await loadTechnologyDataset("atlas")).entries;
        if (cancelled) return;
        setNames(new Map(entries.map((entry) => [entry.id, entry.name])));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

const INITIAL_VISIBLE = 24;

export function EngineeringGlossaryPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  useDocumentTitle(bi("기술 용어집 · ToonStudio", "Technology glossary · ToonStudio"));

  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [category, setCategory] = useState<"all" | GlossaryCategoryId>(() => parseGlossaryCategory(searchParams.get("area")));
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE);
  const [copied, setCopied] = useState(false);
  const atlasNames = useAtlasCardNames();
  const LINKS_BY_TERM = useGlossaryTermLinks();

  const syncUrl = (nextQuery: string, nextCategory: "all" | GlossaryCategoryId) => {
    const next = new URLSearchParams(searchParams);
    if (nextQuery.trim()) next.set("q", nextQuery.trim());
    else next.delete("q");
    if (nextCategory !== "all") next.set("area", nextCategory);
    else next.delete("area");
    setSearchParams(next, { replace: true });
  };

  const updateQuery = (value: string) => {
    setQuery(value);
    syncUrl(value, category);
  };

  const updateCategory = (nextCategory: "all" | GlossaryCategoryId) => {
    setCategory(nextCategory);
    syncUrl(query, nextCategory);
  };

  const copyFilterLink = async () => {
    const href = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    await navigator.clipboard?.writeText(href);
    setCopied(true);
  };

  const terms = useMemo(() => {
    const normalized = query.normalize("NFKC").trim().toLocaleLowerCase();
    return ENGINEERING_GLOSSARY.filter((term) => {
      if (category !== "all" && term.category !== category) return false;
      if (!normalized) return true;
      return [term.term.ko, term.term.en, term.definition.ko, term.definition.en, term.analogy.ko, term.analogy.en, term.inToonstudio.ko, term.inToonstudio.en]
        .join(" ")
        .toLocaleLowerCase()
        .includes(normalized);
    });
  }, [query, category]);

  const autoExpand = Boolean(query.trim()) || category !== "all" || Boolean(location.hash);
  const visibleTerms = autoExpand ? terms : terms.slice(0, visibleLimit);
  const remainingTerms = Math.max(0, terms.length - visibleTerms.length);

  const filterButton = (active: boolean) => cx(
    "min-h-11 rounded-full border px-4 py-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
    active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent/40 hover:text-fg",
  );

  return (
    <EngineeringPageFrame pageId="glossary">
      <EngineeringPageIntro
        pageId="glossary"
        eyebrow={bi("세미나 Q&A 기술 용어집", "GLOSSARY · FOR SEMINAR Q&A")}
        title={bi("기술 용어집", "Technology glossary")}
        description={bi(
          "발표에 나오는 기술 용어를 쉬운 말로 풀었습니다. 정의는 한 줄, 비유는 일상 사물, ‘툰스튜디오에서는’에는 실제 적용 위치와 선택 이유를 적었습니다.",
          "Every technical term in the talk, explained plainly: a one-line definition, an everyday analogy and, under ‘In ToonStudio’, where and why it is used.",
        )}
        aside={
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              data-testid="glossary-copy-link"
              onClick={() => void copyFilterLink()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? bi("링크 복사됨", "Link copied") : bi("검색 링크 복사", "Copy filter link")}
            </button>
            <button
              type="button"
              data-testid="glossary-export-csv"
              onClick={() => downloadEngineeringGlossaryCsv(terms, locale)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={15} aria-hidden="true" />
              {bi("용어집 CSV", "Glossary CSV")}
            </button>
          </div>
        }
      />

      <EngineeringKeySummary
        className="mb-8"
        points={[
          bi("용어마다 정의는 한 줄로, 비유는 일상 사물로, ‘툰스튜디오에서는’에 실제 적용 위치와 선택 이유를 적었습니다.", "Each term gets a one-line definition, an everyday analogy and, under ‘In ToonStudio’, where it is actually used and why."),
          bi("검색과 분야 필터로 발표 중에도 바로 찾을 수 있고, 용어마다 관련 챕터로 이어지는 ‘더 읽기’가 붙어 있습니다. 더 깊은 설명이 있는 용어에는 ‘기술 도감 카드’ 링크도 있습니다.", "Search and area filters find a term mid-talk, and every term links onward to the chapter that uses it. Terms with a deeper write-up also link to a tech atlas card."),
        ]}
        meta={(
          <>
            <EngineeringMetaChip>{formatI18nTemplate(String(bi("용어 {value0}", "{value0} terms")), { value0: ENGINEERING_GLOSSARY.length })}</EngineeringMetaChip>
            <EngineeringMetaChip>{formatI18nTemplate(String(bi("분야 {value0}", "{value0} areas")), { value0: GLOSSARY_CATEGORIES.length })}</EngineeringMetaChip>
          </>
        )}
      />

      <section aria-labelledby="glossary-filter-title" className="grid gap-4 rounded-3xl border border-line/70 bg-panel/55 p-3 sm:p-4">
        <h2 id="glossary-filter-title" className="sr-only">{bi("용어 검색과 분야 필터", "Search and filter terms")}</h2>
        <label className="relative block max-w-xl">
          <span className="sr-only">{bi("용어 검색", "Search terms")}</span>
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg-3" />
          <input
            type="search"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={bi("용어 검색 (예: WASM, 스태빌라이저, 오프라인)", "Search terms — e.g. WASM, stabilizer, offline")}
            className="min-h-11 w-full rounded-2xl border border-line bg-card py-3 pl-11 pr-4 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label={bi("분야별 보기", "Filter by area")}>
          <button type="button" onClick={() => updateCategory("all")} aria-pressed={category === "all"} className={filterButton(category === "all")}>
            {bi("전체", "All")} · {ENGINEERING_GLOSSARY.length}
          </button>
          {GLOSSARY_CATEGORIES.map((item) => {
            const count = ENGINEERING_GLOSSARY.filter((term) => term.category === item.id).length;
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => updateCategory(active ? "all" : item.id)}
                aria-pressed={active}
                title={bi(item.hint.ko, item.hint.en)}
                className={filterButton(active)}
              >
                {bi(item.label.ko, item.label.en)} · {count}
              </button>
            );
          })}
        </div>
        <p className="px-1 text-xs text-fg-3" role="status">
          {formatI18nTemplate(String(bi("{value0}개 용어", "{value0} terms")), { value0: terms.length })}
        </p>
      </section>

      <section aria-labelledby="glossary-terms-title" className="mt-6">
        <h2 id="glossary-terms-title" className="sr-only">{bi("용어 목록", "Terms")}</h2>
        {terms.length === 0 ? (
          <ActionableEmptyState
            icon={Search}
            art="search"
            title={bi("검색 결과가 없습니다", "No matching terms")}
            description={bi("다른 단어로 검색하거나 분야 필터를 바꾸면 다시 찾을 수 있습니다.", "Try another keyword or change the area filter.")}
            primary={{ href: "/about/technology", label: bi("기술 허브로 가기", "Go to the engineering hub") }}
          >
            <button
              type="button"
              onClick={() => { setQuery(""); setCategory("all"); syncUrl("", "all"); }}
              className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 hover:border-accent/50 hover:text-accent"
            >
              {bi("검색·필터 초기화", "Reset search & filters")}
            </button>
          </ActionableEmptyState>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              {visibleTerms.map((term) => {
                const termCategory = CATEGORY_BY_ID.get(term.category);
                const links = LINKS_BY_TERM.get(term.id) ?? [];
                const atlasCards = (term.atlasIds ?? []).flatMap((id) => {
                  const name = atlasNames?.get(id);
                  return name ? [{ id, name }] : [];
                });
                return (
                  <article key={term.id} id={`glossary-${term.id}`} className="flex scroll-mt-32 flex-col rounded-3xl border border-line/70 bg-card/70 p-5 shadow-sm sm:p-6">
                    <div className="flex flex-wrap items-center gap-2">
                      {termCategory ? (
                        <span className="rounded-full border border-accent/35 bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
                          {bi(termCategory.label.ko, termCategory.label.en)}
                        </span>
                      ) : null}
                      <h3 className="text-lg font-bold text-fg">{bi(term.term.ko, term.term.en)}</h3>
                    </div>
                    <p className="mt-3 text-sm font-bold leading-7 text-fg">{bi(term.definition.ko, term.definition.en)}</p>
                    <div className="mt-3 rounded-2xl bg-raised/60 p-4">
                      <p className="flex items-center gap-2 text-xs font-bold text-fg-2">
                        <Lightbulb size={14} className="text-accent-2" aria-hidden="true" />
                        {bi("쉬운 비유", "Plain analogy")}
                      </p>
                      <p className="mt-2 text-sm leading-7 text-fg-2">{bi(term.analogy.ko, term.analogy.en)}</p>
                    </div>
                    <div className="mt-3 rounded-2xl border border-line bg-panel/50 p-4">
                      <p className="flex items-center gap-2 text-xs font-bold text-fg-2">
                        <Wrench size={14} className="text-accent" aria-hidden="true" />
                        {bi("툰스튜디오에서는", "In ToonStudio")}
                      </p>
                      <p className="mt-2 text-sm leading-7 text-fg-2">{bi(term.inToonstudio.ko, term.inToonstudio.en)}</p>
                    </div>
                    {links.length > 0 || atlasCards.length > 0 ? (
                      <div className="mt-4 grid gap-2 text-xs">
                        {atlasCards.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-fg-3">{bi("기술 도감 카드:", "Tech atlas cards:")}</span>
                            {atlasCards.map((card) => (
                              <Link
                                key={card.id}
                                href={`/about/technology/atlas#${card.id}`}
                                data-atlas-id={card.id}
                                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-3 py-1.5 font-bold text-accent transition-colors hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <BookOpen size={12} aria-hidden="true" className="shrink-0" />
                                {card.name}
                              </Link>
                            ))}
                          </div>
                        ) : null}
                        {links.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-fg-3">{bi("더 읽기:", "Read more:")}</span>
                            {links.map((target) => (
                              <Link
                                key={target.id}
                                href={target.href}
                                data-chapter-id={target.id}
                                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-3 py-1.5 font-bold text-accent transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <span className="font-display text-xs font-bold uppercase tracking-[0.08em] text-fg-3">
                                  {bi(GLOSSARY_LINK_PAGE_LABELS[target.page].ko, GLOSSARY_LINK_PAGE_LABELS[target.page].en)}
                                </span>
                                {bi(target.title.ko, target.title.en)}
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
            {remainingTerms > 0 ? (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + INITIAL_VISIBLE)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-accent/45 bg-accent-soft px-5 py-2.5 text-sm font-bold text-accent transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {formatI18nTemplate(String(bi("항목 더보기 (남은 {value0}개)", "Show more ({value0} left)")), { value0: remainingTerms })}
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(terms.length)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-line bg-card px-5 py-2.5 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {bi("전체 펼치기", "Expand all")}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="mt-10 rounded-3xl border border-line/70 bg-panel/60 p-6 sm:p-8" aria-labelledby="glossary-tips-title">
        <h2 id="glossary-tips-title" className="flex items-center gap-2 text-sm font-bold text-accent">
          <BookMarked size={15} aria-hidden="true" />
          {bi("발표할 때 쓰는 팁", "Speaker tips")}
        </h2>
        <ul className="mt-4 grid gap-3 text-sm leading-7 text-fg-2">
          <li>{bi("어려운 질문이 나오면 정의보다 비유를 먼저 말하는 편이 좋습니다. 예를 들어 “WASM이 뭐죠?”라는 질문에는 “미리 번역해 둔 책을 읽는 겁니다.”라고 답합니다.", "For hard questions, lead with the analogy, not the definition. “What is WASM?” → “Reading a pre-translated book.”")}</li>
          <li>{bi("“왜 그 기술을 골랐나?”라는 질문에는 ‘툰스튜디오에서는’에 적힌 적용 위치와 이유를 그대로 인용하면 됩니다. 근거가 곧 설득입니다.", "For “why this technology?”, quote where and why from ‘In ToonStudio’. Evidence persuades.")}</li>
          <li>{bi("모르는 질문에는 “기술 스토리의 해당 챕터 근거를 확인하고 답변드리겠습니다.”라고 답하면 됩니다. 용어마다 챕터 링크가 있습니다.", "For questions you can't answer: “Let me verify against the chapter evidence and follow up.” The chapter links are ready.")}</li>
        </ul>
      </section>
    </EngineeringPageFrame>
  );
}
