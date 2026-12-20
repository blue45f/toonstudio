// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { PRODUCT_START_DESTINATIONS } from "@/shared/lib/product-identity";

import { CreatorHomeExperience } from "./CreatorHomeExperience";
import { STUDIO_DEPTH_LINKS, STUDIO_REGIONS, STUDIO_SUPPORT_TILES } from "./studio-tour-content";

vi.mock("./use-creator-home-section-navigation", () => ({ useCreatorHomeSectionNavigation: () => undefined }));
vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => false) };
});

const initial = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko", translationBundleRevision: 0 });
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initial.lang, translationBundleRevision: initial.translationBundleRevision });
});

async function renderAt(entry: string) {
  const isIntroduction = entry.toLowerCase().split("#", 1)[0]?.replace(/\/+$/u, "") === "/about/studio";
  if (isIntroduction) {
    // CI에서도 소개 청크의 첫 변환 시간과 화면 렌더링을 따로 기다린다.
    await import("./CreatorStudioIntroduction");
  }
  await act(async () => {
    render(<MemoryRouter initialEntries={[entry]}><CreatorHomeExperience /></MemoryRouter>);
  });
  if (isIntroduction) {
    await screen.findByRole("heading", { level: 1 });
  }
}

const hrefs = (root: ParentNode) => [...root.querySelectorAll("a")].map((link) => link.getAttribute("href"));

