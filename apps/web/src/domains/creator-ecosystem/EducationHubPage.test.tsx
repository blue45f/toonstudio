// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { EducationHubPage } from "./EducationHubPage";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/ecosystem/education"]}>
      <EducationHubPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.unstubAllGlobals();
});

describe("교육 허브 페이지", () => {
  it("교육기관 디렉터리를 렌더링한다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "성장 · 교육" })).toBeTruthy();
    expect(screen.getByText("청강문화산업대학교 만화콘텐츠스쿨")).toBeTruthy();
    expect(screen.getByText("MBC C&I AI Multi-contents Creator Academy")).toBeTruthy();
  });

  it("유형 필터를 걸면 해당 유형만 남는다", () => {
    renderPage();
    fireEvent.keyDown(screen.getByRole("button", { name: /교육기관 유형/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "대학 · 학과" }));
    expect(screen.getByRole("button", { name: /교육기관 유형/u }).textContent).toContain("대학 · 학과");
    expect(screen.getByText("청강문화산업대학교 만화콘텐츠스쿨")).toBeTruthy();
    expect(screen.queryByText("서울IT아카데미 홍대 · 웹툰/애니메이션")).toBeNull();
    expect(screen.queryByText("한국만화웹툰아카데미")).toBeNull();
  });

  it("검색 결과가 없으면 빈 상태와 초기화 행동을 보여준다", () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText(/웹툰, 콘티, 취업, AI, 지역 등으로 검색/), {
      target: { value: "그런기관없음" },
    });
    expect(screen.getByText("조건에 맞는 교육기관이 없어요")).toBeTruthy();
    expect(screen.getByTestId("education-hub-telemetry-hud")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "검색 초기화" }));
    expect(screen.getByText("청강문화산업대학교 만화콘텐츠스쿨")).toBeTruthy();
  });

  it("간편↔전문가 표시 밀도 전환 시 텔레메트리 공시를 리마운트 없이 동기화하고 포털 이탈·중첩 details를 막는다", () => {
    renderPage();
    const root = screen.getByTestId("education-hub-root");
    const disclosure = screen.getByTestId("education-hub-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("education-hub-telemetry-hud");
    const searchInput = screen.getByPlaceholderText(/웹툰, 콘티, 취업, AI, 지역 등으로 검색/);

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.className).toContain("group/edu-telemetry");
    expect(disclosure.contains(hud)).toBe(true);
    expect(disclosure.querySelector("[data-surface-telemetry-fold]")).toBeNull();
    expect(root.querySelectorAll("details details")).toHaveLength(0);
    expect(summary?.className).toContain("min-h-11");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("group-open/edu-telemetry:rotate-180");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(searchInput.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 기관 카드 소개 공시는 named group/edu-detail + min-h-11 + ChevronDown 모션 가드를 따른다.
    const cardDetails = root.querySelector("article details");
    expect(cardDetails?.className).toContain("group/edu-detail");
    expect(cardDetails?.querySelector("summary")?.className).toContain("min-h-11");
    expect(cardDetails?.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/edu-detail:rotate-180");
    expect(cardDetails?.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");

    fireEvent.change(searchInput, { target: { value: "웹툰" } });

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("education-hub-telemetry-disclosure")).toBe(disclosure);
    expect(screen.getByTestId("education-hub-telemetry-hud")).toBe(hud);
    expect(disclosure.open).toBe(true);
    expect(disclosure.contains(hud)).toBe(true);
    expect(searchInput).toHaveProperty("value", "웹툰");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(screen.getByTestId("education-hub-telemetry-hud")).toBe(hud);
    expect(disclosure.contains(hud)).toBe(true);
  });

  it("미디어 토글 2종은 활성 시 소프트 강조 스타일을 쓰고 채워진 주요 CTA와 경쟁하지 않는다", () => {
    renderPage();
    const videoToggle = screen.getByTestId("education-hub-video-toggle");
    const audioToggle = screen.getByTestId("education-hub-guide-audio-toggle");

    fireEvent.click(videoToggle);
    expect(videoToggle.getAttribute("aria-pressed")).toBe("true");
    expect(videoToggle.className).toContain("border-accent/60");
    expect(videoToggle.className).toContain("bg-accent-soft");
    expect(videoToggle.className).toContain("text-accent");
    expect(videoToggle.className).not.toContain("text-on-accent");

    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60");
    expect(audioToggle.className).toContain("bg-accent-soft");
    expect(audioToggle.className).toContain("text-accent");
    expect(audioToggle.className).not.toContain("text-on-accent");
  });

  it("텔레메트리 공시를 접거나 간편 밀도로 전환하면 음성 브리핑을 중지하고 버튼 상태를 초기화한다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    renderPage();
    const disclosure = screen.getByTestId("education-hub-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("education-hub-audio-btn");

    fireEvent.click(btn);
    expect(speak).not.toHaveBeenCalled();

    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(speak).toHaveBeenCalledTimes(1);
    cancel.mockClear();

    disclosure.open = false;
    fireEvent(disclosure, new Event("toggle"));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(disclosure.open).toBe(true);
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    cancel.mockClear();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(disclosure.open).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");
  });
});
