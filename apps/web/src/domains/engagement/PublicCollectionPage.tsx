import { engagementStatusText } from "./engagement-status-i18n";
import { apiFetch } from "@/platform/api";
import {
  BookOpenCheck,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  ListChecks,
  Search,
  Share2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  decodePublicCollectionSnapshot,
  publicCollectionSlug,
  type PublicCollectionSnapshot,
} from "./public-list-share";

import type { ReadState, Title } from "@/shared/lib/types";

import Link from "@/shared/navigation/router-link";
import { Container } from "@/shared/components/section";
import { TitleCard } from "@/shared/components/title-card";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { CollectionIcon } from "@/shared/components/visual-marks";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buildPublicCollectionShareDescriptor } from "@/shared/lib/public-collection-share";
import { useDocumentTitle, useMetaRobots, usePageSocialMeta } from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { useApp } from "@/shared/lib/store";

const TITLE_CHUNK_SIZE = 70;
export type PublicCollectionReadFilter = "all" | "unread" | "reading" | "done";

function parseReadFilter(raw: string | null): PublicCollectionReadFilter {
  return raw === "unread" || raw === "reading" || raw === "done" ? raw : "all";
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPublicCollectionCsv(
  titles: readonly Title[],
  reads: Readonly<Record<string, ReadState | undefined>>,
  isKo: boolean,
): string {
  const header = isKo
    ? ["작품 ID", "제목", "장르", "내 독서 상태"]
    : ["Title ID", "Title", "Genre", "My Reading Status"];
  const statusLabel = (state: ReadState | undefined): string => {
    if (state === "done") return isKo ? "완독" : "Completed";
    if (state === "reading") return isKo ? "보는 중" : "Reading";
    if (state === "want") return isKo ? "보고싶다" : "Want to read";
    return isKo ? "안 읽음" : "Unread";
  };
  const rows = titles.map((item) =>
    [
      item.id,
      item.title,
      Array.isArray(item.genres) ? item.genres.join(" / ") : "",
      statusLabel(reads[item.id]),
    ]
      .map((cell) => escapeCsvCell(String(cell ?? "")))
      .join(","),
  );
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}

async function fetchChunkWithStaticFallback(
  chunk: readonly string[],
  signal: AbortSignal,
): Promise<Title[]> {
  const encodedIds = encodeURIComponent(chunk.join(","));
  try {
    const response = await apiFetch(`/api/titles?ids=${encodedIds}`, {
      signal,
      cache: "no-store",
    });
    if (response.ok) {
      const payload = (await response.json()) as { items?: Title[] };
      return Array.isArray(payload.items) ? payload.items : [];
    }
  } catch (cause) {
    if ((cause as Error)?.name === "AbortError") throw cause;
  }

  if (typeof globalThis.fetch === "function") {
    const { handleStaticCatalogRequest } = await import(
      "@/shared/catalog/catalog-static-engine"
    );
    const fallbackRes = await handleStaticCatalogRequest(
      "/api/titles",
      new URLSearchParams({ ids: chunk.join(",") }),
      { signal },
      globalThis.fetch.bind(globalThis),
    );
    if (fallbackRes.ok) {
      const payload = (await fallbackRes.json()) as { items?: Title[] };
      return Array.isArray(payload.items) ? payload.items : [];
    }
  }

  throw new Error("shared titles unavailable");
}

async function fetchSharedTitles(ids: readonly string[], signal: AbortSignal): Promise<Title[]> {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += TITLE_CHUNK_SIZE) {
    chunks.push(ids.slice(index, index + TITLE_CHUNK_SIZE));
  }
  const responses = await Promise.all(
    chunks.map((chunk) => fetchChunkWithStaticFallback(chunk, signal)),
  );
  const byId = new Map(responses.flat().map((title) => [title.id, title]));
  return ids.flatMap((id) => {
    const title = byId.get(id);
    return title ? [title] : [];
  });
}

