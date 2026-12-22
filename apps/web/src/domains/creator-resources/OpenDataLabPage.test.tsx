// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { OpenDataLabPage } from "./OpenDataLabPage";

afterEach(cleanup);

function mount(initialEntry = "/research/open-data") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <OpenDataLabPage />
    </MemoryRouter>,
  );
}

describe("OpenDataLabPage", () => {
  it("exposes all domestic and international creation workflows with explicit rights tier badges", () => {
    const { container } = mount();
    expect(screen.getByRole("heading", { level: 1, name: "공개 데이터" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "무키 즉시 연동 (8)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "서버 키 연동 (6)" })).toBeTruthy();
    // 그림 타일 하나가 곧 그 제공처의 검색 도구다.
    const tools = [...container.querySelectorAll<HTMLAnchorElement>("article.research-source a")];
    expect(tools).toHaveLength(14);
    expect(new Set(tools.map((tool) => tool.getAttribute("href"))).size).toBe(14);
    for (const tool of tools) expect(tool.getAttribute("href")).toMatch(/^\/research\/open-data\/[a-z]+$/u);
    expect(screen.getAllByText(/국가유산청/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/NEIS/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/TourAPI/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/표준국어대사전/u).length).toBeGreaterThan(0);

    expect(container.querySelectorAll("article[data-rights-tier='studio-cc0']")).toHaveLength(1);
    expect(container.querySelectorAll("article[data-rights-tier='open-public-check']")).toHaveLength(5);
    expect(container.querySelectorAll("article[data-rights-tier='reference-metadata']")).toHaveLength(8);
    expect(screen.getByText("CC0 직접 반입 허용")).toBeTruthy();
  });

  it("gives every provider card its source identity (scope · mark · tagline)", () => {
    const { container } = mount();
    expect(container.querySelectorAll("article.research-source")).toHaveLength(14);
    const ambient = container.querySelector("article.research-source--ambientcg");
    expect(ambient?.querySelector("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/ambientcg.webp");
    const nasa = container.querySelector("article.research-source--nasa");
    expect(nasa?.querySelector("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/nasa.webp");
    for (const card of container.querySelectorAll("article.research-source")) {
      expect(card.querySelector("img")).toBeTruthy();
      expect(card.querySelector(".resource-source-cover")).toBeNull();
    }
    expect(screen.getByText(/NASA가 공개한 행성·성운·우주선 이미지 자료실이에요/u)).toBeTruthy();
    expect(screen.getByText(/국가유산청이 공개하는 문화유산 지정·관리 기록을 찾아요/u)).toBeTruthy();
  });

  it("keeps direct import narrower than reference previews", () => {
    mount();
    expect(screen.getByText(/스튜디오 직접 가져오기는 CC0가 확인된 ambientCG에만 허용/u)).toBeTruthy();
    expect(screen.getByText(/NASA·V&A는 안전한 미리보기를 레퍼런스 전용/u)).toBeTruthy();
  });

  it("filters providers by creative purpose, CC0/open rights toggle, and keyword with one-click reset", () => {
    const { container } = mount();

    const rightsToggle = screen.getByTestId("open-data-rights-safe-toggle");
    expect(rightsToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(rightsToggle);
    expect(rightsToggle.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("article.research-source")).toHaveLength(6);

    fireEvent.click(rightsToggle);
    expect(container.querySelectorAll("article.research-source")).toHaveLength(14);

    fireEvent.click(screen.getByRole("button", { name: "가입·키 없음 즉시" }));
    expect(container.querySelectorAll("article.research-source")).toHaveLength(8);

    const filterInput = screen.getByRole("searchbox", { name: "제공처·고증 키워드 필터" });
    fireEvent.change(filterInput, { target: { value: "ambientCG" } });
    expect(container.querySelectorAll("article.research-source")).toHaveLength(1);

    fireEvent.change(filterInput, { target: { value: "존재하지않는제공처999" } });
    expect(screen.getByText("조건에 맞는 공개 데이터 제공처가 없어요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 14개 제공처 다시 보기" }));
    expect(container.querySelectorAll("article.research-source")).toHaveLength(14);
  });
});
