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

/** 지금 도구가 적힌 이름표를 열어 그림판에서 도구를 고른다. */
function pickTool(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /핵심 기능$/u }), { key: "Enter" });
  const items = screen.getAllByRole("menuitemcheckbox");
  expect(items).toHaveLength(5);
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}
function toolPanel() {
  const panel = document.querySelector<HTMLElement>("[data-about-feature]");
  if (!panel) throw new Error("기능 화면이 없습니다.");
  return panel;
}

describe("서비스 소개의 반응형 안내 동선", () => {
  it("바로가기 네 개가 초점을 받을 수 있는 실제 섹션 제목을 가리킨다", () => {
    renderPage();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const jumps = screen.getAllByRole("menuitem").filter((item) => item.getAttribute("href")?.startsWith("#"));
    expect(jumps).toHaveLength(4);
    for (const link of jumps) {
      const target = document.querySelector(link.getAttribute("href") ?? "");
      expect(target?.tagName).toBe("H2");
      expect(target?.getAttribute("tabindex")).toBe("-1");
    }
  });

  it("다른 소개 화면으로 가는 길은 더보기 한 곳에 모여 있다", () => {
    const { container } = renderPage();
    expect(container.querySelector(".scene-head__corner")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const href = (name: string) => screen.getByRole("menuitem", { name }).getAttribute("href");
    expect(href("웹툰 제작 과정")).toBe("/about/workflow");
    expect(href("기술과 신뢰")).toBe("/about/technology");
    expect(href("제품 원칙")).toBe("/about/principles");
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
    expect(steps.map((link) => link.textContent)).toEqual(["1 기획", "2 3D", "3 작화", "4 검수", "5 출고"]);
    // 줄인 설명은 화면 낭독기 이름에 남는다.
    expect(steps.map((link) => link.getAttribute("aria-label"))).toEqual([
      "1 기획. 기획·콘티: 인물·시놉시스·콘티", "2 3D. 3D·소재·리서치: 3D 배경·포즈·소재", "3 작화. 작화·채색·식자: 컷·선화·채색·말풍선",
      "4 검수. 검수·연재 협업: 회차 마감·핀 수정", "5 출고. 출고·독자 발견: 플랫폼 출고·독자 발견",
    ]);
    const roleLinks = within(screen.getByRole("list", { name: "역할별 시작점" })).getAllByRole("link");
    expect(roleLinks).toHaveLength(5);
    expect(roleLinks.map((link) => link.getAttribute("href"))).toEqual(["/story-lab", "/create", "/production", "/learn", "/discover"]);
    expect(roleLinks.map((link) => link.textContent)).toEqual(["스토리 작가", "1인 작가", "제작팀", "입문자", "독자"]);
    const pillarLinks = within(screen.getByRole("group", { name: "툰스튜디오 5대 기둥" })).getAllByRole("link");
    expect(pillarLinks.map((link) => link.getAttribute("href"))).toEqual(["/studio", "/studio/bg3d", "/market", "/production", "/discover"]);
    expect(within(screen.getByRole("group", { name: "소개 영상" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/product-tour", "/brand-film"]);
  });

  it("다섯 기능을 반복 전환해도 해당 작업공간 연결과 해요체 어투를 보존한다", () => {
    renderPage();
    const expected = [["3D", "3D 캐릭터 열기", "/studio/assets/characters/new"], ["협업", "연재 관리 열기", "/production"], ["가상 스튜디오", "가상 스튜디오 입장", "/studio/space"], ["AI 보조", "AI 도구 보기", "/studio/ai-lab"], ["드로잉", "캔버스 열기", "/studio/canvas"]] as const;
    for (const [tab, label, href] of expected) {
      pickTool(tab);
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
      expect(screen.getByRole("button", { name: /핵심 기능$/u }).textContent).toBe(tab);
      expect(document.body.textContent ?? "").not.toMatch(/다룹니다|연결합니다|작업합니다|결정합니다/u);
    }
  });

  it("도구마다 할 일은 하나만 두고, 곁가지 작업공간과 설명은 더보기와 안내 단추에 남긴다", () => {
    const { container } = renderPage();
    const panel = toolPanel();
    expect(within(panel).getAllByRole("link")).toHaveLength(1);
    expect(within(panel).queryByText("브러시·레이어·선택·보정")).toBeNull();
    const guide = container.querySelector("[data-page-extras-panel]");
    for (const text of ["브러시·레이어·선택·보정", "카메라 앵글로 구도 고정", "컷 위 직접 수정 핀", "근접 음성·채팅 대화", "모든 결과 수동 승인 적용"]) {
      expect(guide?.textContent, text).toContain(text);
    }
    fireEvent.keyDown(within(panel).getByRole("button", { name: "다른 도구" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["컷툰 편집기", "/studio/comic"], ["3D 배경", "/studio/bg3d"], ["샘플 프로젝트 체험", "/production/projects/sample-project/overview"],
      ["함께할 사람 찾기", "/collaborate"], ["AI 원칙 보기", "/about/principles"],
    ]);
  });

  it("역할을 담은 주소로 오면 그 역할 타일에만 표시한다", () => {
    render(<MemoryRouter initialEntries={["/about?role=/learn"]}><AboutPage /></MemoryRouter>);
    const marked = Array.from(screen.getByTestId("about-audience-role-grid").querySelectorAll(".picture-tile__check"));
    expect(marked.map((mark) => mark.closest("a")?.getAttribute("href"))).toEqual(["/learn"]);
  });

  it("보조 자료는 기본 닫힌 네이티브 펼침 안에 기존 링크 열한 개를 보존한다", () => {
    const { container } = renderPage();
    // 비교와 파일럿, 둘러보는 순서까지 접기 하나로 모이고, 밖에는 다음 걸음 하나만 남는다.
    expect(container.querySelectorAll("details")).toHaveLength(1);
    const details = container.querySelector("details.about-overview__resources");
    expect(details?.querySelector('[data-service-flow="about"] a[href="/product-tour"]')).toBeTruthy();
    const next = Array.from(document.getElementById("about-start-title")?.closest("section")?.querySelectorAll("a") ?? [])
      .filter((link) => !link.closest("details"));
    expect(next.map((link) => link.getAttribute("href"))).toEqual(["/about/studio"]);
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toContain("더 알아보기");
    expect(details?.querySelectorAll(".about-overview__resource-links a")).toHaveLength(11);
    expect(details?.querySelector('a[href="/help"]')).toBeTruthy();
    expect(details?.querySelector('a[href="/ir"]')).toBeTruthy();
  });

  it("창작 세계 쇼케이스(srcSet)·3D 탭 아트워크·5단계 장면 그림·역할 그림을 연결한다", () => {
    renderPage();
    const worldStage = screen.getByTestId("about-creation-world-stage");
    const worldImg = worldStage.querySelector('img[src="/brand/atelier-20260927/creation-world.webp"]');
    expect(worldImg).toBeTruthy();
    expect(worldImg?.getAttribute("srcset")).toContain("creation-world-960.webp");

    pickTool("3D");
    expect(document.querySelector('img[src="/brand/feature-captures/character-workbench.webp"]')).toBeTruthy();

    const pipeline = screen.getByTestId("about-workflow-pipeline");
    expect(pipeline.querySelectorAll("img[src^='/brand/ink-tide/scenes/']")).toHaveLength(5);
    const roles = screen.getByTestId("about-audience-role-grid");
    expect(Array.from(roles.querySelectorAll("img"), (img) => img.getAttribute("src")?.replace(/-small(?=\.webp$)/u, ""))).toEqual([
      "/brand/ink-tide/jobs/story.webp", "/brand/ink-tide/jobs/line.webp", "/brand/ink-tide/jobs/manage.webp",
      "/brand/ink-tide/scenes/lesson.webp", "/brand/ink-tide/scenes/pile.webp",
    ]);
    expect(document.querySelector("img[src*='premium-icons'], img[src*='-poster']")).toBeNull();

    const bridge = screen.getByTestId("about-collab-proof-bridge");
    expect(bridge.querySelector('a[href="/compare/studio#ai-collab-compare"]')).toBeTruthy();
    expect(bridge.querySelector('a[href="/production#team-pilot-demand"]')).toBeTruthy();
  });

  it("아틀리에 3카드와 3단계 변환 시각 띠에 기존 WebP 이미지·오류 폴백을 연결하고 중첩 접기를 두지 않는다", () => {
    const { container } = renderPage();
    const trio = screen.getByTestId("about-atelier-story-trio");
    const trioImgs = [...trio.querySelectorAll("img")];
    expect(trioImgs.map((img) => img.getAttribute("src"))).toEqual([
      "/brand/atelier-editorial/about-manuscript-start.webp",
      "/brand/atelier-editorial/about-manuscript-story.webp",
      "/brand/atelier-editorial/about-manuscript-together.webp",
    ]);
    for (const img of trioImgs) {
      expect(img.getAttribute("width")).toBe("1280");
      expect(img.getAttribute("height")).toBe("720");
      expect(img.className).toContain("object-cover");
    }
    fireEvent.error(trioImgs[0]!);
    expect(trio.querySelectorAll("img")).toHaveLength(2);
    expect(trio.textContent).toContain("첫 획을 가볍게");

    const transform = screen.getByTestId("about-pipeline-transform-visual");
    const transformImg = transform.querySelector(
      'img[src="/brand/atelier-editorial/pipeline-three-stage-transform.webp"]',
    );
    expect(transformImg).toBeTruthy();
    expect(transformImg?.getAttribute("width")).toBe("960");
    expect(transformImg?.getAttribute("height")).toBe("536");
    fireEvent.error(transformImg!);
    expect(transform.querySelector("img")).toBeNull();

    expect(container.querySelector("details details")).toBeNull();
  });
});

describe("핵심 기능의 실제 화면 캡처", () => {
  it.each([
    ["3D", "character-workbench.webp", /모델.*포즈 조절/u],
    ["가상 스튜디오", "virtual-studio-lobby.webp", /2D 가상 스튜디오 로비.*초대/u],
  ] as const)("%s는 실제 도구가 담긴 샘플 화면을 설명과 함께 표시한다", (tab, file, alt) => {
    renderPage();
    pickTool(tab);
    const panel = toolPanel();
    expect(within(panel).getByRole("img", { name: alt }).getAttribute("src"))
      .toBe(`/brand/feature-captures/${file}`);
    expect(within(panel).getByText("실제 작업 화면 · 기본 샘플")).toBeTruthy();
  });
});
