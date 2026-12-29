// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n-core";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { TracePracticePage } from "./TracePracticePage";
import { LearnPage } from "./LearnPage";
import { currentHrefs, openLearnNeighbors } from "./learn-scene-head.test-support";

beforeEach(() => {
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
});
afterEach(() => {
  cleanup();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  vi.unstubAllGlobals();
});

function openSuggestions() {
  const summary = screen.getByText("연습 방법과 도구");
  const details = summary.closest("details");
  expect(details?.open).toBe(false);
  fireEvent.click(summary);
  expect(details?.open).toBe(true);
  return within(screen.getByRole("region", { name: "연습 방법 참고" }));
}

describe("따라 그리기 실습 안내", () => {
  it("실제 작업 시작과 3단계 흐름을 먼저 보여주고 추가 안내는 접어 둔다", () => {
    render(<MemoryRouter><TracePracticePage /></MemoryRouter>);
    const start = screen.getByRole("link", { name: "따라 그리기" });
    expect(start.getAttribute("href")).toBe("/studio/canvas?practice=trace");
    const summary = screen.getByText("연습 방법과 도구");
    expect(summary.closest("details")?.open).toBe(false);
    expect(start.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("region", { name: "따라 그리기 흐름 요약" })).toBeTruthy();
    // 권리와 화면 공유 확인은 추가 안내와 따로 접혀, 그것만 바로 펼쳐 읽을 수 있다.
    const beforePublish = screen.getByText("공개 전 확인").closest("details");
    expect(beforePublish).not.toBeNull();
    expect(beforePublish).not.toBe(summary.closest("details"));
    expect(beforePublish?.textContent).toContain("원본 이용권을 확인");
    expect(beforePublish?.textContent).toContain("화면 공유 중이라면");
    openSuggestions();
    expect(screen.getAllByText(/이 이미지로 따라 그리기/)).toHaveLength(2);
    expect(screen.getByText(/타임랩스에서 제외/)).toBeTruthy();
  });

  it("로컬 선택은 참고 설명을 바꾸고 실제 Studio 설정 적용이나 타이머 실행을 주장하지 않는다", () => {
    render(<MemoryRouter><TracePracticePage /></MemoryRouter>);
    const guide = openSuggestions();
    expect(guide.getByText(/참고 설명만 바꿔요/).textContent).toContain("타이머도 실행되지 않아요");
    const gesture = guide.getByRole("button", { name: "30초 동세 연습" });
    const anatomy = guide.getByRole("button", { name: "2분 형태 연습" });
    const balanced = guide.getByRole("button", { name: "반투명 가이드" });
    const light = guide.getByRole("button", { name: "옅은 가이드" });
    expect(gesture.getAttribute("aria-pressed")).toBe("true");
    expect(balanced.getAttribute("aria-pressed")).toBe("true");
    expect(guide.getByRole("status").textContent).toContain("큰 동작");
    fireEvent.click(anatomy);
    fireEvent.click(light);
    expect(gesture.getAttribute("aria-pressed")).toBe("false");
    expect(anatomy.getAttribute("aria-pressed")).toBe("true");
    expect(balanced.getAttribute("aria-pressed")).toBe("false");
    expect(light.getAttribute("aria-pressed")).toBe("true");
    expect(guide.getByRole("status").textContent).toContain("몸통과 팔다리");
    expect(guide.getByRole("status").textContent).toContain("Studio에서 불투명도를 낮춰");
    expect(guide.getByRole("status").textContent).not.toMatch(/활성|표준 적용|posemaniacs|pct-onion/);
    expect(screen.getByRole("link", { name: "따라 그리기" }).getAttribute("href"))
      .toBe("/studio/canvas?practice=trace");
    fireEvent.click(guide.getByRole("button", { name: "투시 확인" }));
    fireEvent.click(guide.getByRole("button", { name: "흑백·반전 비교" }));
    expect(guide.getByRole("status").textContent).toContain("직접 선을 그어 비교");
    expect(guide.getByRole("status").textContent).toContain("원래 보기로 돌아와");
    fireEvent.click(guide.getByRole("button", { name: "선 정리" }));
    expect(guide.getByRole("status").textContent).toContain("가이드를 숨겨");
  });

  it("기존 학습 진입점과 현재 위치 표시를 유지한다", async () => {
    render(<MemoryRouter initialEntries={["/learn/trace"]}><LearnPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "따라 그리기" })).toBeTruthy();
    expect(currentHrefs(openLearnNeighbors())).toEqual(["/learn/trace"]);
  });

  it("참고 선택은 44px 터치 영역과 보조 소프트 활성·포커스·모션 토큰을 유지한다", () => {
    render(<MemoryRouter><TracePracticePage /></MemoryRouter>);
    const guide = openSuggestions();
    for (const button of guide.getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("motion-reduce:transition-none");
      expect(button.className).toContain("focus-visible:outline-2");
      if (button.getAttribute("aria-pressed") === "true") {
        expect(button.className).toContain("border-accent/60");
        expect(button.className).toContain("bg-accent-soft");
        expect(button.className).toContain("text-accent");
        expect(button.className).not.toContain("text-on-accent");
        expect(button.className).not.toContain("text-white");
      }
    }
  });

  it("영어에서도 참고 선택과 텔레메트리 요약에 한국어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<MemoryRouter><TracePracticePage /></MemoryRouter>);
    fireEvent.click(screen.getByText("Practice methods and tools"));
    const guide = within(screen.getByRole("region", { name: "Practice suggestions" }));
    expect(guide.getByText(/do not change Studio settings or start a timer/)).toBeTruthy();
    fireEvent.click(guide.getByRole("button", { name: "Faint guide" }));
    expect(guide.getByRole("status").textContent).toContain("Lower the guide opacity in Studio");
    expect(guide.getByRole("status").textContent).not.toContain("legacyUi.");
    const disclosure = screen.getByTestId("trace-practice-telemetry-disclosure");
    expect(disclosure.textContent).toContain("Trace practice breakdown & audio summary");
    expect(disclosure.textContent).not.toMatch(/[가-힣]/u);
  });

  it("간편↔전문가 밀도 전환 시 텔레메트리 공시가 리마운트 없이 동기화되고 음성 중지·포털 비이탈·썸네일 선을 지킨다", () => {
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

    const { container } = render(<MemoryRouter><TracePracticePage /></MemoryRouter>);
    const root = screen.getByTestId("trace-practice-root");
    const disclosure = screen.getByTestId("trace-practice-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("trace-practice-telemetry-hud");
    const btn = screen.getByTestId("trace-practice-audio-btn");

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.contains(hud)).toBe(true);
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/trace-telemetry:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    // 3단계 썸네일에 1px 테마 대응 안쪽 선이 적용된다.
    const stepImgs = container.querySelectorAll(".learn-trace-steps img");
    expect(stepImgs.length).toBe(3);
    for (const img of stepImgs) {
      expect(img.className).toContain("outline-1");
      expect(img.className).toContain("-outline-offset-1");
      expect(img.className).toContain("outline-black/10");
      expect(img.className).toContain("dark:outline-white/10");
    }

    // 드릴 선택 접기 뒤에 텔레메트리 공시가 위치한다.
    const practiceSummary = screen.getByText("연습 방법과 도구");
    expect(practiceSummary.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 공시 열기 -> 음성 브리핑 시작 -> 접기 시 즉시 중지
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

    // 전문가 전환 -> 리마운트 없이 열림 -> 간편 복귀 시 중지
    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("trace-practice-telemetry-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    cancel.mockClear();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });
});
