import { createHash } from "node:crypto";
import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { creatorMarketplacePackageIdentityPreimage } from "@toonstudio/contracts/creator-marketplace-cloud-library-contract";
import {
  CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW,
  isCreatorMarketplacePriceSort,
  type CreatorMarketplaceCatalogSort,
} from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import { CREATOR_MARKETPLACE_SOCIAL_THREAD_PREFIX } from "@toonstudio/contracts/creator-marketplace-social-namespace";

import { reviewLikes, reviews } from "../../platform/database/schema/catalog.schema";
import { commerceProductPrices } from "../../platform/database/schema/commerce.schema";

export interface CreatorMarketplaceCatalogPricePolicy {
  readonly operationMode: "free" | "paid";
  readonly defaultMarketPriceKrw: number;
}

export interface CreatorMarketplaceCatalogIdentity {
  readonly id: string;
  readonly publisherId: string;
  readonly packageId: string;
}

export interface CreatorMarketplaceCatalogMetrics {
  readonly priceKrw: number;
  readonly reviewCount: number;
  readonly helpfulCount: number;
}

export type CreatorMarketplaceCatalogMetricsExecutor = (
  query: SQL,
) => Promise<{ rows: readonly Record<string, unknown>[] }>;

// 계약의 String.trim()과 같은 문자만 제거해 Node와 PostgreSQL의 해시 입력을 맞춘다.
const IDENTITY_TRIM_CHARACTERS =
  "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680"
  + "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
  + "\u2028\u2029\u202f\u205f\u3000\ufeff";

/** 결제 상품은 릴리스 UUID가 아닌 기존 배급자/패키지 키를 유지한다. */
export function creatorMarketplaceCatalogProductId(
  publisherId: string,
  packageId: string,
): string {
  return `${publisherId}/${packageId}`;
}

export function creatorMarketplaceCatalogSocialKey(
  publisherId: string,
  packageId: string,
): string {
  const hash = createHash("sha256")
    .update(creatorMarketplacePackageIdentityPreimage(publisherId, packageId))
    .digest("hex");
  return `${CREATOR_MARKETPLACE_SOCIAL_THREAD_PREFIX}${hash}`;
}

function catalogMetricValue(value: unknown, maximum: number): number {
  const parsed = typeof value === "number" || typeof value === "bigint"
    ? Number(value)
    : typeof value === "string" && /^(?:0|[1-9]\d*)$/u.test(value)
      ? Number(value)
      : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maximum) {
    throw new Error("creator_marketplace_catalog_metric_invalid");
  }
  return parsed;
}

