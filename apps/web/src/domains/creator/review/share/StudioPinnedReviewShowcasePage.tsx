import { ChevronDown, Clock3, CloudOff, Download, Images, Link2, LoaderCircle, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { Container } from "@/shared/components/section";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  buildPinnedReviewShowcaseCsv,
  downloadPinnedReviewCsv,
  filterPinnedReviewItems,
  parsePinnedDiffModeParam,
  parseWatermarkPolicyParam,
  type PinnedDiffModeId,
  type PinnedReviewEntry,
  type WatermarkPolicyId,
} from "./pinned-review-showcase-csv";
import { StudioPinnedReviewHeroAudition } from "./StudioPinnedReviewHeroAudition";
import { listPinnedReviewShowcase, loadPinnedReviewSharePage } from "./studio-pinned-review-share-client";

function formatExpiry(iso: string): string {
  return new Intl.DateTimeFormat(getCurrentUiLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
const SAMPLE_REVIEW_ROOM = "/production/projects/sample-project/episodes/episode-12";

function ShowcaseCover({ entry }: { readonly entry: PinnedReviewEntry }) {
  const cover = entry.cover;
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!cover) return undefined;
    let live = true;
    let objectUrl: string | null = null;
    void loadPinnedReviewSharePage({ publicId: entry.id }, cover.ordinal)
      .then((blob) => {
        if (!live) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entry.id, cover]);

  if (!cover) {
    return (
      <span className="grid size-12 place-items-center rounded-2xl border border-accent/25 bg-accent-soft text-accent">
        <Images className="size-6" aria-hidden="true" />
      </span>
    );
  }
  return (
    <div
      className="grid w-full place-items-center overflow-hidden rounded-2xl border border-line bg-raised"
      style={{ aspectRatio: `${cover.width} / ${cover.height}`, maxHeight: "16rem" }}
    >
      {url ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <Images className="size-8 text-fg-3" aria-hidden="true" />
      )}
    </div>
  );
}

