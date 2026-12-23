// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildSitemapHubCsv,
  parseSitemapHubGroupParam,
  parseSitemapHubQueryParam,
} from "./sitemap-hub-csv";
import { SitemapPage } from "./SitemapPage";

afterEach(cleanup);

describe("SitemapPage CSV & URL filter sync", () => {
  it("parses hub query/group params and neutralizes CSV formula prefixes", () => {
    expect(parseSitemapHubQueryParam("ㅁㅍㅅ")).toBe("ㅁㅍㅅ");
    expect(parseSitemapHubGroupParam("create", ["create", "publish"])).toBe("create");
    expect(parseSitemapHubGroupParam("invalid", ["create", "publish"])).toBe("all");

    const csv = buildSitemapHubCsv(
      [{ groupTitle: "만들기", title: "=BRUSH()", description: "@DESC", href: "/studio" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=BRUSH()");
    expect(csv).toContain("'@DESC");
  });

  it("hydrates ?q= and ?group= without triggering legacy /sitemap/all redirect", () => {
    render(
      <MemoryRouter initialEntries={["/sitemap?q=ㅁㅍㅅ&group=create"]}>
        <Routes>
          <Route path="/sitemap" element={<SitemapPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = screen.getByTestId("sitemap-inline-search") as HTMLInputElement;
    expect(input.value).toBe("ㅁㅍㅅ");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "메뉴 필터 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "목적별 메뉴 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
  });

  it("거르기 칸은 처음에 없고, 한 번 쓰면 '전체'를 고르거나 초기화해도 초점과 함께 남는다", () => {
    const view = (path: string) => render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/sitemap" element={<SitemapPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const first = view("/sitemap");
    expect(screen.queryByRole("combobox", { name: "목적으로 거르기" })).toBeNull();
    first.unmount();

    view("/sitemap?group=create");
    const filter = screen.getByRole<HTMLSelectElement>("combobox", { name: "목적으로 거르기" });
    filter.focus();
    fireEvent.change(filter, { target: { value: "all" } });
    expect(screen.queryByRole("button", { name: "필터 초기화" })).toBeNull();
    expect(document.activeElement).toBe(filter);

    fireEvent.change(filter, { target: { value: "create" } });
    const reset = screen.getByRole("button", { name: "필터 초기화" });
    reset.focus();
    fireEvent.click(reset);
    expect(filter.value).toBe("all");
    expect(document.activeElement).toBe(filter);
  });
});
