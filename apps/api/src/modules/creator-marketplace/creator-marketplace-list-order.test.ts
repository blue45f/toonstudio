import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { buildCreatorMarketplaceListOrder } from "./creator-marketplace-list-order";

const dialect = new PgDialect();
const boundary = {
  nameKey: "한글 room",
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  id: ["22222222", "2222", "4222", "8222", "222222222222"].join("-"),
};

describe("소재 SQL 이름 정렬", () => {
  it.each([
    ["nameAsc", "asc", ">"],
    ["nameDesc", "desc", "<"],
  ] as const)("%s는 DB와 커서에 같은 이름·시각·ID 순서를 사용한다", (sort, direction, comparison) => {
    const result = buildCreatorMarketplaceListOrder({
      sort, cursor: { sort, ...boundary },
    });
    const order = dialect.sqlToQuery(sql.join(result.orderBy, sql`, `));
    expect(order.sql).toContain('collate "C" ' + direction);
    expect(order.sql).toMatch(/"createdAt" desc/);
    expect(order.sql).toMatch(/"id" desc/);
    if (!result.cursorBoundary) throw new Error("이름 정렬의 커서 경계가 필요합니다.");
    const where = dialect.sqlToQuery(result.cursorBoundary);
    expect(where.sql).toContain('collate "C" ' + comparison);
    expect(where.sql).toContain('collate "C" =');
    expect(where.params).toContain(boundary.nameKey);
    expect(where.params).toContain(boundary.id);
    expect(where.sql).not.toContain(boundary.nameKey);
  });

  it("최신순은 이름 정렬이나 이름 커서를 요구하지 않는다", () => {
    const result = buildCreatorMarketplaceListOrder({ sort: "newest", cursor: null });
    const order = dialect.sqlToQuery(sql.join(result.orderBy, sql`, `));
    expect(order.sql).not.toContain("translate");
    expect(result.cursorBoundary).toBeUndefined();
  });

  it("관련도순 검색어와 정렬 커서의 경계를 검증한다", () => {
    expect(() => buildCreatorMarketplaceListOrder({ sort: "relevance", cursor: null }))
      .toThrow("creator_marketplace_relevance_requires_search");
    expect(() => buildCreatorMarketplaceListOrder({
      sort: "nameAsc", cursor: { sort: "nameDesc", ...boundary },
    })).toThrow("creator_marketplace_cursor_sort_mismatch");
  });

  it.each([
    ["priceAsc", "asc", ">"],
    ["priceDesc", "desc", "<"],
    ["reviewCount", "desc", "<"],
    ["helpfulCount", "desc", "<"],
  ] as const)("%s의 실제 값과 동률 키셋을 LIMIT 앞에서 적용한다", (sort, direction, comparison) => {
    const actualValue = sql<number>`public_catalog_value`;
    const result = buildCreatorMarketplaceListOrder({
      sort, cursor: { sort, sortValue: 4900, createdAt: boundary.createdAt, id: boundary.id },
    }, actualValue);
    const order = dialect.sqlToQuery(sql.join(result.orderBy, sql`, `));
    expect(order.sql).toMatch(new RegExp(`^public_catalog_value ${direction}`));
    expect(order.sql).toMatch(/"createdAt" desc.*"id" desc/);
    if (!result.cursorBoundary) throw new Error("집계 정렬의 커서가 필요합니다.");
    const where = dialect.sqlToQuery(result.cursorBoundary);
    expect(where.sql).toContain(`public_catalog_value ${comparison}`);
    expect(where.sql).toContain("public_catalog_value =");
    expect(where.params).toContain(4900);
    expect(where.params).toContain(boundary.id);
  });

  it("집계 정렬의 실제 SQL 표현식이 없으면 최신순으로 위장하지 않는다", () => {
    expect(() => buildCreatorMarketplaceListOrder({ sort: "priceAsc", cursor: null }))
      .toThrow("creator_marketplace_catalog_value_missing");
  });
});