describe("/about/studio 소개 서사", () => {
  it.each(["/about/studio", "/about/studio/", "/ABOUT/STUDIO"])("%s는 소개 서사 루트를 그리고 옛 래퍼 클래스를 쓰지 않는다", async (entry) => {
    await renderAt(entry);
    const root = document.querySelector('[data-home-view="introduction"]');
    expect(root).not.toBeNull();
    expect(root?.classList.contains("creator-experience")).toBe(false);
    expect(root?.classList.contains("creator-flagship")).toBe(false);
    expect(document.querySelector("[data-reference-dashboard]")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("첫 컷부터 연재까지.");
    // 탭으로 나누지 않고 한 번에 읽히는 서사다.
    expect(screen.queryByRole("tablist")).toBeNull();
    // 첫 화면은 한 컷이 일곱 단계로 완성되는 그림 하나와 채운 단추 하나(지금 단계의 도구), ⋯ 하나다.
    const hero = document.querySelector("[data-stage-cut]");
    if (!hero) throw new Error("단계 그림이 필요합니다.");
    expect(hero.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
    expect(hrefs(hero)).toHaveLength(1);
    expect(hero.querySelectorAll("video, figcaption, p")).toHaveLength(0);
    // 나머지 서사는 접힌 '연습·도움' 안에 순서대로 있다.
    const more = document.querySelector("details.stage-cut-more");
    expect(more?.querySelector("summary")?.textContent).toBe("연습·도움");
    expect(more?.querySelector("#creator-start")).not.toBeNull();
    expect(more?.hasAttribute("open")).toBe(false);
  });

  it("서사 섹션이 순서대로 모두 있다: 시작 → 흐름 → 브리지 → 둘러보기 → 지원 → 마감", async () => {
    await renderAt("/about/studio");
    const order = ["creator-start", "creator-flow", "creator-bridge", "creator-tour", "creator-support"];
    for (const id of order) expect(document.getElementById(id)).not.toBeNull();
    for (let index = 1; index < order.length; index += 1) {
      const previous = document.getElementById(order[index - 1] ?? "");
      const next = document.getElementById(order[index] ?? "");
      expect(previous && next && (previous.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    }
    expect(document.getElementById("creator-closing-title")).not.toBeNull();
    // 같은 원고 이야기가 이어지는 여섯 장면.
    expect(document.querySelectorAll("#creator-flow ol > li")).toHaveLength(6);
    const storyLinks = [...document.querySelectorAll<HTMLAnchorElement>("#creator-flow ol > li > a")];
    expect(storyLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/story-lab", "/create?intent=my-story", "/studio",
      "/production/projects/sample-project/review", "/studio/publish", "/production",
    ]);
    for (const link of storyLinks) {
      expect(link.querySelector('.studio-strip__art svg[aria-hidden="true"]')).not.toBeNull();
      expect(link.querySelector("h3")?.textContent?.trim()).toBeTruthy();
      const story = link.getAttribute("aria-describedby");
      expect(document.getElementById(story ?? "")?.textContent?.trim()).toBeTruthy();
    }
    // 기능 브리지 5개는 선 아이콘과 글로만 그린다(생성형 썸네일 없음). 흐름·마감에도 그림·영상이 없다.
    expect(document.querySelectorAll("#creator-bridge li")).toHaveLength(5);
    expect(document.querySelector("#creator-flow")?.textContent).toContain("2화 마감은 금요일!");
    const shortcuts = document.getElementById("creator-bridge");
    expect(shortcuts?.querySelector('a[href="/studio/assets/characters/new"]')?.textContent).toContain("캐릭터 만들기");
    expect(shortcuts?.querySelector('a[href="/production"]')?.textContent).toContain("연재 관리");
    expect(document.querySelectorAll("#creator-bridge img, #creator-flow img, #creator-flow video")).toHaveLength(0);
  });

  it("화면 구성 둘러보기는 서사 아래에 바로 보이고, 번호 버튼·핀·설명이 같은 선택을 따른다", async () => {
    await renderAt("/about/studio");
    const tour = document.querySelector("#creator-tour") as HTMLElement;
    expect(tour).not.toBeNull();
    const group = within(tour).getByRole("group", { name: "작업실 영역 고르기" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(STUDIO_REGIONS.length);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
    const first = STUDIO_REGIONS[0];
    expect(within(tour).getByRole("heading", { level: 3 }).textContent).toBe(first?.ko.title);
    expect(tour.querySelector("article a")?.getAttribute("href")).toBe(first?.href);
    // 각 영역에는 바로 해 볼 한 가지 행동이 붙는다.
    expect(tour.textContent).toContain("먼저 해 보기");
    expect(tour.textContent).toContain(first?.ko.firstStep ?? "");

    // 번호 버튼으로 고르기
    fireEvent.click(buttons[1] as HTMLElement);
    const second = STUDIO_REGIONS[1];
    expect(within(tour).getByRole("heading", { level: 3 }).textContent).toBe(second?.ko.title);
    expect(tour.querySelector("article a")?.getAttribute("href")).toBe(second?.href);
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");

    // 예시 화면의 핀으로 고르기(마우스·터치용 — 키보드는 위 번호 버튼)
    const pins = [...document.querySelectorAll<HTMLButtonElement>(".isw-pin")];
    // 핀은 예시 화면의 배치 순서로 놓이므로 번호는 정렬해서 확인한다.
    expect(pins.map((pin) => pin.textContent).sort()).toEqual(["1", "2", "3", "4", "5"]);
    fireEvent.click(pins.find((pin) => pin.textContent === "3") as HTMLElement);
    expect(within(tour).getByRole("heading", { level: 3 }).textContent).toBe(STUDIO_REGIONS[2]?.ko.title);
    expect(document.querySelectorAll(".isw [data-active]")).toHaveLength(1);
    // 장식 그림은 보조기술에서 숨기고, 핀은 키보드 순서에 넣지 않는다.
    expect(document.querySelector(".isw-window")?.getAttribute("aria-hidden")).toBe("true");
    expect(pins.every((pin) => pin.tabIndex === -1)).toBe(true);
  });

  it("작업실 둘러보기 문서 내려받기 구역이 지원 섹션 뒤에 있다", async () => {
    await renderAt("/about/studio");
    // 내려받기 구역은 별도 청크라서 나타날 때까지 기다린다.
    const download = await screen.findByTestId("studio-tour-download");
    expect(within(download as HTMLElement).getByRole("heading", { name: "작업실 둘러보기를 문서로 내려받기" })).toBeTruthy();
    expect(within(download as HTMLElement).getByRole("button", { name: "PDF로 내려받기" })).toBeTruthy();
    expect(within(download as HTMLElement).getByRole("button", { name: "DOCX로 내려받기" })).toBeTruthy();
    expect(within(download as HTMLElement).getByRole("button", { name: "Markdown으로 내려받기" })).toBeTruthy();
    const support = document.getElementById("creator-support");
    expect(support && download && (support.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  });

  it("바로 시작 섹션은 시작 선택기를 한 번만 그리고 모든 시작점으로 이어진다", async () => {
    await renderAt("/about/studio");
    const nav = document.querySelector("#creator-start .cf-intent-visual-nav");
    expect(nav?.querySelectorAll("a")).toHaveLength(PRODUCT_START_DESTINATIONS.length);
    for (const destination of PRODUCT_START_DESTINATIONS) {
      expect(nav?.querySelector(`a[href="${destination.href}"]`)?.textContent).toContain(destination.label.ko);
    }
    expect(document.querySelectorAll("#creator-toolkit-title")).toHaveLength(1);
    const recent = document.querySelector("#creator-start .cf-intent-recent");
    expect(recent?.querySelector("a")?.getAttribute("href")).toBe("/home");
    expect(recent?.querySelectorAll("a")).toHaveLength(1);
    expect(recent?.textContent).not.toContain("원고 이어 그리기");
  });

  it("재료·협업·도움 섹션은 세 입구와 더 깊이 읽을 소개 페이지를 건다", async () => {
    await renderAt("/about/studio");
    const section = document.querySelector("#creator-support") as HTMLElement;
    expect(section).not.toBeNull();
    expect(hrefs(section)).toEqual([...STUDIO_SUPPORT_TILES.map((tile) => tile.href), ...STUDIO_DEPTH_LINKS.map((link) => link.href)]);
  });

  it.each(["creator-start", "creator-toolkit-title", "creator-desk-title", "creator-support", "creator-faq-title"])(
    "소개 딥링크 #%s는 접힌 연습·도움을 자동으로 펼친다",
    async (target) => {
      await renderAt(`/about/studio#${target}`);
      const details = document.querySelector<HTMLDetailsElement>("details.stage-cut-more");
      expect(details?.open).toBe(true);
      for (const id of ["creator-start", "creator-toolkit-title", "creator-bridge", "creator-process-title", "creator-support-title"]) {
        expect(details?.querySelector(`#${id}`)).not.toBeNull();
      }
    },
  );

  it("끝에서 정본 순서의 이전·다음 소개로 이어진다", async () => {
    await renderAt("/about/studio");
    const pager = screen.getByRole("navigation", { name: "소개 페이지 이어 읽기" });
    expect(pager.querySelector('a[rel="prev"]')?.getAttribute("href")).toBe("/about");
    expect(pager.querySelector('a[rel="next"]')?.getAttribute("href")).toBe("/about/workflow");
  });

  it("영어 선택 시 제목·마감 카피·영역 설명을 영어로 보여 준다", async () => {
    useI18n.setState({ lang: "en" });
    await renderAt("/about/studio");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("From sketch to series.");
    const tour = document.querySelector("#creator-tour") as HTMLElement;
    expect(within(tour).getByRole("heading", { level: 3 }).textContent).toBe(STUDIO_REGIONS[0]?.en.title);
    expect(document.querySelector('[data-home-view="introduction"]')?.getAttribute("lang")).toBe("en");
  });
});

describe("/ 공개 홈", () => {
  it("첫 컷 아래로 장면 컷·해보기·노을이 이어지고 노을의 ⋯에서 서비스 소개로 이어진다", async () => {
    await renderAt("/");
    const root = document.querySelector('[data-home-view="dashboard"]');
    expect(root?.classList.contains("creator-experience")).toBe(true);
    expect(root?.querySelector("[data-reference-dashboard]")).not.toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(root?.querySelectorAll("details")).toHaveLength(0);
    expect([...(root?.querySelectorAll("[data-home-band]") ?? [])].map((band) => band.getAttribute("data-home-band")))
      .toEqual(["hero", "start", "try", "finale"]);
    const more = document.querySelector<HTMLButtonElement>('[data-home-band="finale"] .more-menu__trigger');
    if (!more) throw new Error("노을 컷의 ⋯ 단추가 필요합니다.");
    // 넓은 화면은 목록(포인터 누름), 폰은 시트(클릭)로 열린다. 어느 쪽이든 서비스 소개가 첫 줄이다.
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(more);
    const next = await screen.findByRole("menuitem", { name: "서비스 소개" }).catch(() => screen.getByRole("link", { name: "서비스 소개" }));
    expect((next.closest("a") ?? next).getAttribute("href")).toBe("/about");
    // 홈 체험 접기·광장 스포트라이트는 더 이상 홈에 붙지 않는다.
    expect(document.querySelector(".home-playground")).toBeNull();
    for (const sectionId of ["creator-flow", "creator-principles", "creator-support", "creator-bridge"]) {
      expect(document.getElementById(sectionId)).toBeNull();
    }
  });
});
