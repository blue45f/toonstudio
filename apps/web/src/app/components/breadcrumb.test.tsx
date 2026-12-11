// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { AppBreadcrumb, withRouteBreadcrumb } from "./breadcrumb";

afterEach(cleanup);

const trail = [
  { ko: "홈", en: "Home", href: "/" },
  { ko: "작품 찾기", en: "Discover", href: "/discover" },
  { ko: "조건 탐색", en: "Filters" },
] as const;

describe("빵부스러기는 본문 세로선에 선다", () => {
  it("감싸개는 사이트 본문과 같은 폭·여백 토큰을 쓴다(고정 1180px·px-4/6 아님)", () => {
    const view = render(<MemoryRouter>{withRouteBreadcrumb(trail, <main>본문</main>)}</MemoryRouter>);
    const frame = view.container.querySelector("[data-route-breadcrumb]");
    const classes = frame?.className.split(" ") ?? [];
    expect(classes).toContain("max-w-[var(--site-content-max,82.5rem)]");
    expect(classes).toContain("pl-[max(var(--site-page-gutter,1rem),env(safe-area-inset-left))]");
    expect(classes).toContain("pr-[max(var(--site-page-gutter,1rem),env(safe-area-inset-right))]");
    expect(classes).not.toContain("max-w-[1180px]");
  });

  it("첫 링크는 44px 터치 칸을 지키면서 안쪽 여백만큼 당겨 내용 시작점이 선에 오고, 홈 아이콘이 빈칸을 채운다", () => {
    const view = render(<MemoryRouter><AppBreadcrumb items={trail} /></MemoryRouter>);
    const home = screen.getByRole("link", { name: "홈" });
    const classes = home.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["min-h-11", "min-w-11", "px-2", "-ml-2", "justify-start"]));
    expect(classes).not.toContain("justify-center");
    expect(home.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    const next = screen.getByRole("link", { name: "작품 찾기" });
    expect(next.className).not.toContain("-ml-2");
    expect(next.querySelector("svg")).toBeNull();
    expect(view.container.querySelector("[data-breadcrumb-lead]")).toBe(home);
  });
});
