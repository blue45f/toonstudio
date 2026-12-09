import { describe, expect, it } from "vitest";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import type { CreatorMarketplaceResourceIdentity } from "@/shared/lib/creator-marketplace-resource-contract";
import { isListedMarketSeller, marketSellerMessageEligibility, marketSellerMessageHref, type MarketSellerResource } from "./market-seller-message";
import { MARKET_STARTER_PUBLISHER_IDS } from "./market-starter-publishers";

const record: MarketSellerResource = {
  id: "123e4567-e89b-42d3-a456-426614174001", name: "교실 소품", packageId: "original/desk", kind: "3d-asset",
  publisher: { id: "seller-account", name: "판매 작가", avatar: null },
};
const identity: CreatorMarketplaceResourceIdentity = { id: record.id, publisherId: record.publisher.id, packageId: record.packageId, kind: record.kind, availability: "listed" };

describe("마켓 판매자 계정 확인", () => {
  it("가벼운 배급자 metadata가 전체 기본 소재의 배급자 집합과 일치한다", () => {
    expect(new Set(MARKET_STARTER_PUBLISHER_IDS)).toEqual(new Set(CREATOR_MARKETPLACE_STARTER_RECORDS.map((item) => item.publisher.id)));
  });

  it("공식 synthetic 배급자, 자기 자신, 계정 없는 배급자를 구분한다", () => {
    const official = CREATOR_MARKETPLACE_STARTER_RECORDS.at(0);
    if (!official) throw new Error("공식 기본 소재 fixture 없음");
    expect(marketSellerMessageEligibility(official, "buyer")).toBe("official");
    expect(marketSellerMessageEligibility(record, record.publisher.id)).toBe("self");
    expect(marketSellerMessageEligibility({ ...record, publisher: { ...record.publisher, id: "" } }, "buyer")).toBe("unavailable");
  });

  it.each(["publisher-unavailable", "owner-delisted", "moderator-hidden"] as const)("%s 상태는 문의 계정으로 확정하지 않는다", (availability) => {
    expect(isListedMarketSeller(record, { ...identity, availability })).toBe(false);
  });

  it("DB identity와 공개 profile.id가 같은 실제 계정일 때만 문의 경로를 만든다", () => {
    const href = marketSellerMessageHref(record, identity, { id: "seller-account", name: "서버 판매자명" }, "buyer");
    const query = new URL(href ?? "", "https://example.invalid").searchParams;
    expect(query.get("to")).toBe("seller-account");
    expect(query.get("name")).toBe("서버 판매자명");
    expect(query.get("marketResourceId")).toBe(record.id);
    const anonymous = marketSellerMessageHref(record, identity, { id: "seller-account", name: "" }, "buyer");
    expect(new URL(anonymous ?? "", "https://example.invalid").searchParams.get("name")).toBe(record.publisher.name);
    expect(marketSellerMessageHref(record, identity, { id: "other-account", name: "다른 회원" }, "buyer")).toBeNull();
    expect(marketSellerMessageHref(record, { ...identity, packageId: "original/other" }, { id: "seller-account", name: "판매자" }, "buyer")).toBeNull();
    expect(marketSellerMessageHref(record, identity, null, "buyer")).toBeNull();
  });
});
