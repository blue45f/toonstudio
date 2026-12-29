import { BookOpen, ChevronDown, Download, Link2, ListX, NotebookPen, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { CatalogResearchNotebook } from "./CatalogResearchNotebook";
import { buildCatalogFacetDistributionCsv } from "./catalog-facet-distribution-csv";
import { downloadResearchFile, loadCatalogResearch } from "./catalog-research-data";
import { dateLocale, genreName, platformName, statusName, tagName, tx } from "./catalog-research-text";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { ResourceLayout } from "./ResourceLayout";
import "./resource-search.css";
import { countResearchFacets, readResearchFilters, readResearchSelection, RESEARCH_LIMIT, RESEARCH_PAGE_SIZE, RESEARCH_STATUSES, researchCsv, selectResearchWorks } from "@/shared/lib/catalog-research";
import {
  formatI18nTemplate,
  getActiveI18nLocale,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { MotionEmptyState } from "@/shared/motion-assets";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { GenreSpectrum } from "@/shared/components/ui/spectrum-bar";
import { genreArt } from "@/shared/lib/genre-art";
import { genreColor } from "@/shared/lib/genre-color";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { SearchExamples } from "@/shared/components/SearchExamples";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { LoadedResearch } from "./catalog-research-data";
import type { ResearchCount, ResearchWork } from "@/shared/lib/catalog-research";

const SCOPE = "domains.creator.resources.CatalogResearchPage";
const PLATFORM_NON_VIOLET_OVERRIDES: Readonly<Record<string, string>> = {
  novelpia: "oklch(0.62 0.15 245)",
  kmas: "oklch(0.62 0.15 348)",
};
/** 플랫폼 정본(PLATFORM_LIST)이 가진 브랜드 색 — 보라 계열(270..320°)은 코발트(245°)·로즈(348°)로 정규화한다. */
const platformColor = (id: string): string | undefined =>
  PLATFORM_NON_VIOLET_OVERRIDES[id] ?? PLATFORM_LIST.find((platform) => platform.id === id)?.color;
/** 장르 색상의 보라 구간(270..320°)을 코발트(245°)·로즈(348°)로 치환한다. */
function safeGenreColor(name: string, lightness = 0.72): string {
  const raw = genreColor(name, lightness);
  return raw.replace(
    /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)/u,
    (_match, l: string, c: string, h: string) => {
      const hue = Number(h);
      if (hue >= 270 && hue <= 320) {
        return `oklch(${l} ${c} ${hue < 295 ? 245 : 348})`;
      }
      return `oklch(${l} ${c} ${h})`;
    },
  );
}
const count = (value: number): string => value.toLocaleString("ko-KR");
const collected = (value: string | null): string => value ? new Date(value).toLocaleString(dateLocale(), { timeZone: "Asia/Seoul" }) : tx("기록 없음");
const BOX = "rounded-2xl border border-line bg-panel p-5 sm:p-6 [word-break:keep-all]";
function Distribution({ title, rows, total, onSelect, platform = false, spectrum = false }: { title: string; rows: ResearchCount[]; total: number; onSelect: (value: string) => void; platform?: boolean; spectrum?: boolean }) {
  const top = rows.slice(0, 8);
  return <section className={BOX} aria-label={title}><h2 className="text-lg font-bold">{title}</h2>
    <details className="mt-1 rounded-xl border border-line bg-panel/70 px-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{tx("집계 기준 보기")}</summary>
      <p className="pb-3 text-xs leading-6 text-fg-3">{formatI18nTemplate(tx("현재 조건 {v0}편이 분모예요. 중복 분류로 합계가 100%를 넘을 수 있어요. 상위 8개 표시."), { v0: count(total) })}</p>
    </details>
    {spectrum && top.length ? <div aria-hidden="true" className="mt-4 flex h-2.5 gap-px overflow-hidden rounded-full bg-raised">{top.map((row) => <span key={row.name} className="h-full shrink-0" style={{ width: `${row.share}%`, background: safeGenreColor(row.name, 0.72) }} />)}</div> : null}
    <div className="mt-4 space-y-2">{top.map((row) => <button type="button" key={row.name} onClick={() => onSelect(row.name)} className="fx-press block min-h-14 w-full rounded-lg p-2 text-left hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
      <span className="flex justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2">{platform && <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: platformColor(row.name) }} />}{platform ? platformName(row.name) : genreName(row.name)}</span><span className="shrink-0 tabular-nums">{formatI18nTemplate(tx("{v0}편 · {v1}%"), { v0: count(row.count), v1: row.share.toFixed(1) })}</span></span>
      <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-raised"><span className={`block h-full rounded-full ${spectrum || platform ? "" : "bg-accent"}`} style={{ width: `${row.share}%`, background: spectrum ? safeGenreColor(row.name, 0.72) : platform ? platformColor(row.name) : undefined }} /></span></button>)}</div>
    {!rows.length && <p className="mt-4 text-sm text-fg-2">{tx("이 조건에서 집계할 분류가 없어요.")}</p>}</section>;
}
function WorkHeading({ work }: { work: ResearchWork }) {
  // 색인에는 표지가 없어 장르를 설명하는 그림과 작품 제목을 분리한다.
  const art = work.genres.map(genreArt).find(Boolean);
  const format = work.type === "webtoon" ? tx("웹툰") : tx("웹소설");
  const genres = work.genres.map(genreName).join(" · ");
  return (
    <h3 className="m-0 min-w-0 flex-1">
      <Link
        to={`/title/${encodeURIComponent(work.slug)}`}
        aria-label={work.title}
        className="block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <div className="overflow-hidden rounded-xl bg-raised" aria-hidden="true">
          <img
            src={art ?? (work.type === "webtoon" ? "/brand/ink-tide/formats/four-cut.webp" : "/brand/ink-tide/jobs/story.webp")}
            width={480} height={480} alt="" loading="lazy" decoding="async"
            className="block aspect-[16/9] h-auto w-full object-cover"
          />
          <GenreSpectrum genres={work.genres} height={4} />
        </div>
        <span className="mt-2.5 block text-xs font-medium leading-5 text-fg-2 [word-break:keep-all]">{genres || format}</span>
        <span className="mt-1 block text-base font-semibold leading-snug text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:text-lg">{work.title}</span>
      </Link>
    </h3>
  );
}
function WorkMetadata({ work }: { work: ResearchWork }) {
  return <dl className="mt-3 space-y-2 text-sm leading-6 text-fg-2"><div><dt className="inline text-fg-3">{tx("작가")} </dt><dd className="inline">{work.author || tx("미상")}</dd></div>
    <div><dt className="inline text-fg-3">{tx("형식·상태")} </dt><dd className="inline">{work.type === "webtoon" ? tx("웹툰") : tx("웹소설")} · {statusName(work.status)} · {work.year ? formatI18nTemplate(tx("{v0}년 기록"), { v0: work.year }) : tx("연도 미상")}</dd></div>
    <div><dt className="inline text-fg-3">{tx("장르")} </dt><dd className="inline">{work.genres.map(genreName).join(" · ") || tx("미상")}</dd></div>
    <div><dt className="inline text-fg-3">{tx("플랫폼")} </dt><dd className="inline">{work.platforms.length ? work.platforms.map((id, index) => <span key={`${id}-${index}`}>{index > 0 ? " · " : null}<span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: platformColor(id) }} />{platformName(id)}</span>) : tx("미상")}</dd></div></dl>;
}
function CatalogSearch({ query, onSearch }: { query: string; onSearch: (q: string) => void }) {
  const [draft, setDraft] = useState(query);
  return <form role="search" onSubmit={(event) => { event.preventDefault(); onSearch(draft.trim().slice(0, 100)); }}>
    <SearchExamples className="open-material-search" filled={draft.trim().length > 0} submitLabel={tx("작품 검색")} examples={[]}>
      <label className="block min-w-0"><span className="sr-only">{tx("작품명·작가·장르·태그 검색")}</span><input name="q" type="search" maxLength={100} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={tx("예: 회귀 학원, 작가명, 작품명")} className={`${RESOURCE_INPUT} w-full`} /></label>
    </SearchExamples>
  </form>;
}

