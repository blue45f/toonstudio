import { QueryInput } from "@/shared/components/QueryInput";
import {
  Eye,
  EyeOff,
  FileSpreadsheet,
  LoaderCircle,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { MarketEditResourceModal } from "../components/MarketEditResourceModal";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketOwnedReleaseRow } from "../components/MarketOwnedReleaseRow";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { marketSellerMoreItems } from "../components/market-seller-more";
import { marketAuthorityErrorMessage } from "../models/market-authority";
import type { OwnedBulkAction } from "../models/market-bulk-selection";
import {
  bulkSelectionState,
  planOwnedBulkAction,
  runBulkSequential,
  toggleSelectedId,
} from "../models/market-bulk-selection";
import { MARKET_KINDS } from "../models/market-kind";
import {
  buildOwnedReleasesCsv,
  resolveListingStateKey,
  type OwnedListingStateFilter,
} from "../models/market-owned-releases-csv";
import {
  removeAuthoritativeCachedMarketResource,
  removeCachedMarketResource,
} from "../models/market-resource-cache";

import { StatePicture } from "@/domains/auth/public/StatePicture";
import {
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import {
  CreatorMarketplaceResourcePublisherQuerySchema,
  type CreatorMarketplaceOwnedRelease,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { LoadingState } from "@/shared/components/LoadingState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import {
  deleteCreatorMarketplaceResource,
  listCreatorMarketplaceOwnedHeads,
  listCreatorMarketplaceOwnedHistory,
  relistCreatorMarketplaceResource,
} from "@/platform/creator-marketplace-client";

const PAGE_SIZE = 20;
const HISTORY_PAGE_SIZE = 10;
type LoadState = "idle" | "loading" | "ready" | "error";
interface OwnedHistoryPageState {
  readonly items: readonly CreatorMarketplaceOwnedRelease[];
  readonly nextCursor: number | null;
  readonly hasMore: boolean;
}
export type { OwnedListingStateFilter } from "../models/market-owned-releases-csv";
export type OwnedKindFilter = "all" | CreatorMarketplaceResourceKind;

function parseOwnedStateFilter(raw: string | null): OwnedListingStateFilter {
  return raw === "listed" || raw === "unlisted" || raw === "hidden" ? raw : "all";
}

function parseOwnedKindFilter(raw: string | null): OwnedKindFilter {
  return MARKET_KINDS.some((entry) => entry.kind === raw)
    ? (raw as CreatorMarketplaceResourceKind)
    : "all";
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-fg">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

function LoadingRows() {
  return (
    <div aria-hidden="true" className="mt-6 space-y-2">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="skeleton h-24 rounded-xl border border-line" />
      ))}
    </div>
  );
}

