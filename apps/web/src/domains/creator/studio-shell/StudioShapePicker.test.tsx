// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";

import { readStudioProjectDocuments } from "../project/project-document-store";
import { readStudioProjectLibrary } from "../project/project-library-store";
import { StudioNewIntegratedPage } from "./StudioNewIntegratedPage";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function show(route = "/studio/new") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <StudioNewIntegratedPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(cleanup);

describe("새 작품: 모양 고르기", () => {
  it("다섯 형식을 실제 비율의 종이로 보여 주고 설명 줄은 두지 않는다", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "어떤 형식으로 그릴까요?" })).toBeTruthy();
    const stage = screen.getByRole("group", { name: "형식" });
    const shapes = within(stage).getAllByRole("button");
    expect(shapes.map((shape) => shape.getAttribute("data-shape"))).toEqual([
      "vertical-webtoon", "cuttoon", "page-comic", "motion-toon", "illustration",
    ]);
    expect(shapes.map((shape) => shape.textContent)).toEqual(["세로 웹툰", "컷툰", "페이지 만화", "모션툰", "일러스트"]);
    // 크기는 화면 읽기 이름에만 있다. 눈에 보이는 글은 형식 이름 하나다.
    expect(shapes[0]?.getAttribute("aria-label")).toMatch(/^세로 웹툰 /u);
    expect(screen.queryByText("바로 작업 시작하기")).toBeNull();
    // 종이마다 장면 그림이 컷에 들어가 있다(세로 4컷·카드 4장·두 쪽 5컷·모션 1·한 장 1). 그림은 화면 읽기에서 건너뛴다.
    expect(shapes.map((shape) => shape.querySelectorAll("img").length)).toEqual([4, 4, 5, 1, 1]);
    for (const image of shapes.flatMap((shape) => [...shape.querySelectorAll("img")])) {
      expect(image.getAttribute("alt")).toBe("");
      expect(image.getAttribute("src")).toMatch(/^\/brand\/ink-tide\//u);
    }
    // 세 단계 양식은 기본 화면에 그리지 않는다.
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("모양 하나를 누르면 작품을 만들고 곧바로 편집기로 간다", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /^컷툰 /u }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/studio\/p\//u));
    const projects = readStudioProjectLibrary(window.localStorage).projects;
    expect(projects).toHaveLength(1);
    expect(readStudioProjectDocuments(window.localStorage, projects[0]!.id).documents.length).toBeGreaterThan(0);
  });

  it("두 번 연달아 눌러도 작품을 하나만 만든다", async () => {
    show();
    const sheet = screen.getByRole("button", { name: /^일러스트 /u });
    fireEvent.click(sheet);
    fireEvent.click(sheet);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/studio\/p\//u));
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1);
  });

  it("⋯에서 직접 정하기·파일 열기·템플릿·시작 방법으로 두 번 안에 간다", () => {
    show();
    fireEvent.keyDown(screen.getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "직접 정하기" }).getAttribute("href")).toBe("/studio/new?mode=custom");
    expect(screen.getByRole("menuitem", { name: "파일 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.getByRole("menuitem", { name: "템플릿" }).getAttribute("href")).toBe("/studio/templates");
    expect(screen.getByRole("menuitem", { name: "시작 방법" }).getAttribute("href")).toBe("/create");
  });

  it("직접 정하기 주소는 기존 세 단계 양식을 그대로 연다", () => {
    show("/studio/new?mode=custom");
    expect(screen.queryByRole("group", { name: "형식" })).toBeNull();
    expect(screen.getByRole("link", { name: /시작 방법 다시 고르기/u })).toBeTruthy();
  });

  it("영어 화면에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = show();
    expect(screen.getByRole("heading", { level: 1, name: "Which format will you draw?" })).toBeTruthy();
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    for (const shape of within(screen.getByRole("group", { name: "Format" })).getAllByRole("button")) {
      expect(shape.getAttribute("aria-label")).not.toMatch(/[가-힣]/u);
    }
  });
});
