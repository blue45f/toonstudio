import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import type {
  CreatorMarketplaceAcquireReceipt,
  CreatorMarketplaceCloudLibraryItem,
  CreatorMarketplaceCloudLibraryPage,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { CreatorMarketplaceResourceRecordSchema } from "@/shared/lib/creator-marketplace-resource-contract";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import {
  getAuthSessionRevision,
  getAuthUserId,
  listeners as sessionListeners,
} from "@/domains/auth/public/session/auth-session-state";
import { isAppApiError } from "@/platform/api";
import {
  acquireCreatorMarketplaceCloudLibraryRelease,
  listCreatorMarketplaceCloudLibrary,
} from "@/platform/creator-marketplace-client";
import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";

export type MarketAcquisitionOutcome =
  | { readonly state: "confirmed"; readonly current: boolean }
  | { readonly state: "rejected" }
  | { readonly state: "unknown" };

// commerce 정책 또는 library INSERT 전 검증의 명시적 거절만 환불할 수 있다.
// 코드 없는 4xx(프록시 등)·시간 초과·5xx·응답 파싱 실패는 접수 결과 미확인이다.
const ACQUISITION_REJECTION_STATUS_BY_CODE: Readonly<Record<string, number>> = {
  commerce_payment_required: 402,
  commerce_market_resource_unavailable: 404,
  commerce_market_current_release_required: 409,
  creator_marketplace_library_active_account_required: 403,
  "creator_marketplace_library_acquisition_not-found": 404,
  creator_marketplace_library_acquisition_moderated: 404,
  "creator_marketplace_library_acquisition_owner-delisted": 404,
  "creator_marketplace_library_acquisition_publisher-unavailable": 404,
  creator_marketplace_library_acquisition_superseded: 404,
};

export interface AcquiredMarketItem {
  id: string;
  resourceId: string;
  acquiredAt: string;
  archived: boolean;
  resource: CreatorMarketplaceResourceRecord;
}

const CACHE_PREFIX = "toonspectrum:market:confirmed-library-cache:v3:";
export const MARKET_LIBRARY_STORAGE_KEY = CACHE_PREFIX;
export const MARKET_LIBRARY_EVENT = "toonspectrum:market:library-changed";

function cacheKey(userId: string): string {
  return `${CACHE_PREFIX}${encodeURIComponent(userId)}`;
}

function parseStoredItem(value: unknown): AcquiredMarketItem | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<AcquiredMarketItem>;
  const parsedResource = CreatorMarketplaceResourceRecordSchema.safeParse(candidate.resource);
  if (
    !parsedResource.success
    || typeof candidate.id !== "string"
    || typeof candidate.resourceId !== "string"
    || typeof candidate.acquiredAt !== "string"
    || typeof candidate.archived !== "boolean"
  ) return null;
  return {
    id: candidate.id,
    resourceId: candidate.resourceId,
    acquiredAt: candidate.acquiredAt,
    archived: candidate.archived,
    resource: parsedResource.data,
  };
}

function getStoredLibraryItems(userId: string | null): AcquiredMarketItem[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.flatMap((value) => {
          const item = parseStoredItem(value);
          return item ? [item] : [];
        })
      : [];
  } catch {
    return [];
  }
}

function saveLibraryItems(userId: string, items: readonly AcquiredMarketItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(items));
  } catch {
    // The account operation already succeeded; a presentation-cache failure is non-fatal.
  }
  window.dispatchEvent(new CustomEvent(MARKET_LIBRARY_EVENT, {
    detail: { userId },
  }));
}

interface SharedMarketLibrarySnapshot {
  readonly userId: string | null;
  readonly hydratedUserId: string | null;
  readonly items: AcquiredMarketItem[];
  readonly releaseIds: ReadonlySet<string>;
  readonly serverItemCount: number;
  readonly loading: boolean;
}

const EMPTY_ITEMS: AcquiredMarketItem[] = [];
const EMPTY_RELEASE_IDS: ReadonlySet<string> = new Set();

const INITIAL_SHARED_SNAPSHOT: SharedMarketLibrarySnapshot = {
  userId: null,
  hydratedUserId: null,
  items: EMPTY_ITEMS,
  releaseIds: EMPTY_RELEASE_IDS,
  serverItemCount: 0,
  loading: false,
};

