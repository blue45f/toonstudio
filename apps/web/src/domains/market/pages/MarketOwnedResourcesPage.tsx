import { ArrowUpRight, Edit, Eye, EyeOff, FileSpreadsheet, History, LoaderCircle, PackagePlus, Palette, RefreshCw, Search, ShieldAlert, Store, UserCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { MarketEditResourceModal } from "../components/MarketEditResourceModal";
import { MarketplaceAuthoringInstallAction } from "../components/MarketplaceAuthoringInstallAction";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketSellerCenterTabs } from "../components/MarketSellerCenterTabs";
import { MarketSectionArtBanner } from "../components/MarketSectionArtBanner";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { marketAuthorityErrorMessage } from "../models/market-authority";
import type { OwnedBulkAction } from "../models/market-bulk-selection";
import { bulkSelectionState, planOwnedBulkAction, runBulkSequential, toggleSelectedId } from "../models/market-bulk-selection";
import { formatMarketByteSize, marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import { marketStudioResourceHref } from "../models/market-studio-handoff";

import {
  CreatorMarketplaceResourcePublisherQuerySchema,
  type CreatorMarketplaceOwnedRelease,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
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
type LoadState = "idle" | "loading" | "ready" | "error";
export type OwnedListingStateFilter = "all" | "listed" | "unlisted" | "hidden";

function parseOwnedStateFilter(raw: string | null): OwnedListingStateFilter {
  return raw === "listed" || raw === "unlisted" || raw === "hidden" ? raw : "all";
}

function resolveListingStateKey(item: CreatorMarketplaceOwnedRelease): Exclude<OwnedListingStateFilter, "all"> {
  if (item.packageModeration.state === "hidden") return "hidden";
  return item.delistedAt ? "unlisted" : "listed";
}

export function escapeOwnedReleaseCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildOwnedReleasesCsv(items: readonly CreatorMarketplaceOwnedRelease[]): string {
  const rows: string[][] = [
    ["resourceId", "packageId", "name", "kind", "license", "resourceVersion", "releaseOrdinal", "listingState", "manifestBytes", "createdAt"],
  ];
  for (const item of items) {
    const r = item.resource;
    rows.push([
      r.id,
      r.packageId,
      r.name,
      r.kind,
      r.license,
      r.resourceVersion,
      String(item.releaseOrdinal),
      resolveListingStateKey(item),
      String(r.manifestByteSize),
      r.createdAt,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeOwnedReleaseCsvCell).join(",")).join("\r\n")}`;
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
        <div key={index} className="h-24 animate-pulse rounded-xl border border-line bg-panel" />
      ))}
    </div>
  );
}

export function MarketOwnedResourcesPage() {
  const t = useBilingual("MarketOwnedResourcesPage");
  useDocumentTitle(t("판매자 센터 · 툰스튜디오 마켓", "Seller center · ToonStudio Assets"));
  useMetaDescription(
    t(
      "서버에 게시한 immutable 소재 릴리스의 공개 상태와 버전 이력을 관리하세요.",
      "Manage the listing status and version history of your immutable asset releases published to the server.",
    ),
  );

  function statusFor(item: CreatorMarketplaceOwnedRelease) {
    if (item.packageModeration.state === "hidden") {
      return {
        label: t("관리자 숨김", "Hidden by admin"),
        className: "bg-bad/15 text-bad",
        detail: t("관리자 검수로 공개 카탈로그와 Studio 진입이 차단되었어요.", "Blocked from the public catalog and Studio entry by admin review."),
      };
    }
    if (item.delistedAt) {
      return {
        label: t("비공개", "Unlisted"),
        className: "bg-warn/15 text-warn",
        detail: t("제작자가 공개 목록에서 내린 상태예요.", "Delisted from the public list by the creator."),
      };
    }
    return {
      label: t("공개 중", "Listed"),
      className: "bg-good/15 text-good",
      detail: t("현재 패키지의 공개 head예요.", "The current package's public head."),
    };
  }

  const [searchParams, setSearchParams] = useSearchParams();
  const stateFilter = parseOwnedStateFilter(searchParams.get("state"));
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
  const [openHistoryPkg, setOpenHistoryPkg] = useState<string | null>(null);
  const [historyByPkg, setHistoryByPkg] = useState<Readonly<Record<string, readonly CreatorMarketplaceOwnedRelease[]>>>({});
  const [historyLoadingPkg, setHistoryLoadingPkg] = useState<string | null>(null);
  const validStorefrontId = userId && CreatorMarketplaceResourcePublisherQuerySchema.safeParse(userId).success
    ? userId.toLowerCase()
    : null;
  const generationRef = useRef(0);
  const firstPageControllerRef = useRef<AbortController | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);

  const syncFilterParams = useCallback(
    (patch: { state?: OwnedListingStateFilter; q?: string }) => {
      const next = new URLSearchParams(searchParams);
      const nextState = patch.state ?? stateFilter;
      const nextQ = patch.q ?? searchQuery;
      if (nextState === "all") next.delete("state");
      else next.set("state", nextState);
      if (!nextQ.trim()) next.delete("q");
      else next.set("q", nextQ);
      setSearchParams(next, { replace: true });
    },
    [searchParams, searchQuery, setSearchParams, stateFilter],
  );

  const invalidateRequests = useCallback(() => {
    generationRef.current += 1;
    firstPageControllerRef.current?.abort();
    loadMoreControllerRef.current?.abort();
    firstPageControllerRef.current = null;
    loadMoreControllerRef.current = null;
    setLoadingMore(false);
  }, []);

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
      if (!q) return true;
      const r = item.resource;
      return `${r.name} ${r.packageId} ${r.kind} ${r.description ?? ""}`.toLowerCase().includes(q);
    });
  }, [searchQuery, stateFilter, visibleItems]);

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
    const source = filteredItems.length > 0 ? filteredItems : visibleItems;
    if (source.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildOwnedReleasesCsv(source);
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

  async function toggleHistory(packageId: string): Promise<void> {
    if (openHistoryPkg === packageId) {
      setOpenHistoryPkg(null);
      return;
    }
    setOpenHistoryPkg(packageId);
    if (historyByPkg[packageId]) return;
    setHistoryLoadingPkg(packageId);
    try {
      const res = await listCreatorMarketplaceOwnedHistory({ packageId, limit: 10 });
      setHistoryByPkg((prev) => ({ ...prev, [packageId]: res.items }));
    } catch (caught) {
      setError(marketAuthorityErrorMessage(caught, t("릴리스 이력을 불러오지 못했어요.", "Could not load release history.")));
    } finally {
      setHistoryLoadingPkg((curr) => (curr === packageId ? null : curr));
    }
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
    <Container size="wide" className="py-7 sm:py-10">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mt-1 flex items-center gap-2">
            <UserCheck className="size-5 text-accent" aria-hidden="true" />
            <h1 className="text-xl font-bold text-fg sm:text-2xl">{t("판매자 센터", "Seller center")}</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {validStorefrontId ? (
            <Link href={`/market/creator/${validStorefrontId}`} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
              <Store className="size-4" aria-hidden="true" />
              {t("내 배급자 스토어", "My storefront")}
            </Link>
          ) : null}
          <Link href="/market/publish?section=publish" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}>
            <PackagePlus className="size-4" aria-hidden="true" />
            {t("새 릴리스 게시", "Publish a new release")}
          </Link>
        </div>
      </header>

      {!ready ? (
        <div role="status" className="mt-8 rounded-2xl border border-line bg-card p-8 text-center">
          <LoaderCircle size={32} className="mx-auto animate-spin text-accent" aria-hidden="true" />
          <p className="mt-3 text-sm text-fg-2">{t("계정과 판매자 데이터를 확인하고 있어요.", "Checking your account and seller data.")}</p>
        </div>
      ) : !userId ? (
        <section className="mt-8 rounded-2xl border border-line bg-card p-8 text-center">
          <UserCheck size={40} className="mx-auto text-fg-3" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-fg">
            {t("로그인 후 게시한 소재를 관리할 수 있어요", "Manage your published assets after logging in")}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-fg-2">
            {t("로그인하지 않은 브라우저 초안은 판매자 센터의 공개 소재 수에 포함되지 않아요.", "Browser drafts made while logged out are not counted in the seller center's public asset count.")}
          </p>
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "market-manage", mode: "login" })}
            className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11" })}
          >
            {t("로그인하기", "Log in")}
          </button>
        </section>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-fg-2">
              {t("현재 패키지 head", "Current package heads")}{" "}
              <strong className="numeral tnum text-fg">{filteredItems.length}</strong>{t("개 표시", " shown")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {visibleItems.length > 0 ? (
                <button
                  type="button"
                  data-testid="market-owned-export-csv"
                  onClick={exportOwnedCsv}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
                >
                  <FileSpreadsheet className="size-3.5" aria-hidden="true" />
                  {t("게시 소재 CSV", "Export releases CSV")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void loadFirstPage()}
                disabled={visibleLoadState === "loading" || loadingMore}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                <RefreshCw className={cn("size-3.5", (visibleLoadState === "loading" || loadingMore) && "animate-spin")} aria-hidden="true" />
                {t("새로고침", "Refresh")}
              </button>
            </div>
          </div>

          {visibleItems.length > 0 ? (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2.5">
                <div role="group" aria-label={t("공개 상태 필터", "Listing status filter")} className="flex flex-wrap gap-1.5">
                  {filterOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`market-owned-filter-${opt.id}`}
                      aria-pressed={stateFilter === opt.id}
                      onClick={() => syncFilterParams({ state: opt.id })}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors break-keep",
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
                  <input
                    type="search"
                    data-testid="market-owned-search"
                    aria-label={t("게시 소재 검색", "Search published assets")}
                    value={searchQuery}
                    onChange={(event) => syncFilterParams({ q: event.target.value })}
                    placeholder={t("소재명·패키지 ID 검색", "Search name or package ID")}
                    className="min-h-11 w-full rounded-lg border border-line bg-card pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-panel px-4 py-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-fg">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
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
                    {bulkPending === "relist" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                    {t(`선택 항목 재공개 (${relistPlan.targets.length})`, `Relist selected (${relistPlan.targets.length})`)}
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy || unlistPlan.targets.length === 0}
                    onClick={() => { if (confirmBulkUnlist) void runBulk("unlist"); else setConfirmBulkUnlist(true); }}
                    className={buttonClass({ variant: confirmBulkUnlist ? "solid" : "outline", size: "sm", className: "min-h-11" })}
                  >
                    {bulkPending === "unlist" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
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
              <PackagePlus size={40} className="mx-auto text-fg-3" aria-hidden="true" />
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
                onClick={() => syncFilterParams({ state: "all", q: "" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
              >
                {t("필터 초기화", "Reset filters")}
              </button>
            </div>
          ) : (
            <ul className="mt-6 divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
              {filteredItems.map((item, index) => {
                const record = item.resource;
                const kind = marketKindMeta(record.kind);
                const license = marketLicenseMeta(record.license);
                const state = statusFor(item);
                const moderated = item.packageModeration.state === "hidden";
                const publiclyAvailable = !moderated && item.delistedAt === null;

                return (
                  <li key={record.id} {...introItemProps(index)} className="flex flex-col gap-3 p-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3.5">
                        <input
                          type="checkbox"
                          className="mt-1 size-4 shrink-0"
                          checked={selectedIds.includes(record.id)}
                          disabled={moderated || bulkBusy}
                          onChange={() => toggleSelected(record.id)}
                          aria-label={t(`${record.name} 선택`, `Select ${record.name}`)}
                          title={moderated ? t("관리자 숨김 상태는 제작자가 변경할 수 없어요.", "A hidden-by-admin state cannot be changed by the creator.") : undefined}
                        />
                        <span className="relative size-11 shrink-0 overflow-hidden rounded-xl" aria-hidden="true">
                          <MarketResourceCover record={record} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="truncate text-sm font-bold text-fg">{record.name}</h2>
                            <span className="numeral tnum rounded bg-accent/15 px-1.5 py-0.5 text-[0.62rem] font-bold text-accent">
                              v{record.resourceVersion}
                            </span>
                            <span className={cn("rounded px-1.5 py-0.5 text-[0.62rem] font-bold", state.className)}>
                              {state.label}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-1 text-xs text-fg-3">
                            {record.description || t("설명 없음", "No description")}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[0.68rem] text-fg-3">
                            <span>{kind.label}</span>
                            <span>{license.label}</span>
                            <span>{t(`${record.entries.length}개 항목`, `${record.entries.length} entries`)}</span>
                            <span>manifest {formatMarketByteSize(record.manifestByteSize)}</span>
                            <span>{state.detail}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={moderated || bulkBusy}
                          onClick={() => setReleaseTarget(record)}
                          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                        >
                          <Edit className="size-3.5" aria-hidden="true" />
                          {t("새 버전 배포", "New release")}
                        </button>
                        <button
                          type="button"
                          aria-expanded={openHistoryPkg === record.packageId}
                          onClick={() => void toggleHistory(record.packageId)}
                          className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                        >
                          <History className="size-3.5" aria-hidden="true" />
                          {t("릴리스 이력", "History")}
                        </button>
                        <button
                          type="button"
                          disabled={moderated || pendingId !== null || bulkPending !== null}
                          onClick={() => void toggleListing(item)}
                          title={moderated ? t("관리자 숨김 상태는 제작자가 변경할 수 없어요.", "A hidden-by-admin state cannot be changed by the creator.") : undefined}
                          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                        >
                          {pendingId === record.id ? (
                            <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                          ) : item.delistedAt ? (
                            <Eye className="size-3.5" aria-hidden="true" />
                          ) : (
                            <EyeOff className="size-3.5" aria-hidden="true" />
                          )}
                          {item.delistedAt ? t("재공개", "Relist") : t("공개 목록에서 내리기", "Remove from public list")}
                        </button>

                        {publiclyAvailable ? (
                          <>
                            <Link href={`/market/resource/${record.id}`} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>
                              {t("상세", "Details")}
                              <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            </Link>
                            <Link href={marketStudioResourceHref(record.id)} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>
                              <Palette className="size-3.5" aria-hidden="true" />
                              Studio
                            </Link>
                          </>
                        ) : null}
                      </div>
                    </div>

                    {openHistoryPkg === record.packageId ? (
                      <div className="rounded-xl border border-line bg-panel/70 px-3.5 py-2.5 text-xs">
                        {historyLoadingPkg === record.packageId ? (
                          <p className="text-fg-3">{t("버전 이력을 불러오는 중…", "Loading release history…")}</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {(historyByPkg[record.packageId] ?? []).map((rel) => (
                              <li key={rel.resource.id} className="flex flex-wrap items-center justify-between gap-2 text-fg-2">
                                <span className="font-mono font-bold text-fg">
                                  #{rel.releaseOrdinal} · v{rel.resource.resourceVersion}
                                </span>
                                <span className="truncate text-fg-3">{rel.resource.name}</span>
                                <span className="text-[0.68rem] text-fg-3">
                                  {rel.delistedAt ? t("비공개", "Unlisted") : t("기록 유지", "Recorded")} · {rel.resource.createdAt.slice(0, 10)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <MarketplaceAuthoringInstallAction record={record} className="mt-3" />
                      </div>
                    ) : null}
                  </li>
                );
              })}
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
                {loadingMore ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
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
        </>
      )}
      <SiteDisclosure title={t("판매자 안내 · 다른 마켓 작업", "Seller guide and other market tasks")} className="mt-5">
        <MarketNavHeader />
        <MarketSellerCenterTabs active="packages" />
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-2">
          {t("판매자 센터의 패키지 관리 탭이에요. 서버가 보유한 패키지 head와 릴리스 상태만 표시해요. 브라우저 임시 레코드로 공개 상태나 immutable 버전을 변경하지 않아요.", "This is the package management tab of the seller center. Only the package heads and release states held by the server are shown. Browser temporary records cannot change listing status or immutable versions.")}
        </p>
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">
          {t("브라우저에서 직접 등록하는 포인트 판매·공동구매는 판매자 센터에서 함께 다뤄요.", "Point sales and group buys registered directly in the browser live together in the seller center.")}
          <Link href="/market/seller" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
            {t("판매자 센터 열기", "Open the seller center")}
          </Link>
        </p>
        <MarketSectionArtBanner />
      </SiteDisclosure>
    </Container>
  );
}

/**
 * 기존 creator 소비자를 위한 호환 export. 신규 코드는 MarketOwnedResourcesPage를 사용하세요.
 * @deprecated Use {@link MarketOwnedResourcesPage} instead.
 */
export const MarketManagePage = MarketOwnedResourcesPage;
