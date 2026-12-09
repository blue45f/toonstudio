import { createHash } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { CreatorMarketplaceResourceSortSchema } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import { cursorQueryHash, encodeListCursor, parseCursor } from "./creator-marketplace-cursor";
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
  it.each(["newest", "relevance", "nameAsc", "nameDesc", "priceAsc", "priceDesc", "reviewCount"])("%s를 공통 계약에서 허용한다", (sort) => {
    expect(CreatorMarketplaceResourceSortSchema.parse(sort)).toBe(sort);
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

  it.each(["priceAsc", "priceDesc", "reviewCount"] as const)("%s의 수치와 버전 5를 보존한다", (sort) => {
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
});
