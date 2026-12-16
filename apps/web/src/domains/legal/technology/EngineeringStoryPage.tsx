import { Check, CheckCircle2, Code2, Copy, Download, ExternalLink, FileCode2, FileText, GitBranch, ListChecks, TestTube2, Workflow } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { externalLinkForName } from "./engineering-external-links";
import { downloadEngineeringStoryCsv } from "./engineering-story-csv";
import {
  ENGINEERING_STATUS_META,
  type EngineeringChapter,
  type EngineeringEvidenceKind,
  type EngineeringStatus,
} from "./engineering-story-content";
import { ENGINEERING_STORY_GROUPS } from "./engineering-story-groups";
import { usePublishedEngineeringChapters } from "./engineering-technology-hooks";
import { isTechnologyTestEnvironment, loadTechnologyDataset } from "./engineering-technology-loader";
import {
  EngineeringDisclosure,
  EngineeringKeySummary,
  EngineeringLongformLayout,
  EngineeringMetaChip,
  type EngineeringTocGroup,
} from "./EngineeringLongform";
import {
  EngineeringPageFrame,
  EngineeringPageIntro,
  EngineeringStatusBadge,
} from "./EngineeringStoryUi";
import { useEngineeringLocale } from "./use-engineering-locale";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringStoryPage", ko, en);

const BODY_ID = "engineering-story-body";

const EVIDENCE_ICONS: Record<EngineeringEvidenceKind, typeof Code2> = {
  code: FileCode2,
  test: TestTube2,
  workflow: Workflow,
  document: FileText,
};

const LEGEND_STATUSES: readonly EngineeringStatus[] = ["live", "configured", "experimental", "documented"];

function parseStoryStatus(raw: string | null): "all" | EngineeringStatus {
  if (!raw || raw === "all") return "all";
  return (LEGEND_STATUSES as readonly string[]).includes(raw) ? (raw as EngineeringStatus) : "all";
}

function buildStorySections(publishedChapters: readonly EngineeringChapter[]) {
  const byId = new Map<string, EngineeringChapter>(
    publishedChapters.map((chapter) => [chapter.id, chapter]),
  );
  let position = 0;
  return ENGINEERING_STORY_GROUPS.map((group) => ({
    group,
    chapters: group.chapterIds.flatMap((id) => {
      const chapter = byId.get(id);
      if (!chapter) return [];
      position += 1;
      return [{ chapter, position }];
    }),
  }));
}

function stripOrder(eyebrow: string): string {
  return eyebrow.replace(/^\d+\s·\s/u, "");
}

interface AtlasCardRef {
  readonly id: string;
  readonly name: string;
}

