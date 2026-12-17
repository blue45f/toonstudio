// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AboutPage } from "./AboutPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

function renderPage() {
  return render(<MemoryRouter initialEntries={["/about"]}><AboutPage /></MemoryRouter>);
}

describe("서비스 소개의 반응형 안내 동선", () => {
  it("네 장면 칸이 그리기·이어 만들기·연재·배우기 작업 화면으로 바로 이어진다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "툰스튜디오" })).toBeTruthy();
    const scenes = within(screen.getByRole("group", { name: "네 장면" })).getAllByRole("link");
    expect(scenes.map((link) => link.getAttribute("href"))).toEqual(["/studio/canvas", "/production", "/studio/publish", "/learn"]);
  });

  it("연재 예시에서 회차별로 그림과 할 일을 바꾸고 원고를 보낼 곳은 바꾸지 않는다", () => {
    const { container } = renderPage();
    const demo = screen.getByRole("figure", { name: /갈매기가 훔친 원고/u });
    const episodes = within(demo).getAllByRole("button");
    const link = container.querySelector('a[href="/create"]');
    expect(link).toBeTruthy();
    expect(episodes.map((item) => item.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(within(demo).getByRole("status").textContent).toContain("금요일 마감");
    for (const [index, art, due] of [[2, "storyboard", "다음 주"], [0, "sunset", "공개 전"], [1, "chase", "금요일 마감"]] as const) {
      const button = episodes[index];
      if (!button) throw new Error("회차가 없습니다.");
      fireEvent.click(button);
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(demo.querySelectorAll("img")).toHaveLength(1);
      expect(demo.querySelector("img")?.getAttribute("src")).toBe(`/brand/ink-tide/${art}-small.jpg`);
      expect(document.getElementById(button.getAttribute("aria-controls") ?? "")?.textContent).toContain(due);
    }
    const img = demo.querySelector("img");
    if (!img) throw new Error("예시 원화가 없습니다.");
    fireEvent.error(img);
    expect(demo.querySelector("img")).toBeNull();
    expect(within(demo).getByText("금요일 마감")).toBeTruthy();
    expect(container.querySelector('a[href="/create"]')).toBe(link);
  });

  it("기획부터 출고·독자 발견까지 다섯 단계와 역할별 진입점을 빠짐없이 유지한다", () => {
    renderPage();
    const steps = within(screen.getByRole("list", { name: "작품이 지나는 다섯 단계" })).getAllByRole("link");
    expect(steps.map((link) => link.getAttribute("href"))).toEqual(["/story-lab", "/studio/bg3d", "/create", "/production", "/studio/publish"]);
    expect(screen.getByRole("list", { name: "작품이 지나는 다섯 단계" }).tagName).toBe("OL");
    const roleLinks = within(screen.getByRole("list", { name: "역할별 시작점" })).getAllByRole("link");
    expect(roleLinks).toHaveLength(5);
    expect(roleLinks.map((link) => link.getAttribute("href"))).toContain("/discover");
    const pillarLinks = within(screen.getByRole("list", { name: "툰스튜디오 5대 기둥" })).getAllByRole("link");
    expect(pillarLinks.map((link) => link.getAttribute("href"))).toEqual(["/studio", "/studio/bg3d", "/market", "/production", "/discover"]);
    const films = document.querySelector('[aria-label="소개 영상"]');
    expect([...(films?.querySelectorAll("a") ?? [])].map((link) => link.getAttribute("href"))).toEqual(["/product-tour", "/brand-film"]);
  });

  it("다섯 핵심 기능 칸과 이어 열기 링크가 작업공간 연결과 해요체 어투를 보존한다", () => {
    renderPage();
    const features = document.querySelector('[aria-label="핵심 기능"]');
    expect([...(features?.querySelectorAll("a") ?? [])].map((link) => link.getAttribute("href"))).toEqual(["/studio/canvas", "/studio/assets/characters/new", "/production", "/studio/space", "/studio/ai-lab"]);
    const followUps = within(screen.getByRole("list", { name: "기능 이어서 열기" })).getAllByRole("link");
    expect(followUps.map((link) => link.getAttribute("href"))).toEqual(["/studio/comic", "/studio/bg3d", "/production/projects/sample-project/overview", "/collaborate", "/about/principles"]);
    expect(document.body.textContent ?? "").not.toMatch(/다룹니다|연결합니다|작업합니다|결정합니다/u);
  });

  it("보조 자료는 기본 닫힌 네이티브 펼침 안에 기존 링크 열한 개를 보존한다", () => {
    const { container } = renderPage();
    const details = container.querySelector("details.about-overview__resources");
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toContain("더 알아보기");
    expect(details?.querySelectorAll("a")).toHaveLength(11);
    expect(details?.querySelector('a[href="/help"]')).toBeTruthy();
    expect(details?.querySelector('a[href="/ir"]')).toBeTruthy();
  });

  it("3D 기능 아트워크와 협업 비교·파일럿 연결을 자세히 펼침 안에 둔다", () => {
    renderPage();
    expect(document.querySelector('img[src="/assets/site-experience/site-art-v1/cards/nb-spatial-stage-640.webp"]')).toBeTruthy();
    const bridge = screen.getByTestId("about-collab-proof-bridge");
    expect(bridge.closest("details")?.querySelector("summary")?.textContent).toContain("자세히");
    expect(bridge.querySelector('a[href="/compare/studio#ai-collab-compare"]')).toBeTruthy();
    expect(bridge.querySelector('a[href="/production#team-pilot-demand"]')).toBeTruthy();
  });
});
