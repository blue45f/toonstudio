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
  it("바로가기 네 개가 초점을 받을 수 있는 실제 섹션 제목을 가리킨다", () => {
    renderPage();
    const jumps = within(screen.getByRole("navigation", { name: "이 페이지 바로가기" })).getAllByRole("link");
    expect(jumps).toHaveLength(4);
    for (const link of jumps) {
      const target = document.querySelector(link.getAttribute("href") ?? "");
      expect(target?.tagName).toBe("H2");
      expect(target?.getAttribute("tabindex")).toBe("-1");
    }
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
    expect(within(screen.getByRole("list", { name: "소개 영상" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/product-tour", "/brand-film"]);
  });

  it("다섯 기능 탭을 반복 전환해도 해당 작업공간 연결과 해요체 어투를 보존한다", () => {
    renderPage();
    const tabs = within(screen.getByRole("tablist", { name: "핵심 기능" }));
    const expected = [["3D", "3D 캐릭터 열기", "/studio/assets/characters/new"], ["협업", "연재 관리 열기", "/production"], ["가상 스튜디오", "가상 스튜디오 입장", "/studio/space"], ["AI 보조", "AI 도구 보기", "/studio/ai-lab"], ["드로잉", "캔버스 열기", "/studio/canvas"]] as const;
    for (const [tab, label, href] of expected) {
      fireEvent.click(tabs.getByRole("tab", { name: tab }));
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
      expect(tabs.getByRole("tab", { name: tab }).getAttribute("aria-selected")).toBe("true");
      expect(document.body.textContent ?? "").not.toMatch(/다룹니다|연결합니다|작업합니다|결정합니다/u);
    }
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

  it("창작 세계 쇼케이스(srcSet)·3D 탭 아트워크·5단계 컬러 파이프라인·3D 역할 아이콘을 연결한다", () => {
    renderPage();
    const worldStage = screen.getByTestId("about-creation-world-stage");
    const worldImg = worldStage.querySelector('img[src="/brand/atelier-20260927/creation-world.webp"]');
    expect(worldImg).toBeTruthy();
    expect(worldImg?.getAttribute("srcset")).toContain("creation-world-960.webp");

    const tabs = within(screen.getByRole("tablist", { name: "핵심 기능" }));
    fireEvent.click(tabs.getByRole("tab", { name: "3D" }));
    expect(document.querySelector('img[src="/brand/feature-captures/character-workbench.webp"]')).toBeTruthy();

    const pipeline = screen.getByTestId("about-workflow-pipeline");
    expect(pipeline.querySelectorAll("img[src^='/brand/toonstudio-premium-icons/']")).toHaveLength(5);
    const roles = screen.getByTestId("about-audience-role-grid");
    expect(roles.querySelectorAll("img[src^='/brand/toonstudio-premium-icons/']")).toHaveLength(5);

    const bridge = screen.getByTestId("about-collab-proof-bridge");
    expect(bridge.querySelector('a[href="/compare/studio#ai-collab-compare"]')).toBeTruthy();
    expect(bridge.querySelector('a[href="/production#team-pilot-demand"]')).toBeTruthy();
  });
});

describe("핵심 기능의 실제 화면 캡처", () => {
  it.each([
    ["3D", "character-workbench.webp", /모델.*포즈 조절/u],
    ["가상 스튜디오", "virtual-studio-lobby.webp", /2D 가상 스튜디오 로비.*초대/u],
  ] as const)("%s는 실제 도구가 담긴 샘플 화면을 설명과 함께 표시한다", (tab, file, alt) => {
    renderPage();
    fireEvent.click(within(screen.getByRole("tablist", { name: "핵심 기능" })).getByRole("tab", { name: tab }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("img", { name: alt }).getAttribute("src"))
      .toBe(`/brand/feature-captures/${file}`);
    expect(within(panel).getByText("실제 작업 화면 · 기본 샘플")).toBeTruthy();
  });
});
