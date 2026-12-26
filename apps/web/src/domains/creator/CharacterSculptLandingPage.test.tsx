// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { probeCharacterShaperWebGl } from "./character-platform/sculpt-workspace/character-sculpt-entry";
import { CharacterShaperLandingPage } from "./CharacterSculptLandingPage";

import { sceneMedia } from "@/shared/components/scene/scene-media";
import { useI18n } from "@/shared/lib/i18n";

const SLOT_LABELS = [
  "얼굴형",
  "눈",
  "눈동자",
  "코",
  "입",
  "귀",
  "헤어",
  "체형",
  "상의",
  "하의",
  "신발",
  "액세서리",
  "표정",
  "포즈",
  "손 포즈",
];

vi.mock("./character-platform/sculpt-workspace/character-sculpt-entry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./character-platform/sculpt-workspace/character-sculpt-entry")>()),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPage(initialEntry = "/studio/assets/characters/new?guide=1") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/studio/assets/characters/new" element={<CharacterShaperLandingPage />} />
        <Route path="/studio/character" element={<div aria-label="원고 캐릭터 편집기" role="dialog" />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

function guideTab(name: string) {
  return screen.getByRole("tab", { name });
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  document.head.innerHTML = `
    <meta name="description" content="기본 설명">
    <link rel="canonical" href="https://www.toonstudio.cloud/">
    <meta property="og:title" content="기본 제목">
    <meta property="og:url" content="https://www.toonstudio.cloud/">
  `;
});

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
  window.location.hash = "";
});

