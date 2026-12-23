import { QueryInput } from "@/shared/components/QueryInput";
import { engagementStatusText } from "./engagement-status-i18n";
import { apiFetch } from "@/platform/api";
import {
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Link2,
  ListChecks,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { buildPublicCollectionCsv } from "./public-collection-csv";
import {
  decodePublicCollectionSnapshot,
  publicCollectionSlug,
  type PublicCollectionSnapshot,
} from "./public-list-share";

import type { Title } from "@/shared/lib/types";

import Link from "@/shared/navigation/router-link";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { CollectionIcon } from "@/shared/components/visual-marks";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { buildPublicCollectionShareDescriptor } from "@/shared/lib/public-collection-share";
import { useDocumentTitle, useMetaRobots, usePageSocialMeta } from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";

import { useCollectionText } from "./public-collection-i18n";
import { filterCollectionWorks, parseReadFilter } from "./public-collection-view";
import { PublicCollectionWorks } from "./PublicCollectionWorks";
import "./public-collection.css";

export type { PublicCollectionReadFilter } from "./public-collection-view";

const TITLE_CHUNK_SIZE = 70;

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
  const [params] = useSearchParams();
  const token = params.get("snapshot") ?? "";
  // 링크가 바뀌면 이전 목록의 복제·복사 결과나 불러오던 작품을 새 목록에 섞지 않는다.
  return <SharedCollection key={token} token={token} />;
}