let sharedSnapshot: SharedMarketLibrarySnapshot = INITIAL_SHARED_SNAPSHOT;
const sharedStoreListeners = new Set<() => void>();
const consumerUsers = new Map<symbol, string | null>();
let sharedHydrationGeneration = 0;
let activeHydrationController: AbortController | null = null;
let sharedWindowListenersAttached = false;

function setSharedSnapshot(next: SharedMarketLibrarySnapshot): void {
  sharedSnapshot = next;
  for (const listener of sharedStoreListeners) listener();
}

function subscribeSharedSnapshot(listener: () => void): () => void {
  sharedStoreListeners.add(listener);
  return () => {
    sharedStoreListeners.delete(listener);
  };
}

function getSharedSnapshot(): SharedMarketLibrarySnapshot {
  return sharedSnapshot;
}

function getServerSharedSnapshot(): SharedMarketLibrarySnapshot {
  return INITIAL_SHARED_SNAPSHOT;
}

function collectReleaseIds(
  target: Set<string>,
  item: CreatorMarketplaceCloudLibraryItem,
): void {
  if (item.addedFrom.releaseId) target.add(item.addedFrom.releaseId);
  if (item.catalog.state === "available") target.add(item.catalog.head.id);
  if (item.confirmation.state === "confirmed" && item.confirmation.releaseId) {
    target.add(item.confirmation.releaseId);
  }
}