describe("CharacterShaperLandingPage", () => {
  it("opens with the hero headline, one start button and a guide link", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "3D 캐릭터" }),
    ).toBeTruthy();

    // 안내 페이지에서는 WebGL 검사를 거치는 진입 링크 하나를 제공한다.
    expect(screen.queryByRole("link", { name: "스튜디오에서 열기" })).toBeNull();
    // 여는 동작은 주소(?editor=open) 변경이므로 새 탭 열기·주소 복사가 되는 링크다.
    expect(screen.getByRole("link", { name: "샘플로 시작" }).getAttribute("href")).toBe("/studio/assets/characters/new?editor=open");
    // 채운 시작 단추는 머리에 하나뿐이다.
    expect(document.querySelectorAll("[data-character-shaper-start]")).toHaveLength(1);

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "사용 가이드" }).getAttribute("href")).toBe("#how-to");
    expect(screen.getByRole("menuitem", { name: "3D 소재 둘러보기" }).getAttribute("href")).toBe("/market/browse?kind=3d-asset");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByText("CHARACTER SHAPER — PREVIEW")).toBeNull();
    // 그림은 작업대를 그린 삽화라서 실제 화면이라고 부르지 않는다.
    expect(screen.queryByText(/실제 작업 화면/u)).toBeNull();
    expect(screen.getByRole("img", { name: sceneMedia("turntable").ko }).querySelector("img")?.getAttribute("src"))
      .toBe(sceneMedia("turntable").wide.src);
  });

  it("serves the head picture at two sizes and shows no second large picture", () => {
    renderPage();
    const image = screen.getByRole("img", { name: sceneMedia("turntable").ko }).querySelector("img")!;
    const { small, src } = sceneMedia("turntable").wide;
    expect(image.getAttribute("srcset")).toContain(small);
    expect(image.getAttribute("srcset")).toContain(src);
    expect(image.getAttribute("sizes")).toBeTruthy();
    expect(document.querySelector(".studio-character-guide__stage")).toBeNull();
  });

  it("summarizes the whole workflow in three steps before any long text", () => {
    renderPage();

    const steps = screen.getByRole("list", { name: "세 단계로 끝나는 작업 흐름" });
    const items = within(steps).getAllByRole("listitem");
    expect(items.map((item) => item.querySelector("p span:last-child")?.textContent)).toEqual(["고르기", "포즈·그리기", "컷에 넣기"]);
    // 단계마다 그림이 한 장씩 있다.
    expect(items.every((item) => item.querySelectorAll("img").length === 1)).toBe(true);
    // 훑어보는 줄이므로 문장이 아니라 짧은 구절이어야 한다.
    for (const item of items) {
      expect(item.querySelectorAll("p")[1]?.textContent?.length ?? 99).toBeLessThanOrEqual(20);
    }
  });

  it("groups features, how-to, learning and shortcuts into one tab strip that opens on features", () => {
    const { container } = renderPage();

    const guide = container.querySelector<HTMLElement>("#how-to");
    expect(guide).not.toBeNull();
    expect(within(guide!).getByRole("heading", { level: 2, name: "기능과 사용법" })).toBeTruthy();

    const tabs = within(guide!).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["핵심 기능", "사용법", "학습", "조작법"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    for (const tab of tabs) {
      const panel = container.querySelector(`#${tab.getAttribute("aria-controls")}`);
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
      expect((panel as HTMLElement).hidden).toBe(tab !== tabs[0]);
    }
    // 소개 단계에서는 기능 카드만 보이고 다른 설명은 숨겨져 있다.
    expect(screen.getByRole("list", { name: "핵심 기능 네 가지" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "다섯 단계 사용법" })).toBeNull();
  });

  it("names every slot on the four feature cards", () => {
    renderPage();

    const features = screen.getByRole("list", { name: "핵심 기능 네 가지" });
    expect(within(features).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "15개 슬롯 프리셋",
      "모델 위에 직접 드로잉",
      "AI 보조",
      "제작 편의",
    ]);
    for (const slot of SLOT_LABELS) {
      expect(screen.getAllByText(slot, { exact: false }).length, slot).toBeGreaterThan(0);
    }
    // 긴 칩 목록은 중첩 <details> 없이 aria-expanded 버튼으로 접혀 있고 눌러서 연다.
    const toggles = [...features.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
    expect(toggles).toHaveLength(4);
    expect(toggles.every((button) => button.getAttribute("aria-expanded") === "false")).toBe(true);
    expect(features.querySelectorAll("details")).toHaveLength(0);
  });

  it("walks five numbered steps as a fold-out list with a tip each", () => {
    renderPage();

    fireEvent.click(guideTab("사용법"));
    const list = screen.getByRole("list", { name: "다섯 단계 사용법" });
    const steps = within(list).getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    expect(steps[0]?.textContent).toContain("모델 고르기");
    expect(steps[4]?.textContent).toContain("투명 PNG·PSD 출력");
    // 첫 단계만 열려 있고, 중첩 <details> 없이 aria-expanded 버튼으로 제어한다.
    const toggles = [...list.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
    expect(toggles.map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "true",
      "false",
      "false",
      "false",
      "false",
    ]);
    expect(list.querySelectorAll("details")).toHaveLength(0);
    expect(within(list).getAllByText("팁")).toHaveLength(5);
  });

  it("moves between tabs with the arrow keys and keeps focus on the selected tab", () => {
    renderPage();

    const features = guideTab("핵심 기능");
    features.focus();
    fireEvent.keyDown(features, { key: "ArrowRight" });
    expect(guideTab("사용법").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(guideTab("사용법"));
    expect(guideTab("사용법").tabIndex).toBe(0);
    expect(guideTab("핵심 기능").tabIndex).toBe(-1);

    fireEvent.keyDown(guideTab("사용법"), { key: "End" });
    expect(guideTab("조작법").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(guideTab("조작법"), { key: "ArrowRight" });
    expect(guideTab("핵심 기능").getAttribute("aria-selected")).toBe("true");
  });

  it("opens the how-to tab when the guide anchor is requested", () => {
    window.location.hash = "#how-to";
    renderPage();
    expect(guideTab("사용법").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("list", { name: "다섯 단계 사용법" })).toBeTruthy();

    // 이미 열린 페이지에서 "사용 가이드"를 눌러도 같은 탭으로 옮겨 간다.
    cleanup();
    window.location.hash = "";
    renderPage();
    expect(guideTab("핵심 기능").getAttribute("aria-selected")).toBe("true");
    window.location.hash = "#how-to";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(guideTab("사용법").getAttribute("aria-selected")).toBe("true");
  });

  it("lists the four touch gestures and the shortcuts as pairs without a wide table", () => {
    const { container } = renderPage();

    fireEvent.click(guideTab("조작법"));
    const shortcuts = container.querySelector<HTMLElement>("[data-character-shaper-shortcuts]");
    expect(shortcuts).not.toBeNull();
    expect(within(shortcuts!).queryByRole("table")).toBeNull();
    // 모바일 조작 가이드: 편집기 첫 사용 안내와 같은 네 가지 제스처.
    const gestures = within(shortcuts!.querySelector<HTMLElement>("[data-character-shaper-gestures]")!).getAllByRole("listitem");
    expect(gestures.map((item) => item.querySelector("span.block")?.textContent)).toEqual([
      "한 손가락으로 끌기",
      "두 손가락 벌리기·오므리기",
      "아래 카테고리를 고르고 카드 누르기",
      "버튼 길게 누르기",
    ]);
    for (const key of ["1", "0", "⌘Z", "⇧⌘Z", "T", "B", "Esc"]) {
      expect(within(shortcuts!).getByText(key, { selector: "kbd" }), key).toBeTruthy();
    }
    for (const action of ["슬롯 이동", "되돌리기", "다시 실행", "턴테이블", "표면 드로잉", "닫기"]) {
      expect(within(shortcuts!).getByText(action), action).toBeTruthy();
    }
  });

  it("states the honest capability boundaries and answers four questions in fold-outs", () => {
    const { container } = renderPage();

    expect(screen.getByRole("heading", { level: 2, name: "지원 범위와 한계" })).toBeTruthy();
    expect(screen.getAllByText(/VRM 0\.x/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/shape key/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MediaPipe/).length).toBeGreaterThan(0);
    expect(screen.getByText(/기기 보관이 확인된 작업/)).toBeTruthy();
    expect(screen.queryByText(/SQLite\/OPFS/)).toBeNull();
    expect(screen.getAllByText(/권한에 동의한 뒤에만/).length).toBeGreaterThan(0);

    const faq = container.querySelector<HTMLElement>("[data-character-shaper-faq]");
    expect(faq?.querySelectorAll("button[aria-expanded]")).toHaveLength(4);
    expect(faq?.querySelectorAll("details")).toHaveLength(0);
    const scope = container.querySelector<HTMLElement>("[data-character-shaper-scope]");
    expect(scope?.querySelectorAll("button[aria-expanded]")).toHaveLength(6);
    expect(scope?.querySelectorAll("details")).toHaveLength(0);
    // 바깥 <details> 아래 중첩 <details>는 0건이다.
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    // 한계는 접어 둬도 제목에 드러난다.
    expect(scope?.textContent).toContain("얼굴 프리셋은 모델에 따라");
    expect(scope?.textContent).toContain("저장 위치 확인");
    for (const item of container.querySelectorAll("details > summary")) {
      expect(item.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it("mounts the 3D learning center with four tutorial tracks inside the learn tab", () => {
    const { container } = renderPage();

    fireEvent.click(guideTab("학습"));
    const learnCenter = container.querySelector("#learn-center");
    expect(learnCenter).not.toBeNull();
    expect(within(learnCenter as HTMLElement).getAllByRole("tab")).toHaveLength(4);
    // 기본 트랙(프리셋 활용)의 "바로 해보기"는 랜딩으로 되돌아오지 않고 편집기를 바로 연다.
    const cta = within(learnCenter as HTMLElement).getByRole("link", { name: "바로 해보기 — 캐릭터 작업실 열기" });
    expect(cta.getAttribute("href")).toBe("/studio/assets/characters/new?editor=open");
  });

  it("renders role cards on the asset entry without auto-redirecting, then opens the character editor on 1-click", async () => {
    renderPage("/studio/assets/characters/new");
    expect(screen.getByRole("link", { name: /^3D 캐릭터 얼굴·헤어·의상/u })).toBeTruthy();
    expect(screen.getByText(/관절 포저/u)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "샘플로 시작" }));
    expect(await screen.findByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/studio/character");
  });

  it("3D 캐릭터 역할 카드로 열 때도 작품과 페이지를 유지한다", async () => {
    renderPage("/studio/assets/characters/new?id=work-1&page=page-4");
    fireEvent.click(screen.getByRole("link", { name: /^3D 캐릭터 얼굴·헤어·의상/u }));
    expect(await screen.findByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/studio/character?id=work-1&page=page-4");
  });

  it("관절 포저로 이동해도 원고와 페이지, 언어를 유지하고 안내용 설정은 넘기지 않는다", () => {
    renderPage("/studio/assets/characters/new?guide=1&id=story&page=p5&language=en&section=how-to#how-to");
    expect(screen.getByRole("link", { name: /관절 포저/u }).getAttribute("href"))
      .toBe("/studio/poser?id=story&page=p5&language=en");
  });

  it("opens the same canvas when creating from the guide", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: "샘플로 시작" }));
    expect(await screen.findByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/studio/character");
  });

  it("opens the guide directly via ?guide=1 without auto-opening the editor", () => {
    renderPage("/studio/assets/characters/new?guide=1");
    expect(screen.queryByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeNull();
    expect(document.querySelector(".studio-character-guide__stage-dots")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "3D 캐릭터" })).toBeTruthy();
  });

  it("preserves work context when an old editor link opens on the canvas", async () => {
    renderPage("/studio/assets/characters/new?editor=open&id=work-1&ref=seminar");
    expect(await screen.findByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/studio/character?id=work-1&ref=seminar");
  });

  it("explains a missing WebGL context instead of opening a broken editor", () => {
    vi.mocked(probeCharacterShaperWebGl).mockReturnValueOnce("unsupported");
    renderPage("/studio/assets/characters/new?editor=open");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("3D 편집기를 열 수 없어요");
    expect(alert.textContent).toContain("WebGL");
    expect(screen.queryByRole("dialog", { name: "원고 캐릭터 편집기" })).toBeNull();

    fireEvent.click(within(alert).getByRole("button", { name: "안내 닫기" }));
    expect(screen.getByTestId("location").textContent).toBe("/studio/assets/characters/new");
  });

  it("renders the English copy for every section when the UI language is English", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "3D character" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "A three-step workflow" })).toBeTruthy();
    expect(within(container.querySelector<HTMLElement>("#how-to")!).getAllByRole("tab").map((tab) => tab.textContent))
      .toEqual(["Features", "How to", "Learn", "Controls"]);
    fireEvent.click(screen.getByRole("tab", { name: "Learn" }));
    const learn = container.querySelector<HTMLElement>("#learn-center")!;
    expect(within(learn).getByRole("link", { name: "Try it now — open Character workshop" })).toBeTruthy();
    expect(within(learn).getByText("Change an expression with one card")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Scope and limits" })).toBeTruthy();
  });

  it.each([
    ["en", "ToonStudio", "3D Character Studio", "transparent PNGs and layered PSDs"],
    ["ko", "툰스튜디오", "3D 캐릭터 작업실", "투명 PNG와 레이어 PSD"],
  ] as const)("owns the %s title, description, canonical URL and JSON-LD for /shaper", (lang, brand, pageTitle, descriptionSnippet) => {
    useI18n.setState({ lang });
    renderPage();

    expect(document.title).toBe(`${pageTitle} · ${brand}`);
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toContain(
      descriptionSnippet,
    );
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://www.toonstudio.cloud/studio/assets/characters/new",
    );
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
      `${pageTitle} · ${brand}`,
    );

    const jsonLd = document.head.querySelector('script[type="application/ld+json"]');
    expect(jsonLd).not.toBeNull();
    const parsed = JSON.parse(jsonLd!.textContent ?? "{}") as Record<string, unknown>;
    expect(parsed["@type"]).toBe("WebPage");
    expect(parsed.url).toBe("https://www.toonstudio.cloud/studio/assets/characters/new");
  });
});
