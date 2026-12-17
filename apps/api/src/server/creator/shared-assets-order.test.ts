import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// shared-assets.ts를 직접 import하면 DB 풀 초기화가 따라오므로, 오프셋 페이지네이션
// 정렬 키는 소스 단언으로 고정한다(creator-marketplace 경계 테스트와 같은 방식).
const source = readFileSync(new URL("./shared-assets.ts", import.meta.url), "utf8").replace(
  /\s+/gu,
  " "
);

const catalogOrderSource = readFileSync(new URL("./shared-assets-query-order.ts", import.meta.url), "utf8")
  .replace(/\s+/gu, " ");

describe("shared asset offset pagination order", () => {
  it("ends every catalog sort with the unique asset id tiebreaker", () => {
    expect(source).toContain("order: sharedAssetCatalogOrder(opts.sort)");
    expect(catalogOrderSource).toContain(
      "[desc(creatorAssets.downloads), desc(creatorAssets.createdAt), desc(creatorAssets.id)]"
    );
    expect(catalogOrderSource).toContain(
      "[asc(creatorAssets.name), desc(creatorAssets.createdAt), desc(creatorAssets.id)]"
    );
    expect(catalogOrderSource).toContain("[desc(creatorAssets.createdAt), desc(creatorAssets.id)]");
  });

  it("ends the moderation report queue order with the unique report id tiebreaker", () => {
    expect(source).toContain(
      ".orderBy(desc(creatorAssetReports.createdAt), desc(creatorAssetReports.id))"
    );
  });
});
