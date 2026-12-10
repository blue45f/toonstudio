import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { db } from "../../platform/database";
import { creatorMarketplaceReviewCurationPrioritySql, loadCreatorMarketplaceReviewCurations } from "./creator-marketplace-review-curation-query";

describe("후기 큐레이션 공개 조회 경계", () => {
  it("우선순위 식은 같은 후기 id만 상관 조회하고 입력을 SQL 문자열로 넣지 않는다", () => {
    const id = "legacy-review'); SELECT reason FROM private_audit; --";
    const query = new PgDialect().sqlToQuery(creatorMarketplaceReviewCurationPrioritySql(sql`${id}`));
    expect(query.params).toEqual([id]);
    expect(query.sql).not.toContain(id);
    expect(query.sql).toContain("when 'featured' then 0");
    expect(query.sql).toContain("when 'deprioritized' then 2");
    expect(query.sql).toContain("coalesce(");
    expect(query.sql).not.toContain("reason");
    expect(query.sql).not.toContain("updatedBy");
  });

  it("빈 목록과 초과·잘못된 목록은 데이터베이스에 도달하지 않는다", async () => {
    const select = vi.spyOn(db, "select");
    expect(await loadCreatorMarketplaceReviewCurations([])).toEqual(new Map());
    await expect(loadCreatorMarketplaceReviewCurations(Array.from({ length: 501 }, (_, id) => String(id))))
      .rejects.toMatchObject({ status: 400 });
    await expect(loadCreatorMarketplaceReviewCurations([" "])).rejects.toMatchObject({ status: 400 });
    expect(select).not.toHaveBeenCalled();
    select.mockRestore();
  });
});
