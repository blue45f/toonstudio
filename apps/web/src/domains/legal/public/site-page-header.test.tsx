// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SitePageHeader } from "./site-page-header";

afterEach(cleanup);

describe("목적 그림을 쓰는 공통 머리말", () => {
  it("목적 그림은 작게 분리하고 제목·행동 이름은 실제 텍스트로 제공한다", () => {
    const view = render(<SitePageHeader eyebrow="DISCOVER" title="작품 찾기" art="workflow:community" artPlacement="banner"
      actions={<button type="button">검색</button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "작품 찾기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "검색" })).toBeTruthy();
    expect(view.container.querySelector('[data-visual-purpose="community"]')).not.toBeNull();
    expect(view.container.querySelector('[data-site-page-header-variant="banner"]')).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("실제 작품이나 페이지 고유 aside가 있으면 장식 그림보다 먼저 보여 준다", () => {
    const view = render(<SitePageHeader eyebrow="MY WORK" title="내 작품" art="workflow:create"
      aside={<img src="/my-cover.webp" alt="내가 만든 표지" />} />);
    expect(screen.getByRole("img", { name: "내가 만든 표지" })).toBeTruthy();
    expect(view.container.querySelector("[data-visual-purpose]")).toBeNull();
  });
});
