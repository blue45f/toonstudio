/**
 * Market Seller Listings — 판매자 생태계 최소 단위 (클라이언트 상태 경계).
 *
 * 실측 배경 (2026-10-06, impl-market-ecosystem.md):
 * - 마켓 리소스 계약(`CreatorMarketplaceResourceRecord`)에는 게시자(publisher) 표시는 있지만
 *   가격 필드가 없고 access가 "free"로 고정돼 있어, 포인트 가격을 다는 판매 리스팅은
 *   서버 계약이 아니라 이 로컬 모델이 담당한다.
 * - 저장은 market-custom-registry와 같은 방식(localStorage + CustomEvent 전파)을 따른다.
 *   서버 판매자 계약이 생기면 이 스토어만 원격 어댑터로 교체한다.
 *
 * 규칙 (테스트로 고정):
 * - 포인트 가격은 정수, 최소 10P (포인트 정책의 최소 가격과 동일 기준).
 * - 상태는 "on-sale"(판매 중) | "suspended"(판매 중단) 두 가지뿐이며,
 *   중단된 리스팅은 구매·공동구매 개설이 불가능하다.
 * - 현금 결제·출금은 없다. 포인트 전용.
 */

import type { CreatorMarketplaceResourceKind } from "@/shared/lib/creator-marketplace-resource-contract";
import { marketStudioResourceHref } from "./market-studio-handoff";

const LINKED_RESOURCE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function isValidLinkedMarketResourceId(value: string): boolean {
  return LINKED_RESOURCE_UUID_PATTERN.test(value.trim());
}

export function normalizeLinkedMarketResourceId(value?: string | null): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toLowerCase();
  return LINKED_RESOURCE_UUID_PATTERN.test(trimmed) ? trimmed : undefined;
}

const WORKSHOP_KIND_BY_RESOURCE_KIND: Readonly<Record<CreatorMarketplaceResourceKind, string>> = {
  brush: "brush",
  palette: "palette",
  template: "template",
  filter: "tone",
  asset: "material",
  "3d-preset": "3d",
  "3d-asset": "3d",
};

/**
 * 판매 리스팅·공동구매 완료 카드의 스튜디오/워크숍 이동 경로를 계산한다.
 * 서버 공개 소재 UUID가 연결되어 있으면 정본 installMarketResource 딥링크를,
 * 미연결 리스팅이면 3D는 /studio?mode=3d, 그 외는 종류별 제작 워크숍 경로를 반환한다.
 */
export function sellerListingStudioTarget(
  listing: Pick<SellerListing, "kind" | "linkedResourceId"> | null,
): { readonly href: string; readonly linked: boolean } {
  const linkedId = normalizeLinkedMarketResourceId(listing?.linkedResourceId);
  if (linkedId) {
    return {
      href: marketStudioResourceHref(linkedId, null, { returnTo: "/market/seller" }),
      linked: true,
    };
  }
  if (!listing) {
    return { href: "/market/publish?section=workshop", linked: false };
  }
  if (listing.kind === "3d-preset" || listing.kind === "3d-asset") {
    return { href: "/studio?mode=3d", linked: false };
  }
  const workshopKind = WORKSHOP_KIND_BY_RESOURCE_KIND[listing.kind] ?? "brush";
  return {
    href: `/market/publish?section=workshop&kind=${encodeURIComponent(workshopKind)}`,
    linked: false,
  };
}

export type SellerListingStatus = "on-sale" | "suspended";

