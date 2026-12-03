// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CompetitorTrademarkDisclaimer } from "./CompetitorTrademarkDisclaimer";

afterEach(() => {
  cleanup();
});

describe("CompetitorTrademarkDisclaimer", () => {
  it("renders Korean trademark, non-affiliation, and self-evaluation notice", () => {
    render(<CompetitorTrademarkDisclaimer locale="ko" snapshotDate="2026-12-02" />);
    const banner = screen.getByTestId("competitor-trademark-disclaimer");
    expect(banner.textContent).toContain("상표권·비제휴 및 비교 기준 고지");
    expect(banner.textContent).toContain("공식 제휴·후원·보증 관계가 없습니다");
    expect(banner.textContent).toContain("2026-12-02");
    expect(banner.textContent).toContain("공인 제3자 벤치마크 인증 결과가 아닙니다");
  });

  it("renders English non-affiliation and evaluation basis notice", () => {
    render(<CompetitorTrademarkDisclaimer locale="en" snapshotDate="2026-12-02" />);
    const banner = screen.getByTestId("competitor-trademark-disclaimer");
    expect(banner.textContent).toContain("not affiliated with, sponsored by, or endorsed by");
    expect(banner.textContent).toContain("not third-party certified benchmarks");
  });
});