export function CatalogResearchPage() {
  useBilingualI18nRevision();
  const bt = useBilingual(SCOPE);
  const [params, setParams] = useSearchParams(); const { pathname } = useLocation(); const notebookView = pathname.endsWith("/notebook");
  const [state, setState] = useState<{ data: LoadedResearch | null; error: string; loading: boolean }>({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0); const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void loadCatalogResearch(attempt > 0).then((data) => { if (active) setState({ data, error: "", loading: false }); })
      .catch((error: unknown) => { if (active) setState({ data: null, error: tx(error instanceof Error ? error.message : "색인을 읽지 못했어요."), loading: false }); });
    return () => { active = false; };
  }, [attempt]);
  function update(key: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); if (key !== "page") next.delete("page"); setParams(next); }
  function setSelection(ids: string[]) { update("compare", [...new Set(ids)].slice(0, RESEARCH_LIMIT).join(",")); }
  function retry() { setState({ ...state, loading: true, error: "" }); setAttempt((value) => value + 1); }
  const filters = readResearchFilters(params); const ids = readResearchSelection(params);
  const works = state.data?.dataset.works ?? []; const snapshot = state.data?.dataset.snapshot;
  const selected = ids.map((id) => works.find((work) => work.id === id)).filter((work): work is ResearchWork => Boolean(work && (filters.mature || !work.mature)));
  const filtered = selectResearchWorks(works, filters);
  const sorted = filters.sort === "year" ? [...filtered].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title, "ko")) : filtered;
  const pages = Math.max(1, Math.ceil(sorted.length / RESEARCH_PAGE_SIZE)); const rawPage = Number(params.get("page"));
  const page = Number.isSafeInteger(rawPage) ? Math.max(1, Math.min(pages, rawPage)) : 1;
  const displayed = sorted.slice((page - 1) * RESEARCH_PAGE_SIZE, page * RESEARCH_PAGE_SIZE);
  const genres = countResearchFacets(filtered, "genres"); const platforms = countResearchFacets(filtered, "platforms"); const tags = countResearchFacets(filtered, "tags");
  const allGenres = countResearchFacets(works, "genres"); const allPlatforms = countResearchFacets(works, "platforms");
  function toggle(work: ResearchWork) { setSelection(ids.includes(work.id) ? ids.filter((id) => id !== work.id) : [...ids, work.id]); }
  async function share() { try { const safe = new URLSearchParams(); for (const key of ["q", "genre", "tag", "platform", "type", "status", "sort", "mature", "compare"]) { const value = params.get(key); if (value) safe.set(key, value); }
    await navigator.clipboard.writeText(`${window.location.origin}${pathname}?${safe}`); setMessage(tx("검색 조건과 비교 작품 링크를 복사했어요. 기획 노트는 포함되지 않아요."));
  } catch { setMessage(tx("링크를 복사하지 못했어요. 주소 표시줄에서 검색 주소를 복사하세요.")); } }
  function exportSelected() { try { downloadResearchFile("toonstudio-comparison.csv", researchCsv(selected), "text/csv;charset=utf-8"); setMessage(tx("선택한 작품의 메타데이터를 CSV로 내보냈어요.")); } catch { setMessage(tx("파일을 내보내지 못했어요. 일반 브라우저에서 다시 시도하세요.")); } }
  function exportFacetDistribution() {
    try {
      const csv = buildCatalogFacetDistributionCsv({
        snapshotHash: snapshot?.sourceHash ?? "unknown",
        totalFiltered: filtered.length,
        genres,
        platforms,
        tags,
      });
      downloadResearchFile("toonstudio-catalog-facets.csv", csv, "text/csv;charset=utf-8");
      setMessage(tx("현재 조건의 장르·플랫폼·태그 분포를 CSV로 내보냈어요."));
    } catch {
      setMessage(tx("파일을 내보내지 못했어요. 일반 브라우저에서 다시 시도하세요."));
    }
  }
  const activeFilters = [filters.genre, filters.platform, filters.type, filters.status, filters.tag, filters.mature, filters.sort === "year"].filter(Boolean).length;
  // 첫 화면에서는 더보기에 두고, 찾거나 거르기 시작하면 이 방문 동안 검색 칸 아래에 남긴다.
  const [refineShown, setRefineShown] = useState(false);
  if (!refineShown && (activeFilters > 0 || filters.q)) setRefineShown(true);
  const refineRef = useRef<HTMLDetailsElement>(null);
  function openRefine() {
    flushSync(() => setRefineShown(true));
    if (!refineRef.current) return;
    refineRef.current.open = true;
    refineRef.current.querySelector("select")?.focus();
  }
  const suffix = params.size ? `?${params}` : "";
  const notesItem: MoreItem = { id: "notes", label: `${bt("비교·기획 노트", "Planning notes")} (${selected.length}/${RESEARCH_LIMIT})`, icon: NotebookPen, scene: "note", to: `/research/catalog/notebook${suffix}`, active: notebookView };
  const more: readonly MoreItem[] = [...(notebookView ? [] : [{ ...notesItem, active: undefined }]), ...(snapshot ? [
    ...(notebookView || refineShown ? [] : [{ id: "refine", label: bt("거르기", "Filter"), icon: SlidersHorizontal, opensPanel: true, onSelect: openRefine }]),
    { id: "copy-link", label: bt("검색·비교 링크 복사", "Copy search and comparison link"), icon: Link2, onSelect: () => void share() },
    { id: "export-csv", label: bt("비교 목록 CSV 내보내기", "Export comparison CSV"), icon: Download, disabled: !selected.length, onSelect: exportSelected },
    ...(notebookView ? [] : [{ id: "export-facets", label: bt("분포 집계 CSV 내보내기", "Export distribution CSV"), icon: Download, onSelect: exportFacetDistribution }]),
  ] : [])];
  const notesLabel = `${bt("노트", "Notes")} ${selected.length}/${RESEARCH_LIMIT}`;
  const toolsLabel = bt("작품 리서치 도구", "Title research tools");
  const heroChips = snapshot
    ? [
        { label: tx("수록"), value: formatI18nTemplate(tx("{v0}편"), { v0: count(works.length) }) },
        { label: tx("장르"), value: formatI18nTemplate(tx("{v0}개"), { v0: count(genres.length) }) },
        { label: tx("비교"), value: `${selected.length}/${RESEARCH_LIMIT}` },
      ]
    : [
        { label: tx("비교"), value: `${selected.length}/${RESEARCH_LIMIT}` },
        { label: tx("저장"), value: tx("로컬 노트") },
      ];
  return <ResourceLayout width="wide" title={notebookView ? bt("기획 노트", "Planning notes") : bt("작품 비교", "Compare titles")} more={more} intro={tx("수집된 작품 메타데이터에서 장르와 소재를 조사하고, 비교한 관찰을 나만의 첫 화 기획으로 연결하세요. 작품 본문이나 이미지를 복제하지 않아요.")}>
    <AtelierPageVisualHero
      imageSrc="/brand/atelier-page-heroes/hero-catalog-research.webp"
      imageAlt={tx("장르 스펙트럼 카드와 기획 노트가 놓인 작품 리서치 작업대 일러스트")}
      eyebrow={tx("수록 작품 표본 · 실시간 순위 아님")}
      title={notebookView ? tx("비교에서 첫 화 기획까지") : tx("장르·소재 분포를 한눈에")}
      subtitle={tx("최대 4편의 메타데이터를 비교하고 나만의 기획 노트로 이어가요.")}
      chips={heroChips}
      disclosureLabel={tx("리서치 안내 · 데이터 출처")}
      disclosureCount={snapshot ? 2 : 1}
    >
      <section aria-label={tx("리서치 표면 안내")} className="space-y-2 [word-break:keep-all]">
        <p className="text-sm leading-6 text-fg-2">
          <strong className="text-fg">{tx("여기는 작품 리서치 랩")}</strong>
          {bt(" — 수록 작품 메타데이터로 장르·소재 분포를 보고 최대 4편을 비교해요. 장면 참고 자료는 리서치 데스크에서 찾아요.", " — explore genre and theme distributions and compare up to 4 titles. Find scene references on the research desk.")}
        </p>
        <Link to="/research" className={RESOURCE_BUTTON}>{tx("자료를 찾는 리서치 데스크로 가기")}</Link>
      </section>
      {snapshot ? (
        <section aria-label={tx("리서치 데이터 출처")} className="space-y-2 border-t border-line/70 pt-3 [word-break:keep-all]">
          <p className="text-sm leading-6 text-fg-2">{tx("원본 전체 수집 기록")}: <strong className="text-fg">{formatI18nTemplate(tx("{v0} (한국 시간)"), { v0: collected(snapshot.collectedAt) })}</strong> · {formatI18nTemplate(tx("일부 KMAS 정보 보강: {v0}."), { v0: collected(snapshot.enrichedAt) })}</p>
          <p className="text-xs leading-6 text-fg-3">{formatI18nTemplate(tx("색인 {v0} · 수록 {v1}편 · 중복·형식 오류로 제외 {v2}건 · {v3}"), { v0: snapshot.sourceHash, v1: count(works.length), v2: count(snapshot.excludedCount), v3: state.data?.mode === "saved" ? tx("연결 실패로 이전에 저장한 색인을 표시해요.") : tx("배포된 정적 색인을 읽었어요.") })}</p>
          <button type="button" onClick={retry} disabled={state.loading} className={`${RESOURCE_BUTTON} mt-1`}>{tx("배포 색인 다시 확인")}</button>
        </section>
      ) : null}
    </AtelierPageVisualHero>
    {notebookView ? <nav aria-label={toolsLabel}>
      <MoreMenu
        label={`${toolsLabel}: ${notesLabel}`}
        text={notesLabel}
        items={[
          { id: "titles", label: bt("작품 탐색·분포", "Browse titles"), icon: BookOpen, scene: "bookstacks", to: `/research/catalog${suffix}`, active: false },
          notesItem,
        ]}
      />
    </nav> : null}
    {state.loading && <div className={BOX}><MotionEmptyState kind="loading" title={tx("작품 리서치 색인을 불러오고 있어요")} description={tx("수록 표본 색인을 읽는 중이에요.")} /></div>}
    {state.error && <div><MotionEmptyState kind="error" title={state.error} action={<button type="button" className={RESOURCE_BUTTON} onClick={retry}>{tx("색인 다시 불러오기")}</button>} /></div>}
    {snapshot && <>
      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="catalog-research-telemetry-hud"
        audioButtonTestId="catalog-research-telemetry-audio-btn"
        locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
        title={bt("수록 표본 리서치 분포", "Catalog sample research distribution")}
        summaryBadge={`${selected.length}/${RESEARCH_LIMIT}`}
        segments={[
          { id: "works", label: bt("일치 작품", "Matched works"), value: filtered.length, tone: "accent" },
          { id: "genres", label: bt("기록 장르", "Indexed genres"), value: genres.length, tone: "good" },
          { id: "platforms", label: bt("기록 플랫폼", "Platforms"), value: platforms.length, tone: "cool" },
        ]}
      />
      </PageExtra>
      {!notebookView && <>
        <section className="space-y-2" aria-label={tx("작품 검색 조건")}><CatalogSearch key={filters.q} query={filters.q} onSearch={(q) => update("q", q)} />
          {refineShown ? <details ref={refineRef} className="resource-refine"><summary>{bt("거르기", "Filter")}{activeFilters ? <span className="tabular-nums text-accent">{activeFilters}</span> : null}<ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-sm font-semibold">{tx("장르")}<select value={filters.genre} onChange={(event) => update("genre", event.target.value)} className={`${RESOURCE_INPUT} mt-2`}><option value="">{tx("모든 장르")}</option>{filters.genre && !allGenres.some((row) => row.name === filters.genre) && <option value={filters.genre}>{formatI18nTemplate(tx("{v0} (수록 없음)"), { v0: genreName(filters.genre) })}</option>}{allGenres.map((row) => <option key={row.name} value={row.name}>{genreName(row.name)}</option>)}</select></label>
            <label className="text-sm font-semibold">{tx("플랫폼")}<select value={filters.platform} onChange={(event) => update("platform", event.target.value)} className={`${RESOURCE_INPUT} mt-2`}><option value="">{tx("모든 플랫폼")}</option>{filters.platform && !allPlatforms.some((row) => row.name === filters.platform) && <option value={filters.platform}>{formatI18nTemplate(tx("{v0} (수록 없음)"), { v0: platformName(filters.platform) })}</option>}{allPlatforms.map((row) => <option key={row.name} value={row.name}>{platformName(row.name)}</option>)}</select></label>
            <label className="text-sm font-semibold">{tx("작품 형식")}<select value={filters.type} onChange={(event) => update("type", event.target.value)} className={`${RESOURCE_INPUT} mt-2`}><option value="">{tx("전체 형식")}</option><option value="webtoon">{tx("웹툰")}</option><option value="webnovel">{tx("웹소설")}</option></select></label>
            <label className="text-sm font-semibold">{tx("연재 상태")}<select value={filters.status} onChange={(event) => update("status", event.target.value)} className={`${RESOURCE_INPUT} mt-2`}><option value="">{tx("전체 상태")}</option>{RESEARCH_STATUSES.map((status) => <option key={status} value={status}>{statusName(status)}</option>)}</select></label>
            <label className="text-sm font-semibold">{tx("정렬")}<select value={filters.sort} onChange={(event) => update("sort", event.target.value)} className={`${RESOURCE_INPUT} mt-2`}><option value="title">{tx("작품명 순")}</option><option value="year">{tx("기록 연도 내림차순")}</option></select></label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4"><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={filters.mature} onChange={(event) => update("mature", event.target.checked ? "true" : "")} />{tx("19세 작품 메타데이터 포함")}</label>
            {filters.tag && <button type="button" className={RESOURCE_BUTTON} onClick={() => update("tag", "")}>{formatI18nTemplate(tx("태그: {v0} 해제"), { v0: tagName(filters.tag) })}</button>}<button type="button" className={RESOURCE_BUTTON} onClick={() => setParams(ids.length ? { compare: ids.join(",") } : {})}>{tx("검색 조건 초기화")}</button></div>
          </details> : null}
        </section>
        <section aria-labelledby="research-results-title"><div className="mb-6 flex flex-wrap items-center justify-between gap-3"><h2 id="research-results-title" className="sr-only">{tx("비교할 작품 찾기")}</h2><p role="status" className="text-sm text-fg-2">{formatI18nTemplate(tx("{v0}편 · {v1}/{v2}페이지 · 최대 4편 비교"), { v0: count(filtered.length), v1: page, v2: pages })}</p></div>
          {!displayed.length && <div className={BOX}><MotionEmptyState
            kind="search"
            title={tx("조건에 맞는 작품이 없어요")}
            description={tx("검색어를 줄이거나 장르·태그 조건을 해제해 보세요.")}
            action={<button type="button" className={RESOURCE_BUTTON} onClick={() => setParams(ids.length ? { compare: ids.join(",") } : {})}>{tx("검색어·조건 초기화")}</button>}
          /></div>}
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 xl:grid-cols-5">{displayed.map((work) => <article key={work.id} className="flex min-w-0 flex-col gap-2">
            <WorkHeading work={work} />
            <button type="button" className={`${RESOURCE_BUTTON} ${ids.includes(work.id) ? "bg-accent-soft text-accent" : ""}`} aria-label={formatI18nTemplate(tx("{v0} 비교 선택"), { v0: work.title })} aria-pressed={ids.includes(work.id)} onClick={() => toggle(work)} disabled={!ids.includes(work.id) && ids.length >= RESEARCH_LIMIT}>{tx(ids.includes(work.id) ? "비교에서 빼기" : "비교에 담기")}</button>
            <details className="resource-refine"><summary aria-label={formatI18nTemplate(bt("{v0} 정보", "{v0} details"), { v0: work.title })}>{bt("정보", "Details")}<ChevronDown size={16} aria-hidden="true" /></summary>
            <WorkMetadata work={work} />
            <div className="my-3 flex flex-wrap gap-2">{work.tags.slice(0, 6).map((tag) => <button type="button" key={tag} className="fx-press min-h-11 rounded-lg border border-line px-3 text-xs hover:bg-raised" onClick={() => update("tag", tag)}>#{tagName(tag)}</button>)}</div>
            </details>
          </article>)}</div>
          <nav aria-label={tx("작품 결과 페이지")} className="mt-6 flex items-center justify-center gap-4"><button type="button" className={RESOURCE_BUTTON} disabled={page <= 1} onClick={() => update("page", String(page - 1))}>{tx("이전 결과")}</button><span className="text-sm">{formatI18nTemplate(tx("{v0} / {v1}"), { v0: page, v1: pages })}</span><button type="button" className={RESOURCE_BUTTON} disabled={page >= pages} onClick={() => update("page", String(page + 1))}>{tx("다음 결과")}</button></nav>
        </section>
        <SiteDisclosure title={bt("장르·플랫폼 분포", "Genre and platform mix")} badge={genres.length + platforms.length} bodyClassName="grid gap-4">
        <StaggerReveal as="section" aria-label={tx("검색 결과 요약")} variant="fade" className="grid grid-cols-2 gap-3 lg:grid-cols-4" itemClassName="h-full">{[
          [tx("현재 조건의 작품"), formatI18nTemplate(tx("{v0}편"), { v0: count(filtered.length) })], [tx("기록된 장르"), formatI18nTemplate(tx("{v0}개"), { v0: count(genres.length) })], [tx("기록된 플랫폼"), formatI18nTemplate(tx("{v0}개"), { v0: count(platforms.length) })], [tx("장르 정보 미상"), formatI18nTemplate(tx("{v0}편"), { v0: count(filtered.filter((work) => !work.genres.length).length) })],
        ].map(([label, value]) => <div key={label} className={`${BOX} h-full`}><p className="text-xs text-fg-3">{label}</p><p className="mt-3 text-2xl font-bold tabular-nums">{value}</p></div>)}</StaggerReveal>
        <div className="grid gap-4 lg:grid-cols-2"><Distribution title={tx("장르별 수록 분포")} rows={genres} total={filtered.length} onSelect={(value) => update("genre", value)} spectrum />
          <Distribution title={tx("플랫폼별 수록 분포")} rows={platforms} total={filtered.length} onSelect={(value) => update("platform", value)} platform /></div>
        <section className={BOX}><h2 className="text-lg font-bold">{tx("함께 조사할 소재 태그")}</h2>
          <details className="mt-1 rounded-xl border border-line bg-panel/70 px-3">
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{tx("소재 태그 안내 보기")}</summary>
            <p className="pb-3 text-sm leading-7 text-fg-2">{tx("현재 검색 결과에 기록된 태그예요. 실제 줄거리 분석이나 인기 순위가 아니에요. 상위 16개를 표시해요.")}</p>
          </details>
          <div className="mt-4 flex flex-wrap gap-2">{tags.slice(0, 16).map((tag) => <button type="button" key={tag.name} className={RESOURCE_BUTTON} onClick={() => update("tag", tag.name)}>{formatI18nTemplate(tx("{v0} · {v1}"), { v0: tagName(tag.name), v1: count(tag.count) })}</button>)}{!tags.length && <p className="text-sm text-fg-2">{tx("기록된 태그가 없어요.")}</p>}</div></section>
        </SiteDisclosure>
      </>}
      {notebookView ? (
      <section className="border-t border-line pt-6" aria-labelledby="research-compare-title"><h2 id="research-compare-title" className="text-2xl font-bold">{formatI18nTemplate(tx("내 비교 보드 {v0}/4"), { v0: selected.length })}</h2>
        <details className="group/guide mt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{tx("비교 보드 안내")}<ChevronDown size={15} aria-hidden="true" className="transition-transform duration-150 group-open/guide:rotate-180 motion-reduce:transition-none" /></summary>
          <p className="pb-3 text-sm leading-7 text-fg-2">{tx("공통 장르와 서로 다른 태그를 비교하고, 작품 상세에서 원문을 확인하세요. 선택 작품은 검색 조건이 바뀌어도 유지돼요.")}</p>
        </details>
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">{selected.map((work) => <article key={work.id} className="min-w-0 rounded-xl bg-raised/65 p-4"><h3 className="break-words font-bold"><Link to={`/title/${encodeURIComponent(work.slug)}`} className="inline-flex min-h-11 min-w-11 items-center hover:underline">{work.title}</Link></h3><WorkMetadata work={work} /><p className="mt-3 break-words text-sm leading-7 text-fg-2">{work.tags.map(tagName).join(" · ") || tx("태그 미상")}</p><button type="button" className={`${RESOURCE_BUTTON} mt-4`} aria-label={formatI18nTemplate(tx("{v0} 비교에서 제거"), { v0: work.title })} onClick={() => toggle(work)}>{tx("선택 해제")}</button></article>)}</div>
        {!selected.length && <p className="mt-5 text-sm text-fg-2">{tx("작품 탐색에서 비교에 담기를 누르세요. 작품을 선택하지 않고도 기획 노트를 작성할 수 있어요.")}</p>}
        {ids.length > selected.length && <p role="status" className="mt-4 text-sm text-fg-2">{formatI18nTemplate(tx("선택 중 {v0}편은 현재 색인에 없거나 연령 필터로 숨겨져 있어요. 선택 비우기로 정리하거나 검색 화면에서 연령 필터를 확인하세요."), { v0: ids.length - selected.length })}</p>}
        <div className="mt-5 flex flex-wrap gap-2">{selected.length ? <><button type="button" className={RESOURCE_BUTTON} onClick={() => void share()}>{tx("검색·비교 링크 복사")}</button><button type="button" className={RESOURCE_BUTTON} onClick={exportSelected}>{tx("비교 목록 CSV 내보내기")}</button></> : null}{ids.length ? <button type="button" className={RESOURCE_BUTTON} onClick={() => setSelection([])}>{tx("선택 비우기")}</button> : null}</div>
        {message && <p role="status" className="mt-4 text-sm leading-7">{message}</p>}
      </section>
      ) : selected.length > 0 ? (
      <aside className="sticky bottom-[var(--site-float-base,1rem)] z-40 mx-auto max-w-5xl rounded-xl border border-line-strong bg-canvas p-2 shadow-lg" aria-label={tx("내 비교 보드")}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
          <h2 aria-live="polite" className="px-1 text-sm font-semibold tabular-nums [word-break:keep-all]">
            {formatI18nTemplate(tx("내 비교 보드 {v0}/4"), { v0: selected.length })}
          </h2>
          <div className="col-span-full row-start-2 flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain sm:col-span-1 sm:row-start-1 sm:col-start-2">
            {selected.map((work) => (
              <span key={work.id} className="inline-flex max-w-48 shrink-0 items-center gap-1 rounded-lg bg-panel pl-3 text-xs font-semibold text-fg">
                <span className="truncate" title={work.title}>{work.title}</span>
                <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-raised focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  aria-label={formatI18nTemplate(tx("{v0} 비교에서 제거"), { v0: work.title })} onClick={() => toggle(work)}>
                  <X size={16} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          <Link to={`/research/catalog/notebook${suffix}`} className={`${RESOURCE_BUTTON} bg-accent text-on-accent`}>{tx("비교로 기획 시작")}</Link>
          <button type="button" onClick={() => setSelection([])} aria-label={tx("선택 비우기")} title={tx("선택 비우기")}
            className="grid size-11 place-items-center rounded-lg text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-accent">
            <ListX size={20} aria-hidden="true" />
          </button>
        </div>
        {ids.length > selected.length && <p role="status" className="mt-3 text-sm text-fg-2">{formatI18nTemplate(tx("선택 중 {v0}편은 현재 색인에 없거나 연령 필터로 숨겨져 있어요. 선택 비우기로 정리하거나 검색 화면에서 연령 필터를 확인하세요."), { v0: ids.length - selected.length })}</p>}
        {message && <p role="status" className="mt-3 text-sm leading-7">{message}</p>}
      </aside>
      ) : (
      <section className={BOX} aria-labelledby="research-compare-title"><h2 id="research-compare-title" className="text-2xl font-bold">{formatI18nTemplate(tx("내 비교 보드 {v0}/4"), { v0: selected.length })}</h2>
        <details className="group/guide mt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-fg-3 [&::-webkit-details-marker]:hidden">{tx("비교 보드 안내")}<ChevronDown size={15} aria-hidden="true" className="transition-transform duration-150 group-open/guide:rotate-180 motion-reduce:transition-none" /></summary>
          <p className="pb-3 text-sm leading-7 text-fg-2">{tx("비교에 담긴 작품이 없어요. 작품 탐색에서 비교에 담기를 누르면 하단 고정 바에서 바로 기획으로 이어져요. 작품을 선택하지 않고도 기획 노트를 작성할 수 있어요.")}</p>
        </details>
        {ids.length > selected.length && <p role="status" className="mt-4 text-sm text-fg-2">{formatI18nTemplate(tx("선택 중 {v0}편은 현재 색인에 없거나 연령 필터로 숨겨져 있어요. 선택 비우기로 정리하거나 검색 화면에서 연령 필터를 확인하세요."), { v0: ids.length - selected.length })}</p>}
        <div className="mt-5 flex flex-wrap gap-2">{selected.length ? <><button type="button" className={RESOURCE_BUTTON} onClick={() => void share()}>{tx("검색·비교 링크 복사")}</button><button type="button" className={RESOURCE_BUTTON} onClick={exportSelected}>{tx("비교 목록 CSV 내보내기")}</button></> : null}{ids.length ? <button type="button" className={RESOURCE_BUTTON} onClick={() => setSelection([])}>{tx("선택 비우기")}</button> : null}<Link to={`/research/catalog/notebook${suffix}`} className={`${RESOURCE_BUTTON} bg-accent text-on-accent`}>{tx("비교로 기획 시작")}</Link></div>
        {message && <p role="status" className="mt-4 text-sm leading-7">{message}</p>}
      </section>
      )}
      {notebookView && <CatalogResearchNotebook works={selected} snapshot={snapshot} onRestore={setSelection} />}
      <details className={BOX}><summary className="flex min-h-11 cursor-pointer items-center text-lg font-bold">{tx("집계 방법·데이터 이용 원칙")}</summary><div className="mt-3 space-y-2.5 text-sm leading-6 text-fg-2 [word-break:keep-all]"><ul className="list-disc space-y-1.5 pl-5"><li>{bt("중복 ID를 제거한 수록 작품 1편 단위로 집계하며, 장르·태그·플랫폼은 현재 검색 결과 전체를 분모로 계산해요.", "Counts one unit per deduplicated title; genres, tags, and platforms are measured against all current results.")}</li><li>{bt("수록 표본 스냅샷 메타데이터만 활용해요. 실시간 인기·매출·평점 예측이 아니며, 최신 조건은 작품 원문에서 확인하세요.", "Uses collected catalog metadata only — not live rankings, sales, or ratings. Check the original title page for current terms.")}</li><li>{bt("표지·본문은 포함하지 않으며, 출처 링크는 작품 복제·학습·상업 이용 허락을 뜻하지 않아요.", "Covers and story text are excluded, and source links do not grant permission to copy, train on, or sell a work.")}</li></ul><div className="flex flex-wrap gap-2 pt-1"><Link className={RESOURCE_BUTTON} to="/about/data">{tx("데이터 출처")}</Link><Link className={RESOURCE_BUTTON} to="/about/crawler">{tx("수집 정책")}</Link><Link className={RESOURCE_BUTTON} to="/insights/resources">{tx("공개 API 안내")}</Link></div></div></details>
    </>}
  </ResourceLayout>;
}