/** 목록 정렬과 기본 제공 소재가 같은 상품 가격·공개 리뷰 집계를 사용한다. */
export function buildCreatorMarketplaceCatalogMetricsSql(
  identity: { readonly publisherId: SQLWrapper; readonly packageId: SQLWrapper },
  policy: CreatorMarketplaceCatalogPricePolicy,
): { priceKrw: SQL<number>; reviewCount: SQL<number>; helpfulCount: SQL<number> } {
  const productId = sql<string>`${identity.publisherId} || '/' || ${identity.packageId}`;
  const priceKrw = (policy.operationMode === "free"
    ? sql<number>`0`
    : sql<number>`coalesce((
        select ${commerceProductPrices.amount}
        from ${commerceProductPrices}
        where ${and(
          eq(commerceProductPrices.productType, "market-resource"),
          eq(commerceProductPrices.productId, productId),
          eq(commerceProductPrices.active, true),
        )}
      ), ${policy.defaultMarketPriceKrw})`
  ).mapWith((value) => catalogMetricValue(value, CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW));

  const publisherId = sql`pg_catalog.btrim(${identity.publisherId}, ${IDENTITY_TRIM_CHARACTERS})`;
  const packageId = sql`pg_catalog.btrim(${identity.packageId}, ${IDENTITY_TRIM_CHARACTERS})`;
  // NUL은 text가 아닌 bytea로 연결한다. sha256(bytea)는 pgcrypto 없이 제공된다.
  const socialKey = sql<string>`${CREATOR_MARKETPLACE_SOCIAL_THREAD_PREFIX} || pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(${publisherId}, 'UTF8')
      || pg_catalog.decode('00', 'hex')
      || pg_catalog.convert_to(${packageId}, 'UTF8')
    ), 'hex'
  )`;
  const reviewCount = sql<number>`(
    select count(*)
    from ${reviews}
    where ${and(eq(reviews.titleId, socialKey), eq(reviews.hidden, false))}
  )`.mapWith((value) => catalogMetricValue(value, Number.MAX_SAFE_INTEGER));
  // reviewLikes는 댓글 반응도 보관하므로 공개 리뷰에 연결된 도움 반응만 센다.
  // 조인에서 삭제된 리뷰의 잔여 반응도 제외하며 이용자·소장 여부는 조회하지 않는다.
  const helpfulCount = sql<number>`(
    select count(*)
    from ${reviewLikes}
    inner join ${reviews} on ${eq(reviewLikes.reviewId, reviews.id)}
    where ${and(eq(reviews.titleId, socialKey), eq(reviews.hidden, false))}
  )`.mapWith((value) => catalogMetricValue(value, Number.MAX_SAFE_INTEGER));
  return { priceKrw, reviewCount, helpfulCount };
}

/** 한정된 기본 제공 카탈로그를 한 번에 조회하며 선택한 정렬값만 계산한다. */
export async function loadCreatorMarketplaceCatalogMetrics(
  sort: CreatorMarketplaceCatalogSort,
  identities: readonly CreatorMarketplaceCatalogIdentity[],
  policy: CreatorMarketplaceCatalogPricePolicy,
  execute: CreatorMarketplaceCatalogMetricsExecutor,
): Promise<ReadonlyMap<string, number>> {
  const requested = new Map<string, CreatorMarketplaceCatalogIdentity>();
  for (const identity of identities) {
    const existing = requested.get(identity.id);
    if (existing && (existing.publisherId !== identity.publisherId
      || existing.packageId !== identity.packageId)) {
      throw new Error("creator_marketplace_catalog_identity_conflict");
    }
    requested.set(identity.id, identity);
  }
  if (requested.size === 0) return new Map();
  if (isCreatorMarketplacePriceSort(sort) && policy.operationMode === "free") {
    return new Map([...requested.keys()].map((id) => [id, 0]));
  }
  const values = [...requested.values()].map((identity) => sql`(
    ${identity.id}::text, ${identity.publisherId}::text, ${identity.packageId}::text
  )`);
  const expressions = buildCreatorMarketplaceCatalogMetricsSql({
    publisherId: sql`catalog_identity."publisherId"`,
    packageId: sql`catalog_identity."packageId"`,
  }, policy);
  const sortValue = sort === "reviewCount"
    ? expressions.reviewCount
    : sort === "helpfulCount" ? expressions.helpfulCount : expressions.priceKrw;
  const result = await execute(sql`
    select catalog_identity.id as "id", ${sortValue} as "sortValue"
    from (values ${sql.join(values, sql`, `)})
      as catalog_identity(id, "publisherId", "packageId")
  `);
  const metrics = new Map<string, number>();
  for (const row of result.rows) {
    if (typeof row.id !== "string" || !requested.has(row.id) || metrics.has(row.id)) {
      throw new Error("creator_marketplace_catalog_metrics_unexpected_row");
    }
    metrics.set(row.id, catalogMetricValue(
      row.sortValue,
      isCreatorMarketplacePriceSort(sort) ? CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW : Number.MAX_SAFE_INTEGER,
    ));
  }
  if (metrics.size !== requested.size) {
    throw new Error("creator_marketplace_catalog_metrics_incomplete");
  }
  return metrics;
}