export function MarketOwnedResourcesPage() {
  const t = useBilingual("MarketOwnedResourcesPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const locale: "ko" | "en" = isKo ? "ko" : "en";
  const ownedHero = resolveAtelierUltraHeroLocale("market-owned-shelf", locale);
  useDocumentTitle(t("내 배포 리소스 · 툰스튜디오 마켓", "My published assets · ToonStudio Assets"));
  useMetaDescription(t("서버에 게시한 확정 소재 릴리스의 공개 상태와 버전 이력을 관리하세요.", "Manage the listing status and version history of your immutable asset releases published to the server."));

  function statusFor(item: CreatorMarketplaceOwnedRelease) {
    if (item.packageModeration.state === "hidden") return { label: t("관리자 숨김", "Hidden by admin"), className: "bg-bad/15 text-bad", detail: t("관리자 검수로 공개 카탈로그와 Studio 진입이 차단되었어요.", "Blocked from the public catalog and Studio entry by admin review.") };
    if (item.delistedAt) return { label: t("비공개", "Unlisted"), className: "bg-warn/15 text-warn", detail: t("제작자가 공개 목록에서 내린 상태예요.", "Delisted from the public list by the creator.") };
    return { label: t("공개 중", "Listed"), className: "bg-good/15 text-good", detail: t("현재 공개된 최신 버전이에요.", "The latest public version of this package.") };
  }

  const [searchParams, setSearchParams] = useSearchParams();
  const stateFilter = parseOwnedStateFilter(searchParams.get("state"));
  const kindFilter = parseOwnedKindFilter(searchParams.get("kind"));
  const searchQuery = searchParams.get("q") ?? "";

  const { data: session, ready, status: sessionStatus } = useSession();
  const userId: string | null = ready && sessionStatus === "authenticated" ? (session.user.id ?? null) : null;
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [items, setItems] = useState<readonly CreatorMarketplaceOwnedRelease[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [bulkPending, setBulkPending] = useState<OwnedBulkAction | null>(null);
  const [confirmBulkUnlist, setConfirmBulkUnlist] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<CreatorMarketplaceResourceRecord | null>(null);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const [openHistoryPkg, setOpenHistoryPkg] = useState<string | null>(null);
  const [historyByPkg, setHistoryByPkg] = useState<Readonly<Record<string, OwnedHistoryPageState>>>({});
  const [historyLoadingPkg, setHistoryLoadingPkg] = useState<string | null>(null);
  const [historyLoadingMorePkg, setHistoryLoadingMorePkg] = useState<string | null>(null);
  const validStorefrontId = userId && CreatorMarketplaceResourcePublisherQuerySchema.safeParse(userId).success
    ? userId.toLowerCase()
    : null;
  const generationRef = useRef(0);
  const historyGenerationRef = useRef(0);
  const firstPageControllerRef = useRef<AbortController | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const historyControllerRef = useRef<AbortController | null>(null);

  const syncFilterParams = useCallback(
    (patch: { state?: OwnedListingStateFilter; kind?: OwnedKindFilter; q?: string }) => {
      const next = new URLSearchParams(searchParams);
      const nextState = patch.state ?? stateFilter;
      const nextKind = patch.kind ?? kindFilter;
      const nextQ = patch.q ?? searchQuery;
      if (nextState === "all") next.delete("state");
      else next.set("state", nextState);
      if (nextKind === "all") next.delete("kind");
      else next.set("kind", nextKind);
      if (!nextQ.trim()) next.delete("q");
      else next.set("q", nextQ);
      setSearchParams(next, { replace: true });
    },
    [kindFilter, searchParams, searchQuery, setSearchParams, stateFilter],
  );

  const abortHistory = useCallback(() => {
    historyGenerationRef.current += 1;
    historyControllerRef.current?.abort();
    historyControllerRef.current = null;
    setHistoryLoadingPkg(null);
    setHistoryLoadingMorePkg(null);
  }, []);

  const invalidateRequests = useCallback(() => {
    generationRef.current += 1;
    firstPageControllerRef.current?.abort();
    loadMoreControllerRef.current?.abort();
    firstPageControllerRef.current = null;
    loadMoreControllerRef.current = null;
    setLoadingMore(false);
    abortHistory();
  }, [abortHistory]);

  const loadFirstPage = useCallback(async (confirmation: string | null = null) => {
    invalidateRequests();
    const generation = generationRef.current;
    setLoadedUserId(userId);
    setItems([]);
    setCursor(null);
    setHasMore(false);
    setPendingId(null);
    setSelectedIds([]);
    setBulkPending(null);
    setConfirmBulkUnlist(false);
    setReleaseTarget(null);
    setQuickPreviewRecord(null);
    setOpenHistoryPkg(null);
    setHistoryByPkg({});
    setHistoryLoadingPkg(null);
    setError(null);
    setMessage(confirmation);

    if (!ready || !userId) {
      setLoadState("idle");
      return;
    }

    const controller = new AbortController();
    firstPageControllerRef.current = controller;
    setLoadState("loading");
    try {
      const page = await listCreatorMarketplaceOwnedHeads({ limit: PAGE_SIZE }, controller.signal);
      if (controller.signal.aborted || generationRef.current !== generation) return;
      const nextCursor = page.nextCursor ?? null;
      setItems(page.items);
      setCursor(nextCursor);
      setHasMore(page.hasMore && nextCursor !== null);
      setLoadState("ready");
    } catch (caught) {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      setLoadState("error");
      setError(marketAuthorityErrorMessage(
        caught,
        t("게시한 소재를 불러오지 못했어요.", "Could not load your published assets."),
      ));
    } finally {
      if (firstPageControllerRef.current === controller) firstPageControllerRef.current = null;
    }
  }, [invalidateRequests, ready, userId, t]);

  useEffect(() => {
    void loadFirstPage();
    return invalidateRequests;
  }, [invalidateRequests, loadFirstPage]);

  const visibleItems = useMemo(() => (loadedUserId === userId ? items : []), [items, loadedUserId, userId]);
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleItems.filter((item) => {
      if (stateFilter !== "all" && resolveListingStateKey(item) !== stateFilter) return false;
      if (kindFilter !== "all" && item.resource.kind !== kindFilter) return false;
      if (!q) return true;
      const r = item.resource;
      return `${r.name} ${r.packageId} ${r.kind} ${r.description ?? ""}`.toLowerCase().includes(q);
    });
  }, [kindFilter, searchQuery, stateFilter, visibleItems]);

  useEffect(() => {
    const allowed = new Set(
      filteredItems
        .filter((item) => item.packageModeration.state !== "hidden")
        .map((item) => item.resource.id),
    );
    setSelectedIds((current) => {
      const next = current.filter((id) => allowed.has(id));
      return next.length === current.length ? current : next;
    });
    setConfirmBulkUnlist(false);
  }, [filteredItems, kindFilter, searchQuery, stateFilter]);

  const quickPreviewItem = quickPreviewRecord
    ? visibleItems.find((entry) => entry.resource.id === quickPreviewRecord.id) ?? null
    : null;
  const quickPreviewAllowPublic = quickPreviewItem
    ? quickPreviewItem.packageModeration.state !== "hidden" && quickPreviewItem.delistedAt === null
    : false;

  const visibleLoadState: LoadState = !userId ? "idle" : loadedUserId === userId ? loadState : "loading";

  async function loadMore(): Promise<void> {
    if (!userId || loadedUserId !== userId || !cursor || loadingMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = controller;
    setLoadingMore(true);
    setError(null);

    try {
      const page = await listCreatorMarketplaceOwnedHeads({ limit: PAGE_SIZE, cursor }, controller.signal);
      if (controller.signal.aborted || generationRef.current !== generation || loadedUserId !== userId) return;
      const nextCursor = page.nextCursor ?? null;
      setItems((current) => {
        const known = new Set(current.map((item) => item.resource.id));
        return [...current, ...page.items.filter((item) => !known.has(item.resource.id))];
      });
      setCursor(nextCursor);
      setHasMore(page.hasMore && nextCursor !== null);
    } catch (caught) {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        t("추가 게시 소재를 불러오지 못했어요.", "Could not load more published assets."),
      ));
    } finally {
      if (generationRef.current === generation && loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }

  async function toggleListing(item: CreatorMarketplaceOwnedRelease): Promise<void> {
    if (!userId || pendingId || bulkPending) return;
    const generation = generationRef.current;
    const record = item.resource;
    const relisting = item.delistedAt !== null;
    setPendingId(record.id);
    setError(null);

    try {
      if (relisting) await relistCreatorMarketplaceResource(record.id);
      else await deleteCreatorMarketplaceResource(record.id);
      removeAuthoritativeCachedMarketResource(record.id);
      removeCachedMarketResource(record.id);
      if (generationRef.current !== generation) return;
      await loadFirstPage(relisting
        ? t(`“${record.name}” 소재를 공개 목록에 다시 올렸어요.`, `“${record.name}” is listed publicly again.`)
        : t(`“${record.name}” 소재를 공개 목록에서 내렸어요. 기존 릴리스 이력은 유지돼요.`, `“${record.name}” was removed from the public list. Existing release history is kept.`));
    } catch (caught) {
      if (generationRef.current !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        relisting
          ? t("소재를 다시 공개하지 못했어요. 서버 상태는 변경되지 않았어요.", "Could not relist the asset. The server state is unchanged.")
          : t("소재를 공개 목록에서 내리지 못했어요. 서버 상태는 변경되지 않았어요.", "Could not unlist the asset. The server state is unchanged."),
      ));
    } finally {
      if (generationRef.current === generation) setPendingId(null);
    }
  }

  const selectableIds = filteredItems
    .filter((item) => item.packageModeration.state !== "hidden")
    .map((item) => item.resource.id);
  const selectionState = bulkSelectionState(selectableIds, selectedIds);
  const relistPlan = planOwnedBulkAction(filteredItems, selectedIds, "relist");
  const unlistPlan = planOwnedBulkAction(filteredItems, selectedIds, "unlist");
  const bulkBusy = bulkPending !== null || pendingId !== null;

  function toggleSelected(id: string): void {
    setConfirmBulkUnlist(false);
    setSelectedIds((current) => toggleSelectedId(current, id));
  }

  function toggleSelectAll(): void {
    setConfirmBulkUnlist(false);
    setSelectedIds(selectionState === "all" ? [] : selectableIds);
  }

  function exportOwnedCsv(): void {
    if (filteredItems.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildOwnedReleasesCsv(filteredItems);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-owned-releases-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function fetchHistoryPage(packageId: string, cursorValue?: number): Promise<void> {
    abortHistory();
    const pageGeneration = generationRef.current;
    const historyGeneration = historyGenerationRef.current;
    const controller = new AbortController();
    historyControllerRef.current = controller;
    if (cursorValue === undefined) setHistoryLoadingPkg(packageId);
    else setHistoryLoadingMorePkg(packageId);
    try {
      const res = await listCreatorMarketplaceOwnedHistory(
        cursorValue === undefined ? { packageId, limit: HISTORY_PAGE_SIZE } : { packageId, limit: HISTORY_PAGE_SIZE, cursor: cursorValue },
        controller.signal,
      );
      if (controller.signal.aborted || generationRef.current !== pageGeneration || historyGenerationRef.current !== historyGeneration) return;
      const nextCursor = res.nextCursor ?? null;
      const more = Boolean(res.hasMore && nextCursor !== null);
      setHistoryByPkg((prev) => {
        const prevItems = cursorValue === undefined ? [] : (prev[packageId]?.items ?? []);
        const known = new Set(prevItems.map((entry) => entry.resource.id));
        return { ...prev, [packageId]: { items: [...prevItems, ...res.items.filter((e) => !known.has(e.resource.id))], nextCursor, hasMore: more } };
      });
    } catch (caught) {
      if (controller.signal.aborted || generationRef.current !== pageGeneration || historyGenerationRef.current !== historyGeneration) return;
      setError(marketAuthorityErrorMessage(caught, cursorValue === undefined
        ? t("릴리스 이력을 불러오지 못했어요.", "Could not load release history.")
        : t("이전 버전 이력을 불러오지 못했어요.", "Could not load older release history.")));
    } finally {
      if (historyControllerRef.current === controller) historyControllerRef.current = null;
      if (historyGenerationRef.current === historyGeneration) {
        if (cursorValue === undefined) setHistoryLoadingPkg((curr) => (curr === packageId ? null : curr));
        else setHistoryLoadingMorePkg((curr) => (curr === packageId ? null : curr));
      }
    }
  }

  async function toggleHistory(packageId: string): Promise<void> {
    if (openHistoryPkg === packageId) { abortHistory(); setOpenHistoryPkg(null); return; }
    setOpenHistoryPkg(packageId);
    if (historyByPkg[packageId]) { abortHistory(); return; }
    await fetchHistoryPage(packageId);
  }

  async function loadMoreHistory(packageId: string): Promise<void> {
    const existing = historyByPkg[packageId];
    if (!existing?.hasMore || existing.nextCursor === null || historyLoadingMorePkg) return;
    await fetchHistoryPage(packageId, existing.nextCursor);
  }

  async function runBulk(action: OwnedBulkAction): Promise<void> {
    if (!userId || bulkBusy) return;
    const plan = action === "relist" ? relistPlan : unlistPlan;
    if (plan.targets.length === 0) return;
    const generation = generationRef.current;
    setBulkPending(action);
    setConfirmBulkUnlist(false);
    setError(null);

    const result = await runBulkSequential(plan.targets, async (item) => {
      if (action === "relist") await relistCreatorMarketplaceResource(item.resource.id);
      else await deleteCreatorMarketplaceResource(item.resource.id);
      removeAuthoritativeCachedMarketResource(item.resource.id);
      removeCachedMarketResource(item.resource.id);
    });
    if (generationRef.current !== generation) return;
    setBulkPending(null);

    const succeededCount = result.succeeded.length;
    const failedCount = result.failed.length;
    if (succeededCount === 0) {
      setError(action === "relist"
        ? t("선택한 소재를 다시 공개하지 못했어요. 서버 상태는 변경되지 않았어요.", "Could not relist the selected assets. The server state is unchanged.")
        : t("선택한 소재를 공개 목록에서 내리지 못했어요. 서버 상태는 변경되지 않았어요.", "Could not unlist the selected assets. The server state is unchanged."));
      return;
    }
    const summary = action === "relist"
      ? t(`선택한 소재 ${succeededCount}개를 공개 목록에 다시 올렸어요.`, `Relisted ${succeededCount} selected asset(s).`)
      : t(`선택한 소재 ${succeededCount}개를 공개 목록에서 내렸어요. 기존 릴리스 이력은 유지돼요.`, `Removed ${succeededCount} selected asset(s) from the public list. Existing release history is kept.`);
    await loadFirstPage(failedCount > 0
      ? `${summary} ${t(`${failedCount}개는 실패해 상태가 그대로예요.`, `${failedCount} failed and remain unchanged.`)}`
      : summary);
  }

  const filterOptions: readonly { id: OwnedListingStateFilter; label: string }[] = [
    { id: "all", label: t("전체", "All") },
    { id: "listed", label: t("공개 중", "Listed") },
    { id: "unlisted", label: t("비공개", "Unlisted") },
    { id: "hidden", label: t("관리자 숨김", "Hidden") },
  ];

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="crate"
        size="strip"
        title={t("내 등록 소재", "My listings")}
        corner={<MarketNavHeader className="mb-0" />}
        action={ready && !userId
          ? { label: t("로그인", "Log in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "market-manage", mode: "login" }) }
          : { label: t("새로 게시", "Publish new"), icon: Plus, to: "/market/publish?section=publish" }}
        moreLabel={t("더보기", "More")}
        more={[
          ...(ready && !userId ? [{ label: t("새로 게시", "Publish new"), icon: Plus, to: "/market/publish?section=publish" }] : []),
          ...(userId ? [{ label: t("새로고침", "Refresh"), icon: RefreshCw, onSelect: () => void loadFirstPage(), disabled: visibleLoadState === "loading" || loadingMore }] : []),
          ...(visibleItems.length > 0 ? [{ id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: exportOwnedCsv, disabled: filteredItems.length === 0 }] : []),
          ...(validStorefrontId ? [{ label: t("내 스토어", "My storefront"), icon: Store, to: `/market/creator/${encodeURIComponent(validStorefrontId)}` }] : []),
          ...marketSellerMoreItems(t, "packages"),
        ]}
      />
      <AtelierPageVisualHero
        {...ownedHero}
        testId="market-owned-visual-hero"
        actions={
          <AtelierDockedMediaDeck
            ko={isKo}
            heroPreview={{ src: ownedHero.imageSrc, alt: ownedHero.imageAlt }}
            audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[0]}
            visualCard={NOTEBOOKLM_ATLAS_INFOGRAPHICS_4[0]}
            testIdPrefix="market-owned-media"
          />
        }
      />

      {!ready ? (
        <div className="mt-8 rounded-2xl border border-line bg-card p-8">
          <LoadingState variant="rows" rowCount={3} label={t("계정과 판매자 데이터를 확인하고 있어요.", "Checking your account and seller data.")} />
        </div>
      ) : !userId ? (
        <StatePicture className="mt-8" art="key" title={t("로그인하면 게시한 소재가 보여요", "Log in to see your published assets")} />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-fg-2">
              {t("현재 공개 패키지", "Current published packages")}{" "}
              <strong className="numeral tnum text-fg tabular-nums">{filteredItems.length}</strong>{t("개 표시", " shown")}
            </p>
          </div>

          {visibleItems.length > 0 ? (
            <>
              <SurfaceTelemetryAudioHud
                testId="market-owned-telemetry-hud"
                locale={isKo ? "ko" : "en"}
                title={t("게시 패키지 공개 상태 분포", "Published package listing status mix")}
                summaryBadge={t(`표시 ${filteredItems.length}/${visibleItems.length}개`, `${filteredItems.length}/${visibleItems.length} shown`)}
                className="mt-4"
                segments={[
                  { id: "listed", label: t("공개 중", "Listed"), value: visibleItems.filter((i) => resolveListingStateKey(i) === "listed").length, tone: "good" },
                  { id: "unlisted", label: t("비공개", "Unlisted"), value: visibleItems.filter((i) => resolveListingStateKey(i) === "unlisted").length, tone: "accent" },
                  { id: "hidden", label: t("관리자 숨김", "Hidden"), value: visibleItems.filter((i) => resolveListingStateKey(i) === "hidden").length, tone: "warn" },
                ]}
              />
              <div className="mt-4 space-y-2.5 rounded-xl border border-line bg-panel px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div role="group" aria-label={t("공개 상태 필터", "Listing status filter")} className="flex flex-wrap gap-1.5">
                    {filterOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`market-owned-filter-${opt.id}`}
                        aria-pressed={stateFilter === opt.id}
                        onClick={() => syncFilterParams({ state: opt.id })}
                        className={cn(
                          "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors [word-break:keep-all]",
                          stateFilter === opt.id
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-60">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                    <QueryInput
                      type="search"
                      data-testid="market-owned-search"
                      aria-label={t("게시 소재 검색", "Search published assets")}
                      value={searchQuery}
                      onChange={(event) => syncFilterParams({ q: event.target.value })}
                      placeholder={t("소재명·패키지 ID 검색", "Search name or package ID")}
                      className="min-h-11 w-full rounded-lg border border-line bg-card pl-8 pr-3 text-base text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none sm:text-sm"
                    />
                  </div>
                </div>
                <div
                  role="group"
                  aria-label={t("소재 종류 필터", "Asset kind filter")}
                  className="flex flex-wrap gap-1.5 border-t border-line/70 pt-2.5"
                >
                  <button
                    type="button"
                    data-testid="market-owned-kind-all"
                    aria-pressed={kindFilter === "all"}
                    onClick={() => syncFilterParams({ kind: "all" })}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors [word-break:keep-all]",
                      kindFilter === "all"
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {t("전체 종류", "All kinds")}
                  </button>
                  {MARKET_KINDS.map((meta) => {
                    const Icon = meta.icon;
                    const active = kindFilter === meta.kind;
                    return (
                      <button
                        key={meta.kind}
                        type="button"
                        data-testid={`market-owned-kind-${meta.kind}`}
                        aria-pressed={active}
                        onClick={() => syncFilterParams({ kind: meta.kind })}
                        className={cn(
                          "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors [word-break:keep-all]",
                          active
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel px-4 py-3">
                <label className="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-sm font-bold text-fg">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-accent"
                    checked={selectionState === "all"}
                    ref={(element) => { if (element) element.indeterminate = selectionState === "some"; }}
                    onChange={toggleSelectAll}
                    disabled={bulkBusy || selectableIds.length === 0}
                    aria-label={t("선택 가능한 항목 전체 선택", "Select all selectable items")}
                  />
                  {t("전체 선택", "Select all")}
                </label>
                <p className="text-sm text-fg-2">
                  {t(`${selectedIds.length}개 선택됨`, `${selectedIds.length} selected`)}
                  {relistPlan.skippedModerated + unlistPlan.skippedModerated > 0 && selectedIds.length > 0
                    ? t(" · 관리자 숨김 항목은 일괄 변경에서 제외돼요", " · Admin-hidden items are excluded from bulk changes")
                    : ""}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkBusy || relistPlan.targets.length === 0}
                    onClick={() => void runBulk("relist")}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    {bulkPending === "relist" ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                    {t(`선택 항목 재공개 (${relistPlan.targets.length})`, `Relist selected (${relistPlan.targets.length})`)}
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy || unlistPlan.targets.length === 0}
                    onClick={() => { if (confirmBulkUnlist) void runBulk("unlist"); else setConfirmBulkUnlist(true); }}
                    className={buttonClass({ variant: confirmBulkUnlist ? "solid" : "outline", size: "sm", className: "min-h-11" })}
                  >
                    {bulkPending === "unlist" ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
                    {confirmBulkUnlist
                      ? t(`정말 ${unlistPlan.targets.length}개를 내릴까요?`, `Really unlist ${unlistPlan.targets.length}?`)
                      : t(`선택 항목 내리기 (${unlistPlan.targets.length})`, `Unlist selected (${unlistPlan.targets.length})`)}
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy || selectedIds.length === 0}
                    onClick={() => { setConfirmBulkUnlist(false); setSelectedIds([]); }}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                  >
                    {t("선택 해제", "Clear selection")}
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {message ? (
            <p role="status" className="mt-4 rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-sm text-good">{message}</p>
          ) : null}
          {error ? <ErrorBanner message={error} /> : null}

          {visibleLoadState === "loading" ? (
            <>
              {!message ? (
                <p role="status" aria-label={t("내 소재를 불러오는 중", "Loading my assets")} className="sr-only">
                  {t("내 소재를 불러오는 중…", "Loading my assets…")}
                </p>
              ) : null}
              <LoadingRows />
            </>
          ) : visibleLoadState === "error" ? (
            <div className="mt-8 rounded-2xl border border-line bg-card p-8 text-center">
              <ShieldAlert size={36} className="mx-auto text-bad" aria-hidden="true" />
              <h2 className="mt-3 text-base font-bold text-fg">{t("판매자 데이터를 불러오지 못했어요", "Could not load seller data")}</h2>
              <button type="button" onClick={() => void loadFirstPage()} className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}>
                {t("다시 시도", "Try again")}
              </button>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-dashed border-line bg-panel/50 p-10 text-center">
              <StatePicture art="table" />
              <h2 className="mt-3 text-base font-bold text-fg">{t("서버에 게시한 소재가 없어요", "No assets published to the server yet")}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-fg-2">
                {t("Studio에서 준비한 소재를 서버에 게시하면 공개 상태와 버전을 이곳에서 관리할 수 있어요. 첫 게시는 5분이면 충분해요.", "Publish an asset you prepared in Studio to the server and manage its listing status and versions here. Your first publish takes about 5 minutes.")}
              </p>
              <Link href="/market/publish?section=publish" className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11" })}>
                {t("첫 소재 게시하기", "Publish your first asset")}
              </Link>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-line bg-panel/50 p-8 text-center">
              <p className="text-sm font-bold text-fg">{t("선택한 필터와 일치하는 게시 소재가 없어요", "No published assets match the selected filter")}</p>
              <button
                type="button"
                data-testid="market-owned-filter-reset"
                onClick={() => syncFilterParams({ state: "all", kind: "all", q: "" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
              >
                {t("필터 초기화", "Reset filters")}
              </button>
            </div>
          ) : (
            <ul className="mt-6 divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {filteredItems.map((item, index) => (
                <MarketOwnedReleaseRow
                  key={item.resource.id}
                  item={item}
                  index={index}
                  state={statusFor(item)}
                  selected={selectedIds.includes(item.resource.id)}
                  bulkBusy={bulkBusy}
                  pendingId={pendingId}
                  bulkPending={bulkPending}
                  historyOpen={openHistoryPkg === item.resource.packageId}
                  historyLoading={historyLoadingPkg === item.resource.packageId}
                  historyItems={historyByPkg[item.resource.packageId]?.items ?? []}
                  historyHasMore={historyByPkg[item.resource.packageId]?.hasMore ?? false}
                  historyLoadingMore={historyLoadingMorePkg === item.resource.packageId}
                  onToggleSelected={toggleSelected}
                  onOpenPreview={setQuickPreviewRecord}
                  onOpenReleaseModal={setReleaseTarget}
                  onToggleHistory={(packageId) => void toggleHistory(packageId)}
                  onLoadMoreHistory={(packageId) => void loadMoreHistory(packageId)}
                  onToggleListing={(target) => void toggleListing(target)}
                />
              ))}
            </ul>
          )}

          {hasMore ? (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore || visibleLoadState !== "ready"}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                {loadingMore ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                {loadingMore ? t("불러오는 중", "Loading") : t("더 보기", "Load more")}
              </button>
            </div>
          ) : null}
          {releaseTarget ? (
            <MarketEditResourceModal
              open
              mode="server"
              record={releaseTarget}
              onClose={() => setReleaseTarget(null)}
              onSaved={(published) => {
                setReleaseTarget(null);
                void loadFirstPage(
                  t(
                    `“${published.name}” v${published.resourceVersion} 새 릴리스를 게시했어요.`,
                    `Published new release v${published.resourceVersion} of “${published.name}”.`,
                  ),
                );
              }}
            />
          ) : null}
          {quickPreviewRecord ? (
            <MarketQuickPreviewDialog
              record={quickPreviewRecord}
              onClose={() => setQuickPreviewRecord(null)}
              items={filteredItems.map((entry) => entry.resource)}
              onPreview={setQuickPreviewRecord}
              returnTo="/market/manage"
              allowPublicActions={quickPreviewAllowPublic}
            />
          ) : null}
        </>
      )}
      <PageExtra>
        <p className="m-0 text-sm leading-relaxed text-fg-2">
          {t("서버가 보유한 최신 패키지 버전과 공개 상태만 표시해요. 브라우저 임시 레코드로 공개 상태나 immutable 버전을 변경하지 않아요.", "Only the latest package versions and release states held by the server are shown. Browser temporary records cannot change listing status or immutable versions.")}
        </p>
        <p className="m-0 text-sm leading-relaxed text-fg-2">
          {t("로그인하지 않은 브라우저 초안은 공개 소재 수에 포함되지 않아요. 포인트 판매·공동구매는 판매자 센터에서 다뤄요.", "Browser drafts made while logged out are not counted. Point sales and group buys live in the seller center.")}
        </p>
      </PageExtra>
    </Container>
  );
}

/**
 * 기존 creator 소비자를 위한 호환 export. 신규 코드는 MarketOwnedResourcesPage를 사용하세요.
 * @deprecated Use {@link MarketOwnedResourcesPage} instead.
 */
export const MarketManagePage = MarketOwnedResourcesPage;
