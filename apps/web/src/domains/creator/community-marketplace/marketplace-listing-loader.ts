import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { CreatorMarketplaceCloudLibraryView } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { isToonStudioStandardLicenseId } from "../assets/asset-rights-license-policy";
import {
  getProductStudioMarketplaceRuntimeCompatibility,
  type StudioMarketplaceRuntimeCompatibilityContext,
} from "../assets/marketplace-runtime-compatibility";
import type { StudioCommunityMarketplaceView } from "../workspace/community-marketplace-view";
import {
  restoreButtonFocusIfUnclaimed,
  STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE,
  STUDIO_MARKET_LIBRARY_EVENT,
  type LibraryFocusRestoreRequest,
  type StudioCloudLibraryEntry,
} from "./marketplace-constants";

export interface MarketplacePageQuery {
  readonly view: Exclude<StudioCommunityMarketplaceView, "share">;
  readonly libraryView: CreatorMarketplaceCloudLibraryView;
  readonly limit: number;
  readonly cursor?: string;
  readonly search?: string;
  readonly kind?: CreatorMarketplaceResourceKind;
  readonly license?: CreatorMarketplaceResourceLicense;
}

export interface MarketplaceLoadedPage {
  readonly items: readonly CreatorMarketplaceResourceRecord[];
  readonly libraryEntries: readonly StudioCloudLibraryEntry[];
  readonly ownedReleases: readonly CreatorMarketplaceOwnedRelease[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface MarketplacePageFetchers {
  readonly fetchOwnedHeads: (
    params: {
      readonly limit: number;
      readonly cursor?: string;
      readonly search?: string;
      readonly kind?: CreatorMarketplaceResourceKind;
      readonly license?: CreatorMarketplaceResourceLicense;
    },
    signal: AbortSignal,
  ) => Promise<{ readonly items: readonly CreatorMarketplaceOwnedRelease[]; readonly nextCursor: string | null; readonly hasMore: boolean }>;
  readonly fetchCloudLibrary: (
    input: { readonly view: CreatorMarketplaceCloudLibraryView; readonly limit: number; readonly cursor?: string },
    signal: AbortSignal,
  ) => Promise<{ readonly entries: readonly StudioCloudLibraryEntry[]; readonly nextCursor: string | null; readonly hasMore: boolean }>;
  readonly fetchPublicResources: (
    params: {
      readonly limit: number;
      readonly cursor?: string;
      readonly search?: string;
      readonly kind?: CreatorMarketplaceResourceKind;
      readonly license?: CreatorMarketplaceResourceLicense;
    },
    signal: AbortSignal,
  ) => Promise<{ readonly items: readonly CreatorMarketplaceResourceRecord[]; readonly nextCursor: string | null; readonly hasMore: boolean }>;
}

const STARTER_CURSOR_PREFIX = "starter-offset:";

function matchesLicenseFilter(
  recordLicense: CreatorMarketplaceResourceLicense,
  filterLicense: CreatorMarketplaceResourceLicense,
): boolean {
  if (isToonStudioStandardLicenseId(filterLicense)) {
    return isToonStudioStandardLicenseId(recordLicense);
  }
  return recordLicense === filterLicense;
}

function parseStarterCursor(cursor?: string): number | null {
  if (!cursor || !cursor.startsWith(STARTER_CURSOR_PREFIX)) return null;
  const rawOffset = cursor.slice(STARTER_CURSOR_PREFIX.length);
  if (!/^\d+$/u.test(rawOffset)) return null;
  const offset = Number.parseInt(rawOffset, 10);
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : null;
}

async function buildStarterPage(
  params: {
    readonly limit: number;
    readonly search?: string;
    readonly kind?: CreatorMarketplaceResourceKind;
    readonly license?: CreatorMarketplaceResourceLicense;
  },
  offset: number,
): Promise<MarketplaceLoadedPage> {
  // 스타터 카탈로그(742KB)는 실제 폴백·페이지네이션 경로에서만 지연 로드한다.
  const {
    CREATOR_MARKETPLACE_STARTER_RECORDS,
    matchesMarketplaceSearchQuery,
  } = await import("@toonstudio/contracts/creator-marketplace-starter-catalog");
  const limit = Math.max(1, Math.min(params.limit, 48));
  let filtered = CREATOR_MARKETPLACE_STARTER_RECORDS;
  if (params.kind) {
    filtered = filtered.filter((record) => record.kind === params.kind);
  }
  if (params.license) {
    const expectedLicense = params.license;
    filtered = filtered.filter((record) => matchesLicenseFilter(record.license, expectedLicense));
  }
  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    filtered = filtered.filter((record) => matchesMarketplaceSearchQuery(record, trimmedSearch));
  }
  const items = filtered.slice(offset, offset + limit);
  const nextOffset = offset + items.length;
  const hasMore = nextOffset < filtered.length;
  return {
    items,
    libraryEntries: [],
    ownedReleases: [],
    nextCursor: hasMore ? `${STARTER_CURSOR_PREFIX}${nextOffset}` : null,
    hasMore,
  };
}

export async function loadMarketplacePage(
  query: MarketplacePageQuery,
  signal: AbortSignal,
  fetchers: MarketplacePageFetchers,
  allowStarterFallback: boolean,
): Promise<MarketplaceLoadedPage> {
  const params = {
    limit: query.limit,
    cursor: query.cursor,
    search: query.search,
    kind: query.kind,
    ...(query.license ? { license: query.license } : {}),
  } as const;
  if (query.view === "mine") {
    const ownedPage = await fetchers.fetchOwnedHeads(params, signal);
    return {
      items: ownedPage.items.map((release) => release.resource),
      libraryEntries: [],
      ownedReleases: ownedPage.items,
      nextCursor: ownedPage.nextCursor,
      hasMore: ownedPage.hasMore,
    };
  }
  if (query.view === "library") {
    const libraryPage = await fetchers.fetchCloudLibrary({
      view: query.libraryView,
      limit: query.limit,
      cursor: query.cursor,
    }, signal);
    return {
      items: libraryPage.entries.flatMap((entry) => entry.record ? [entry.record] : []),
      libraryEntries: [...libraryPage.entries],
      ownedReleases: [],
      nextCursor: libraryPage.nextCursor,
      hasMore: libraryPage.hasMore,
    };
  }
  const starterOffset = parseStarterCursor(params.cursor);
  if (starterOffset !== null) {
    return buildStarterPage(params, starterOffset);
  }
  try {
    const publicPage = await fetchers.fetchPublicResources(params, signal);
    let items = publicPage.items;
    let hasMore = publicPage.hasMore;
    let nextCursor = publicPage.nextCursor;
    if (allowStarterFallback && !params.cursor && items.length === 0) {
      const starter = await buildStarterPage(params, 0);
      if (starter.items.length > 0) {
        items = starter.items;
        hasMore = starter.hasMore;
        nextCursor = starter.nextCursor;
      }
    }
    return { items, libraryEntries: [], ownedReleases: [], nextCursor, hasMore };
  } catch (caught: unknown) {
    if (!allowStarterFallback || signal.aborted || params.cursor) throw caught;
    const starter = await buildStarterPage(params, 0);
    if (starter.items.length > 0) {
      return starter;
    }
    throw caught;
  }
}

export interface UseMarketplaceBrowseControllerInput {
  readonly open: boolean;
  readonly view: StudioCommunityMarketplaceView;
  readonly libraryView: CreatorMarketplaceCloudLibraryView;
  readonly kind: CreatorMarketplaceResourceKind | "all";
  readonly license?: CreatorMarketplaceResourceLicense | "all";
  readonly query: string;
  readonly reloadToken: number;
  readonly compatibilityReloadToken: number;
  readonly status: { readonly message: string; readonly error: boolean } | null;
  readonly setView: (nextView: StudioCommunityMarketplaceView) => void;
  readonly setStatus: (status: { readonly message: string; readonly error: boolean } | null) => void;
  readonly fetchers: MarketplacePageFetchers;
  readonly formatCompatibilityIssue: (
    context: StudioMarketplaceRuntimeCompatibilityContext | null,
    caught?: unknown,
  ) => string | null;
  readonly formatLoadError: (view: StudioCommunityMarketplaceView, caught: unknown) => string;
  readonly formatLoadMoreError: (caught: unknown) => string;
}

export function useMarketplaceBrowseController({
  open,
  view,
  libraryView,
  kind,
  license = "all",
  query,
  reloadToken,
  compatibilityReloadToken,
  status,
  setView,
  setStatus,
  fetchers,
  formatCompatibilityIssue,
  formatLoadError,
  formatLoadMoreError,
}: UseMarketplaceBrowseControllerInput) {
  const [records, setRecords] = useState<CreatorMarketplaceResourceRecord[]>([]);
  const [libraryEntries, setLibraryEntries] = useState<StudioCloudLibraryEntry[]>([]);
  const [libraryMutationId, setLibraryMutationId] = useState<string | null>(null);
  const [ownedReleaseById, setOwnedReleaseById] = useState<Readonly<Record<string, CreatorMarketplaceOwnedRelease>>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [compatibilityContext, setCompatibilityContext] =
    useState<StudioMarketplaceRuntimeCompatibilityContext | null>(null);
  const [compatibilityIssue, setCompatibilityIssue] = useState<string | null>(null);
  const [externalLibraryRefreshToken, setExternalLibraryRefreshToken] = useState(0);
  const listingRequestGenerationRef = useRef(0);
  const listingRequestControllerRef = useRef<AbortController | null>(null);
  const loadMoreRequestControllerRef = useRef<AbortController | null>(null);
  const libraryMutationControllerRef = useRef<AbortController | null>(null);
  const libraryViewButtonRefs = useRef<Partial<Record<CreatorMarketplaceCloudLibraryView, HTMLButtonElement | null>>>({});
  const libraryMembershipButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const libraryFocusRestoreRef = useRef<LibraryFocusRestoreRequest | null>(null);
  const confirmedPublishedRecordRef = useRef<CreatorMarketplaceResourceRecord | null>(null);
  const depsRef = useRef({
    setStatus, fetchers, formatCompatibilityIssue, formatLoadError, formatLoadMoreError,
  });
  depsRef.current = {
    setStatus, fetchers, formatCompatibilityIssue, formatLoadError, formatLoadMoreError,
  };

  useEffect(() => () => {
    libraryMutationControllerRef.current?.abort();
    libraryMutationControllerRef.current = null;
    libraryFocusRestoreRef.current = null;
  }, []);

  // 단추가 켜진 화면과 함께 돌아야, 켜지자마자 누른 작업의 표시를 지우지 않는다.
  useLayoutEffect(() => {
    const request = libraryFocusRestoreRef.current;
    if (!request || libraryMutationId) return;
    const button = request.target === "action"
      ? libraryMembershipButtonRefs.current.get(request.itemId) ?? null
      : libraryViewButtonRefs.current[request.target] ?? null;
    if (!button?.isConnected || button.disabled) return;
    const active = document.activeElement;
    if (active === request.origin && active !== button) button.focus();
    else restoreButtonFocusIfUnclaimed(button);
    libraryFocusRestoreRef.current = null;
  }, [libraryEntries, libraryMutationId, libraryView, status]);

  useEffect(() => {
    if (!open || view !== "library" || typeof window === "undefined") return;
    const onLibraryChanged = (event: Event) => {
      if (
        event instanceof CustomEvent
        && (event.detail as { source?: unknown } | null)?.source === STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE
      ) return;
      setExternalLibraryRefreshToken((value) => value + 1);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key == null || /market|library|creator-pack|toonstudio|toonspectrum/iu.test(event.key)) {
        setExternalLibraryRefreshToken((value) => value + 1);
      }
    };
    window.addEventListener(STUDIO_MARKET_LIBRARY_EVENT, onLibraryChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(STUDIO_MARKET_LIBRARY_EVENT, onLibraryChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, [open, view]);

  useEffect(() => {
    if (!open || view === "share") return;
    let active = true;
    setCompatibilityContext(null);
    setCompatibilityIssue(null);
    void getProductStudioMarketplaceRuntimeCompatibility()
      .then((context) => {
        if (!active) return;
        setCompatibilityContext(context);
        const issue = depsRef.current.formatCompatibilityIssue(context);
        if (issue) setCompatibilityIssue(issue);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setCompatibilityIssue(depsRef.current.formatCompatibilityIssue(null, caught));
      });
    return () => { active = false; };
  }, [compatibilityReloadToken, open, view]);

  useEffect(() => {
    const requestGeneration = listingRequestGenerationRef.current + 1;
    listingRequestGenerationRef.current = requestGeneration;
    listingRequestControllerRef.current?.abort();
    listingRequestControllerRef.current = null;
    loadMoreRequestControllerRef.current?.abort();
    loadMoreRequestControllerRef.current = null;
    setLoadingMore(false);
    setNextCursor(null);
    setHasMore(false);
    const confirmedPublishedRecord = view === "mine" ? confirmedPublishedRecordRef.current : null;
    setRecords(confirmedPublishedRecord ? [confirmedPublishedRecord] : []);
    setLibraryEntries([]);
    setOwnedReleaseById({});
    if (!open || view === "share") {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    listingRequestControllerRef.current = controller;
    const isCurrentRequest = () =>
      !controller.signal.aborted && listingRequestGenerationRef.current === requestGeneration;
    setLoading(true);
    setError(null);
    void loadMarketplacePage(
      {
        view,
        libraryView,
        limit: 12,
        search: query || undefined,
        kind: kind === "all" ? undefined : kind,
        license: license === "all" ? undefined : license,
      },
      controller.signal,
      depsRef.current.fetchers,
      true,
    )
      .then((page) => {
        if (!isCurrentRequest()) return;
        setRecords([...page.items]);
        setLibraryEntries([...page.libraryEntries]);
        setOwnedReleaseById(Object.fromEntries(page.ownedReleases.map((release) => [release.resource.id, release])));
        if (view === "mine") confirmedPublishedRecordRef.current = null;
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      })
      .catch((caught) => {
        if (!isCurrentRequest()) return;
        const confirmed = view === "mine" ? confirmedPublishedRecordRef.current : null;
        setRecords((current) => (!confirmed ? [] : current.some((r) => r.id === confirmed.id) ? current : [confirmed, ...current]));
        setOwnedReleaseById({});
        setLibraryEntries([]);
        setNextCursor(null);
        setHasMore(false);
        setError(depsRef.current.formatLoadError(view, caught));
      })
      .finally(() => {
        if (!isCurrentRequest()) return;
        if (listingRequestControllerRef.current === controller) listingRequestControllerRef.current = null;
        setLoading(false);
      });
    return () => {
      controller.abort();
      if (listingRequestControllerRef.current === controller) listingRequestControllerRef.current = null;
      const loadMoreController = loadMoreRequestControllerRef.current;
      loadMoreController?.abort();
      if (loadMoreRequestControllerRef.current === loadMoreController) loadMoreRequestControllerRef.current = null;
      if (listingRequestGenerationRef.current === requestGeneration) listingRequestGenerationRef.current += 1;
    };
  }, [externalLibraryRefreshToken, kind, libraryView, license, open, query, reloadToken, view]);

  async function loadMore() {
    const cursor = nextCursor;
    if (!cursor || loading || loadingMore || view === "share") return;
    const requestGeneration = listingRequestGenerationRef.current;
    const controller = new AbortController();
    loadMoreRequestControllerRef.current?.abort();
    loadMoreRequestControllerRef.current = controller;
    const isCurrentRequest = () =>
      !controller.signal.aborted && listingRequestGenerationRef.current === requestGeneration;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await loadMarketplacePage(
        {
          view,
          libraryView,
          limit: 12,
          cursor,
          search: query || undefined,
          kind: kind === "all" ? undefined : kind,
          license: license === "all" ? undefined : license,
        },
        controller.signal,
        depsRef.current.fetchers,
        false,
      );
      if (!isCurrentRequest()) return;
      setRecords((current) => [...current, ...page.items.filter((item) => !current.some((c) => c.id === item.id))]);
      if (page.libraryEntries.length > 0) {
        setLibraryEntries((current) => [
          ...current,
          ...page.libraryEntries.filter((entry) => !current.some((c) => c.item.id === entry.item.id)),
        ]);
      }
      if (page.ownedReleases.length > 0) {
        setOwnedReleaseById((current) => ({
          ...current,
          ...Object.fromEntries(page.ownedReleases.map((release) => [release.resource.id, release])),
        }));
      }
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (caught) {
      if (!isCurrentRequest()) return;
      setError(depsRef.current.formatLoadMoreError(caught));
    } finally {
      if (loadMoreRequestControllerRef.current === controller) {
        loadMoreRequestControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }

  function transitionMarketplaceView(
    nextView: StudioCommunityMarketplaceView,
    nextRecords: CreatorMarketplaceResourceRecord[] = [],
  ): void {
    libraryFocusRestoreRef.current = null;
    if (nextView === view) {
      depsRef.current.setStatus(null);
      setError(null);
      return;
    }
    if (nextView !== "mine") confirmedPublishedRecordRef.current = null;
    listingRequestGenerationRef.current += 1;
    listingRequestControllerRef.current?.abort();
    listingRequestControllerRef.current = null;
    loadMoreRequestControllerRef.current?.abort();
    loadMoreRequestControllerRef.current = null;
    setLoading(nextView !== "share");
    setLoadingMore(false);
    setRecords(nextRecords);
    setLibraryEntries([]);
    setOwnedReleaseById({});
    setNextCursor(null);
    setHasMore(false);
    setView(nextView);
    depsRef.current.setStatus(null);
    setError(null);
  }

  const setLibraryViewButtonRef = useCallback(
    (id: CreatorMarketplaceCloudLibraryView, button: HTMLButtonElement | null) => {
      libraryViewButtonRefs.current[id] = button;
    },
    [],
  );

  const setLibraryMembershipButtonRef = useCallback(
    (itemId: string, button: HTMLButtonElement | null) => {
      if (button) libraryMembershipButtonRefs.current.set(itemId, button);
      else libraryMembershipButtonRefs.current.delete(itemId);
    },
    [],
  );

  return {
    records,
    libraryEntries,
    libraryMutationId,
    setLibraryMutationId,
    ownedReleaseById,
    setOwnedReleaseById,
    hasMore,
    loading,
    loadingMore,
    error,
    compatibilityContext,
    compatibilityIssue,
    libraryMutationControllerRef,
    libraryFocusRestoreRef,
    confirmedPublishedRecordRef,
    loadMore,
    transitionMarketplaceView,
    setLibraryViewButtonRef,
    setLibraryMembershipButtonRef,
  };
}
