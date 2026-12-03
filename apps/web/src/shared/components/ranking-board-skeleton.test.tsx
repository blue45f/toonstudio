import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RankingSkeleton } from "./ranking-board-skeleton";

describe("RankingSkeleton 로딩 상태 알림", () => {
  it("role=status와 aria-busy, 화면 판독기용 라벨을 단다", () => {
    const html = renderToStaticMarkup(<RankingSkeleton />);

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("랭킹을 불러오고 있어요.");
    // 시각 스켈레톤 행은 장식이라 판독기에서 숨긴다.
    expect(html).toContain('aria-hidden="true"');
  });
});