function useAtlasCardsByChapter(): ReadonlyMap<string, readonly AtlasCardRef[]> | null {
  const [index, setIndex] = useState<ReadonlyMap<string, readonly AtlasCardRef[]> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import("./engineering-atlas-content")
      .then(async ({ ENGINEERING_ATLAS_ENTRIES }) => {
        const entries =
          ENGINEERING_ATLAS_ENTRIES.length > 0 || isTechnologyTestEnvironment()
            ? ENGINEERING_ATLAS_ENTRIES
            : (await loadTechnologyDataset("atlas")).entries;
        if (cancelled) return;
        const next = new Map<string, AtlasCardRef[]>();
        for (const entry of entries) {
          for (const chapterId of entry.chapterIds) {
            next.set(chapterId, [...(next.get(chapterId) ?? []), { id: entry.id, name: entry.name }]);
          }
        }
        setIndex(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return index;
}

function StoryChapter({
  chapter,
  position,
  atlasCards,
}: {
  readonly chapter: EngineeringChapter;
  readonly position: number;
  readonly atlasCards: readonly AtlasCardRef[];
}) {
  useBilingualI18nRevision();
  const marker = String(position).padStart(2, "0");
  return (
    <article id={chapter.id} className="scroll-mt-32 rounded-[2rem] border border-line/70 bg-panel/55 p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-xs font-bold uppercase tracking-[0.17em] text-accent-2">
          {marker} · {stripOrder(chapter.eyebrow)}
        </p>
        <EngineeringStatusBadge status={chapter.status} />
      </div>
      <h3 className="mt-4 text-balance break-keep text-2xl font-bold tracking-tight text-fg">{bi(chapter.title.ko, chapter.title.en)}</h3>
      <p className="mt-3 max-w-4xl text-base leading-8 text-fg-2">{bi(chapter.thesis.ko, chapter.thesis.en)}</p>
      <ul className="mt-4 flex flex-wrap gap-2" aria-label={bi("관련 기술", "Related technologies")}>
        {chapter.technologies.map((technology) => {
          const url = externalLinkForName(technology);
          const chipClass = "rounded-full border border-line bg-card/75 px-3 py-1.5 font-display text-xs font-semibold text-fg-2";
          return (
            <li key={technology}>
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${technology} · ${bi("공식 사이트", "Official site")}`}
                  className={`${chipClass} inline-flex items-center gap-1 transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                >
                  {technology}
                  <ExternalLink size={10} aria-hidden="true" className="shrink-0 opacity-70" />
                </a>
              ) : (
                <span className={chipClass}>{technology}</span>
              )}
            </li>
          );
        })}
      </ul>
      {atlasCards.length > 0 ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-fg-3">
          <span className="font-bold">{bi("기술 도감에서 더 보기", "More in the tech atlas")}</span>
          {atlasCards.map((card) => (
            <Link
              key={card.id}
              href={`/about/technology/atlas#${card.id}`}
              className="inline-flex min-h-11 items-center rounded-full border border-accent/35 bg-accent-soft px-3 py-1 font-bold text-accent transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {card.name}
            </Link>
          ))}
        </p>
      ) : null}

      <EngineeringDisclosure
        className="mt-6"
        summary={(
          <>
            <GitBranch size={17} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bi("문제, 선택, 가치, 대가와 근거", "Problem, decision, value, trade-off and evidence")}</span>
          </>
        )}
      >
        <dl className="grid gap-3 md:grid-cols-2">
          {([
            ["problem", bi("문제", "Problem"), "text-bad", chapter.problem],
            ["decision", bi("선택", "Decision"), "text-accent", chapter.decision],
            ["value", bi("사용자 가치", "User value"), "text-good", chapter.userValue],
            ["tradeoff", bi("대가와 한계", "Trade-off"), "text-warn", chapter.tradeoff],
          ] as const).map(([key, label, tone, text]) => (
            <div key={key} className="rounded-3xl border border-line/65 bg-card/65 p-5">
              <dt className={`font-display text-xs font-bold uppercase tracking-[0.15em] ${tone}`}>{label}</dt>
              <dd className="mt-3 text-sm leading-7 text-fg-2">{bi(text.ko, text.en)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section aria-labelledby={`${chapter.id}-evidence-title`}>
            <h4 id={`${chapter.id}-evidence-title`} className="flex items-center gap-2 text-sm font-bold text-fg">
              <Code2 size={15} className="text-accent" aria-hidden="true" />
              {bi("확인 가능한 근거", "Inspectable evidence")}
            </h4>
            <ul className="mt-3 grid gap-2.5">
              {chapter.evidence.map((item) => {
                const Icon = EVIDENCE_ICONS[item.kind];
                return (
                  <li key={`${item.kind}-${item.path}`} className="flex items-start gap-3 rounded-2xl border border-line/65 bg-panel/65 p-3.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                      <Icon size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-fg">{bi(item.label.ko, item.label.en)}</span>
                      <code className="eng-code mt-1.5 block max-w-full break-all rounded-lg px-2 py-1 font-mono text-xs">{item.path}</code>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section aria-labelledby={`${chapter.id}-reuse-title`}>
            <h4 id={`${chapter.id}-reuse-title`} className="flex items-center gap-2 text-sm font-bold text-fg">
              <ListChecks size={15} className="text-accent" aria-hidden="true" />
              {bi("다른 프로젝트에 적용", "Apply in another project")}
            </h4>
            <ol className="mt-3 grid gap-2.5">
              {chapter.reuseSteps.map((step, index) => (
                <li key={step.ko} className="flex items-start gap-3 rounded-2xl border border-line/65 bg-panel/65 p-3.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-on-accent">{index + 1}</span>
                  <span className="pt-0.5 text-xs leading-6 text-fg-2">{bi(step.ko, step.en)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </EngineeringDisclosure>
    </article>
  );
}

export function EngineeringStoryPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<"all" | EngineeringStatus>(() => parseStoryStatus(searchParams.get("status")));
  const [copied, setCopied] = useState(false);
  const atlasByChapter = useAtlasCardsByChapter();
  const publishedChapters = usePublishedEngineeringChapters();
  const storySections = useMemo(
    () => buildStorySections(publishedChapters),
    [publishedChapters],
  );

  const updateStatus = (nextStatus: "all" | EngineeringStatus) => {
    setStatusFilter(nextStatus);
    const next = new URLSearchParams(searchParams);
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    setSearchParams(next, { replace: true });
  };

  const copyFilterLink = async () => {
    await navigator.clipboard?.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
    setCopied(true);
  };

  const filteredSections = storySections.map(({ group, chapters }) => ({
    group,
    chapters: statusFilter === "all" ? chapters : chapters.filter((item) => item.chapter.status === statusFilter),
  })).filter((entry) => entry.chapters.length > 0);

  const visibleChapters = filteredSections.flatMap((entry) => entry.chapters.map((item) => item.chapter));

  useDocumentTitle(
    bi("ToonStudio 제작 스토리 · 왜, 어떻게 만들었는지", "ToonStudio engineering story · Why and how it was built"),
  );

  const tocGroups: readonly EngineeringTocGroup[] = filteredSections.map(({ group, chapters }) => ({
    id: group.id,
    label: bi(group.title.ko, group.title.en),
    items: chapters.map(({ chapter, position }) => ({
      id: chapter.id,
      label: bi(chapter.title.ko, chapter.title.en),
      marker: String(position).padStart(2, "0"),
    })),
  }));

  return (
    <EngineeringPageFrame pageId="story">
      <EngineeringPageIntro
        pageId="story"
        eyebrow={formatI18nTemplate(
          String(bi("엔지니어링 스토리 · {value0}개 챕터", "ENGINEERING STORY · {value0} CHAPTERS")),
          { value0: publishedChapters.length },
        )}
        title={bi("기술 이름이 아니라, 문제와 판단의 순서로 설명합니다.", "The story follows problems and decisions, not a list of technology names.")}
        description={bi(
          "왜, 어떻게 만들었는지를 문제, 선택, 사용자 가치, 대가의 순서로 읽습니다. 펼치면 코드와 테스트 근거, 다른 프로젝트에 옮기는 순서가 나옵니다.",
          "Read why and how it was built in the order problem → decision → user value → trade-off. Expand a chapter for code and test evidence and a reuse sequence.",
        )}
        aside={
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              data-testid="story-copy-link"
              onClick={() => void copyFilterLink()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? bi("링크 복사됨", "Link copied") : bi("상태 링크 복사", "Copy status link")}
            </button>
            <button
              type="button"
              data-testid="story-export-csv"
              onClick={() => downloadEngineeringStoryCsv(visibleChapters, locale)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={15} aria-hidden="true" />
              {bi("스토리 CSV", "Story CSV")}
            </button>
          </div>
        }
      />

      <EngineeringKeySummary
        points={[
          bi("브라우저 한 곳에서 기획과 드로잉, 3D, 협업, AI, 발행이 이어지도록 제작 맥락을 연결했습니다.", "Planning, drawing, 3D, collaboration, AI and publishing stay connected in one browser workspace."),
          bi("원칙은 하나입니다. 데이터마다 권위를 하나만 둡니다. 작품 원본은 기기에, 원장은 서버에, 실시간은 엣지에 둡니다.", "One principle: each kind of data has one authority (sources on the device, ledgers on the server, realtime at the edge)."),
          bi("챕터마다 주장의 근거를 함께 적습니다. 실제 파일 경로와 문서 위치를 근거로 붙여, 읽은 내용을 코드에서 바로 되짚을 수 있습니다.", "Every chapter states its evidence alongside its claims — real file paths and document locations, so what you read can be traced straight back to the code."),
          bi("상태 배지로 운영 중, 설정 필요, 실험, 문서화를 나누고, 실험을 운영 기능처럼 말하지 않습니다.", "Status badges separate live, configured, experimental and documented work; experiments are never presented as live."),
        ]}
        meta={(
          <>
            {LEGEND_STATUSES.map((status) => (
              <EngineeringStatusBadge key={status} status={status} className="min-h-6" />
            ))}
            <EngineeringMetaChip>
              {formatI18nTemplate(String(bi("{value0}개 챕터", "{value0} chapters")), { value0: publishedChapters.length })}
            </EngineeringMetaChip>
            <EngineeringMetaChip>
              {formatI18nTemplate(String(bi("근거 {value0}건", "{value0} evidence items")), {
                value0: publishedChapters.reduce((sum, chapter) => sum + chapter.evidence.length, 0),
              })}
            </EngineeringMetaChip>
          </>
        )}
      />

      <div className="mb-6 flex flex-wrap gap-2 print:hidden" role="group" aria-label={bi("챕터 상태 필터", "Chapter status filter")}>
        <button
          type="button"
          aria-pressed={statusFilter === "all"}
          onClick={() => updateStatus("all")}
          className={cx(
            "min-h-11 rounded-full border px-4 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            statusFilter === "all" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent/40 hover:text-fg",
          )}
        >
          {bi("전체 상태", "All statuses")}
        </button>
        {LEGEND_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={statusFilter === status}
            onClick={() => updateStatus(statusFilter === status ? "all" : status)}
            className={cx(
              "min-h-11 rounded-full border px-4 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              statusFilter === status ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:border-accent/40 hover:text-fg",
            )}
          >
            {bi(ENGINEERING_STATUS_META[status].label.ko, ENGINEERING_STATUS_META[status].label.en)}
          </button>
        ))}
      </div>

      <EngineeringLongformLayout groups={tocGroups} bodyId={BODY_ID} tocLabel={bi("기술 스토리 목차", "Engineering story table of contents")}>
        <div className="grid gap-12">
          {filteredSections.map(({ group, chapters }) => (
            <section key={group.id} id={`story-group-${group.id}`} aria-labelledby={`story-group-${group.id}-title`} className="grid gap-4">
              <header className="flex flex-wrap items-end justify-between gap-2 border-b border-line/70 pb-3">
                <h2 id={`story-group-${group.id}-title`} className="text-xl font-bold tracking-tight text-fg sm:text-2xl">
                  {bi(group.title.ko, group.title.en)}
                </h2>
                <p className="text-sm text-fg-3">{bi(group.intro.ko, group.intro.en)}</p>
              </header>
              {chapters.map(({ chapter, position }) => (
                <StoryChapter key={chapter.id} chapter={chapter} position={position} atlasCards={atlasByChapter?.get(chapter.id) ?? []} />
              ))}
            </section>
          ))}
        </div>
        <aside className="mt-10 rounded-3xl border border-accent/25 bg-accent-soft/20 p-5" aria-labelledby="story-status-guide-title">
          <h2 id="story-status-guide-title" className="flex items-center gap-2 text-sm font-bold text-fg">
            <CheckCircle2 size={18} className="text-accent" aria-hidden="true" />
            {bi("상태 배지 읽는 법", "How to read status badges")}
          </h2>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            {LEGEND_STATUSES.map((status) => (
              <div key={status} className="grid gap-1.5">
                <dt><EngineeringStatusBadge status={status} /></dt>
                <dd className="text-xs leading-6 text-fg-2">{bi(ENGINEERING_STATUS_META[status].description.ko, ENGINEERING_STATUS_META[status].description.en)}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </EngineeringLongformLayout>
    </EngineeringPageFrame>
  );
}
