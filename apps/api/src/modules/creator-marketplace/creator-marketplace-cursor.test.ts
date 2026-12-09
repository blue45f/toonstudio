import { createHash } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { CreatorMarketplaceResourceSortSchema } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import { cursorQueryHash, encodeListCursor, parseCursor } from "./creator-marketplace-cursor";
import { CreatorMarketplaceResourceListQuerySchema } from "./creator-marketplace.dto";
import { compareListCandidates, isAfterListCursor } from "./creator-marketplace-list-helpers";
import { compareCreatorMarketplaceNames, creatorMarketplaceNameKey } from "./creator-marketplace-name-order";

import type { CreatorMarketplaceListCandidate } from "./creator-marketplace-list-helpers";
import type { CreatorMarketplaceResourceSort } from "@toonstudio/contracts/creator-marketplace-resource-contract";

function candidate(name: string): CreatorMarketplaceListCandidate {
  const record = CREATOR_MARKETPLACE_STARTER_RECORDS[0];
  if (!record) throw new Error("기본 소재가 필요합니다.");
  return {
    record: { ...record, name },
    createdAtMs: Date.parse(record.createdAt),
    idKey: record.id.toLowerCase(),
    relevanceScore: 1200,
  };
}

function queryHash(sort: CreatorMarketplaceResourceSort): string {
  return cursorQueryHash({ scope: "public-heads", sort, search: sort === "relevance" ? "소재" : undefined });
}