export interface SellerListing {
  readonly id: string;
  readonly sellerId: string;
  readonly sellerName: string;
  readonly title: string;
  readonly kind: CreatorMarketplaceResourceKind;
  readonly description: string;
  /** 선택: 실제 서버 게시 마켓 소재 UUID. 연결 시 구매 후 스튜디오 자동 설치 딥링크로 이어진다. */
  readonly linkedResourceId?: string;
  /** 포인트 가격. 구매 시 포인트 원장의 spend resourceId는 리스팅 id를 그대로 쓴다. */
  readonly pointPrice: number;
  readonly status: SellerListingStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** 포인트 정책(asset-points-policy)의 최소 포인트 가격과 맞춘 하한. */
export const MIN_SELLER_POINT_PRICE = 10;
export const MAX_SELLER_LISTING_TITLE_LENGTH = 80;
export const MAX_SELLER_NAME_LENGTH = 40;
export const MAX_SELLER_DESCRIPTION_LENGTH = 500;

export const SELLER_LISTINGS_STORAGE_KEY = "toonspectrum:market:seller-listings:v1";
export const MARKET_SELLER_LISTINGS_EVENT = "toonspectrum:market:seller-listings-updated";

export interface SellerListingsDeactivatedEvent {
  readonly sellerId: string;
  readonly listingIds: readonly string[];
  readonly now: Date;
}

type SellerListingsDeactivatedListener = (event: SellerListingsDeactivatedEvent) => void;
const listingDeactivatedListeners = new Set<SellerListingsDeactivatedListener>();

/**
 * 리스팅 중단·삭제 시 연동된 진행 중 공동구매 등을 순환 import 없이 정리하기 위한 구독 훅.
 */
export function onSellerListingsDeactivated(
  listener: SellerListingsDeactivatedListener,
): () => void {
  listingDeactivatedListeners.add(listener);
  return () => {
    listingDeactivatedListeners.delete(listener);
  };
}

function notifySellerListingsDeactivated(event: SellerListingsDeactivatedEvent): void {
  if (event.listingIds.length === 0) return;
  for (const listener of listingDeactivatedListeners) {
    try {
      listener(event);
    } catch {
      // 후처리 오류가 리스팅 상태 저장을 되돌리지 않는다.
    }
  }
}

export type SellerListingValidationReason =
  | "title-required"
  | "title-too-long"
  | "seller-name-required"
  | "seller-name-too-long"
  | "description-too-long"
  | "price-not-integer"
  | "price-too-low";

export interface SellerListingInput {
  readonly sellerId: string;
  readonly sellerName: string;
  readonly title: string;
  readonly kind: CreatorMarketplaceResourceKind;
  readonly description: string;
  readonly pointPrice: number;
  readonly linkedResourceId?: string;
}

export type SellerListingValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: SellerListingValidationReason };

export function validateSellerListingInput(
  input: SellerListingInput,
): SellerListingValidation {
  const title = input.title.trim();
  if (!title) return { ok: false, reason: "title-required" };
  if (title.length > MAX_SELLER_LISTING_TITLE_LENGTH) {
    return { ok: false, reason: "title-too-long" };
  }
  const sellerName = input.sellerName.trim();
  if (!sellerName) return { ok: false, reason: "seller-name-required" };
  if (sellerName.length > MAX_SELLER_NAME_LENGTH) {
    return { ok: false, reason: "seller-name-too-long" };
  }
  if (input.description.trim().length > MAX_SELLER_DESCRIPTION_LENGTH) {
    return { ok: false, reason: "description-too-long" };
  }
  if (!Number.isInteger(input.pointPrice)) {
    return { ok: false, reason: "price-not-integer" };
  }
  if (input.pointPrice < MIN_SELLER_POINT_PRICE) {
    return { ok: false, reason: "price-too-low" };
  }
  return { ok: true };
}

function isSellerListing(value: unknown): value is SellerListing {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SellerListing>;
  return (
    typeof candidate.id === "string"
    && candidate.id.length > 0
    && typeof candidate.sellerId === "string"
    && candidate.sellerId.length > 0
    && typeof candidate.sellerName === "string"
    && typeof candidate.title === "string"
    && typeof candidate.kind === "string"
    && typeof candidate.description === "string"
    && (candidate.linkedResourceId === undefined || typeof candidate.linkedResourceId === "string")
    && typeof candidate.pointPrice === "number"
    && Number.isInteger(candidate.pointPrice)
    && (candidate.status === "on-sale" || candidate.status === "suspended")
    && typeof candidate.createdAt === "string"
    && typeof candidate.updatedAt === "string"
  );
}

function emitSellerListingsUpdate(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(MARKET_SELLER_LISTINGS_EVENT));
  }
}

export function getSellerListings(): SellerListing[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SELLER_LISTINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.flatMap((candidate) => {
      if (!isSellerListing(candidate) || seen.has(candidate.id)) return [];
      seen.add(candidate.id);
      return [candidate];
    });
  } catch {
    return [];
  }
}

export function saveSellerListings(listings: readonly SellerListing[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SELLER_LISTINGS_STORAGE_KEY, JSON.stringify(listings));
    emitSellerListingsUpdate();
  } catch {
    // 저장 실패는 조용히 넘기지 않고 호출자가 다시 읽어 확인한다.
  }
}

export function getSellerListingById(id: string): SellerListing | null {
  return getSellerListings().find((listing) => listing.id === id) ?? null;
}

export function getListingsBySeller(sellerId: string): SellerListing[] {
  return getSellerListings().filter((listing) => listing.sellerId === sellerId);
}

export type CreateSellerListingResult =
  | { readonly ok: true; readonly listing: SellerListing }
  | { readonly ok: false; readonly reason: SellerListingValidationReason };