export function StudioPinnedReviewShowcasePage() {
  const bt = useBilingual("StudioPinnedReviewShowcasePage");
  const [searchParams, setSearchParams] = useSearchParams();
  const diffMode = parsePinnedDiffModeParam(searchParams.get("diff"));
  const watermarkPolicy = parseWatermarkPolicyParam(searchParams.get("watermark"));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [copiedLink, setCopiedLink] = useState(false);
  const [items, setItems] = useState<PinnedReviewEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const generation = useRef<object>({});

  const syncShowcaseUrl = (patch: {
    q?: string;
    diff?: PinnedDiffModeId;
    watermark?: WatermarkPolicyId;
  }) => {
    const nextQuery = patch.q ?? query;
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!nextQuery.trim()) next.delete("q");
        else next.set("q", nextQuery);
        if (patch.diff) {
          if (patch.diff === "side-by-side-sync") next.delete("diff");
          else next.set("diff", patch.diff);
        }
        if (patch.watermark) {
          if (patch.watermark === "c2pa-public-verified") next.delete("watermark");
          else next.set("watermark", patch.watermark);
        }
        return next;
      },
      { replace: true },
    );
  };

  const filteredItems = useMemo(() => filterPinnedReviewItems(items, query), [items, query]);

  const handleCopyReviewLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/showcase/reviews${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportShowcaseCsv = () => {
    const csv = buildPinnedReviewShowcaseCsv(filteredItems, diffMode, watermarkPolicy);
    downloadPinnedReviewCsv("toonstudio-pinned-review-showcase.csv", csv);
  };

  const load = async (append = false) => {
    const own = generation.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(false);
    try {
      const result = await listPinnedReviewShowcase(append ? nextCursor : null);
      if (own !== generation.current) return;
      setItems((current) => append
        ? [...new Map([...current, ...result.items].map((item) => [item.id, item])).values()]
        : result.items);
      setNextCursor(result.nextCursor);
    } catch {
      if (own === generation.current) setError(true);
    } finally {
      if (own === generation.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    const own = {};
    generation.current = own;
    setLoading(true);
    setError(false);
    void listPinnedReviewShowcase(null).then((result) => {
      if (own !== generation.current) return;
      setItems(result.items);
      setNextCursor(result.nextCursor);
    }).catch(() => {
      if (own === generation.current) setError(true);
    }).finally(() => {
      if (own === generation.current) setLoading(false);
    });
    return () => { generation.current = {}; };
  }, []);

  return (
    <PageEntrance variant="rise">
    <Container size="wide" className="py-8 sm:py-12">
    <header data-own-control-size="" className="overflow-hidden rounded-2xl border border-line bg-card p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-accent/35 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent"><ShieldCheck className="size-4" aria-hidden="true" />{bt("승인본 공개 전시", "Approved review showcase")}</span>
          <h1 className="mt-3 text-balance break-keep text-2xl font-semibold tracking-tight sm:text-3xl">{bt("작가가 공개를 따로 승인한 검수본", "Review snapshots creators chose to show")}</h1>
        </div>
        <Link href="/showcase" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>{bt("일반 작품 전시로 돌아가기", "Back to the main showcase")}</Link>
      </div>
    </header>

    <div
      data-own-control-size=""
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3.5"
    >
      <label className="relative flex min-w-56 flex-1 items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-fg-3" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            const nextVal = event.target.value;
            setQuery(nextVal);
            syncShowcaseUrl({ q: nextVal });
          }}
          aria-label={bt("승인본 제목·ID 검색", "Search snapshot title or ID")}
          placeholder={bt("승인본 제목·ID 검색", "Search snapshot title or ID")}
          className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopyReviewLink()}
          className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
        >
          <Link2 className="size-4" aria-hidden="true" />
          {copiedLink ? bt("검수 뷰 링크 복사됨", "Copied link") : bt("검수 뷰 링크 복사", "Copy review view link")}
        </button>
        <button
          type="button"
          onClick={handleExportShowcaseCsv}
          className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
        >
          <Download className="size-4" aria-hidden="true" />
          {bt("승인본 목록 CSV", "Export snapshots CSV")}
        </button>
      </div>
    </div>

    {loading ? <div className="mt-8 flex items-center justify-center gap-2 rounded-2xl border border-line bg-card p-8 text-sm" role="status"><LoaderCircle className="size-5 animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />{bt("공개 승인본을 확인하는 중…", "Checking approved snapshots…")}</div> : null}
    {error ? <section data-own-control-size="" className="mt-8 rounded-2xl border border-warn/35 bg-card p-6 sm:p-8" role="alert" aria-labelledby="showcase-reviews-unavailable">
      <CloudOff className="size-7 text-warn" aria-hidden="true" />
      <h2 id="showcase-reviews-unavailable" className="mt-3 text-balance break-keep text-lg font-semibold">{bt("공개 승인본 목록을 불러오지 못했어요.", "Couldn't load approved snapshots.")}</h2>
      <details className="group mt-3 max-w-2xl rounded-xl border border-line bg-panel/70 px-3 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("연결 상태 안내 보기", "Connection troubleshooting details")}</span>
          <ChevronDown className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <p className="m-0 border-t border-line/70 py-2.5 break-keep text-xs leading-relaxed text-fg-2">{bt("연결이 잠시 불안정할 수 있어요. 잠시 뒤 다시 확인하거나, 그동안 일반 작품 전시와 샘플 검수 흐름을 둘러보세요.", "The connection may be unstable. Try again shortly, or browse the main showcase and the sample review flow meanwhile.")}</p>
      </details>
      <div role="group" aria-label={bt("승인본 목록 복구 동작", "Snapshot recovery actions")} className="mt-5 flex flex-wrap gap-3">
        <button type="button" className={buttonClass({ size: "md", className: "min-h-11 gap-1.5" })} onClick={() => { void load(); }}><RefreshCw className="size-4" aria-hidden="true" />{bt("다시 확인", "Try again")}</button>
        <Link href={SAMPLE_REVIEW_ROOM} className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>{bt("샘플 검수 흐름 보기", "See the sample review flow")}</Link>
      </div>
    </section> : null}

    {!loading && !error ? <section data-own-control-size="" className="mt-8" aria-label={bt("공개 승인본 목록", "Approved snapshots")}>
      {filteredItems.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filteredItems.map((item) => <article key={item.id} className="rounded-2xl border border-line bg-card p-5">
          <ShowcaseCover entry={item} />
          <h2 className="mt-4 break-words text-lg font-semibold">{item.title}</h2>
          <div className="mt-2 text-sm tabular-nums text-fg-2">{bt(`고정 이미지 ${item.pageCount}페이지`, `${item.pageCount} pinned pages`)}</div>
          <div className="mt-2 flex items-center gap-2 text-xs tabular-nums text-fg-3"><Clock3 className="size-4" aria-hidden="true" />{bt("전시 종료", "Showing until")} <time dateTime={item.expiresAt}>{formatExpiry(item.expiresAt)}</time></div>
          <Link href={`/showcase/reviews/${encodeURIComponent(item.id)}`} className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11 w-full" })}>{bt("승인본 보기", "View snapshot")}</Link>
        </article>)}
      </div> : items.length > 0 ? <div className="rounded-2xl border border-dashed border-line bg-card p-8 text-center">
        <div className="font-semibold">{bt("검색어와 일치하는 공개 승인본이 없어요", "No snapshots match your search")}</div>
        <button type="button" className={buttonClass({ variant: "outline", size: "md", className: "mt-4 min-h-11" })} onClick={() => { setQuery(""); syncShowcaseUrl({ q: "" }); }}>{bt("검색어 비우기", "Clear search")}</button>
      </div> : <div className="rounded-2xl border border-dashed border-line bg-card p-10 text-center">
        <Images className="mx-auto size-10 text-fg-3" aria-hidden="true" />
        <h2 className="mt-4 text-balance break-keep font-semibold">{bt("현재 공개 중인 승인본이 없어요", "No approved snapshots are showing")}</h2>
        <details className="group mx-auto mt-3 max-w-xl rounded-xl border border-line bg-panel/70 px-3 py-1 text-left">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>{bt("공개 승인본이 표시되는 조건 보기", "When approved snapshots appear")}</span>
            <ChevronDown className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <p className="m-0 border-t border-line/70 py-2.5 text-xs leading-relaxed text-fg-2">{bt("일반 공개 작품은 기존 전시관에서 계속 볼 수 있어요. 작가가 검수에서 승인한 고정본을 공개 전시에 동의하면 이곳에 나타나요.", "Regular works stay in the main showcase. Snapshots appear here once a creator approves one in review and agrees to show it.")}</p>
        </details>
        <Link href={SAMPLE_REVIEW_ROOM} className={buttonClass({ variant: "outline", size: "md", className: "mt-5 min-h-11" })}>{bt("샘플 검수 흐름 보기", "See the sample review flow")}</Link>
      </div>}
      {nextCursor ? <div className="mt-6 flex justify-center"><button type="button" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })} disabled={loadingMore} onClick={() => { void load(true); }}>{loadingMore ? bt("불러오는 중…", "Loading…") : bt("승인본 더 보기", "Show more snapshots")}</button></div> : null}
    </section> : null}

    <StudioPinnedReviewHeroAudition
      itemCount={filteredItems.length}
      diffMode={diffMode}
      watermarkPolicy={watermarkPolicy}
      onChangeDiffMode={(next) => syncShowcaseUrl({ diff: next })}
      onChangeWatermarkPolicy={(next) => syncShowcaseUrl({ watermark: next })}
    />
    </Container>
    </PageEntrance>
  );
}