export function PublicCollectionPage() {
  const bt = useBilingual("domains.engagement.PublicCollectionPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const token = searchParams.get("snapshot") ?? "";
  const readFilter = parseReadFilter(searchParams.get("readFilter"));
  const queryText = searchParams.get("q") ?? "";

  const snapshot = useMemo<PublicCollectionSnapshot | null>(() => {
    try {
      return decodePublicCollectionSnapshot(token);
    } catch {
      return null;
    }
  }, [token]);
  const shareDescriptor = useMemo(
    () =>
      snapshot
        ? buildPublicCollectionShareDescriptor({
            id: token.slice(0, 12) || "snapshot",
            name: snapshot.name,
            titleCount: snapshot.titleIds.length,
          })
        : null,
    [snapshot, token],
  );
  const liveSharePath = useMemo(() => {
    if (!snapshot || !token) return "/lists/shared";
    return `/lists/${encodeURIComponent(publicCollectionSlug(snapshot.name))}?snapshot=${encodeURIComponent(token)}`;
  }, [snapshot, token]);
  useDocumentTitle(shareDescriptor?.ogTitle ?? snapshot?.name ?? bt("공개 컬렉션", "Public collection"));
  usePageSocialMeta({
    canonicalPath: liveSharePath,
    title: shareDescriptor?.ogTitle ?? bt("공개 컬렉션", "Public collection"),
    description: shareDescriptor?.ogDescription ?? bt("툰스튜디오 공개 컬렉션", "ToonStudio public collection"),
    type: "website",
  });
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const [titles, setTitles] = useState<Title[]>([]);
  const [loading, setLoading] = useState(Boolean(snapshot));
  const [loadError, setLoadError] = useState(false);
  const [cloned, setCloned] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const createCollection = useApp((state) => state.createCollection);
  const toggleInCollection = useApp((state) => state.toggleInCollection);
  const reads = useApp((state) => state.reads);

  const completionSummary = useMemo(() => {
    if (!snapshot || snapshot.titleIds.length === 0) {
      return { total: 0, done: 0, reading: 0, want: 0, percent: 0 };
    }
    let done = 0;
    let reading = 0;
    let want = 0;
    for (const id of snapshot.titleIds) {
      const state = reads[id];
      if (state === "done") done += 1;
      else if (state === "reading") reading += 1;
      else if (state === "want") want += 1;
    }
    const total = snapshot.titleIds.length;
    const percent = Math.round((done / total) * 100);
    return { total, done, reading, want, percent };
  }, [reads, snapshot]);

  const filteredTitles = useMemo(() => {
    const needle = queryText.trim().toLowerCase();
    return titles.filter((title) => {
      const state = reads[title.id];
      if (readFilter === "done" && state !== "done") return false;
      if (readFilter === "reading" && state !== "reading") return false;
      if (readFilter === "unread" && (state === "done" || state === "reading")) return false;
      if (needle && !title.title.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [queryText, readFilter, reads, titles]);

  useEffect(() => {
    if (!snapshot) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setTitles([]);
    void fetchSharedTitles(snapshot.titleIds, controller.signal)
      .then(setTitles)
      .catch((cause: unknown) => {
        if ((cause as Error)?.name !== "AbortError") setLoadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [snapshot]);

  const updateListFilter = (key: "readFilter" | "q", value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const handleExportCsv = () => {
    if (filteredTitles.length === 0) return;
    const isKo = bt("ko", "en") === "ko";
    const csv = buildPublicCollectionCsv(filteredTitles, reads, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `collection-${publicCollectionSlug(snapshot?.name ?? "shared")}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const clone = () => {
    if (!snapshot || cloned) return;
    const id = createCollection(bt(`${snapshot.name} 복사본`, `${snapshot.name} copy`), snapshot.emoji);
    if (!id) return;
    for (const titleId of snapshot.titleIds) toggleInCollection(id, titleId);
    setCloned(true);
  };

  if (!snapshot) {
    return (
      <Container size="prose" className="py-14">
        <div role="alert" className="rounded-3xl border border-bad/35 bg-card p-8 text-center">
          <TriangleAlert className="mx-auto size-11 text-bad" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-black text-fg">{engagementStatusText("engagement.status.publicCollection.openFailedTitle", "공개 리스트를 열 수 없어요")}</h1>
          <p className="mt-2 text-sm leading-6 text-fg-2">{engagementStatusText("engagement.status.publicCollection.openFailedDescription", "링크가 손상되었거나 지원하지 않는 형식이에요.")}</p>
          <Link href="/library?tab=collections" className={buttonClass({ className: "mt-6 min-h-11" })}>
            {bt("내 컬렉션 보기", "View my collections")}
          </Link>
        </div>
      </Container>
    );
  }

  return (
    <Container size="wide" className="py-8 sm:py-12">
      <header className="rounded-3xl border border-line bg-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="flex min-w-0 items-start gap-4">
            <CollectionIcon value={snapshot.emoji} size="lg" />
            <div className="min-w-0">
              <p className="eyebrow text-accent">PUBLIC COLLECTION SNAPSHOT</p>
              <h1 className="mt-2 break-words text-3xl font-black tracking-tight text-fg [word-break:keep-all]">{snapshot.name}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all]">{snapshot.description}</p>
              <p className="mt-3 text-xs text-fg-3 [word-break:keep-all]">
                {bt(
                  `${snapshot.titleIds.length}편 · 공유 시점의 작품 구성이 링크에 고정된 스냅샷이에요. 원본 컬렉션의 이후 변경은 자동 반영되지 않아요.`,
                  `${snapshot.titleIds.length} titles · Fixed snapshot encoded in this link. Later edits to the original collection are not synced automatically.`,
                )}
              </p>
              <p
                data-testid="public-collection-share-url"
                className="mt-1.5 truncate font-mono text-[0.7rem] text-fg-3"
              >
                {liveSharePath}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const targetUrl = typeof window !== "undefined" ? window.location.href : shareDescriptor?.shareUrl ?? "";
                if (!targetUrl || !navigator.clipboard?.writeText) return;
                try {
                  await navigator.clipboard.writeText(targetUrl);
                  setLinkCopied(true);
                } catch {
                  setLinkCopied(false);
                }
              }}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-2" })}
            >
              <Share2 size={15} aria-hidden="true" />
              {linkCopied ? bt("공유 링크 복사됨", "Share link copied") : bt("공개 링크 복사", "Copy public link")}
            </button>
            <button
              type="button"
              data-testid="public-collection-export-csv"
              disabled={filteredTitles.length === 0}
              onClick={handleExportCsv}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-2" })}
            >
              <FileSpreadsheet size={15} aria-hidden="true" />
              {bt("목록 CSV 저장", "Export CSV")}
            </button>
            <button
              type="button"
              onClick={clone}
              disabled={cloned}
              className={buttonClass({ className: "min-h-11 gap-2" })}
            >
              {cloned ? <CheckCircle2 size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {cloned ? bt("내 서재에 복제됨", "Cloned to library") : bt("내 컬렉션으로 복제", "Clone to my collections")}
            </button>
          </div>
        </div>

        {completionSummary.total > 0 ? (
          <div
            data-testid="public-collection-progress"
            className="mt-5 rounded-2xl border border-line bg-panel/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                <BookOpenCheck size={14} className="text-accent" aria-hidden="true" />
                {bt(
                  `내 독서 완주율 ${completionSummary.done}/${completionSummary.total}편 (${completionSummary.percent}%)`,
                  `My completion ${completionSummary.done}/${completionSummary.total} (${completionSummary.percent}%)`,
                )}
              </span>
              <span className="tabular-nums text-fg-3 [word-break:keep-all]">
                {bt(
                  `보는 중 ${completionSummary.reading}편 · 보고싶다 ${completionSummary.want}편`,
                  `Reading ${completionSummary.reading} · Want to read ${completionSummary.want}`,
                )}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={bt("컬렉션 완독 진행률", "Collection completion progress")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={completionSummary.percent}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-raised"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
                style={{ width: `${completionSummary.percent}%` }}
              />
            </div>
          </div>
        ) : null}

        {titles.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <div role="group" aria-label={bt("독서 상태 필터", "Reading status filter")} className="flex flex-wrap gap-1.5">
              {([
                ["all", bt("전체", "All")],
                ["unread", bt("안 읽음", "Unread")],
                ["reading", bt("보는 중", "Reading")],
                ["done", bt("완독", "Completed")],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-testid={`public-collection-filter-${key}`}
                  aria-pressed={readFilter === key}
                  onClick={() => updateListFilter("readFilter", key)}
                  className={`min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors ${
                    readFilter === key
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/45"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
              <input
                type="search"
                data-testid="public-collection-search"
                value={queryText}
                onChange={(event) => updateListFilter("q", event.target.value)}
                placeholder={bt("컬렉션 내 작품 검색", "Search in collection")}
                aria-label={bt("컬렉션 내 작품 검색", "Search in collection")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-fg"
              />
            </label>
          </div>
        ) : null}
      </header>

      {loadError ? (
        <div role="alert" className="mt-6 rounded-2xl border border-warn/35 bg-warn/10 p-4 text-sm text-fg-2">{engagementStatusText("engagement.status.publicCollection.partialLoadFailed", "일부 작품 정보를 불러오지 못했어요. 잠시 후 다시 열어 주세요.")}</div>
      ) : null}

      {loading ? (
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: Math.min(snapshot.titleIds.length, 10) }, (_, index) => <div key={index} className="skeleton aspect-[3/4] rounded-2xl" />)}
        </div>
      ) : filteredTitles.length > 0 ? (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          {filteredTitles.map((title) => <TitleCard key={title.id} title={title} size="sm" />)}
        </div>
      ) : titles.length > 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-line bg-card/50 p-10 text-center">
          <p className="text-sm font-semibold text-fg">{bt("선택한 조건에 맞는 작품이 없어요.", "No titles match these filters.")}</p>
        </div>
      ) : (
        <div className="mt-8 rounded-3xl border border-dashed border-line bg-card/50 p-12 text-center">
          <ListChecks className="mx-auto size-10 text-fg-3" aria-hidden="true" />
          <h2 className="mt-4 font-black text-fg">{engagementStatusText("engagement.status.publicCollection.emptyTitle", "현재 카탈로그에서 확인할 수 있는 작품이 없어요")}</h2>
          <p className="mt-2 text-sm text-fg-3">
            {bt(
              "작품 식별자는 복제되며, 다시 카탈로그에 들어오면 내 컬렉션에서 확인할 수 있어요.",
              "Title identifiers are still cloned and will appear in your collection once available in the catalog.",
            )}
          </p>
        </div>
      )}
    </Container>
  );
}