function SharedCollection({ token }: { token: string }) {
  const text = useCollectionText();
  const isKo = useI18n((state) => state.lang.startsWith("ko"));
  const [searchParams, setSearchParams] = useSearchParams();
  const searchBox = useRef<HTMLInputElement>(null);
  const readFilter = parseReadFilter(searchParams.get("readFilter"));
  const queryText = searchParams.get("q") ?? "";
  const [searchOpen, setSearchOpen] = useState(false);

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
  useDocumentTitle(shareDescriptor?.ogTitle ?? snapshot?.name ?? text("publicList"));
  usePageSocialMeta({
    canonicalPath: liveSharePath,
    title: shareDescriptor?.ogTitle ?? text("publicList"),
    description: shareDescriptor?.ogDescription ?? text("subTitle"),
    type: "website",
  });
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const [titles, setTitles] = useState<Title[]>([]);
  const [loading, setLoading] = useState(Boolean(snapshot));
  const [loadError, setLoadError] = useState(false);
  const [cloned, setCloned] = useState(false);
  const [cloneFailed, setCloneFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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

  const filteredTitles = useMemo(
    () => filterCollectionWorks(titles, reads, readFilter, queryText),
    [queryText, readFilter, reads, titles],
  );

  useEffect(() => {
    if (!snapshot) return;
    const controller = new AbortController();
    void fetchSharedTitles(snapshot.titleIds, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setTitles(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [snapshot, attempt]);

  const retry = () => {
    setLoading(true);
    setLoadError(false);
    setAttempt((value) => value + 1);
  };

  const updateListFilter = (key: "readFilter" | "q" | "reset", value = "") => {
    const next = new URLSearchParams(searchParams);
    if (key === "reset") {
      next.delete("q");
      next.delete("readFilter");
    } else if (!value || (key === "readFilter" && value === "all")) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const handleExportCsv = () => {
    if (filteredTitles.length === 0) return;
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

  const openSearch = () => {
    setSearchOpen(true);
    // 메뉴가 닫히며 초점을 돌려준 뒤에 찾기 칸으로 옮긴다.
    window.setTimeout(() => searchBox.current?.focus(), 0);
  };

  const clone = () => {
    if (!snapshot || cloned) return;
    const id = createCollection(text("cloneName", { name: snapshot.name }), snapshot.emoji);
    setCloneFailed(!id);
    if (!id) return;
    for (const titleId of snapshot.titleIds) toggleInCollection(id, titleId);
    setCloned(true);
  };

  if (!snapshot) {
    return (
      <Container size="prose" className="py-14">
        <div role="alert" className="rounded-3xl border border-bad/35 bg-card p-8 text-center">
          <TriangleAlert className="mx-auto size-11 text-bad" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold text-fg">{engagementStatusText("engagement.status.publicCollection.openFailedTitle", "공개 리스트를 열 수 없어요")}</h1>
          <p className="mt-2 text-sm leading-6 text-fg-2">{engagementStatusText("engagement.status.publicCollection.openFailedDescription", "링크가 손상되었거나 지원하지 않는 형식이에요.")}</p>
          <Link href="/library?tab=collections" className={buttonClass({ className: "mt-6 min-h-11" })}>
            {text("library")}
          </Link>
        </div>
      </Container>
    );
  }

  // 읽기 상태와 검색어는 이 화면에서만 유지한다. 복사하는 주소에는 원래 목록만 담는다.
  const publicAddress = typeof window === "undefined" ? liveSharePath : window.location.origin + liveSharePath;
  const missing = snapshot.titleIds.length - titles.length;
  const copyAddress = async () => {
    const copied = await copyText(publicAddress);
    setCopyFailed(!copied);
    if (copied) toast(text("copied"), { tone: "success" });
  };
  return (
    <Container size="standard" className="collection-shelf">
      <SceneHead
        scene="nightgarden"
        size="strip"
        title={snapshot.name}
        action={{ label: text(cloned ? "saved" : "clone"), icon: cloned ? CheckCircle2 : Copy, disabled: cloned, onSelect: clone }}
        more={[
          { id: "copy", label: text("copy"), icon: Link2, onSelect: () => { void copyAddress(); } },
          { id: "search", label: text("search"), icon: Search, opensPanel: true, disabled: titles.length === 0, onSelect: openSearch },
          { id: "csv", label: text("csv"), icon: FileSpreadsheet, disabled: filteredTitles.length === 0, onSelect: handleExportCsv },
        ]}
      />
      <PageExtra>
        <CollectionIcon value={snapshot.emoji} size="lg" />
        <p>{text("publicList")} · {text(snapshot.titleIds.length === 1 ? "countOne" : "count", { total: snapshot.titleIds.length })}</p>
        {snapshot.description ? <p>{snapshot.description}</p> : null}
      </PageExtra>
      {titles.length > 0 ? (
        <PageExtra>
          <SurfaceTelemetryAudioHud
            testId="public-collection-telemetry-hud"
            title={isKo ? "공개 리스트 열람 상태 분포" : "Shared collection reading status"}
            summaryBadge={isKo ? `확인 작품 ${titles.length}편` : `${titles.length} works`}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "done", label: isKo ? "완독" : "Completed", value: completionSummary.done, tone: "good" },
              { id: "reading", label: isKo ? "보는 중" : "Reading", value: completionSummary.reading, tone: "accent" },
              { id: "want", label: isKo ? "찜·대기" : "Saved", value: completionSummary.want, tone: "cool" },
              { id: "unread", label: isKo ? "미열람" : "Unread", value: Math.max(0, completionSummary.total - completionSummary.done - completionSummary.reading - completionSummary.want), tone: "muted" },
            ]}
          />
        </PageExtra>
      ) : null}
      <PageExtra>
        <div className="collection-shelf-share">
          <h2>{text("note")}</h2>
          <p>{text("sharing")}</p>
          <code data-testid="public-collection-share-url">{liveSharePath}</code>
        </div>
      </PageExtra>

      {cloneFailed && <p role="alert">{text("cloneError")}</p>}
      {copyFailed && (
        <label className="collection-shelf-manual">
          <span role="status">{text("manual")}</span>
          <input aria-label={text("address")} value={publicAddress} readOnly onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}

      <div className="collection-shelf-tools">
        {titles.length > 0 ? (
          <MoreMenu
            label={text("statuses")}
            text={text(readFilter)}
            icon={SlidersHorizontal}
            items={(["all", "unread", "reading", "done"] as const).map((key) => ({
              id: key, label: text(key), active: readFilter === key, onSelect: () => updateListFilter("readFilter", key),
            }))}
          />
        ) : null}
        <div className="collection-shelf-progress" data-testid="public-collection-progress">
          <span className="sr-only">{text("progress", completionSummary)} {text("readingTotals", completionSummary)}</span>
          <div role="progressbar" aria-label={text("progressLabel")}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={completionSummary.percent}>
            <div style={{ transform: `scaleX(${completionSummary.percent / 100})` }} />
          </div>
          <strong aria-hidden="true">{completionSummary.done}/{completionSummary.total}</strong>
        </div>
        {titles.length > 0 && (searchOpen || queryText) ? (
          <div className="collection-shelf-search">
            <Search size={18} aria-hidden />
            <QueryInput type="search" ref={searchBox} value={queryText} autoComplete="off"
              aria-label={text("search")} placeholder={text("search")} data-testid="public-collection-search"
              onChange={(event) => { setSearchOpen(true); updateListFilter("q", event.currentTarget.value); }} />
            {queryText && (
              <button type="button" aria-label={text("clear")} onClick={() => {
                setSearchOpen(true);
                updateListFilter("q");
                searchBox.current?.focus();
              }}>
                <X size={17} aria-hidden />
              </button>
            )}
          </div>
        ) : null}
      </div>

      {loading ? (
        <div role="status" aria-label={text("loading")} aria-busy="true" className="collection-works-grid">
          {snapshot.titleIds.slice(0, 10).map((id) => <div key={id} aria-hidden className="skeleton aspect-[3/4] rounded-xl" />)}
        </div>
      ) : loadError ? (
        <div role="alert" className="collection-shelf-empty">
          <p>{engagementStatusText("engagement.status.publicCollection.partialLoadFailed", "일부 작품 정보를 불러오지 못했어요. 잠시 후 다시 열어 주세요.")}</p>
          <button type="button" onClick={retry}>{text("retry")}</button>
        </div>
      ) : titles.length === 0 ? (
        <div className="collection-shelf-empty">
          <ListChecks size={28} aria-hidden />
          <h2>{engagementStatusText("engagement.status.publicCollection.emptyTitle", "현재 카탈로그에서 확인할 수 있는 작품이 없어요")}</h2>
          <p>{text("unavailable")}</p>
        </div>
      ) : (
        <>
          <div role="status" aria-live="polite" className="collection-shelf-results">
            {queryText || readFilter !== "all" ? text("result", { count: filteredTitles.length, total: titles.length }) : null}
            {missing > 0 && <span>{text(missing === 1 ? "missingOne" : "missing", { missing })}</span>}
          </div>
          {filteredTitles.length > 0 ? <PublicCollectionWorks titles={filteredTitles} /> : (
            <div className="collection-shelf-empty">
              <p>{text("empty")}</p>
              <button type="button" onClick={() => {
                setSearchOpen(true);
                updateListFilter("reset");
                searchBox.current?.focus();
              }}>{text("reset")}</button>
            </div>
          )}
        </>
      )}
    </Container>
  );
}
