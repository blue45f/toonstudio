// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("새 작품: 핵심 형식 3종과 바로 그리기", () => {
  it("첫 화면에 형식 카드 3종(세로 웹툰·4컷 SNS·출판 페이지)과 바로 그리기 주 CTA 1개를 둔다", () => {
    const { container } = show();
    expect(screen.getByRole("heading", { level: 1, name: "무엇을 그릴까요?" })).toBeTruthy();

    const stage = screen.getByRole("group", { name: "형식" });
    const shapes = within(stage).getAllByRole("button");
    expect(shapes.map((shape) => shape.getAttribute("data-shape"))).toEqual([
      "vertical-webtoon",
      "cuttoon",
      "page-comic",
    ]);
    expect(shapes.map((shape) => shape.querySelector(".studio-shape__label")?.textContent)).toEqual([
      "세로 웹툰",
      "4컷 SNS",
      "출판 페이지",
    ]);
    expect(shapes[0]?.getAttribute("aria-pressed")).toBe("true");

    // 종이마다 기존 저장소 장면 그림이 컷에 들어가 있다(세로 4컷·카드 4장·두 쪽 5컷).
    expect(shapes.map((shape) => shape.querySelectorAll("img").length)).toEqual([4, 4, 5]);
    for (const image of shapes.flatMap((shape) => [...shape.querySelectorAll("img")])) {
      expect(image.getAttribute("alt")).toBe("");
      expect(image.getAttribute("src")).toMatch(/^\/brand\/ink-tide\//u);
    }

    // 주 CTA는 "바로 그리기" 1개뿐이다.
    const primaryCta = screen.getByRole("button", { name: "바로 그리기" });
    expect(primaryCta.getAttribute("data-primary-decision")).toBe("start-draw");
    expect(container.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);

    // 템플릿·크기·추가 형식·세부 옵션은 닫힌 단일 깊이 <details>("직접 고르기") 안에 수납한다.
    const customOptions = screen.getByTestId("studio-new-custom-options") as HTMLDetailsElement;
    expect(customOptions.open).toBe(false);
    expect(within(customOptions).getByText("직접 고르기")).toBeTruthy();
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("형식 카드를 고른 뒤 바로 그리기를 누르면 해당 형식으로 작품을 만들고 편집기로 간다", async () => {
    show();
    const cuttoonCard = screen.getByRole("button", { name: /^4컷 SNS /u });
    fireEvent.click(cuttoonCard);
    expect(cuttoonCard.getAttribute("aria-pressed")).toBe("true");
    // 카드 선택만으로는 작품을 미리 만들지 않는다.
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "바로 그리기" }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/studio\/p\/.*format=cuttoon/u));
    const projects = readStudioProjectLibrary(window.localStorage).projects;
    expect(projects).toHaveLength(1);
    expect(readStudioProjectDocuments(window.localStorage, projects[0]!.id).documents[0]).toMatchObject({
      width: 1080,
      height: 1080,
      pageCount: 4,
    });
  });

  it("바로 그리기를 두 번 연달아 눌러도 작품을 하나만 만든다", async () => {
    show();
    const drawButton = screen.getByRole("button", { name: "바로 그리기" });
    fireEvent.click(drawButton);
    fireEvent.click(drawButton);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/studio\/p\//u));
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1);
  });

  it("직접 고르기에서 추가 형식·템플릿·사용자 크기와 세부 이동 링크를 제공한다", async () => {
    show();
    const customOptions = screen.getByTestId("studio-new-custom-options") as HTMLDetailsElement;
    customOptions.open = true;
    fireEvent(customOptions, new Event("toggle"));

    expect(within(customOptions).getByRole("link", { name: "세부 설정 열기" }).getAttribute("href")).toBe(
      "/studio/new?mode=custom&format=vertical-webtoon",
    );
    expect(within(customOptions).getByRole("link", { name: "템플릿" }).getAttribute("href")).toBe("/studio/templates");
    expect(within(customOptions).getByRole("link", { name: "파일 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(within(customOptions).getByRole("link", { name: "시작 방법" }).getAttribute("href")).toBe("/create");

    fireEvent.click(within(customOptions).getByRole("button", { name: /일러스트/u }));
    fireEvent.change(within(customOptions).getByLabelText("너비(px)"), { target: { value: "1440" } });
    expect(within(customOptions).getByRole("link", { name: "세부 설정 열기" }).getAttribute("href")).toBe(
      "/studio/new?mode=custom&format=illustration&width=1440&height=2560",
    );
    fireEvent.click(screen.getByRole("button", { name: "바로 그리기" }));

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toMatch(/^\/studio\/p\/.*format=illustration/u),
    );
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(readStudioProjectDocuments(window.localStorage, project.id).documents[0]).toMatchObject({
      width: 1440,
      height: 2560,
    });
  });

  it("고른 형식·템플릿·유효한 사용자 크기를 세부 설정 열기 링크로 끝까지 이어 준다", async () => {
    const { container } = show();
    fireEvent.click(screen.getByRole("button", { name: /^4컷 SNS /u }));
    const customOptions = screen.getByTestId("studio-new-custom-options") as HTMLDetailsElement;
    customOptions.open = true;
    fireEvent(customOptions, new Event("toggle"));
    fireEvent.change(within(customOptions).getByLabelText("템플릿"), { target: { value: "cuttoon-portrait-8" } });
    fireEvent.change(within(customOptions).getByLabelText("너비(px)"), { target: { value: "1200" } });
    fireEvent.click(within(customOptions).getByRole("link", { name: "세부 설정 열기" }));

    expect(await screen.findByRole("link", { name: /시작 방법 다시 고르기/u })).toBeTruthy();
    expect(container.querySelector('[data-studio-create-format="cuttoon"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLSelectElement>("시작 템플릿").value).toBe("cuttoon-portrait-8");
    expect(screen.getByLabelText<HTMLInputElement>("너비(px)").value).toBe("1200");
    expect(screen.getByLabelText<HTMLInputElement>("높이(px)").value).toBe("1350");
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);

    fireEvent.click(screen.getByTestId("studio-create-direct-start"));
    await waitFor(() => expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1));
    const project = readStudioProjectLibrary(window.localStorage).projects[0]!;
    expect(readStudioProjectDocuments(window.localStorage, project.id).documents[0]).toMatchObject({
      width: 1200,
      height: 1350,
      pageCount: 8,
    });
  });

  it("유효하지 않은 크기를 입력했을 때는 세부 설정 열기가 잘못된 크기를 넘기지 않고 템플릿 기본 크기로 복구한다", async () => {
    const { container } = show();
    fireEvent.click(screen.getByRole("button", { name: /^4컷 SNS /u }));
    const customOptions = screen.getByTestId("studio-new-custom-options") as HTMLDetailsElement;
    customOptions.open = true;
    fireEvent(customOptions, new Event("toggle"));
    fireEvent.change(within(customOptions).getByLabelText("템플릿"), { target: { value: "cuttoon-portrait-8" } });
    fireEvent.change(within(customOptions).getByLabelText("너비(px)"), { target: { value: "0" } });
    fireEvent.change(within(customOptions).getByLabelText("높이(px)"), { target: { value: "1600" } });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "바로 그리기" }).disabled).toBe(true);

    const detailHref = within(customOptions).getByRole("link", { name: "세부 설정 열기" }).getAttribute("href");
    expect(detailHref).toBe("/studio/new?mode=custom&format=cuttoon&template=cuttoon-portrait-8");
    fireEvent.click(within(customOptions).getByRole("link", { name: "세부 설정 열기" }));

    expect(await screen.findByRole("link", { name: /시작 방법 다시 고르기/u })).toBeTruthy();
    expect(container.querySelector('[data-studio-create-format="cuttoon"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLSelectElement>("시작 템플릿").value).toBe("cuttoon-portrait-8");
    expect(screen.getByLabelText<HTMLInputElement>("너비(px)").value).toBe("1080");
    expect(screen.getByLabelText<HTMLInputElement>("높이(px)").value).toBe("1350");
  });

  it("저장 실패 시 이동하지 않고 저장 없이 그리기 경로를 안내한다", () => {
    show();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked storage", "QuotaExceededError");
    });
    fireEvent.click(screen.getByRole("button", { name: "바로 그리기" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("저장 공간을 확인해 주세요");
    expect(within(alert).getByRole("link", { name: "저장 없이 그리기" }).getAttribute("href")).toBe("/studio/canvas");
  });

  it("직접 정하기 주소는 기존 세 단계 양식을 그대로 연다", () => {
    show("/studio/new?mode=custom");
    expect(screen.queryByRole("group", { name: "형식" })).toBeNull();
    expect(screen.getByRole("link", { name: /시작 방법 다시 고르기/u })).toBeTruthy();
  });

  it("영어 화면에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = show();
    expect(screen.getByRole("heading", { level: 1, name: "What will you draw?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start drawing" })).toBeTruthy();
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    for (const shape of within(screen.getByRole("group", { name: "Format" })).getAllByRole("button")) {
      expect(shape.getAttribute("aria-label")).not.toMatch(/[가-힣]/u);
    }
  });
});
