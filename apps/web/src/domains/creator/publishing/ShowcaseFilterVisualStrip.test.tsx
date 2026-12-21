// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ShowcaseFilterVisualStrip } from "./ShowcaseFilterVisualStrip";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("ShowcaseFilterVisualStrip", () => {
  it("4단계 탐색 렌즈 SVG 노드와 활성 수·음성 브리핑 토글을 렌더링한다", () => {
    const { container } = render(
      <ShowcaseFilterVisualStrip
        tab="works"
        sort="likes"
        hasFacetFilter
        hasSearchQuery={false}
      />,
    );

    expect(screen.getByTestId("showcase-filter-visual-strip")).toBeTruthy();
    expect(screen.getByText("탐색 렌즈 3/4 활성")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 44'] g")).toHaveLength(4);

    const btn = screen.getByTestId("showcase-filter-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 렌즈 상태를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <ShowcaseFilterVisualStrip
        tab="series"
        sort="latest"
        hasFacetFilter={false}
        hasSearchQuery
      />,
    );

    expect(screen.getByText("2/4 lenses active")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
