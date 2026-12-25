import { BookMarked, Check, Download, LibraryBig, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { CreatorEcosystemLayout } from "./CreatorEcosystemLayout";

import {
  GEMINI_CLARITY_QUICK_CARDS_8,
  resolveAtelierClarityHeroLocale,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { TypographicCover } from "@/shared/components/typographic-cover";
import { api, getApiErrorMessage } from "@/platform/api";
import { RESOURCE_LABELS } from "@/shared/lib/creator-resources";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

import type { CreatorResource, ResourceSearchResult } from "@/shared/lib/creator-resources";
import type {
  CollectionEditionType,
  CollectionOwnershipStatus,
  CollectionReadStatus,
} from "@/shared/lib/types";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";

const SCOPE = "domains.creator-ecosystem.ComicLibraryPage";
const LIBRARY_QUICK_CARD = GEMINI_CLARITY_QUICK_CARDS_8[2];

type BookProvider = "kakao" | "openlibrary" | "googlebooks" | "openbd";
type ShelfReadFilter = "all" | CollectionReadStatus;
type ShelfOwnershipFilter = "all" | "owned" | "wanted" | "lent";

interface CollectionItem {
  id: string;
  isbn13: string;
  title: string;
  creator: string;
  publisher: string;
  volumeLabel: string;
  coverUrl: string;
  ownershipStatus: CollectionOwnershipStatus;
  readStatus: CollectionReadStatus;
  editionType: CollectionEditionType;
  lentTo: string;
  notes: string;
  sourceProvider: string;
  sourceUrl: string;
  createdAt: string;
  updatedAt: string;
}

interface HoldingItem {
  libraryCode: string;
  name: string;
  address: string;
  telephone: string;
  homepage: string;
  latitude: string;
  longitude: string;
}

interface HoldingsResult {
  status: "ready" | "not_configured" | "unavailable";
  items: HoldingItem[];
  sourceUrl: string;
  message: string;
  fetchedAt?: string;
}

const INPUT = "min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg";
const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-bold hover:bg-raised disabled:opacity-50";

const OWNERSHIP_KO: Record<CollectionOwnershipStatus, string> = {
  owned: "소장",
  wanted: "구매 예정",
  borrowed: "빌림",
  lent: "빌려줌",
  sold: "판매",
  lost: "분실",
};
const OWNERSHIP_EN: Record<CollectionOwnershipStatus, string> = {
  owned: "Owned",
  wanted: "Want to buy",
  borrowed: "Borrowed",
  lent: "Lent out",
  sold: "Sold",
  lost: "Lost",
};
const READ_KO: Record<CollectionReadStatus, string> = {
  unread: "미독",
  reading: "읽는 중",
  read: "읽음",
};
const READ_EN: Record<CollectionReadStatus, string> = {
  unread: "Unread",
  reading: "Reading",
  read: "Read",
};
const EDITION_KO: Record<CollectionEditionType, string> = {
  standard: "일반판",
  limited: "한정판",
  first: "초판",
  signed: "사인본",
  digital: "전자책",
};
const EDITION_EN: Record<CollectionEditionType, string> = {
  standard: "Standard",
  limited: "Limited",
  first: "First edition",
  signed: "Signed",
  digital: "E-book",
};

function parseProviderParam(raw: string | null): BookProvider {
  return raw === "openlibrary" || raw === "googlebooks" || raw === "openbd" ? raw : "kakao";
}

function parseShelfReadParam(raw: string | null): ShelfReadFilter {
  return raw === "unread" || raw === "reading" || raw === "read" ? raw : "all";
}

function parseShelfOwnParam(raw: string | null): ShelfOwnershipFilter {
  return raw === "owned" || raw === "wanted" || raw === "lent" ? raw : "all";
}

function escapeCsvVal(raw: string): string {
  const safe = raw.replace(/\r?\n/g, " ");
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function serializeBookshelfBomCsv(items: readonly CollectionItem[]): string {
  const header = ["ISBN13", "Title", "Creator", "Publisher", "Volume", "Ownership", "ReadStatus", "Edition", "Notes"].join(",");
  const rows = items.map((item) =>
    [
      item.isbn13,
      item.title,
      item.creator,
      item.publisher,
      item.volumeLabel,
      item.ownershipStatus,
      item.readStatus,
      item.editionType,
      item.notes,
    ]
      .map(escapeCsvVal)
      .join(","),
  );
  return `\uFEFF${[header, ...rows].join("\n")}`;
}

function SearchCover({ resource }: { resource: CreatorResource }) {
  const [failed, setFailed] = useState(false);
  if (resource.imageUrl && !failed) {
    return (
      <img
        src={resource.imageUrl}
        alt=""
        className="aspect-[3/4] w-full bg-raised object-cover"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <TypographicCover
      title={resource.title}
      seed={resource.id}
      eyebrow={resource.credit || undefined}
      className="aspect-[3/4] w-full"
    />
  );
}

function EmptyShelfArt() {
  return (
    <svg viewBox="0 0 120 84" className="h-24 w-36 text-fg-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="14" y="14" width="10" height="26" rx="1.5" />
      <rect x="27" y="10" width="10" height="30" rx="1.5" />
      <rect x="40" y="16" width="10" height="24" rx="1.5" strokeDasharray="4 3" opacity="0.5" />
      <line x1="8" y1="42" x2="112" y2="42" strokeWidth="3" />
      <rect x="70" y="52" width="10" height="26" rx="1.5" transform="rotate(8 75 78)" />
      <rect x="86" y="54" width="10" height="24" rx="1.5" strokeDasharray="4 3" opacity="0.5" />
      <line x1="8" y1="80" x2="112" y2="80" strokeWidth="3" />
    </svg>
  );
}

function isbn13Of(value: string | undefined): string {
  if (!value) return "";
  const match = value.replace(/-/gu, " ").match(/(?:^|\s)(\d{13})(?:\s|$)/u);
  if (match) return match[1];
  const compact = value.replace(/\D/gu, "");
  return compact.length === 13 ? compact : "";
}

export function ComicLibraryPage() {
  const bt = useBilingual(SCOPE);
  const heroLang: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";
  const userId = useApp((state) => state.userId);
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [provider, setProvider] = useState<BookProvider>(() => parseProviderParam(searchParams.get("provider")));
  const [shelfReadFilter, setShelfReadFilter] = useState<ShelfReadFilter>(() => parseShelfReadParam(searchParams.get("shelfRead")));
  const [shelfOwnFilter, setShelfOwnFilter] = useState<ShelfOwnershipFilter>(() => parseShelfOwnParam(searchParams.get("shelfOwn")));
  const [exportedCsv, setExportedCsv] = useState(false);

  const [searchResult, setSearchResult] = useState<ResourceSearchResult | null>(null);
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [region, setRegion] = useState("");
  const [holdings, setHoldings] = useState<HoldingsResult | null>(null);
  const [holdingsTitle, setHoldingsTitle] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const syncShelfParams = (patch: {
    readonly provider?: BookProvider;
    readonly shelfRead?: ShelfReadFilter;
    readonly shelfOwn?: ShelfOwnershipFilter;
  }) => {
    if (patch.provider !== undefined) setProvider(patch.provider);
    if (patch.shelfRead !== undefined) setShelfReadFilter(patch.shelfRead);
    if (patch.shelfOwn !== undefined) setShelfOwnFilter(patch.shelfOwn);
    setExportedCsv(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.provider !== undefined) {
          if (patch.provider !== "kakao") next.set("provider", patch.provider);
          else next.delete("provider");
        }
        if (patch.shelfRead !== undefined) {
          if (patch.shelfRead !== "all") next.set("shelfRead", patch.shelfRead);
          else next.delete("shelfRead");
        }
        if (patch.shelfOwn !== undefined) {
          if (patch.shelfOwn !== "all") next.set("shelfOwn", patch.shelfOwn);
          else next.delete("shelfOwn");
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const loadCollection = useCallback(async () => {
    if (!userId) return;
    try {
      const result = await api.get<{ items: CollectionItem[] }>("/creator-ecosystem/library/me");
      setItems(result.items);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("내 책장을 불러오지 못했어요.", "Couldn't load your bookshelf.")));
    }
  }, [userId, bt]);

  useEffect(() => {
    void loadCollection();
  }, [loadCollection]);

  const filteredShelfItems = useMemo(
    () =>
      items.filter((item) => {
        if (shelfReadFilter !== "all" && item.readStatus !== shelfReadFilter) return false;
        if (shelfOwnFilter !== "all" && item.ownershipStatus !== shelfOwnFilter) return false;
        return true;
      }),
    [items, shelfReadFilter, shelfOwnFilter],
  );

  const shelfStats = useMemo(() => {
    let ownedCount = 0;
    let readCount = 0;
    let readingCount = 0;
    let unreadCount = 0;
    for (const item of items) {
      if (item.ownershipStatus === "owned") ownedCount += 1;
      if (item.readStatus === "read") readCount += 1;
      else if (item.readStatus === "reading") readingCount += 1;
      else unreadCount += 1;
    }
    return { totalCount: items.length, ownedCount, readCount, readingCount, unreadCount };
  }, [items]);

  const handleExportShelfCsv = () => {
    const csv = serializeBookshelfBomCsv(filteredShelfItems);
    try {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "toonstudio-comic-bookshelf.csv";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // JSDOM 미지원 환경 폴백
    }
    setExportedCsv(true);
  };

  async function searchBooks() {
    const q = query.trim();
    if (q.length < 2) {
      setError(bt("검색어를 2자 이상 입력해 주세요.", "Enter at least 2 characters to search."));
      return;
    }
    setBusy("search");
    setError("");
    setSearchResult(null);
    try {
      const result = await api.get<ResourceSearchResult>("/creator-resources/search", {
        params: { provider, q, page: 1 },
      });
      setSearchResult(result);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("도서를 검색하지 못했어요.", "Couldn't search books.")));
    } finally {
      setBusy("");
    }
  }

  async function addFromResource(resource: CreatorResource) {
    if (!userId) {
      setError(bt("내 책장에 저장하려면 로그인해 주세요.", "Sign in to save to your bookshelf."));
      return;
    }
    setBusy(resource.id);
    setError("");
    try {
      await api.post("/creator-ecosystem/library/me/items", {
        isbn13: isbn13Of(resource.isbn),
        title: resource.title,
        creator: resource.creator,
        publisher: resource.credit,
        volumeLabel: "",
        coverUrl: resource.imageUrl ?? "",
        ownershipStatus: "owned",
        readStatus: "unread",
        editionType: "standard",
        lentTo: "",
        notes: "",
        sourceProvider: resource.provider,
        sourceUrl: resource.sourceUrl,
      });
      setNotice(bt(`「${resource.title}」, 내 책장에 저장했어요.`, `Saved "${resource.title}" to your bookshelf.`));
      await loadCollection();
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("내 책장에 저장하지 못했어요.", "Couldn't save to your bookshelf.")));
    } finally {
      setBusy("");
    }
  }

  function updateLocal(id: string, patch: Partial<CollectionItem>) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  async function saveItem(item: CollectionItem) {
    setBusy(item.id);
    setError("");
    try {
      const result = await api.patch<{ item: CollectionItem }>(
        `/creator-ecosystem/library/me/items/${item.id}`,
        {
          isbn13: item.isbn13,
          title: item.title,
          creator: item.creator,
          publisher: item.publisher,
          volumeLabel: item.volumeLabel,
          coverUrl: item.coverUrl,
          ownershipStatus: item.ownershipStatus,
          readStatus: item.readStatus,
          editionType: item.editionType,
          lentTo: item.lentTo,
          notes: item.notes,
          sourceProvider: item.sourceProvider,
          sourceUrl: item.sourceUrl,
        },
      );
      updateLocal(item.id, result.item);
      setNotice(bt("책장 상태를 저장했어요.", "Saved the bookshelf status."));
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("책장 상태를 저장하지 못했어요.", "Couldn't save the bookshelf status.")));
    } finally {
      setBusy("");
    }
  }

  async function removeItem(item: CollectionItem) {
    setBusy(item.id);
    try {
      await api.delete(`/creator-ecosystem/library/me/items/${item.id}`);
      setItems((current) => current.filter((value) => value.id !== item.id));
      setNotice(bt(`「${item.title}」, 책장에서 뺐어요.`, `Removed "${item.title}" from your bookshelf.`));
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("책장에서 제거하지 못했어요.", "Couldn't remove from your bookshelf.")));
    } finally {
      setBusy("");
    }
  }

  async function findHoldings(item: CollectionItem) {
    if (!item.isbn13) {
      setError(bt("도서관 소장 조회에는 ISBN-13이 필요해요.", "Library holdings lookup needs an ISBN-13."));
      return;
    }
    setBusy(`holding:${item.id}`);
    setError("");
    setHoldings(null);
    setHoldingsTitle(item.title);
    try {
      const result = await api.get<HoldingsResult>("/creator-ecosystem/library/holdings", {
        params: { isbn: item.isbn13, region: region || undefined },
      });
      setHoldings(result);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, bt("도서관 소장 정보를 조회하지 못했어요.", "Couldn't look up library holdings.")));
    } finally {
      setBusy("");
    }
  }

  return (
    <CreatorEcosystemLayout
      scene="rotunda"
      title={bt("만화 · 웹툰 라이브러리", "Comics · webtoon library")}
      intro={bt(
        "국내외 도서를 내 책장에 저장해 권차·읽음·대여와 ISBN-13 도서관 소장을 한곳에서 관리해요.",
        "Save books to your shelf to track volumes, reading, lending, and ISBN-13 library holdings.",
      )}
    >
      <AtelierPageVisualHero
        {...resolveAtelierClarityHeroLocale("comic-edition-library", heroLang)}
        testId="comic-library-visual-hero"
        disclosureCount={2}
      >
        <p className="m-0 leading-6 text-fg-2 [word-break:keep-all]">
          {bt(
            "도서를 검색해 내 책장에 담으면 권차·소장·읽음 상태와 ISBN-13 도서관 소장 여부를 함께 관리하고 CSV로 보관할 수 있어요.",
            "Search editions to save them to your shelf, track reading and lending status, look up ISBN-13 library holdings, and back up as CSV.",
          )}
        </p>
        {LIBRARY_QUICK_CARD ? (
          <figure className="m-0 grid gap-1.5">
            <img
              src={LIBRARY_QUICK_CARD.src}
              alt=""
              width={LIBRARY_QUICK_CARD.width}
              height={LIBRARY_QUICK_CARD.height}
              loading="lazy"
              decoding="async"
              className="aspect-[4/3] w-full max-w-xs rounded-xl border border-line object-cover"
            />
            <figcaption className="text-xs text-fg-3">
              {bt(LIBRARY_QUICK_CARD.tagKo, LIBRARY_QUICK_CARD.tagEn)} · {bt(LIBRARY_QUICK_CARD.titleKo, LIBRARY_QUICK_CARD.titleEn)}
            </figcaption>
          </figure>
        ) : null}
      </AtelierPageVisualHero>
      {notice ? <p role="status" className="rounded-xl border border-good/30 bg-good/10 p-4 text-sm">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm">{error}</p> : null}

      <section id="comic-search" className="rounded-2xl border border-line bg-panel p-5">
        <div className="flex items-center gap-2">
          <Search size={20} className="text-accent" aria-hidden="true" />
          <h2 className="text-xl font-bold">{bt("만화 · 단행본 검색", "Search comics & books")}</h2>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[180px_1fr_auto]">
          <select
            className={INPUT}
            value={provider}
            aria-label={bt("도서 검색 제공자", "Book search provider")}
            onChange={(event) => syncShelfParams({ provider: event.target.value as BookProvider })}
          >
            <option value="kakao">{bt("카카오 도서 · 국내", "Kakao Books · Korea")}</option>
            <option value="openlibrary">{bt("Open Library · 글로벌", "Open Library · global")}</option>
            <option value="googlebooks">Google Books</option>
            <option value="openbd">{bt("openBD · 일본 ISBN", "openBD · Japan ISBN")}</option>
          </select>
          <input
            className={INPUT}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") void searchBooks(); }}
            placeholder={provider === "openbd" ? bt("일본 ISBN-10 또는 ISBN-13", "Japan ISBN-10 or ISBN-13") : bt("작품명, 작가명, ISBN", "Title, author, or ISBN")}
          />
          <button type="button" className={`${BUTTON} bg-accent text-on-accent`} disabled={busy === "search"} onClick={() => void searchBooks()}>
            {bt("검색", "Search")}
          </button>
        </div>
        {searchResult ? (
          <p className="mt-3 text-xs leading-5 text-fg-3">
            {RESOURCE_LABELS[searchResult.provider]} · {searchResult.message}
          </p>
        ) : null}
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(searchResult?.items ?? []).map((resource) => (
            <article key={resource.id} className="overflow-hidden rounded-2xl border border-line">
              <SearchCover resource={resource} />
              <div className="p-4">
                <h3 className="font-bold">{resource.title}</h3>
                <p className="mt-1 text-xs text-fg-3">{resource.creator || bt("저자 확인", "Author unknown")} · {resource.credit || bt("출판사 확인", "Publisher unknown")}</p>
                {resource.isbn ? <p className="mt-2 text-xs text-fg-3">ISBN {resource.isbn}</p> : null}
                <div className="mt-4 flex flex-wrap gap-2">
                  <a className={BUTTON} href={resource.sourceUrl} target="_blank" rel="noopener noreferrer">{bt("원문", "Source")}</a>
                  <button type="button" className={BUTTON} disabled={busy === resource.id} onClick={() => void addFromResource(resource)}>
                    <BookMarked size={15} className="mr-1" aria-hidden="true" />{bt("내 책장", "My bookshelf")}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <LibraryBig size={20} className="text-accent" aria-hidden="true" />
              <h2 className="text-xl font-bold">{bt("내 책장", "My bookshelf")}</h2>
              {items.length > 0 ? (
                <span data-testid="comic-shelf-summary" className="ml-1 rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">
                  {bt(
                    `총 ${shelfStats.totalCount}권 · 소장 ${shelfStats.ownedCount} · 완독 ${shelfStats.readCount}`,
                    `${shelfStats.totalCount} total · ${shelfStats.ownedCount} owned · ${shelfStats.readCount} read`,
                  )}
                </span>
              ) : null}
            </div>
            <PageExtra>
              <p className="m-0 text-sm text-fg-2">{bt("소장·읽음·대여·판본 상태를 계정에 저장해요.", "Ownership, reading, lending, and edition status saved to your account.")}</p>
            </PageExtra>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {items.length > 0 ? (
              <button
                type="button"
                data-testid="comic-library-export-csv-btn"
                onClick={handleExportShelfCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 hover:bg-raised"
              >
                {exportedCsv ? <Check size={14} className="text-good" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                <span>{exportedCsv ? bt("CSV 준비됨", "CSV ready") : bt("책장 CSV 내보내기", "Export shelf CSV")}</span>
              </button>
            ) : null}
            <label className="w-full max-w-xs text-xs font-bold text-fg-3">
              {bt("도서관 지역 (선택)", "Library region (optional)")}
              <select
                className={`${INPUT} mt-1`}
                value={region}
                onChange={(event) => setRegion(event.target.value)}
              >
                <option value="">{bt("전체 지역", "All regions")}</option>
                <option value="11">{bt("서울", "Seoul")}</option>
                <option value="21">{bt("부산", "Busan")}</option>
                <option value="22">{bt("대구", "Daegu")}</option>
                <option value="23">{bt("인천", "Incheon")}</option>
                <option value="24">{bt("광주", "Gwangju")}</option>
                <option value="25">{bt("대전", "Daejeon")}</option>
                <option value="26">{bt("울산", "Ulsan")}</option>
                <option value="29">{bt("세종", "Sejong")}</option>
                <option value="31">{bt("경기", "Gyeonggi")}</option>
                <option value="32">{bt("강원", "Gangwon")}</option>
                <option value="33">{bt("충북", "Chungbuk")}</option>
                <option value="34">{bt("충남", "Chungnam")}</option>
                <option value="35">{bt("전북", "Jeonbuk")}</option>
                <option value="36">{bt("전남", "Jeonnam")}</option>
                <option value="37">{bt("경북", "Gyeongbuk")}</option>
                <option value="38">{bt("경남", "Gyeongnam")}</option>
                <option value="39">{bt("제주", "Jeju")}</option>
              </select>
            </label>
          </div>
        </div>

        {items.length > 0 ? (
          <PageExtra>
            <SurfaceTelemetryAudioHud
              testId="comic-library-telemetry-hud"
              audioButtonTestId="comic-library-audio-btn"
              locale={heroLang}
              className="mt-4"
              title={bt("내 책장 열람·보유 분포", "Bookshelf reading & holding split")}
              summaryBadge={bt(`${filteredShelfItems.length}/${shelfStats.totalCount}권 표시`, `${filteredShelfItems.length}/${shelfStats.totalCount} shown`)}
              segments={[
                { id: "read", label: bt("완독권", "Finished"), value: shelfStats.readCount, tone: "good" },
                { id: "reading", label: bt("열람 중", "In progress"), value: shelfStats.readingCount, tone: "accent" },
                { id: "unread", label: bt("대기권", "Queued"), value: shelfStats.unreadCount, tone: "muted" },
                { id: "owned", label: bt("보유권", "Owned copies"), value: shelfStats.ownedCount, tone: "cool" },
              ]}
            />
          </PageExtra>
        ) : null}

        {items.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("읽음 상태 필터", "Filter by reading status")}>
              {(
                [
                  ["all", bt("전체 읽음", "All reading")],
                  ["unread", bt("미독", "Unread")],
                  ["reading", bt("읽는 중", "Reading")],
                  ["read", bt("읽음", "Read")],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={shelfReadFilter === val}
                  data-testid={`comic-shelf-read-${val}`}
                  onClick={() => syncShelfParams({ shelfRead: val })}
                  className={
                    shelfReadFilter === val
                      ? "min-h-11 rounded-full border border-accent/55 bg-accent-soft px-3 text-xs font-semibold text-accent"
                      : "min-h-11 rounded-full border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:bg-raised"
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("소장 구분 필터", "Filter by ownership")}>
              {(
                [
                  ["all", bt("전체 소장", "All ownership")],
                  ["owned", bt("소장", "Owned")],
                  ["wanted", bt("구매 예정", "Want to buy")],
                  ["lent", bt("빌려줌", "Lent out")],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={shelfOwnFilter === val}
                  data-testid={`comic-shelf-own-${val}`}
                  onClick={() => syncShelfParams({ shelfOwn: val })}
                  className={
                    shelfOwnFilter === val
                      ? "min-h-11 rounded-full border border-accent/55 bg-accent-soft px-3 text-xs font-semibold text-accent"
                      : "min-h-11 rounded-full border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:bg-raised"
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {!userId ? (
          <p className="mt-5 rounded-xl bg-raised p-4 text-sm text-fg-2">{bt("내 책장 저장은 로그인 후 사용할 수 있어요.", "Saving to your bookshelf needs sign-in.")}</p>
        ) : null}
        <div className="mt-5 space-y-4">
          {filteredShelfItems.map((item) => (
            <article key={item.id} className="grid gap-4 rounded-2xl border border-line p-4 lg:grid-cols-[120px_1fr]">
              <div className="relative w-24 shrink-0 lg:w-full">
                {item.coverUrl ? (
                  <img src={item.coverUrl} alt="" className="aspect-[3/4] w-full rounded-lg bg-raised object-cover" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <TypographicCover title={item.title} seed={item.id} eyebrow={item.publisher || undefined} className="aspect-[3/4] w-full" />
                )}
                <div className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap gap-1">
                  <span className="rounded-full bg-scrim/70 px-2 py-0.5 text-xs font-bold text-on-scrim">{bt(OWNERSHIP_KO[item.ownershipStatus], OWNERSHIP_EN[item.ownershipStatus])}</span>
                  <span className="rounded-full bg-scrim/70 px-2 py-0.5 text-xs font-bold text-on-scrim">{bt(READ_KO[item.readStatus], READ_EN[item.readStatus])}</span>
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold">{item.title}</h3>
                    <p className="mt-1 text-xs text-fg-3">{item.creator || bt("저자 미입력", "No author")} · {item.publisher || bt("출판사 미입력", "No publisher")}</p>
                    {item.isbn13 ? <p className="mt-1 text-xs text-fg-3">ISBN-13 {item.isbn13}</p> : null}
                  </div>
                  <button type="button" className={BUTTON} disabled={busy === item.id} onClick={() => void removeItem(item)} aria-label={bt("책장에서 제거", "Remove from bookshelf")}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <select className={INPUT} value={item.ownershipStatus} aria-label={bt("소장 상태", "Ownership status")} onChange={(event) => updateLocal(item.id, { ownershipStatus: event.target.value as CollectionOwnershipStatus })}>
                    {Object.entries(OWNERSHIP_KO).map(([value, label]) => <option key={value} value={value}>{bt(label, OWNERSHIP_EN[value as CollectionOwnershipStatus])}</option>)}
                  </select>
                  <select className={INPUT} value={item.readStatus} aria-label={bt("읽음 상태", "Reading status")} onChange={(event) => updateLocal(item.id, { readStatus: event.target.value as CollectionReadStatus })}>
                    {Object.entries(READ_KO).map(([value, label]) => <option key={value} value={value}>{bt(label, READ_EN[value as CollectionReadStatus])}</option>)}
                  </select>
                  <select className={INPUT} value={item.editionType} aria-label={bt("판본", "Edition")} onChange={(event) => updateLocal(item.id, { editionType: event.target.value as CollectionEditionType })}>
                    {Object.entries(EDITION_KO).map(([value, label]) => <option key={value} value={value}>{bt(label, EDITION_EN[value as CollectionEditionType])}</option>)}
                  </select>
                  <input className={INPUT} value={item.volumeLabel} onChange={(event) => updateLocal(item.id, { volumeLabel: event.target.value })} placeholder={bt("권차 예: 12권", "Volume, e.g. 12")} />
                  <input className={INPUT} value={item.lentTo} onChange={(event) => updateLocal(item.id, { lentTo: event.target.value })} placeholder={bt("빌려준 사람 (선택)", "Lent to (optional)")} />
                  <input className={`${INPUT} sm:col-span-2 lg:col-span-3`} value={item.notes} onChange={(event) => updateLocal(item.id, { notes: event.target.value })} placeholder={bt("메모", "Notes")} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={BUTTON} disabled={busy === item.id} onClick={() => void saveItem(item)}>{bt("상태 저장", "Save status")}</button>
                  <button type="button" className={BUTTON} disabled={!item.isbn13 || busy === `holding:${item.id}`} onClick={() => void findHoldings(item)}>{bt("소장 도서관 찾기", "Find holding libraries")}</button>
                  {item.sourceUrl ? <a className={BUTTON} href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{bt("서지 원문", "Bibliographic source")}</a> : null}
                </div>
              </div>
            </article>
          ))}
          {userId && !items.length ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line bg-canvas/60 px-6 py-12 text-center">
              <EmptyShelfArt />
              <div>
                <h3 className="text-lg font-bold">{bt("저장한 만화·단행본이 없어요", "Your bookshelf is empty")}</h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2">
                  {bt("위 검색 결과에서 마음에 드는 작품을 내 책장에 추가해 보세요.", "Add books you like from the search results above to your bookshelf.")}
                </p>
              </div>
              <a href="#comic-search" className={`${BUTTON} bg-accent text-on-accent`}>
                <Plus size={16} className="mr-1" aria-hidden="true" />
                {bt("도서 검색하러 가기", "Search books")}
              </a>
            </div>
          ) : null}
        </div>
      </section>

      {holdings ? (
        <section className="rounded-2xl border border-line bg-panel p-5">
          <h2 className="text-xl font-bold">{bt(`「${holdingsTitle}」 소장 도서관`, `Libraries holding "${holdingsTitle}"`)}</h2>
          <p className="mt-2 text-sm leading-6 text-fg-2">{holdings.message}</p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {holdings.items.map((library) => (
              <article key={library.libraryCode} className="rounded-xl border border-line p-4">
                <h3 className="font-bold">{library.name}</h3>
                <p className="mt-1 text-xs leading-5 text-fg-3">{library.address}</p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  {library.telephone ? <span>{library.telephone}</span> : null}
                  {library.homepage?.startsWith("http") ? <a href={library.homepage} target="_blank" rel="noopener noreferrer" className="font-bold text-accent">{bt("도서관 홈페이지", "Library website")}</a> : null}
                </div>
              </article>
            ))}
          </div>
          {!holdings.items.length ? (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-canvas/60 px-6 py-8 text-center">
              <ScenePanel scene="shelf" playback="still" decorative className="w-full max-w-60" />
              <p className="text-sm leading-6 text-fg-2">{bt("현재 조건에서 소장 도서관을 확인하지 못했어요.", "No holding libraries found under the current conditions.")}</p>
              <a href={holdings.sourceUrl} target="_blank" rel="noopener noreferrer" className={`${BUTTON} border-accent text-accent`}>
                {bt("도서관 정보나루에서 직접 확인", "Check on the national library service")}
              </a>
            </div>
          ) : null}
          <a href={holdings.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-accent">
            {bt("도서관 정보나루에서 확인", "Open on the national library service")}
          </a>
        </section>
      ) : null}
    </CreatorEcosystemLayout>
  );
}
