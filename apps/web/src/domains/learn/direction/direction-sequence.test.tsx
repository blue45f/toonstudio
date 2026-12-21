// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DirectionSequenceLab } from "./DirectionSequenceLab";
import { nearestSequenceBeat } from "./direction-sequence-geometry";

const translate = (ko: string) => ko;
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => translate }));

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("연출 시퀀스 실습", () => {
  it("출판 페이지를 넘기고 콘티의 노출 비율을 직접 바꾼다", () => {
    const { container } = render(<DirectionSequenceLab mode="reading" />);
    const paper = screen.getByRole("region", { name: "출판 만화 미리보기" });
    expect(within(paper).getByRole("img", { name: "빈 승강장" })).toBeTruthy();
    expect(within(paper).getByRole("button", { name: "이전 출판 페이지" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(paper).getByRole("button", { name: "다음 출판 페이지" }));
    expect(within(paper).queryByRole("img", { name: "빈 승강장" })).toBeNull();
    expect(within(paper).getByRole("img", { name: "함께 기다리는 두 사람" })).toBeTruthy();
    expect(within(paper).getByRole("button", { name: "다음 출판 페이지" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("slider", { name: "콘티가 보이는 비율" }), { target: { value: "82" } });
    expect(container.querySelector<HTMLElement>(".direction-seq-reveal__sketch")?.style.clipPath).toMatch(/^inset\(0(?:px)? 18% 0(?:px)? 0(?:px)?\)$/u);
  });

  it("시선 재생은 숨긴 실습에서 멈추고 초기화는 예약 동작도 없앤다", () => {
    vi.useFakeTimers();
    const { rerender } = render(<DirectionSequenceLab mode="reading" />);
    fireEvent.click(screen.getByRole("button", { name: "시선 모두 보기" }));
    act(() => vi.advanceTimersByTime(450));
    expect(screen.getByRole("button", { name: "시선 2" }).getAttribute("aria-pressed")).toBe("true");
    rerender(<DirectionSequenceLab mode="reading" active={false} />);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole("button", { name: "시선 3" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "시선 지우기" }));
    rerender(<DirectionSequenceLab mode="reading" />);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole("button", { name: "시선 1" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("동작 줄이기에서는 경로를 기다림 없이 전부 보여 준다", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    render(<DirectionSequenceLab mode="reading" />);
    fireEvent.click(screen.getByRole("button", { name: "시선 모두 보기" }));
    expect(screen.getByRole("button", { name: "시선 4" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("컷 모양을 키보드로 고르고 크기·화면 회전·그림 회전을 구분한다", () => {
    const { container } = render(<DirectionSequenceLab mode="panels" />);
    const shapes = screen.getByRole("group", { name: "컷 모양" });
    fireEvent.keyDown(within(shapes).getByRole("button", { name: "가로" }), { key: "ArrowRight" });
    expect(container.querySelector(".direction-seq-panel")?.getAttribute("data-shape")).toBe("tall");
    expect(document.activeElement).toBe(within(shapes).getByRole("button", { name: "세로" }));
    fireEvent.keyDown(within(shapes).getByRole("button", { name: "세로" }), { key: "End" });
    expect(screen.getByRole("img", { name: "표의 확대 컷" })).toBeTruthy();
    fireEvent.change(screen.getByRole("slider", { name: "화면에서 컷이 차지하는 폭" }), { target: { value: "42" } });
    expect(container.querySelector<HTMLElement>(".direction-seq-panel")?.style.width).toBe("42%");
    fireEvent.click(screen.getByRole("button", { name: "화면을 가로로" }));
    expect(container.querySelector(".direction-seq-rotation")?.getAttribute("data-rotation")).toBe("screen");
    fireEvent.click(screen.getByRole("button", { name: "그림만 90°" }));
    expect(container.querySelector(".direction-seq-rotation")?.getAttribute("data-rotation")).toBe("art");
  });

  it("전환 여섯 유형마다 다른 장면 관계와 해설을 제공한다", () => {
    const { container } = render(<DirectionSequenceLab mode="transitions" />);
    const group = screen.getByRole("group", { name: "컷 전환 유형" });
    const pairs = new Set<string>();
    const explanations = new Set<string>();
    for (const button of within(group).getAllByRole("button")) {
      fireEvent.click(button);
      pairs.add(Array.from(container.querySelectorAll(".direction-seq-transition svg"), (svg) => svg.getAttribute("data-scene")).join("|"));
      explanations.add(container.querySelector(".direction-seq-explanation")?.textContent ?? "");
    }
    expect(pairs.size).toBe(6);
    expect(explanations.size).toBe(6);
    fireEvent.click(within(group).getByRole("button", { name: "주체 → 주체" }));
    expect(screen.getByRole("img", { name: "누가 보고 있나" }).getAttribute("data-scene")).toBe("letter-2-face");
    expect(screen.getByRole("img", { name: "무엇을 보고 있나" }).getAttribute("data-scene")).toBe("letter-2-object");
  });

  it("컷새 프리셋과 슬라이더를 실제 화면 폭에 비례한 여백으로 적용한다", () => {
    render(<DirectionSequenceLab mode="time" />);
    const viewport = screen.getByRole("region", { name: "컷새와 시간 미리보기" });
    const secondPanel = viewport.querySelectorAll<HTMLElement>("[data-sequence-beat]")[1];
    const slider = screen.getByRole("slider", { name: "컷 사이 여백" });
    fireEvent.click(screen.getByRole("button", { name: "촘촘하게 167" }));
    expect((slider as HTMLInputElement).value).toBe("167");
    expect((slider as HTMLInputElement).validity.stepMismatch).toBe(false);
    expect(parseFloat(secondPanel?.style.marginBlockStart ?? "0")).toBeCloseTo(167 / 2070 * 100);
    fireEvent.click(screen.getByRole("button", { name: "맞닿게 0" }));
    expect(secondPanel?.style.marginBlockStart).toBe("0%");
    fireEvent.click(screen.getByRole("button", { name: "시간 건너뜀 1600" }));
    expect(parseFloat(secondPanel?.style.marginBlockStart ?? "0")).toBeCloseTo(1600 / 2070 * 100);
    fireEvent.change(slider, { target: { value: "800" } });
    expect(parseFloat(secondPanel?.style.marginBlockStart ?? "0")).toBeCloseTo(800 / 2070 * 100);
    expect(screen.getByRole("button", { name: "긴 여운 800" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("실제로 스크롤된 중앙 컷을 강조하고 설명을 누르면 해당 컷으로 이동한다", () => {
    render(<DirectionSequenceLab mode="scroll" />);
    const viewport = screen.getByRole("region", { name: "스크롤 연출 비교" });
    expect(viewport.getAttribute("tabindex")).toBe("0");
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(viewport, "scrollHeight", { configurable: true, value: 1000 });
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 280, 200));
    Array.from(viewport.querySelectorAll<HTMLElement>("[data-sequence-beat]")).forEach((figure, index) => {
      vi.spyOn(figure, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, index * 250 - viewport.scrollTop, 260, 180));
    });
    const scrollTo = vi.fn((options: ScrollToOptions) => {
      viewport.scrollTop = options.top ?? 0;
      fireEvent.scroll(viewport);
    });
    Object.defineProperty(viewport, "scrollTo", { configurable: true, value: scrollTo });
    viewport.scrollTop = 260;
    fireEvent.scroll(viewport);
    const notes = screen.getByRole("list", { name: "장면과 연출 의도" });
    expect(within(notes).getByRole("button", { name: /바람에 놓친 표/u }).getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("progressbar", { name: "스크롤 진행률" }).getAttribute("value")).toBe("33");
    fireEvent.click(within(notes).getByRole("button", { name: /함께 기다리는 두 사람/u }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 740, behavior: "smooth" });
    expect(fireEvent.keyDown(viewport, { key: "End" })).toBe(false);
    expect(viewport.scrollTop).toBe(800);
    expect(screen.getByRole("progressbar", { name: "스크롤 진행률" }).getAttribute("value")).toBe("100");
    fireEvent.keyDown(viewport, { key: "Home" });
    expect(viewport.scrollTop).toBe(0);
    fireEvent.keyDown(viewport, { key: "PageDown" });
    expect(viewport.scrollTop).toBe(170);
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    expect(viewport.scrollTop).toBe(210);
    fireEvent.click(screen.getByRole("button", { name: "읽는 순서 보기" }));
    expect(viewport.querySelectorAll(".direction-seq-order")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "책 속의 편지" }));
    expect(screen.getByRole("region", { name: "스크롤 연출 비교" }).querySelector("[data-sequence-beat]")?.getAttribute("data-sequence-beat")).toBe("letter-place");
  });

  it("세 장면에 쓴 글을 미리보기로 연결하며 마크업을 실행하거나 저장하지 않는다", () => {
    const { rerender } = render(<DirectionSequenceLab mode="story" />);
    const beginning = screen.getByRole("textbox", { name: /처음: 누구와 어디/u });
    const copy = "<img src=x onerror=alert(1)> 비 오는 정원";
    fireEvent.change(beginning, { target: { value: copy } });
    const viewport = screen.getByRole("region", { name: "세 장면 이야기 미리보기" });
    expect(within(viewport).getByText(copy, { selector: "figcaption" })).toBeTruthy();
    expect(viewport.querySelector("img")).toBeNull();
    expect(window.localStorage.length).toBe(0);
    rerender(<DirectionSequenceLab mode="story" active={false} />);
    expect((screen.getByRole("textbox", { name: /처음: 누구와 어디/u }) as HTMLTextAreaElement).value).toBe(copy);
    fireEvent.click(screen.getByRole("button", { name: "작성한 글 비우기" }));
    expect((screen.getByRole("textbox", { name: /처음: 누구와 어디/u }) as HTMLTextAreaElement).value).toBe("");
    expect(within(viewport).queryByText(copy, { selector: "figcaption" })).toBeNull();
  });
});

describe("현재 읽는 컷 계산", () => {
  it("컷 사이 넓은 여백에서도 가장 가까운 중심을 고르고 빈 목록은 안전하게 처리한다", () => {
    const boxes = [{ top: 0, height: 100 }, { top: 500, height: 100 }, { top: 900, height: 300 }];
    expect(nearestSequenceBeat(410, boxes)).toBe(1);
    expect(nearestSequenceBeat(990, boxes)).toBe(2);
    expect(nearestSequenceBeat(0, [])).toBe(0);
  });
});
