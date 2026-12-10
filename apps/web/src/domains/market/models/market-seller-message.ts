import { createMarketMessageRequestHref } from "@/domains/messages/public/message-request-draft";
import { MARKET_STARTER_PUBLISHER_IDS } from "./market-starter-publishers";
import type {
  CreatorMarketplaceResourceIdentity,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

export type MarketSellerResource = Pick<CreatorMarketplaceResourceRecord,
  "id" | "name" | "publisher" | "packageId" | "kind">;
export type MarketSellerMessageEligibility = "available" | "official" | "self" | "unavailable";

const OFFICIAL_PUBLISHERS = new Set<string>(MARKET_STARTER_PUBLISHER_IDS);

export function marketSellerMessageEligibility(record: MarketSellerResource, viewerId: string | null): MarketSellerMessageEligibility {
  if (OFFICIAL_PUBLISHERS.has(record.publisher.id)) return "official";
  if (!record.publisher.id.trim() || record.publisher.id.length > 160) return "unavailable";
  if (record.publisher.id === viewerId) return "self";
  return "available";
}

/** 공개 identity의 실제 계정 연결과 공개 프로필 응답을 모두 확인한다. */
export function isListedMarketSeller(record: MarketSellerResource, identity: CreatorMarketplaceResourceIdentity): boolean {
  return identity.availability === "listed"
    && identity.id.toLowerCase() === record.id.toLowerCase()
    && identity.publisherId === record.publisher.id
    && identity.packageId === record.packageId && identity.kind === record.kind;
}

export function marketSellerMessageHref(
  record: MarketSellerResource,
  identity: CreatorMarketplaceResourceIdentity,
  profile: unknown,
  viewerId: string,
): string | null {
  if (marketSellerMessageEligibility(record, viewerId) !== "available" || !isListedMarketSeller(record, identity)
    || !profile || typeof profile !== "object" || Array.isArray(profile)
    || !("id" in profile) || profile.id !== identity.publisherId
    || !("name" in profile) || typeof profile.name !== "string") return null;
  return createMarketMessageRequestHref({
    recipientId: identity.publisherId,
    recipientName: profile.name.trim() || record.publisher.name,
    resourceId: identity.id,
    resourceName: record.name,
  });
}