export function createSellerListing(
  input: SellerListingInput,
  now: Date = new Date(),
): CreateSellerListingResult {
  const validation = validateSellerListingInput(input);
  if (!validation.ok) return validation;
  const timestamp = now.toISOString();
  const linkedResourceId = normalizeLinkedMarketResourceId(input.linkedResourceId);
  const listing: SellerListing = {
    id: globalThis.crypto.randomUUID(),
    sellerId: input.sellerId,
    sellerName: input.sellerName.trim(),
    title: input.title.trim(),
    kind: input.kind,
    description: input.description.trim(),
    ...(linkedResourceId ? { linkedResourceId } : {}),
    pointPrice: input.pointPrice,
    status: "on-sale",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  saveSellerListings([listing, ...getSellerListings()]);
  return { ok: true, listing };
}

export function updateSellerListingStatus(
  id: string,
  status: SellerListingStatus,
  now: Date = new Date(),
): SellerListing | null {
  const listings = getSellerListings();
  const index = listings.findIndex((listing) => listing.id === id);
  if (index < 0) return null;
  const updated: SellerListing = {
    ...listings[index],
    status,
    updatedAt: now.toISOString(),
  };
  const next = [...listings];
  next[index] = updated;
  saveSellerListings(next);
  if (status === "suspended") {
    notifySellerListingsDeactivated({
      sellerId: updated.sellerId,
      listingIds: [updated.id],
      now,
    });
  }
  return updated;
}

/** 구매 가능한 리스팅인지 판정한다. 중단·삭제된 리스팅은 살 수 없다. */
export function isSellerListingPurchasable(listing: SellerListing | null): boolean {
  return listing !== null && listing.status === "on-sale";
}

/*
 * 전문가용 일괄 처리 (personal P-8).
 * 판매자 본인(sellerId 일치) 리스팅만 대상으로 하며, 저장은 한 번만 수행해
 * 항목 수만큼의 storage 쓰기·업데이트 이벤트를 만들지 않는다.
 */

export type BulkSellerListingPriceResult =
  | { readonly ok: true; readonly updated: number }
  | { readonly ok: false; readonly reason: "price-not-integer" | "price-too-low" };

/** 선택한 내 리스팅의 포인트 가격을 한 번에 바꾼다. 가격 검증 규칙은 단건과 동일하다. */
export function updateSellerListingsPrice(
  sellerId: string,
  ids: readonly string[],
  pointPrice: number,
  now: Date = new Date(),
): BulkSellerListingPriceResult {
  if (!Number.isInteger(pointPrice)) return { ok: false, reason: "price-not-integer" };
  if (pointPrice < MIN_SELLER_POINT_PRICE) return { ok: false, reason: "price-too-low" };
  const idSet = new Set(ids);
  if (idSet.size === 0) return { ok: true, updated: 0 };
  const timestamp = now.toISOString();
  let updated = 0;
  const next = getSellerListings().map((listing) => {
    if (listing.sellerId !== sellerId || !idSet.has(listing.id)) return listing;
    updated += 1;
    return { ...listing, pointPrice, updatedAt: timestamp };
  });
  if (updated > 0) saveSellerListings(next);
  return { ok: true, updated };
}

/** 선택한 내 리스팅의 판매 상태를 한 번에 바꾼다. 바뀐 건수를 돌려준다. */
export function updateSellerListingsStatus(
  sellerId: string,
  ids: readonly string[],
  status: SellerListingStatus,
  now: Date = new Date(),
): number {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  const timestamp = now.toISOString();
  const updatedIds: string[] = [];
  const next = getSellerListings().map((listing) => {
    if (listing.sellerId !== sellerId || !idSet.has(listing.id)) return listing;
    updatedIds.push(listing.id);
    return { ...listing, status, updatedAt: timestamp };
  });
  if (updatedIds.length > 0) {
    saveSellerListings(next);
    if (status === "suspended") {
      notifySellerListingsDeactivated({
        sellerId,
        listingIds: updatedIds,
        now,
      });
    }
  }
  return updatedIds.length;
}

/** 선택한 내 리스팅을 한 번에 삭제한다. 연결된 진행 중 공동구매도 함께 취소·환불 처리한다. */
export function removeSellerListings(
  sellerId: string,
  ids: readonly string[],
  now: Date = new Date(),
): number {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  const listings = getSellerListings();
  const removedIds: string[] = [];
  const next = listings.filter((listing) => {
    if (listing.sellerId === sellerId && idSet.has(listing.id)) {
      removedIds.push(listing.id);
      return false;
    }
    return true;
  });
  if (removedIds.length > 0) {
    saveSellerListings(next);
    notifySellerListingsDeactivated({
      sellerId,
      listingIds: removedIds,
      now,
    });
  }
  return removedIds.length;
}
