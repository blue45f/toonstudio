import {
  Archive, ArchiveRestore, ArrowLeft, ArrowRight, ArrowUpCircle, Check, Copy, Eye, FileSpreadsheet, FolderOpen,
  LoaderCircle, LogIn, Package, Palette, ReceiptText, RefreshCw, Search, Undo2, UserPlus,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { CloudLibraryHealthVisualBar } from "../components/CloudLibraryHealthVisualBar";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import {
  CloudLibraryHeroBanner,
  EmptyFilteredLibraryView,
  ErrorBanner,
  GuestLibraryStatusView,
  HighlightedMissingBanner,
  LibrarySkeleton,
  RetryCard,
  StatusCard,
} from "../components/MarketCloudLibraryStatusViews";
import { MarketDeviceInstallStatus } from "../components/MarketDeviceInstallStatus";
import { MarketLibraryExplorerToolbar } from "../components/MarketLibraryExplorerToolbar";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { MARKET_LIBRARY_EVENT } from "../hooks/use-market-library";
import { copyWithNotice } from "../models/market-copy-notice";
import { buildCloudLibraryCsv, hasNewerCatalogRelease } from "../models/market-cloud-library-csv";
import { DEFAULT_LIBRARY_FILTERS, exploreMarketLibrary } from "../models/market-library-explorer";
import type { MarketLibraryFilters } from "../models/market-library-explorer";
import { readAuthoritativeCachedMarketResource, readCachedMarketResource } from "../models/market-resource-cache";
import type { MarketLayout } from "../components/MarketViewToggle";
import "../components/market-atelier.css";

import { MarketNavHeader } from "../components/MarketNavHeader";
import { useMarketDeviceInstall } from "../hooks/use-market-device-install";
import { marketAuthorityErrorMessage } from "../models/market-authority";
import { formatMarketDate, marketKindMeta } from "../models/market-kind";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";

import {
  ATELIER_ULTRA_PAGE_HEROES_24,
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import {
  CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS,
  type CreatorMarketplaceCloudLibraryItem,
  type CreatorMarketplaceCloudLibraryView,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { cn } from "@/shared/lib/utils";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import {
  getCreatorMarketplaceResource,
  listCreatorMarketplaceCloudLibrary,
  setCreatorMarketplaceCloudLibraryArchived,
} from "@/platform/creator-marketplace-client";

const PAGE_SIZE = 50;
const CLOUD_HERO = ATELIER_ULTRA_PAGE_HEROES_24["market-cloud-vault"];
const STARTER_BY_ID = new Map(CREATOR_MARKETPLACE_STARTER_RECORDS.map((r) => [r.id, r]));
const STARTER_BY_PACKAGE = new Map(CREATOR_MARKETPLACE_STARTER_RECORDS.map((r) => [r.packageId, r]));
type LoadState = "idle" | "loading" | "ready" | "error";

function catalogMessage(
  item: CreatorMarketplaceCloudLibraryItem,
  t: (ko: string, en: string) => string,
): string {
  if (item.catalog.state === "unavailable") {
    return {
      moderated: t("관리자 검수로 현재 사용할 수 없음", "Currently unavailable due to admin review"),
      "owner-delisted": t("제작자가 공개 목록에서 내림", "Delisted from the public list by the creator"),
      "publisher-unavailable": t("제작자 계정을 사용할 수 없음", "Creator account unavailable"),
      removed: t("현재 카탈로그에서 제거됨", "Removed from the current catalog"),
    }[item.catalog.reason];
  }
  if (item.updateState === "account-confirmed-update-available") {
    const installed = item.confirmation.state === "confirmed"
      ? item.confirmation.resourceVersion
      : t("확인되지 않음", "unconfirmed");
    return t(
      `계정 이력 · 설치 확인 ${installed} → 최신 ${item.catalog.head.resourceVersion}`,
      `Account history · install confirmed ${installed} → latest ${item.catalog.head.resourceVersion}`,
    );
  }
  if (item.updateState === "account-confirmed-current-head") {
    return t(
      `계정 이력 · Studio v${item.catalog.head.resourceVersion} 설치 확인`,
      `Account history · Studio v${item.catalog.head.resourceVersion} install confirmed`,
    );
  }
  const confirmableInStudio = (
    CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS as readonly string[]
  ).includes(item.kind);
  if (!confirmableInStudio) {
    return t("Studio에서 바로 열기 가능", "Ready to open directly in Studio");
  }
  return t("계정 이력 · 확인된 Studio 설치 없음", "Account history · no confirmed Studio install");
}

type MarketCloudLibraryCatalogHead = Extract<
  CreatorMarketplaceCloudLibraryItem["catalog"],
  { readonly state: "available" }
>["head"];

function buildLibraryCreditsManifestText(
  items: readonly CreatorMarketplaceCloudLibraryItem[],
): string {
  const lines = [
    "# ToonStudio 보유 소재 출처·명세서",
    "",
    ...items.map((entry) => {
      const kind = marketKindMeta(entry.kind);
      const head = entry.catalog.state === "available" ? entry.catalog.head : null;
      const versionLabel = head
        ? `소장 v${entry.addedFrom.resourceVersion} / 최신 v${head.resourceVersion}`
        : `소장 v${entry.addedFrom.resourceVersion} (현재 카탈로그 비공개)`;
      return `- ${entry.name} (${entry.packageId}) · ${kind.label} · ${versionLabel} · 추가일 ${entry.addedAt.slice(0, 10)}`;
    }),
  ];
  return lines.join("\n");
}

function resolveLibraryCoverRecord(
  item: CreatorMarketplaceCloudLibraryItem,
  head: MarketCloudLibraryCatalogHead | null,
  hydratedCovers: Readonly<Record<string, CreatorMarketplaceResourceRecord>>,
): CreatorMarketplaceResourceRecord {
  const primaryId = head?.id ?? item.id;
  if (head && hydratedCovers[head.id]) return hydratedCovers[head.id]!;
  for (const id of item.addedFrom.releaseId && item.addedFrom.releaseId !== primaryId ? [primaryId, item.addedFrom.releaseId] : [primaryId]) {
    const cached = readAuthoritativeCachedMarketResource(id)?.record ?? readCachedMarketResource(id)?.record ?? STARTER_BY_ID.get(id);
    if (cached) return cached;
  }
  return STARTER_BY_PACKAGE.get(item.packageId)
    ?? ({ id: primaryId, packageId: item.packageId, name: item.name, kind: item.kind, tags: [], entries: [] } as unknown as CreatorMarketplaceResourceRecord);
}

function MarketCloudLibraryDeviceAction({ logicalPackId, record, returnTo }: {
  readonly logicalPackId: string;
  readonly record: MarketCloudLibraryCatalogHead;
  readonly returnTo?: string;
}) {
  const deviceInstall = useMarketDeviceInstall({ logicalPackId, kind: record.kind, resourceVersion: record.resourceVersion, manifestHash: record.manifestHash });
  const handoff = useMarketStudioHandoff(record, deviceInstall.state, returnTo ? { returnTo } : undefined);
  return (
    <>
      <MarketDeviceInstallStatus record={record} snapshot={deviceInstall} compact />
      <Link href={handoff.href} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 w-full" })}>
        <Palette className="size-3.5" aria-hidden="true" />{handoff.actionLabel}
      </Link>
    </>
  );
}

export function MarketCloudLibraryPage({ embedded = false }: { readonly embedded?: boolean } = {}) {
  const t = useBilingual("MarketCloudLibraryPage");
  const ko = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  useDocumentTitle(t("내 소재 · 툰스튜디오 마켓", "My assets · ToonStudio Assets"));
  useMetaDescription(
    t(
      "계정에 소장한 마켓 소재와 Studio 설치 확인, 업데이트 가능 상태를 서버 기준으로 관리하세요.",
      "Manage the market assets owned by your account, Studio install confirmations, and update availability against the server.",
    ),
  );

  const [searchParams, setSearchParams] = useSearchParams();
  const { data: session, ready, status: sessionStatus } = useSession();
  const userId = ready && sessionStatus === "authenticated" ? session.user.id : null;
  const instanceId = useId();
  const highlightedResourceParam = searchParams.get("resource")?.trim() || null;
  const [view, setView] = useState<CreatorMarketplaceCloudLibraryView>(() =>
    !embedded && searchParams.get("view") === "archived" ? "archived" : "active",
  );
  const [filters, setFilters] = useState<MarketLibraryFilters>(DEFAULT_LIBRARY_FILTERS);
  const [onlyNewerRelease, setOnlyNewerRelease] = useState<boolean>(() =>
    !embedded && searchParams.get("newer") === "1",
  );
  const [copiedCredits, setCopiedCredits] = useState(false);
  const [layout, setLayout] = useState<MarketLayout>("grid");
  const tabId = useId();
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const [undoAction, setUndoAction] = useState<{
    item: CreatorMarketplaceCloudLibraryItem; archived: boolean; contextKey: string;
  } | null>(null);
  const contextKey = userId ? `${userId}:${view}` : null;
  const prevContextKeyRef = useRef<string | null>(contextKey);
  const [loadedContextKey, setLoadedContextKey] = useState<string | null>(null);
  const [items, setItems] = useState<readonly CreatorMarketplaceCloudLibraryItem[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [quickPreviewRecord, setQuickPreviewRecord] = useState<CreatorMarketplaceResourceRecord | null>(null);
  const [hydratedCovers, setHydratedCovers] = useState<Readonly<Record<string, CreatorMarketplaceResourceRecord>>>({});
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const generationRef = useRef(0);
  const firstPageControllerRef = useRef<AbortController | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const previewControllerRef = useRef<AbortController | null>(null);
  const previewCacheRef = useRef(new Map<string, CreatorMarketplaceResourceRecord>());
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const scrolledHighlightRef = useRef<string | null>(null);

  const syncLibraryUrlParams = (nextView: CreatorMarketplaceCloudLibraryView, nextNewer: boolean) => {
    if (embedded) return;
    const next = new URLSearchParams(searchParams);
    if (nextView === "archived") next.set("view", "archived");
    else next.delete("view");
    if (nextNewer) next.set("newer", "1");
    else next.delete("newer");
    setSearchParams(next, { replace: true });
  };

  const selectLibraryView = (nextView: CreatorMarketplaceCloudLibraryView) => {
    setView(nextView);
    setOnlyNewerRelease(false);
    syncLibraryUrlParams(nextView, false);
  };

  useEffect(() => {
    const previous = prevContextKeyRef.current;
    prevContextKeyRef.current = contextKey;
    if (previous === null && contextKey !== null) return;
    if (previous === contextKey) return;
    setMessage(null);
    setUndoAction(null);
    setOnlyNewerRelease(false);
    setCopiedCredits(false);
    previewControllerRef.current?.abort();
    previewControllerRef.current = null;
    previewCacheRef.current.clear();
    setHydratedCovers({});
    setQuickPreviewRecord(null);
    setLoadingPreviewId(null);
  }, [contextKey]);

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    firstPageControllerRef.current?.abort();
    loadMoreControllerRef.current?.abort();
    firstPageControllerRef.current = null;
    loadMoreControllerRef.current = null;
    setItems([]);
    setCursor(null);
    setHasMore(false);
    setLoadingMore(false);
    setPendingItemId(null);
    setError(null);
    setLoadedContextKey(contextKey);

    if (!ready || !userId || !contextKey) {
      setLoadState("idle");
      return undefined;
    }

    const controller = new AbortController();
    firstPageControllerRef.current = controller;
    setLoadState("loading");
    void listCreatorMarketplaceCloudLibrary({ view, limit: PAGE_SIZE }, controller.signal)
      .then((page) => {
        if (controller.signal.aborted || generationRef.current !== generation) return;
        setItems(page.items);
        setCursor(page.nextCursor);
        setHasMore(page.hasMore);
        setLoadState("ready");
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || generationRef.current !== generation) return;
        setLoadState("error");
        setError(marketAuthorityErrorMessage(
          caught,
          t("계정 라이브러리를 불러오지 못했어요.", "Could not load your account library."),
        ));
      })
      .finally(() => {
        if (firstPageControllerRef.current === controller) firstPageControllerRef.current = null;
      });

    return () => {
      controller.abort();
      loadMoreControllerRef.current?.abort();
      previewControllerRef.current?.abort();
      if (firstPageControllerRef.current === controller) firstPageControllerRef.current = null;
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [contextKey, ready, reloadToken, userId, view, t]);

  useEffect(() => {
    if (!userId || typeof window === "undefined") return undefined;
    const onLibraryChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: unknown; source?: unknown }>).detail;
      if (detail?.userId !== userId || detail?.source === instanceId) return;
      setReloadToken((value) => value + 1);
    };
    window.addEventListener(MARKET_LIBRARY_EVENT, onLibraryChanged);
    return () => window.removeEventListener(MARKET_LIBRARY_EVENT, onLibraryChanged);
  }, [instanceId, userId]);

  const visibleItems = useMemo(
    () => (loadedContextKey === contextKey ? items : []),
    [contextKey, items, loadedContextKey],
  );
  const exploredItems = exploreMarketLibrary(visibleItems, filters);
  const newerReleaseCount = useMemo(
    () => visibleItems.filter((entry) => hasNewerCatalogRelease(entry)).length,
    [visibleItems],
  );
  const displayedItems = useMemo(
    () => (onlyNewerRelease
      ? exploredItems.filter((entry) => hasNewerCatalogRelease(entry))
      : exploredItems),
    [exploredItems, onlyNewerRelease],
  );
  const highlightedItem = useMemo(() => (highlightedResourceParam
    ? displayedItems.find((entry) => entry.id === highlightedResourceParam
      || entry.packageId === highlightedResourceParam
      || entry.addedFrom.releaseId === highlightedResourceParam
      || (entry.catalog.state === "available" && entry.catalog.head.id === highlightedResourceParam)) ?? null
    : null), [displayedItems, highlightedResourceParam]);
  const visibleUndo = undoAction?.contextKey === contextKey ? undoAction : null;
  useEffect(() => {
    if (!highlightedResourceParam || !highlightedItem || scrolledHighlightRef.current === highlightedItem.id) return;
    const node = itemRefs.current.get(highlightedItem.id);
    if (!node) return;
    scrolledHighlightRef.current = highlightedItem.id;
    const reduceMotion = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView?.({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
  }, [highlightedItem, highlightedResourceParam]);

  async function handleCopyLibraryManifest(): Promise<void> {
    const sourceItems = displayedItems.length > 0 ? displayedItems : visibleItems;
    if (sourceItems.length === 0) return;
    const text = buildLibraryCreditsManifestText(sourceItems);
    setCopiedCredits(await copyWithNotice(
      text,
      t("출처를 복사했어요", "Credits copied"),
      t("출처를 복사하지 못했어요. CSV로 받아 주세요.", "Could not copy the credits. Download the CSV instead."),
    ));
  }

  function handleExportCsv(): void {
    const sourceItems = displayedItems.length > 0 ? displayedItems : visibleItems;
    if (sourceItems.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildCloudLibraryCsv(sourceItems);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-cloud-library-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const visibleLoadState: LoadState = !userId
    ? "idle"
    : loadedContextKey === contextKey
      ? loadState
      : "loading";

  async function loadMore(): Promise<void> {
    if (!userId || !contextKey || loadedContextKey !== contextKey || !cursor || loadingMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = controller;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await listCreatorMarketplaceCloudLibrary({ view, limit: PAGE_SIZE, cursor }, controller.signal);
      if (controller.signal.aborted || generationRef.current !== generation || loadedContextKey !== contextKey) return;
      setItems((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !known.has(item.id))];
      });
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (caught) {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        t("추가 소장 소재를 불러오지 못했어요.", "Could not load more owned assets."),
      ));
    } finally {
      if (generationRef.current === generation && loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }

  async function setArchived(item: CreatorMarketplaceCloudLibraryItem, archived: boolean, allowUndo = true): Promise<void> {
    if (!userId || !contextKey || pendingItemId) return;
    const generation = generationRef.current;
    setPendingItemId(item.id);
    setError(null);
    try {
      const receipt = await setCreatorMarketplaceCloudLibraryArchived(item.id, archived);
      if (generationRef.current !== generation) return;
      setUndoAction(allowUndo && receipt.changed ? { item, archived: !archived, contextKey } : null);
      setMessage(!receipt.changed
        ? t("이미 요청한 상태예요. 최신 목록을 다시 확인했어요.", "Already in the requested state. The latest list was rechecked.")
        : archived
          ? t("계정 라이브러리의 보관 목록으로 이동했어요. 소장 권한과 로컬 설치는 유지돼요.", "Moved to the archived list of your account library. Ownership and local installs are kept.")
          : t("계정 라이브러리의 소장 목록으로 복원했어요.", "Restored to the owned list of your account library."));
      if (typeof window !== "undefined" && userId) {
        window.dispatchEvent(new CustomEvent(MARKET_LIBRARY_EVENT, { detail: { userId, source: instanceId } }));
      }
      setReloadToken((value) => value + 1);
    } catch (caught) {
      if (generationRef.current !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        archived
          ? t("계정 라이브러리에 보관하지 못했어요.", "Could not archive in your account library.")
          : t("계정 라이브러리로 복원하지 못했어요.", "Could not restore to your account library."),
      ));
    } finally {
      if (generationRef.current === generation) setPendingItemId(null);
    }
  }

  async function handleOpenQuickPreview(headId: string): Promise<void> {
    const cached = previewCacheRef.current.get(headId);
    if (cached) {
      setError(null);
      setQuickPreviewRecord(cached);
      return;
    }
    previewControllerRef.current?.abort();
    const controller = new AbortController();
    previewControllerRef.current = controller;
    const generation = generationRef.current;
    setLoadingPreviewId(headId);
    setError(null);
    try {
      const fullRecord = await getCreatorMarketplaceResource(headId, controller.signal);
      if (controller.signal.aborted || generationRef.current !== generation) return;
      previewCacheRef.current.set(headId, fullRecord);
      setHydratedCovers((prev) => ({ ...prev, [headId]: fullRecord }));
      setQuickPreviewRecord(fullRecord);
    } catch (caught) {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        t("소재 미리보기 정보를 불러오지 못했어요.", "Could not load asset preview."),
      ));
    } finally {
      if (previewControllerRef.current === controller) previewControllerRef.current = null;
      if (generationRef.current === generation) {
        setLoadingPreviewId((current) => (current === headId ? null : current));
      }
    }
  }

  const more: MoreItem[] = [
    ...(ready && !userId ? [
      // 끼워 넣은 화면은 본문에 회원가입 단추가 따로 있다.
      ...(embedded ? [] : [{ label: t("회원가입", "Create an account"), icon: UserPlus, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "market-library", mode: "signup" }) }]),
      { label: t("무료 소재", "Free materials"), icon: Package, to: "/studio/assets?view=essentials" },
      { label: t("소재 찾기", "Find assets"), icon: Search, to: "/market/browse" },
    ] : []),
    ...(userId && visibleItems.length > 0 ? [
      { id: "copy-manifest", label: copiedCredits ? t("복사됨", "Copied") : t("출처 복사", "Copy credits"), icon: copiedCredits ? Check : Copy, onSelect: () => void handleCopyLibraryManifest() },
      { id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv },
    ] : []),
    ...(userId ? [{ label: t("새로고침", "Refresh"), icon: RefreshCw, onSelect: () => setReloadToken((value) => value + 1), disabled: visibleLoadState === "loading" || pendingItemId !== null }] : []),
    { label: t("주문·영수증", "Orders & receipts"), icon: ReceiptText, to: "/market/orders" },
    { label: t("내 공간", "My space"), icon: ArrowLeft, to: "/my" },
  ];

  return (
    <Container size="wide" className="market-library-page py-4 sm:py-6">
      {embedded ? (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="m-0 text-2xl font-bold text-fg">{t("내 소재", "My assets")}</h1>
          <MoreMenu label={t("내 소재 더보기", "More for my assets")} items={more} />
        </div>
      ) : (
        <SceneHead
          scene="boathouse"
          size="strip"
          title={t("내 소재", "My assets")}
          corner={<MarketNavHeader className="mb-0" />}
          action={ready && !userId
            ? { label: t("로그인", "Sign in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "market-library", mode: "login" }) }
            : ready ? { label: t("소재 찾기", "Find assets"), icon: Search, to: "/market/browse" } : undefined}
          moreLabel={t("더보기", "More")}
          more={more}
        />
      )}
      {!embedded ? (
        <>
          <CloudLibraryHeroBanner />
          <PageExtra>
            <AtelierDockedMediaDeck
              ko={ko}
              heroPreview={{ src: CLOUD_HERO.src, alt: ko ? CLOUD_HERO.altKo : CLOUD_HERO.altEn }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[1]}
              overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[0]}
              visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[1]}
              testIdPrefix="market-cloud-media"
            />
          </PageExtra>
        </>
      ) : null}

      {!ready ? (
        <StatusCard icon={LoaderCircle} spin text={t("로그인 세션 확인 중", "Checking login session")} />
      ) : !userId ? (
        <GuestLibraryStatusView embedded={embedded} />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div ref={tabsRef} role="tablist" tabIndex={-1} aria-label={t("내 소재 보기", "My assets views")}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? "active" : event.key === "End" ? "archived" : view === "active" ? "archived" : "active";
                selectLibraryView(next);
                tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next === "active" ? 0 : 1]?.focus();
              }} className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1">
              {(["active", "archived"] as const).map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  role="tab"
                  id={`${tabId}-${candidate}`}
                  aria-controls={`${tabId}-panel`}
                  tabIndex={view === candidate ? 0 : -1}
                  aria-selected={view === candidate}
                  onClick={() => selectLibraryView(candidate)}
                  className={cn(
                    "min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors motion-reduce:transition-none",
                    view === candidate
                      ? "bg-accent text-on-accent"
                      : "text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {candidate === "active" ? t("소장", "Owned") : t("보관됨", "Archived")}
                </button>
              ))}
            </div>
          </div>

          <section role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${view}`} tabIndex={0} className="market-library-panel">
          {visibleLoadState === "ready" ? (
            <>
              <MarketLibraryExplorerToolbar
                items={visibleItems}
                resultCount={displayedItems.length}
                hasMore={hasMore}
                filters={filters}
                onChange={(nextFilters) => {
                  setCopiedCredits(false);
                  setFilters(nextFilters);
                }}
                layout={layout}
                onLayoutChange={setLayout}
              />
              {visibleItems.length > 0 ? (
                <>
                <CloudLibraryHealthVisualBar
                  items={visibleItems}
                  newerReleaseCount={newerReleaseCount}
                  view={view}
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-pressed={onlyNewerRelease}
                    onClick={() => {
                      setCopiedCredits(false);
                      const nextNewer = !onlyNewerRelease;
                      setOnlyNewerRelease(nextNewer);
                      syncLibraryUrlParams(view, nextNewer);
                    }}
                    className={buttonClass({
                      variant: onlyNewerRelease ? "solid" : "outline",
                      size: "sm",
                      className: "min-h-11 gap-1.5 text-xs",
                    })}
                  >
                    <ArrowUpCircle className="size-3.5" aria-hidden="true" />
                    {t("새 릴리스 있는 소재만", "Only newer releases")}
                    <span
                      className={cn(
                        "numeral tnum rounded-full px-1.5 py-0.5 text-xs font-bold",
                        onlyNewerRelease ? "bg-card/20 text-on-accent" : "bg-accent/15 text-accent",
                      )}
                    >
                      {newerReleaseCount}
                    </span>
                  </button>
                </div>
                </>
              ) : null}
            </>
          ) : null}
          {message ? <div role="status" className="mt-4 rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-sm text-good">
            <p>{message}</p>
            {visibleUndo ? <button type="button" disabled={pendingItemId !== null || visibleLoadState === "loading"}
              onClick={() => void setArchived(visibleUndo.item, visibleUndo.archived, false)}
              className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11" })}>
              <Undo2 className="size-4" aria-hidden="true" />{t("방금 작업 실행 취소", "Undo last action")}
            </button> : null}
          </div> : null}
          {error ? <ErrorBanner message={error} /> : null}
          {visibleLoadState === "ready" && highlightedResourceParam && !highlightedItem && !hasMore ? (
            <HighlightedMissingBanner
              resourceId={highlightedResourceParam}
              onDismiss={() => {
                const next = new URLSearchParams(searchParams);
                next.delete("resource");
                setSearchParams(next, { replace: true });
              }}
            />
          ) : null}

          {visibleLoadState === "loading" ? (
            <LibrarySkeleton />
          ) : visibleLoadState === "error" ? (
            <RetryCard title={t("계정 라이브러리를 확인할 수 없어요", "Could not check your account library")} onRetry={() => setReloadToken((value) => value + 1)} />
          ) : visibleItems.length === 0 ? (
            <ActionableEmptyState
              art="library"
              icon={FolderOpen}
              title={view === "active" ? t("소장한 소재가 없어요", "No owned assets yet") : t("보관된 소재가 없어요", "No archived assets")}
              description={
                view === "active"
                  ? t("마켓 상세에서 계정 라이브러리에 추가한 소재가 여기에 표시돼요.", "Assets you added to your account library from market details will appear here.")
                  : t("숨긴 소재는 소장 권한을 유지한 채 이곳에서 복원할 수 있어요.", "Hidden assets keep their ownership rights and can be restored here.")
              }
              primary={{ href: "/market", label: t("마켓 둘러보기", "Browse the market") }}
              className="mt-8"
            />
          ) : displayedItems.length === 0 ? (
            <EmptyFilteredLibraryView
              hasMore={hasMore}
              onClear={() => {
                setFilters(DEFAULT_LIBRARY_FILTERS);
                setOnlyNewerRelease(false);
                syncLibraryUrlParams(view, false);
              }}
            />
          ) : (
            <ul aria-label={t("내 소재 목록", "My assets list")} className={`market-library-results market-library-results--${layout}`}>
              {displayedItems.map((item, index) => {
                const kind = marketKindMeta(item.kind);
                const head = item.catalog.state === "available" ? item.catalog.head : null;
                const newerRelease = hasNewerCatalogRelease(item);
                const isHighlighted = highlightedItem?.id === item.id;
                const coverRecord = resolveLibraryCoverRecord(item, head, hydratedCovers);
                return (
                  <li key={item.id} ref={(node) => { if (node) itemRefs.current.set(item.id, node); else itemRefs.current.delete(item.id); }}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    className={cn("market-library-card [word-break:keep-all]", isHighlighted && "ring-2 ring-accent ring-offset-2 ring-offset-canvas")}
                    {...introItemProps(index)}>
                    <div className="market-library-card__cover relative overflow-hidden" aria-hidden="true">
                      <MarketResourceCover record={coverRecord} />
                    </div>
                    <div className="market-library-card__body">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0 flex-[1_1_10rem]">
                        <p className="text-xs font-semibold text-accent">{kind.label}</p>
                        <h2 className="mt-0.5 line-clamp-2 text-sm font-bold text-fg">{head ? <Link href={`/market/resource/${encodeURIComponent(head.id)}`} className="hover:text-accent">{item.name}</Link> : item.name}</h2>
                        <p className="mt-1 text-xs text-fg-3"><time dateTime={item.addedAt}>{formatMarketDate(item.addedAt)}</time> {t("추가", "added")}</p>
                      </div>
                      <span className={cn(
                        "shrink-0 rounded-full px-2 py-1 text-xs font-bold",
                        head ? "bg-good/15 text-fg" : "bg-warn/15 text-fg",
                      )}>
                        {head ? t("마켓 공개 중", "Listed on market") : t("마켓 비공개", "Unlisted on market")}
                      </span>
                    </div>

                    <dl className="mt-4 space-y-2 border-t border-line pt-3 text-xs">
                      <div className="flex justify-between gap-3">
                        <dt className="text-fg-3">{t("추가한 버전", "Added version")}</dt>
                        <dd className="numeral tnum text-right font-medium text-fg">v{item.addedFrom.resourceVersion}</dd>
                      </div>
                      {head && newerRelease ? (
                        <div className="flex justify-between gap-3">
                          <dt className="text-fg-3">{t("소장 이후 변경", "Since acquired")}</dt>
                          <dd className="numeral tnum text-right font-semibold text-accent">
                            {t(
                              `소장 당시 대비 새 릴리스 (v${item.addedFrom.resourceVersion} → v${head.resourceVersion})`,
                              `Newer release since acquired (v${item.addedFrom.resourceVersion} → v${head.resourceVersion})`,
                            )}
                          </dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between gap-3">
                        <dt className="text-fg-3">{t("현재 상태", "Current status")}</dt>
                        <dd className="text-right font-medium text-fg">{catalogMessage(item, t)}</dd>
                      </div>
                    </dl>

                    <div className="market-library-card__actions mt-auto grid gap-2 pt-5">
                      {head ? (
                        <MarketCloudLibraryDeviceAction logicalPackId={item.logicalPackId} record={head} returnTo={embedded ? undefined : "/market/library"} />
                      ) : (
                        <div className="rounded-r-lg border-l-2 border-warn bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                          {catalogMessage(item, t)}
                        </div>
                      )}
                      {head ? (
                        <button
                          type="button"
                          disabled={loadingPreviewId === head.id}
                          aria-busy={loadingPreviewId === head.id || undefined}
                          onClick={() => void handleOpenQuickPreview(head.id)}
                          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full gap-1.5 [word-break:keep-all]" })}
                        >
                          {loadingPreviewId === head.id ? (
                            <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                          ) : (
                            <Eye className="size-3.5" aria-hidden="true" />
                          )}
                          {loadingPreviewId === head.id ? t("미리보기 불러오는 중", "Loading preview") : t("미리보기", "Preview")}
                        </button>
                      ) : null}
                      {head ? <Link href={`/market/resource/${encodeURIComponent(head.id)}`}
                        className="inline-flex min-h-11 items-center justify-center gap-1 text-xs font-semibold text-accent underline underline-offset-4">{t("미리보기·사용권 확인", "Preview & license")}<ArrowRight className="size-3.5" aria-hidden="true" /></Link> : null}
                      <button
                        type="button"
                        disabled={pendingItemId !== null}
                        onClick={() => void setArchived(item, view === "active")}
                        className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full" })}
                      >
                        {pendingItemId === item.id ? (
                          <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        ) : view === "active" ? (
                          <Archive className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ArchiveRestore className="size-3.5" aria-hidden="true" />
                        )}
                        {view === "active" ? t("목록에서 보관", "Archive from list") : t("소장 목록으로 복원", "Restore to owned list")}
                      </button>
                    </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {visibleLoadState === "ready" && hasMore ? (
            <div className="mt-8 text-center">
              <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
                {loadingMore ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                {loadingMore ? t("불러오는 중", "Loading") : t("더 보기", "Load more")}
              </button>
            </div>
          ) : null}
          </section>
        </>
      )}
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        returnTo={embedded ? undefined : "/market/library"}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </Container>
  );
}

/**
 * 기존 creator 소비자를 위한 호환 export. 신규 코드는 MarketCloudLibraryPage를 사용하세요.
 * @deprecated Use {@link MarketCloudLibraryPage} instead.
 */
export const MarketLibraryPage = MarketCloudLibraryPage;
