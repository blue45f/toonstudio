import { describe, expect, it } from "vitest";

import * as corePlatforms from "../../../../../../packages/core/src/platforms";
import * as coreCatalog from "../../../../../../packages/core/src/catalog-slim";
import * as catalog from "../catalog-slim";
import * as platforms from "../platforms";

describe("공개 화면에서 읽는 작품 정보", () => {
  it("알림과 작품 카드의 플랫폼 정보에는 결제·커뮤니티·효과 모듈이 섞이지 않는다", () => {
    expect(Object.keys(platforms).sort()).toEqual(Object.keys(corePlatforms).sort());
    expect(platforms.PLATFORMS).toBe(corePlatforms.PLATFORMS);
    expect(platforms.PLATFORM_LIST).toBe(corePlatforms.PLATFORM_LIST);
    expect(platforms.platform("naver-webtoon")).toBe(platforms.PLATFORMS["naver-webtoon"]);
  });

  it("정적 작품 목록도 전용 모듈의 공개 항목과 구현을 그대로 사용한다", () => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(coreCatalog).sort());
    expect(catalog.toListTitle).toBe(coreCatalog.toListTitle);
    expect(catalog.mergeDetailExtra).toBe(coreCatalog.mergeDetailExtra);
    expect(catalog.detailShardFile).toBe(coreCatalog.detailShardFile);
  });
});