describe("소재 목록 정렬 커서", () => {
  it.each(["newest", "relevance", "nameAsc", "nameDesc", "priceAsc", "priceDesc", "reviewCount", "helpfulCount"])("%s를 공통 계약에서 허용한다", (sort) => {
    expect(CreatorMarketplaceResourceSortSchema.parse(sort)).toBe(sort);
  });

  it("도움 반응순은 검색어 없이 공개·소유 목록 공통 조회 계약에서 허용한다", () => {
    expect(CreatorMarketplaceResourceListQuerySchema.parse({ sort: "helpfulCount" }))
      .toMatchObject({ sort: "helpfulCount", limit: 20 });
  });

  it("기존 최신순 조건 해시를 바꾸지 않는다", () => {
    const expected = createHash("sha256").update(JSON.stringify({
      scope: "public-heads", sort: "newest", publisherId: null,
      search: null, tag: null, kind: null, license: null,
    }), "utf8").digest("hex");
    expect(queryHash("newest")).toBe(expected);
  });

  it.each(["newest", "relevance"] as const)("%s의 JSON 버전 3 커서를 유지한다", (sort) => {
    const item = candidate("가구");
    const token = encodeListCursor(item, sort, queryHash(sort));
    const decoded = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    expect(decoded.version).toBe(3);
    expect(parseCursor(token, sort, queryHash(sort))).toEqual({
      sort, createdAt: new Date(item.createdAtMs), id: item.record.id,
      ...(sort === "relevance" ? { relevanceScore: item.relevanceScore } : {}),
    });
  });

  it.each([2_147_483_648, 3_000_000_001, Number.MAX_SAFE_INTEGER])("DB 정수 범위를 넘는 관련도 점수 %s를 거부한다", (relevanceScore) => {
    const token = encodeListCursor(candidate("가구"), "relevance", queryHash("relevance"));
    const envelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    const malformed = Buffer.from(JSON.stringify({ ...envelope, relevanceScore })).toString("base64url");
    expect(() => parseCursor(malformed, "relevance", queryHash("relevance"))).toThrow(BadRequestException);
    expect(() => encodeListCursor({ ...candidate("가구"), relevanceScore }, "relevance", queryHash("relevance")))
      .toThrow("creator_marketplace_relevance_score_missing");
  });

  it("관련도 커서의 DB 정수 경계에서도 버전 3 호환성을 유지한다", () => {
    const relevanceScore = 2_147_483_647;
    const token = encodeListCursor({ ...candidate("가구"), relevanceScore }, "relevance", queryHash("relevance"));
    expect(parseCursor(token, "relevance", queryHash("relevance")))
      .toMatchObject({ sort: "relevance", relevanceScore });
  });

  it.each(["nameAsc", "nameDesc"] as const)("%s는 80자 한글 이름도 512자 안에서 왕복한다", (sort) => {
    const item = candidate("가".repeat(80));
    const token = encodeListCursor(item, sort, queryHash(sort));
    expect(token.length).toBeLessThanOrEqual(512);
    expect(parseCursor(token, sort, queryHash(sort))).toEqual({
      sort, nameKey: item.record.name, createdAt: new Date(item.createdAtMs), id: item.record.id,
    });
  });

  it.each(['"'.repeat(80), "\u0001".repeat(80), "😀".repeat(40)])("이스케이프·보조 평면 이름을 손실 없이 보존한다", (name) => {
    const item = candidate(name);
    const token = encodeListCursor(item, "nameAsc", queryHash("nameAsc"));
    expect(token.length).toBeLessThanOrEqual(512);
    expect(parseCursor(token, "nameAsc", queryHash("nameAsc"))).toMatchObject({ nameKey: name });
  });

  it("ASCII 대소문자는 같은 키이며 한글·보조 평면 순서는 UTF-8 기준이다", () => {
    expect(creatorMarketplaceNameKey("A-room 가")).toBe("a-room 가");
    expect(compareCreatorMarketplaceNames("A", "a")).toBe(0);
    expect(compareCreatorMarketplaceNames("가", "나")).toBeLessThan(0);
    expect(compareCreatorMarketplaceNames("\uE000", "𐀀")).toBeLessThan(0);
  });

  it("동일 이름은 최신 시각과 UUID 역순으로 정렬하고 커서를 이어간다", () => {
    const first = candidate("Desk");
    const second = { ...candidate("desk"), createdAtMs: first.createdAtMs - 1 };
    expect(compareListCandidates(first, second, "nameAsc")).toBeLessThan(0);
    expect(compareListCandidates(first, second, "nameDesc")).toBeLessThan(0);
    const cursor = parseCursor(encodeListCursor(first, "nameAsc", queryHash("nameAsc")), "nameAsc", queryHash("nameAsc"));
    expect(isAfterListCursor(first, cursor)).toBe(false);
    expect(isAfterListCursor(second, cursor)).toBe(true);
  });

  it("정렬 방향이나 검색 조건·소유 목록이 달라진 커서는 거부한다", () => {
    const token = encodeListCursor(candidate("가구"), "nameAsc", queryHash("nameAsc"));
    expect(() => parseCursor(token, "nameDesc", queryHash("nameDesc"))).toThrow(BadRequestException);
    expect(() => parseCursor(token, "newest", queryHash("newest"))).toThrow(BadRequestException);
    expect(() => parseCursor(token, "nameAsc", cursorQueryHash({
      scope: "public-heads", sort: "nameAsc", search: "학교",
    }))).toThrow(BadRequestException);
    expect(() => parseCursor(token, "nameAsc", cursorQueryHash({
      scope: "owned-heads", sort: "nameAsc",
    }))).toThrow(BadRequestException);
  });

  it.each(["header", "direction", "utf8", "nul", "timestamp", "uuid"] as const)("손상된 %s 이름 커서를 거부한다", (part) => {
    const bytes = Buffer.from(encodeListCursor(candidate(part === "nul" ? "room" : "가구"), "nameAsc", queryHash("nameAsc")), "base64url");
    if (part === "header") bytes[0] = 5;
    if (part === "direction") bytes[1] = 9;
    if (part === "utf8") bytes[58] = 255;
    if (part === "nul") bytes[58] = 0;
    if (part === "timestamp") bytes.writeDoubleBE(Number.NaN, 50);
    if (part === "uuid") bytes.fill(0, 34, 50);
    expect(() => parseCursor(bytes.toString("base64url"), "nameAsc", queryHash("nameAsc"))).toThrow(BadRequestException);
  });

  it("잘린·과도한·비정규 base64 커서를 거부한다", () => {
    const token = encodeListCursor(candidate("가구"), "nameAsc", queryHash("nameAsc"));
    for (const invalid of [token.slice(0, 10), token + "=", "a".repeat(513)]) {
      expect(() => parseCursor(invalid, "nameAsc", queryHash("nameAsc"))).toThrow(BadRequestException);
    }
  });

  it.each(["priceAsc", "priceDesc", "reviewCount", "helpfulCount"] as const)("%s의 수치와 버전 5를 보존한다", (sort) => {
    const item = { ...candidate("작업실"), sortValue: 4900 };
    const token = encodeListCursor(item, sort, queryHash(sort));
    const envelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    expect(envelope.version).toBe(5);
    expect(token.length).toBeLessThanOrEqual(512);
    expect(parseCursor(token, sort, queryHash(sort))).toEqual({
      sort, sortValue: 4900, id: item.record.id, createdAt: new Date(item.createdAtMs),
    });
    expect(() => parseCursor(token, "newest", queryHash("newest"))).toThrow(BadRequestException);
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, null, "4900"])("손상된 집계값 %s를 거부한다", (sortValue) => {
    const token = encodeListCursor({ ...candidate("작업실"), sortValue: 0 }, "priceAsc", queryHash("priceAsc"));
    const envelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    envelope.sortValue = sortValue;
    const malformed = Buffer.from(JSON.stringify(envelope)).toString("base64url");
    expect(() => parseCursor(malformed, "priceAsc", queryHash("priceAsc"))).toThrow(BadRequestException);
  });

  it("집계값이 누락된 항목으로 페이지 경계를 만들지 않는다", () => {
    expect(() => encodeListCursor(candidate("작업실"), "reviewCount", queryHash("reviewCount")))
      .toThrow("creator_marketplace_catalog_value_invalid");
  });

  it.each(["priceAsc", "priceDesc"] as const)("%s는 DB 정수 범위와 상품 상한을 넘는 가격 커서를 400으로 거부한다", (sort) => {
    const token = encodeListCursor({ ...candidate("작업실"), sortValue: 0 }, sort, queryHash(sort));
    const envelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    for (const sortValue of [10_000_001, 3_000_000_001, Number.MAX_SAFE_INTEGER]) {
      const malformed = Buffer.from(JSON.stringify({ ...envelope, sortValue })).toString("base64url");
      expect(() => parseCursor(malformed, sort, queryHash(sort))).toThrow(BadRequestException);
      expect(() => encodeListCursor({ ...candidate("작업실"), sortValue }, sort, queryHash(sort)))
        .toThrow("creator_marketplace_catalog_value_invalid");
    }
  });

  it.each(["priceAsc", "priceDesc"] as const)("%s의 무료 가격과 최대 허용 가격을 보존한다", (sort) => {
    for (const sortValue of [0, 10_000_000]) {
      const token = encodeListCursor({ ...candidate("작업실"), sortValue }, sort, queryHash(sort));
      expect(parseCursor(token, sort, queryHash(sort))).toMatchObject({ sort, sortValue });
    }
  });

  it.each(["reviewCount", "helpfulCount"] as const)("%s 커서는 0과 최대 안전 정수를 보존하며 가격 상한을 적용하지 않는다", (sort) => {
    for (const sortValue of [0, Number.MAX_SAFE_INTEGER]) {
      const token = encodeListCursor({ ...candidate("작업실"), sortValue }, sort, queryHash(sort));
      expect(parseCursor(token, sort, queryHash(sort)))
        .toMatchObject({ sort, sortValue });
    }
  });
});