async function listAllLibraryItems(
  signal: AbortSignal,
): Promise<readonly CreatorMarketplaceCloudLibraryItem[]> {
  const items: CreatorMarketplaceCloudLibraryItem[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  while (!signal.aborted) {
    const page: CreatorMarketplaceCloudLibraryPage =
      await listCreatorMarketplaceCloudLibrary({
        view: "all",
        limit: 50,
        cursor,
      }, signal);
    items.push(...page.items);
    if (!page.hasMore) return items;
    const nextCursor = page.nextCursor;
    if (!nextCursor || seenCursors.has(nextCursor)) {
      throw new Error("The account library returned an incomplete pagination cursor.");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  throw new DOMException("Library hydration was aborted", "AbortError");
}

function hydrateSharedLibrary(targetUserId: string, resetEntitlement: boolean): void {
  activeHydrationController?.abort();
  const generation = ++sharedHydrationGeneration;
  const controller = new AbortController();
  activeHydrationController = controller;
  const stored = getStoredLibraryItems(targetUserId);
  const nextItems = resetEntitlement || stored.length > 0 || sharedSnapshot.items.length === 0
    ? stored
    : sharedSnapshot.items;
  setSharedSnapshot({
    userId: targetUserId,
    hydratedUserId: resetEntitlement ? null : sharedSnapshot.hydratedUserId,
    items: nextItems,
    releaseIds: resetEntitlement ? EMPTY_RELEASE_IDS : sharedSnapshot.releaseIds,
    serverItemCount: resetEntitlement ? 0 : sharedSnapshot.serverItemCount,
    loading: true,
  });

  // An event only invalidates this account's cache; only the API can confirm ownership.
  void listAllLibraryItems(controller.signal)
    .then((cloudItems) => {
      if (controller.signal.aborted || sharedHydrationGeneration !== generation) return;
      const nextReleaseIds = new Set<string>();
      for (const item of cloudItems) collectReleaseIds(nextReleaseIds, item);
      setSharedSnapshot({
        ...sharedSnapshot,
        userId: targetUserId,
        hydratedUserId: targetUserId,
        releaseIds: nextReleaseIds,
        serverItemCount: cloudItems.length,
        loading: false,
      });
    })
    .catch(() => {
      if (controller.signal.aborted || sharedHydrationGeneration !== generation) return;
      setSharedSnapshot({
        ...sharedSnapshot,
        userId: targetUserId,
        hydratedUserId: null,
        releaseIds: EMPTY_RELEASE_IDS,
        serverItemCount: 0,
        loading: false,
      });
    })
    .finally(() => {
      if (activeHydrationController === controller) activeHydrationController = null;
      if (!controller.signal.aborted && sharedHydrationGeneration === generation && sharedSnapshot.loading) {
        setSharedSnapshot({ ...sharedSnapshot, loading: false });
      }
    });
}

function onSharedLibraryEvent(event: Event): void {
  const detail = (event as CustomEvent<{ userId?: unknown }>).detail;
  const activeUserId = sharedSnapshot.userId;
  if (!activeUserId || detail?.userId !== activeUserId) return;
  hydrateSharedLibrary(activeUserId, false);
}

function onSharedStorageEvent(event: StorageEvent): void {
  const activeUserId = sharedSnapshot.userId;
  if (!activeUserId || event.key !== cacheKey(activeUserId)) return;
  hydrateSharedLibrary(activeUserId, true);
}

function attachSharedWindowListeners(): void {
  if (sharedWindowListenersAttached || typeof window === "undefined") return;
  window.addEventListener(MARKET_LIBRARY_EVENT, onSharedLibraryEvent);
  window.addEventListener("storage", onSharedStorageEvent);
  sharedWindowListenersAttached = true;
}

function detachSharedWindowListeners(): void {
  if (!sharedWindowListenersAttached || typeof window === "undefined") return;
  window.removeEventListener(MARKET_LIBRARY_EVENT, onSharedLibraryEvent);
  window.removeEventListener("storage", onSharedStorageEvent);
  sharedWindowListenersAttached = false;
}

function clearSharedHydrationToSignedOut(notify: boolean): void {
  activeHydrationController?.abort();
  activeHydrationController = null;
  sharedHydrationGeneration += 1;
  detachSharedWindowListeners();
  if (sharedSnapshot === INITIAL_SHARED_SNAPSHOT) return;
  if (notify) setSharedSnapshot(INITIAL_SHARED_SNAPSHOT);
  else sharedSnapshot = INITIAL_SHARED_SNAPSHOT;
}

function syncMarketLibraryConsumer(token: symbol, userId: string | null): void {
  const previousUser = consumerUsers.get(token);
  consumerUsers.set(token, userId);
  if (!userId) {
    if (previousUser && previousUser === sharedSnapshot.userId) {
      clearSharedHydrationToSignedOut(true);
    } else if (Array.from(consumerUsers.values()).every((id) => id === null)) {
      clearSharedHydrationToSignedOut(true);
    }
    return;
  }
  attachSharedWindowListeners();
  if (sharedSnapshot.userId !== userId) {
    hydrateSharedLibrary(userId, true);
    return;
  }
  if (!activeHydrationController && sharedSnapshot.hydratedUserId !== userId) {
    hydrateSharedLibrary(userId, false);
  }
}

function unregisterMarketLibraryConsumer(token: symbol): void {
  consumerUsers.delete(token);
  if (consumerUsers.size === 0) {
    clearSharedHydrationToSignedOut(false);
    return;
  }
  let nextUserId: string | null = null;
  for (const id of consumerUsers.values()) {
    if (id !== null) nextUserId = id;
  }
  if (!nextUserId) clearSharedHydrationToSignedOut(true);
}

function applyAcquiredRecordToSharedStore(
  activeUserId: string,
  record: CreatorMarketplaceResourceRecord,
  receipt: Pick<CreatorMarketplaceAcquireReceipt, "libraryItemId" | "updatedAt" | "changed">,
): void {
  const current = getStoredLibraryItems(activeUserId);
  const existing = current.find((item) => item.resourceId === record.id);
  const next = existing
    ? current.map((item) =>
        item.resourceId === record.id
          ? { ...item, id: receipt.libraryItemId, archived: false, resource: record }
          : item)
    : [{
        id: receipt.libraryItemId,
        resourceId: record.id,
        acquiredAt: receipt.updatedAt,
        archived: false,
        resource: record,
      }, ...current];
  if (sharedSnapshot.userId === activeUserId) {
    const nextReleaseIds = new Set(sharedSnapshot.releaseIds);
    nextReleaseIds.add(record.id);
    setSharedSnapshot({
      ...sharedSnapshot,
      hydratedUserId: activeUserId,
      releaseIds: nextReleaseIds,
      serverItemCount: Math.max(1, sharedSnapshot.serverItemCount + (receipt.changed ? 1 : 0)),
      items: next,
    });
  }
  saveLibraryItems(activeUserId, next);
}

/**
 * Compatibility hook for detail and sticky-market UI.
 *
 * Entitlement is always hydrated from the active account's cloud library. The local cache contains
 * only full records acquired in this browser so legacy card views can render them; it never creates
 * ownership, is scoped by account, and is ignored until the server hydration succeeds.
 */
export function useMarketLibrary() {
  const { data: session, ready, status } = useSession();
  const userId = ready && status === "authenticated"
    ? (session.user.id ?? null)
    : null;
  const userIdRef = useRef<string | null>(userId);
  const generationRef = useRef(0);
  const acquisitionControllersRef = useRef(new Set<AbortController>());
  const tokenRef = useRef<symbol | null>(null);
  const snapshot = useSyncExternalStore(
    subscribeSharedSnapshot,
    getSharedSnapshot,
    getServerSharedSnapshot,
  );

  useEffect(() => {
    userIdRef.current = userId;
    generationRef.current += 1;
    const acquisitions = acquisitionControllersRef.current;
    const token = tokenRef.current ?? Symbol();
    tokenRef.current = token;
    syncMarketLibraryConsumer(token, userId);

    return () => {
      for (const request of acquisitions) request.abort();
      acquisitions.clear();
      generationRef.current += 1;
    };
  }, [userId]);

  useEffect(() => {
    return () => {
      const token = tokenRef.current;
      tokenRef.current = null;
      if (token) unregisterMarketLibraryConsumer(token);
    };
  }, []);

  const forCurrentUser = userId !== null && snapshot.userId === userId;
  const hydrated = forCurrentUser && snapshot.hydratedUserId === userId;
  const loading = userId !== null && (!forCurrentUser || snapshot.loading);
  const releaseIds = forCurrentUser ? snapshot.releaseIds : EMPTY_RELEASE_IDS;
  const serverItemCount = hydrated ? snapshot.serverItemCount : 0;

  const isAcquired = useCallback(
    (resourceId: string) => hydrated && releaseIds.has(resourceId),
    [hydrated, releaseIds],
  );

  const cacheAcquiredRecord = useCallback((
    activeUserId: string,
    record: CreatorMarketplaceResourceRecord,
    receipt: Pick<CreatorMarketplaceAcquireReceipt, "libraryItemId" | "updatedAt" | "changed">,
  ) => {
    applyAcquiredRecordToSharedStore(activeUserId, record, receipt);
  }, []);

  const performAcquisition = useCallback(
    async (
      record: CreatorMarketplaceResourceRecord,
      expectedLogicalPackId: string | undefined,
      verifyOnly: boolean,
    ): Promise<MarketAcquisitionOutcome> => {
      const activeUserId = userIdRef.current;
      const generation = generationRef.current;
      const revision = getAuthSessionRevision();
      if (!activeUserId || getAuthUserId() !== activeUserId) return { state: "rejected" };
      const logicalPackId = expectedLogicalPackId ?? creatorMarketplaceStudioPackId(record);
      const controller = new AbortController();
      const current = () => userIdRef.current === activeUserId
        && generationRef.current === generation && getAuthUserId() === activeUserId
        && getAuthSessionRevision() === revision && !controller.signal.aborted;
      const onSessionChange = () => { if (!current()) controller.abort(); };
      acquisitionControllersRef.current.add(controller);
      sessionListeners.add(onSessionChange);

      const verifyExisting = async (): Promise<MarketAcquisitionOutcome> => {
        if (!current()) return { state: "unknown" };
        try {
          const page = await listCreatorMarketplaceCloudLibrary({
            view: "active", limit: 50, logicalPackId,
          }, controller.signal);
          if (!current()) return { state: "unknown" };
          const item = page.items.find((candidate) => {
            const releases = new Set<string>();
            collectReleaseIds(releases, candidate);
            return candidate.membership === "active" && candidate.logicalPackId === logicalPackId
              && candidate.packageId === record.packageId && candidate.kind === record.kind
              && releases.has(record.id);
          });
          // 목록 부재는 진행 중인 서버 요청의 실패 증거가 아니다. 재접수나 환불하지 않는다.
          if (!item) return { state: "unknown" };
          cacheAcquiredRecord(activeUserId, record, {
            libraryItemId: item.id, updatedAt: item.addedAt, changed: false,
          });
          return { state: "confirmed", current: current() };
        } catch {
          return { state: "unknown" };
        }
      };

      try {
        if (verifyOnly) return await verifyExisting();
        let receipt: CreatorMarketplaceAcquireReceipt;
        try {
          receipt = await acquireCreatorMarketplaceCloudLibraryRelease(record.id, controller.signal);
        } catch (error) {
          if (isAppApiError(error) && error.code !== null
            && Object.hasOwn(ACQUISITION_REJECTION_STATUS_BY_CODE, error.code)
            && ACQUISITION_REJECTION_STATUS_BY_CODE[error.code] === error.status) return { state: "rejected" };
          return await verifyExisting();
        }
        if (receipt.membership !== "active" || receipt.logicalPackId !== logicalPackId) {
          return { state: "unknown" };
        }
        // 유효한 서버 성공은 화면 폐기와 별개다. 이전 계정의 포인트를 환불하면 안 된다.
        if (!current()) return { state: "confirmed", current: false };
        cacheAcquiredRecord(activeUserId, record, receipt);
        return { state: "confirmed", current: current() };
      } finally {
        sessionListeners.delete(onSessionChange);
        acquisitionControllersRef.current.delete(controller);
      }
    },
    [cacheAcquiredRecord],
  );

  const acquireResourceWithOutcome = useCallback((
    record: CreatorMarketplaceResourceRecord,
    expectedLogicalPackId?: string,
  ) => performAcquisition(record, expectedLogicalPackId, false), [performAcquisition]);

  const verifyResourceAcquisition = useCallback((
    record: CreatorMarketplaceResourceRecord,
    expectedLogicalPackId?: string,
  ) => performAcquisition(record, expectedLogicalPackId, true), [performAcquisition]);

  const acquireResource = useCallback(
    async (record: CreatorMarketplaceResourceRecord, expectedLogicalPackId?: string): Promise<boolean> => {
      const outcome = await acquireResourceWithOutcome(record, expectedLogicalPackId);
      return outcome.state === "confirmed" && outcome.current;
    },
    [acquireResourceWithOutcome],
  );

  const archiveItem = useCallback((id: string, archived: boolean) => {
    const activeUserId = userIdRef.current;
    if (!activeUserId) return;
    const current = getStoredLibraryItems(activeUserId);
    const target = current.find((item) => item.id === id || item.resourceId === id);
    if (!target) return;
    const next = current.map((item) =>
      item.id === target.id ? { ...item, archived } : item,
    );
    if (sharedSnapshot.userId === activeUserId) {
      setSharedSnapshot({ ...sharedSnapshot, items: next });
    }
    saveLibraryItems(activeUserId, next);
  }, []);

  const removeItem = useCallback((id: string) => {
    const activeUserId = userIdRef.current;
    if (!activeUserId) return;
    const current = getStoredLibraryItems(activeUserId);
    const next = current.filter((item) => item.id !== id && item.resourceId !== id);
    if (sharedSnapshot.userId === activeUserId) {
      setSharedSnapshot({ ...sharedSnapshot, items: next });
    }
    saveLibraryItems(activeUserId, next);
  }, []);

  const visibleItems = useMemo(
    () => (hydrated ? snapshot.items : EMPTY_ITEMS),
    [hydrated, snapshot.items],
  );
  const activeItems = useMemo(
    () => visibleItems.filter((item) => !item.archived),
    [visibleItems],
  );
  const archivedItems = useMemo(
    () => visibleItems.filter((item) => item.archived),
    [visibleItems],
  );

  return {
    items: visibleItems,
    activeItems,
    archivedItems,
    totalCount: hydrated ? serverItemCount : 0,
    loading,
    hydrated,
    isAcquired,
    acquireResource,
    acquireResourceWithOutcome,
    verifyResourceAcquisition,
    archiveItem,
    removeItem,
  };
}
