import { sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import {
  buildCreatorMarketplaceCatalogMetricsSql,
  creatorMarketplaceCatalogProductId,
  creatorMarketplaceCatalogSocialKey,
  loadCreatorMarketplaceCatalogMetrics,
  type CreatorMarketplaceCatalogIdentity,
  type CreatorMarketplaceCatalogPricePolicy,
} from "./creator-marketplace-catalog-metrics";

const dialect = new PgDialect();
const paid: CreatorMarketplaceCatalogPricePolicy = {
  operationMode: "paid", defaultMarketPriceKrw: 4_900,
};
const free: CreatorMarketplaceCatalogPricePolicy = { ...paid, operationMode: "free" };
const identities: readonly CreatorMarketplaceCatalogIdentity[] = [
  { id: "starter-a", publisherId: "publisher-one", packageId: "official/brush/ink" },
  { id: "starter-b", publisherId: "publisher-two", packageId: "official/brush/ink" },
];

function expressions(policy = paid) {
  return buildCreatorMarketplaceCatalogMetricsSql({
    publisherId: sql`resource."publisherId"`,
    packageId: sql`resource."packageId"`,
  }, policy);
}

describe("카탈로그 가격과 패키지 식별자", () => {
  it("상품 키는 배급자/패키지이고 리뷰 키는 NUL 구분자의 SHA256이다", () => {
    expect(creatorMarketplaceCatalogProductId("publisher-one", "official/brush/ink"))
      .toBe("publisher-one/official/brush/ink");
    expect(creatorMarketplaceCatalogSocialKey("publisher-one", "official/brush/ink"))
      .toBe("toonspectrum:market-package:e7ef1dbb89d39b5381c457c13ba491b1b00cae0f96a57c794cac6c3c0a51902e");
    expect(creatorMarketplaceCatalogSocialKey("배급자👩‍🎨", "official/3d-preset/studio-room"))
      .toBe("toonspectrum:market-package:82be2ac41d6957f8b9aa521e026af28b79d30ccddd71aa3249b0a614f73eaae1");
    expect(creatorMarketplaceCatalogSocialKey("pub/pkg", "asset"))
      .not.toBe(creatorMarketplaceCatalogSocialKey("pub", "pkg/asset"));
    expect(creatorMarketplaceCatalogSocialKey("publisher-two", "official/brush/ink"))
      .not.toBe(creatorMarketplaceCatalogSocialKey("publisher-one", "official/brush/ink"));
  });

  it("공유 계약의 공백 정규화와 잘못된 패키지 식별자 거부를 유지한다", () => {
    expect(creatorMarketplaceCatalogSocialKey("\u00a0publisher-one\ufeff", "\tofficial/brush/ink\n"))
      .toBe(creatorMarketplaceCatalogSocialKey("publisher-one", "official/brush/ink"));
    expect(() => creatorMarketplaceCatalogSocialKey("publisher\0one", "official/brush/ink"))
      .toThrow();
    expect(() => creatorMarketplaceCatalogSocialKey("publisher-one", "invalid package"))
      .toThrow();
  });
});

describe("PostgreSQL 카탈로그 집계식", () => {
  it("무료 모드는 가격 테이블 조회 없이 0이고 유료 모드는 활성 override를 우선한다", () => {
    const freePrice = dialect.sqlToQuery(expressions(free).priceKrw);
    expect(freePrice.sql).toBe("0");
    expect(freePrice.params).toEqual([]);
    const price = dialect.sqlToQuery(expressions().priceKrw);
    expect(price.sql).toContain('from "commerce_product_price"');
    expect(price.sql).toContain('"commerce_product_price"."productType" = $1');
    expect(price.sql).toContain('resource."publisherId" || \'/\' || resource."packageId"');
    expect(price.sql).toContain('"commerce_product_price"."active" = $2');
    expect(price.sql).toContain("coalesce((");
    expect(price.params).toEqual(["market-resource", true, 4_900]);
    expect(price.sql).not.toMatch(/nullif|amount[^\n]*>\s*0|entitlement|library_item|\breview\b/iu);
  });

  it("공개 리뷰 전체를 패키지 해시로 집계하고 pgcrypto·개인 데이터에 의존하지 않는다", () => {
    const query = dialect.sqlToQuery(expressions().reviewCount);
    expect(query.sql).toContain('select count(*)');
    expect(query.sql).toContain('from "review"');
    expect(query.sql).toContain('"review"."titleId" = $1 || pg_catalog.encode(');
    expect(query.sql).toContain("pg_catalog.sha256(");
    expect(query.sql).toContain("pg_catalog.decode('00', 'hex')");
    expect(query.sql).toContain('pg_catalog.btrim(resource."publisherId", $2)');
    expect(query.sql).toContain('pg_catalog.btrim(resource."packageId", $3)');
    expect(query.sql).toContain('"review"."hidden" = $4');
    expect(query.params[0]).toBe("toonspectrum:market-package:");
    expect(query.params[3]).toBe(false);
    expect(query.params[1]).toBe(query.params[2]);
    for (const whitespace of String(query.params[1])) {
      expect(whitespace.trim()).toBe("");
    }
    expect(query.sql).not.toMatch(/digest\(|pgcrypto|chr\(0\)|limit|userId|library_item|rating|review_like/iu);
  });

  it("도움 반응은 공개 리뷰에 조인하여 댓글·고아 반응과 숨김 리뷰를 제외한다", () => {
    const query = dialect.sqlToQuery(expressions().helpfulCount);
    expect(query.sql).toContain('select count(*)');
    expect(query.sql).toContain('from "review_like"');
    expect(query.sql).toContain('inner join "review" on "review_like"."reviewId" = "review"."id"');
    expect(query.sql).toContain('"review"."titleId" = $1 || pg_catalog.encode(');
    expect(query.sql).toContain('"review"."hidden" = $4');
    expect(query.params[0]).toBe("toonspectrum:market-package:");
    expect(query.params[3]).toBe(false);
    expect(query.sql).not.toMatch(/limit|userId|library_item|entitlement|review_reply|commerce_product_price|::int(?:eger|4)?\b/iu);
  });

  it("배급자와 패키지 입력은 SQL 문자열에 보간하지 않고 파라미터로 전달한다", () => {
    const publisherId = "publisher'); select 'untrusted";
    const packageId = "official/brush/ink";
    const metrics = buildCreatorMarketplaceCatalogMetricsSql({
      publisherId: sql`${publisherId}`, packageId: sql`${packageId}`,
    }, paid);
    for (const expression of [metrics.priceKrw, metrics.reviewCount, metrics.helpfulCount]) {
      const query = dialect.sqlToQuery(expression);
      expect(query.sql).not.toContain(publisherId);
      expect(query.sql).not.toContain(packageId);
      expect(query.params).toContain(publisherId);
      expect(query.params).toContain(packageId);
    }
  });
});

describe("기본 제공 카탈로그 집계", () => {
  it.each(["priceAsc", "priceDesc"] as const)("%s는 한 번의 VALUES 조회로 가격만 계산한다", async (sort) => {
    const execute = vi.fn(async (_query: SQL) => ({ rows: [
      { id: "starter-b", sortValue: 0 }, { id: "starter-a", sortValue: "8000" },
    ] }));
    const values = await loadCreatorMarketplaceCatalogMetrics(sort, identities, paid, execute);
    expect(values.get("starter-a")).toBe(8_000);
    expect(values.get("starter-b")).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
    const query = dialect.sqlToQuery(execute.mock.calls[0]![0]);
    expect(query.sql).toContain('as "sortValue"');
    expect(query.sql).toContain("from (values ");
    expect(query.sql).toContain('from "commerce_product_price"');
    expect(query.sql).not.toContain('from "review"');
    for (const identity of identities) {
      expect(query.params).toContain(identity.id);
      expect(query.params).toContain(identity.publisherId);
      expect(query.params).toContain(identity.packageId);
      expect(query.sql).not.toContain(identity.id);
    }
  });

  it("리뷰순은 가격 조회 없이 bigint 결과를 안전한 숫자로 바꾼다", async () => {
    const execute = vi.fn(async (_query: SQL) => ({ rows: [
      { id: "starter-a", sortValue: "3000000001" }, { id: "starter-b", sortValue: 0n },
    ] }));
    const values = await loadCreatorMarketplaceCatalogMetrics("reviewCount", identities, free, execute);
    expect(values.get("starter-a")).toBe(3_000_000_001);
    expect(values.get("starter-b")).toBe(0);
    const query = dialect.sqlToQuery(execute.mock.calls[0]![0]);
    expect(query.sql).toContain('from "review"');
    expect(query.sql).not.toContain("commerce_product_price");
    expect(query.sql).not.toMatch(/::int(?:eger|4)?\b/iu);
  });

  it.each([["free", free], ["paid", paid]] as const)("%s 운영에서도 도움 반응은 실제 공개 집계를 조회하며 0과 큰 정수를 보존한다", async (_mode, policy) => {
    const execute = vi.fn(async (_query: SQL) => ({ rows: [
      { id: "starter-a", sortValue: String(Number.MAX_SAFE_INTEGER) },
      { id: "starter-b", sortValue: 0n },
    ] }));
    const values = await loadCreatorMarketplaceCatalogMetrics("helpfulCount", identities, policy, execute);
    expect(values.get("starter-a")).toBe(Number.MAX_SAFE_INTEGER);
    expect(values.get("starter-b")).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
    const call = execute.mock.calls[0];
    if (!call) throw new Error("도움 반응 집계 쿼리가 필요합니다.");
    const query = dialect.sqlToQuery(call[0]);
    expect(query.sql).toContain('from "review_like"');
    expect(query.sql).toContain('inner join "review"');
    expect(query.sql).not.toContain("commerce_product_price");
  });

  it("빈 목록과 무료 가격순은 DB 조회가 필요하지 않다", async () => {
    const execute = vi.fn(async () => ({ rows: [] }));
    expect((await loadCreatorMarketplaceCatalogMetrics("reviewCount", [], paid, execute)).size).toBe(0);
    expect((await loadCreatorMarketplaceCatalogMetrics("helpfulCount", [], free, execute)).size).toBe(0);
    const values = await loadCreatorMarketplaceCatalogMetrics("priceAsc", identities, free, execute);
    expect([...values.values()]).toEqual([0, 0]);
    expect(execute).not.toHaveBeenCalled();
  });

  it("같은 ID의 중복 입력을 합치고 다른 패키지를 같은 ID로 요청하면 거부한다", async () => {
    const identity = identities[0]!;
    const execute = vi.fn(async () => ({ rows: [{ id: identity.id, sortValue: 1 }] }));
    const values = await loadCreatorMarketplaceCatalogMetrics("reviewCount", [identity, identity], paid, execute);
    expect(values.size).toBe(1);
    await expect(loadCreatorMarketplaceCatalogMetrics("reviewCount", [
      identity, { ...identity, publisherId: "another-publisher" },
    ], paid, execute)).rejects.toThrow("creator_marketplace_catalog_identity_conflict");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    [[], "creator_marketplace_catalog_metrics_incomplete"],
    [[{ id: "unknown", sortValue: 0 }], "creator_marketplace_catalog_metrics_unexpected_row"],
    [[{ id: "starter-a", sortValue: 0 }, { id: "starter-a", sortValue: 1 }], "creator_marketplace_catalog_metrics_unexpected_row"],
  ] as const)("누락·다른 ID·중복 결과를 가짜 0으로 대체하지 않는다", async (rows, message) => {
    await expect(loadCreatorMarketplaceCatalogMetrics(
      "reviewCount", [identities[0]!], paid, async () => ({ rows }),
    )).rejects.toThrow(message);
  });

  it.each([null, undefined, "", " 1", "1.5", -1, 1.5, "9007199254740992", Number.NaN, Number.POSITIVE_INFINITY])(
    "정렬값 %s가 유효한 음이 아닌 안전한 정수가 아니면 거부한다",
    async (sortValue) => {
      for (const sort of ["reviewCount", "helpfulCount"] as const) {
        await expect(loadCreatorMarketplaceCatalogMetrics(sort, [identities[0]!], paid,
          async () => ({ rows: [{ id: "starter-a", sortValue }] }),
        )).rejects.toThrow("creator_marketplace_catalog_metric_invalid");
      }
    },
  );

  it("가격 상한 위의 잘못된 결과와 저장소 오류를 호출자에게 전달한다", async () => {
    await expect(loadCreatorMarketplaceCatalogMetrics("priceDesc", [identities[0]!], paid,
      async () => ({ rows: [{ id: "starter-a", sortValue: 10_000_001 }] }),
    )).rejects.toThrow("creator_marketplace_catalog_metric_invalid");
    const failure = new Error("database unavailable");
    await expect(loadCreatorMarketplaceCatalogMetrics("reviewCount", identities, paid,
      async () => { throw failure; },
    )).rejects.toBe(failure);
  });
});
