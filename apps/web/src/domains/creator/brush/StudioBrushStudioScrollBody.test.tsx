// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useLayoutEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioBrushStudioScrollBody } from "./StudioBrushStudioScrollBody";

const LAYOUT_PROPERTY_NAMES = [
  "--studio-brush-preview-top",
  "--studio-brush-tabs-top",
  "--studio-brush-pinned-height",
  "--studio-brush-settings-min-height",
  "--studio-brush-columns-min-height",
] as const;

/** 375×812에서 잰 계획이다. */
const PLAN_375X812 = {
  "--studio-brush-preview-top": "0px",
  "--studio-brush-tabs-top": "261px",
  "--studio-brush-pinned-height": "322px",
  "--studio-brush-settings-min-height": "432px",
  "--studio-brush-columns-min-height": "0px",
};

/** 대화상자 진입 애니메이션의 transform-origin(50% 35%)을 375×812 화면에 놓은 세로 위치다. */
const TRANSFORM_ORIGIN_Y = 284;

const realGetComputedStyle = window.getComputedStyle.bind(window);

/** 가짜 배치. 높이와 스크롤 내용 안의 위치로 적고, 화면 좌표는 본문 위치와 스크롤 위치로 계산한다. */
interface FakeGeometry {
  bodyTop: number;
  bodyHeight: number;
  leadHeight: number;
  previewHeight: number;
  tabRowHeight: number;
  /** 스크롤 내용 안에서 설정 탭 패널 맨 위의 위치. */
  panelOffset: number;
  scrollTop: number;
  /** 조상의 transform 축소 비율(대화상자 진입 애니메이션). 화면 좌표에만 담기고 배치 px 값에는 담기지 않는다. */
  scale: number;
  /** 폭 640px 미만 배치. 설정 탭 패널의 `max-sm:scroll-mt-[var(--studio-brush-pinned-height,0px)]`가 쓰인다. */
  narrow: boolean;
}

let geometry: FakeGeometry;
let observers: FakeResizeObserver[];
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;
let assignedScrollTops: number[];

class FakeResizeObserver implements ResizeObserver {
  readonly boxes = new Set<Element>();
  disconnected = false;
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    observers.push(this);
  }

  observe(target: Element): void {
    this.boxes.add(target);
  }

  unobserve(target: Element): void {
    this.boxes.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.boxes.clear();
  }

  notify(): void {
    this.#callback([], this);
  }
}

function testIdOf(element: Element): string | null {
  if (element.hasAttribute("data-studio-brush-studio-scroll-body")) return "body";
  return element.getAttribute("data-testid");
}

/**
 * 배치 px 상자를 조상 transform이 줄인 화면 좌표로 바꾼다. Chromium은 변환된 상자의 좌표를 float32 정밀도로
 * 돌려주므로(예: 260.5 × 0.98 → 255.29006958007812) 같은 잡음을 넣는다.
 */
function visualBox(top: number, height: number): DOMRect {
  const { scale } = geometry;
  return new DOMRect(
    0,
    Math.fround(TRANSFORM_ORIGIN_Y + (top - TRANSFORM_ORIGIN_Y) * scale),
    Math.fround(375 * scale),
    Math.fround(height * scale),
  );
}

function boxOf(element: Element): DOMRect {
  const contentTop = geometry.bodyTop - geometry.scrollTop;
  switch (testIdOf(element)) {
    case "body":
      return visualBox(geometry.bodyTop, geometry.bodyHeight);
    case "columns":
      return visualBox(contentTop + geometry.leadHeight, 900);
    case "preview":
      return visualBox(contentTop + geometry.leadHeight, geometry.previewHeight);
    case "tabs":
      return visualBox(contentTop + geometry.leadHeight + geometry.previewHeight, geometry.tabRowHeight);
    case "panel":
      return visualBox(contentTop + geometry.panelOffset, 600);
    default:
      return new DOMRect();
  }
}

function overrideComputedProperty(style: CSSStyleDeclaration, name: string, value: string): void {
  const read = style.getPropertyValue.bind(style);
  Object.defineProperty(style, "getPropertyValue", {
    value: (property: string) => (property === name ? value : read(property)),
  });
}

/** 브라우저의 계산된 값을 흉내 낸다. 본문 `height`는 배치 px이고, 좁은 배치에서는 설정 탭 패널에 붙인 높이 여백이 쓰인다. */
function fakeComputedStyle(element: Element, pseudoElement?: string | null): CSSStyleDeclaration {
  const style = realGetComputedStyle(element, pseudoElement);
  const id = testIdOf(element);
  if (id === "body") overrideComputedProperty(style, "height", `${geometry.bodyHeight}px`);
  if (id === "panel" && geometry.narrow) {
    const pinnedHeight = scrollBody().style.getPropertyValue("--studio-brush-pinned-height");
    overrideComputedProperty(style, "scroll-margin-top", pinnedHeight || "0px");
  }
  return style;
}

/** 자식의 레이아웃 효과가 끝난 뒤, 그리기 전에 도는 부모 레이아웃 효과에서 사용자 속성을 읽는다. */
function ParentLayoutProbe({
  onLayout,
  children,
}: {
  readonly onLayout: (properties: Record<string, string>) => void;
  readonly children: ReactNode;
}) {
  useLayoutEffect(() => {
    onLayout(layoutProperties());
  }, [onLayout]);
  return children;
}

function Fixture({ section }: { readonly section: string }) {
  return (
    <StudioBrushStudioScrollBody section={section}>
      <div data-testid="restore">기본값 복원 줄</div>
      <section data-studio-brush-goal-start="true" data-testid="goal">
        <button type="button"><span>빠른 펜</span></button>
        <p>목표 설명</p>
      </section>
      <div data-testid="columns">
        <div role="tablist" aria-label="설정 분류" data-testid="tabs">
          <button type="button" role="tab" aria-selected="true">빠른 설정</button>
        </div>
        <section role="tabpanel" aria-label="설정" data-testid="panel">
          <button type="button">설정 버튼</button>
          {/* 설정 안의 다른 부품에도 탭 줄과 aside가 있다. 직속 자식이 아니면 배치 입력이 아니다. */}
          <div role="tablist" aria-label="비교 방식" data-testid="nested-tabs" />
          <aside data-testid="nested-aside">비교 카드</aside>
        </section>
        <aside data-testid="preview">미리보기</aside>
      </div>
    </StudioBrushStudioScrollBody>
  );
}

function scrollBody(): HTMLElement {
  const root = document.querySelector<HTMLElement>('[data-studio-brush-studio-scroll-body="true"]');
  if (!root) throw new Error("스크롤 본문이 없다");
  return root;
}

function layoutProperties(): Record<string, string> {
  const root = scrollBody();
  return Object.fromEntries(LAYOUT_PROPERTY_NAMES.map((name) => [name, root.style.getPropertyValue(name)]));
}

function resizeBoxes(): void {
  act(() => {
    for (const observer of observers) {
      if (!observer.disconnected) observer.notify();
    }
  });
}

function runFrames(): void {
  const pending = [...frames.values()];
  frames.clear();
  act(() => {
    for (const callback of pending) callback(0);
  });
}

beforeEach(() => {
  // 375×812에서 잰 값이다.
  geometry = {
    bodyTop: 56,
    bodyHeight: 754,
    leadHeight: 316,
    previewHeight: 261,
    tabRowHeight: 61,
    panelOffset: 638,
    scrollTop: 0,
    scale: 1,
    narrow: false,
  };
  observers = [];
  frames = new Map();
  nextFrameId = 1;
  assignedScrollTops = [];
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function fakeBox(this: Element) {
    return boxOf(this);
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function fakeClientHeight(this: Element) {
    return testIdOf(this) === "body" ? geometry.bodyHeight : 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => geometry.scrollTop);
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation((value: number) => {
    assignedScrollTops.push(value);
    geometry.scrollTop = value;
  });
  vi.spyOn(window, "getComputedStyle").mockImplementation(fakeComputedStyle);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("StudioBrushStudioScrollBody", () => {
  it("잰 높이로 계획한 배치를 사용자 속성에 적고, 상자 크기가 바뀌면 관찰 통지 밖 다음 그리기 직전에 다시 적는다", () => {
    render(<Fixture section="quick" />);
    expect(layoutProperties()).toEqual(PLAN_375X812);

    // 320×568: 미리보기까지 붙이면 설정이 모자라 탭 줄만 붙이고, 세 칸 묶음 최소 높이는 상한까지 키운다.
    Object.assign(geometry, { bodyHeight: 510, leadHeight: 335, previewHeight: 280 });
    resizeBoxes();
    resizeBoxes();
    expect(frames.size).toBe(1);
    expect(layoutProperties()["--studio-brush-tabs-top"]).toBe("261px");
    runFrames();
    expect(layoutProperties()).toEqual({
      "--studio-brush-preview-top": "",
      "--studio-brush-tabs-top": "0px",
      "--studio-brush-pinned-height": "61px",
      "--studio-brush-settings-min-height": "449px",
      "--studio-brush-columns-min-height": "352px",
    });
  });

  it("첫 그리기 전에 계획을 적는다", () => {
    const seen: Record<string, string>[] = [];
    render(
      <ParentLayoutProbe onLayout={(properties) => { seen.push(properties); }}>
        <Fixture section="quick" />
      </ParentLayoutProbe>,
    );
    expect(seen).toEqual([PLAN_375X812]);
  });

  it("진입 애니메이션이 대화상자를 줄인 동안 재도 배치 px로 계획하고, 애니메이션이 끝난 뒤 다시 쓸 값이 없다", () => {
    // 375×812. 미리보기 테두리 상자가 260.5px이다.
    Object.assign(geometry, { previewHeight: 260.5, panelOffset: 637.5, scale: 0.98 });
    render(<Fixture section="quick" />);
    expect(layoutProperties()).toEqual({
      "--studio-brush-preview-top": "0px",
      "--studio-brush-tabs-top": "260.5px",
      "--studio-brush-pinned-height": "321.5px",
      "--studio-brush-settings-min-height": "432.5px",
      "--studio-brush-columns-min-height": "0px",
    });

    // transform이 풀려도 상자 크기는 그대로라 관찰 통지가 오지 않는다. 다른 까닭으로 다시 재도 바뀌는 값이 없다.
    geometry.scale = 1;
    const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    const removeProperty = vi.spyOn(CSSStyleDeclaration.prototype, "removeProperty");
    resizeBoxes();
    runFrames();
    expect(setProperty).not.toHaveBeenCalled();
    expect(removeProperty).not.toHaveBeenCalled();
  });

  it("낮은 화면에서 진입 애니메이션 중에 재도 탭 줄만 붙이는 계획을 고르고, 설정을 탭 줄 바로 아래로 옮긴다", () => {
    // 375×576. 화면 좌표를 그대로 쓰면 미리보기까지 붙여 설정이 200px 남짓만 보인다.
    Object.assign(geometry, {
      bodyHeight: 518,
      leadHeight: 315,
      previewHeight: 260.5,
      panelOffset: 636.5,
      scale: 0.98,
      narrow: true,
    });
    const { rerender } = render(<Fixture section="quick" />);
    expect(layoutProperties()).toEqual({
      "--studio-brush-preview-top": "",
      "--studio-brush-tabs-top": "0px",
      "--studio-brush-pinned-height": "61px",
      "--studio-brush-settings-min-height": "457px",
      "--studio-brush-columns-min-height": "352px",
    });

    rerender(<Fixture section="tip" />);
    expect(assignedScrollTops).toEqual([575.5]);
  });

  it("본문의 계산된 높이가 길이가 아니면 축소 비율 없이 화면 좌표를 그대로 쓴다", () => {
    vi.mocked(window.getComputedStyle).mockImplementation(realGetComputedStyle);
    render(<Fixture section="quick" />);
    expect(layoutProperties()).toEqual(PLAN_375X812);
  });

  it("본문을 내린 채로 다시 재도 세 칸 위 덩어리 높이를 스크롤 내용 안에서 재므로 세 칸 묶음이 줄지 않는다", () => {
    // 844×390: 세 칸이 머리줄 바로 아래에 오도록 본문을 끝까지 내린 뒤에 상자 크기가 다시 통지된다.
    Object.assign(geometry, { bodyHeight: 300, leadHeight: 330, previewHeight: 300, tabRowHeight: 300 });
    render(<Fixture section="quick" />);
    expect(layoutProperties()["--studio-brush-columns-min-height"]).toBe("300px");

    geometry.scrollTop = 330;
    resizeBoxes();
    runFrames();
    expect(layoutProperties()["--studio-brush-columns-min-height"]).toBe("300px");
  });

  it("바뀐 값만 다시 쓴다", () => {
    render(<Fixture section="quick" />);
    const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    const removeProperty = vi.spyOn(CSSStyleDeclaration.prototype, "removeProperty");
    resizeBoxes();
    runFrames();
    expect(setProperty).not.toHaveBeenCalled();
    expect(removeProperty).not.toHaveBeenCalled();

    geometry.bodyHeight = 755;
    resizeBoxes();
    runFrames();
    expect(setProperty.mock.calls).toEqual([["--studio-brush-settings-min-height", "433px"]]);
    expect(removeProperty).not.toHaveBeenCalled();
  });

  it("계획 값이 null이 되면 그 사용자 속성을 지운다", () => {
    render(<Fixture section="quick" />);
    expect(layoutProperties()["--studio-brush-preview-top"]).toBe("0px");

    geometry.previewHeight = 0;
    resizeBoxes();
    runFrames();
    expect(layoutProperties()).toEqual({
      "--studio-brush-preview-top": "",
      "--studio-brush-tabs-top": "",
      "--studio-brush-pinned-height": "0px",
      "--studio-brush-settings-min-height": "0px",
      "--studio-brush-columns-min-height": "",
    });
  });

  it("스크롤 본문·세 칸 위 덩어리·미리보기·탭 줄만 지켜보고 세 칸 묶음과 설정 탭 패널은 지켜보지 않는다", () => {
    render(<Fixture section="quick" />);
    expect(observers).toHaveLength(1);
    const observed = observers[0].boxes;
    expect(observed).toEqual(new Set([
      scrollBody(),
      screen.getByTestId("restore"),
      screen.getByTestId("goal"),
      screen.getByTestId("preview"),
      screen.getByTestId("tabs"),
    ]));
    expect(observed.has(screen.getByTestId("columns"))).toBe(false);
    expect(observed.has(screen.getByTestId("panel"))).toBe(false);
  });

  it("ResizeObserver가 없으면 아무것도 붙이지 않고 오류 없이 분류를 바꾼다", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { rerender } = render(<Fixture section="quick" />);
    expect(Object.values(layoutProperties())).toEqual(["", "", "", "", ""]);

    rerender(<Fixture section="engines" />);
    expect(Object.values(layoutProperties())).toEqual(["", "", "", "", ""]);
    expect(assignedScrollTops).toEqual([638]);
  });

  it("언마운트하면 관찰을 끊고, 기다리던 그리기 작업과 클릭 리스너를 거둔다", () => {
    const { unmount } = render(<Fixture section="quick" />);
    const goalButton = screen.getByRole("button", { name: "빠른 펜" });
    resizeBoxes();
    fireEvent.click(goalButton);
    expect(frames.size).toBe(2);

    unmount();
    expect(observers).toHaveLength(1);
    expect(observers[0].disconnected).toBe(true);
    expect(frames.size).toBe(0);
    fireEvent.click(goalButton);
    expect(frames.size).toBe(0);
  });

  it("StrictMode에서도 첫 마운트에는 옮기지 않고, 살아 있는 관찰자와 클릭 리스너는 하나씩이다", () => {
    const { rerender } = render(<StrictMode><Fixture section="quick" /></StrictMode>);
    expect(assignedScrollTops).toEqual([]);
    expect(observers.length).toBeGreaterThan(1);
    const live = observers.filter((observer) => !observer.disconnected);
    expect(live).toHaveLength(1);
    expect(live[0].boxes.size).toBe(5);
    fireEvent.click(screen.getByRole("button", { name: "빠른 펜" }));
    expect(frames.size).toBe(1);
    runFrames();
    expect(assignedScrollTops).toEqual([638]);

    rerender(<StrictMode><Fixture section="engines" /></StrictMode>);
    expect(assignedScrollTops).toEqual([638, 638]);
  });

  it("마운트 뒤에 분류가 바뀌면 설정 탭 패널의 처음을 붙인 덩어리 바로 아래로 옮긴다", () => {
    const { rerender } = render(<Fixture section="quick" />);
    rerender(<Fixture section="quick" />);
    expect(assignedScrollTops).toEqual([]);

    // 폭 640px 이상에서는 설정 탭 패널의 계산된 scroll-margin-top이 0이라 패널 맨 위로 간다.
    geometry.scrollTop = 500;
    rerender(<Fixture section="tip" />);
    expect(assignedScrollTops).toEqual([638]);

    // 폭 640px 미만에서는 설정 탭 패널의 scroll-margin-top이 붙인 높이다. 지금 스크롤 위치와 상관없이 같은 자리로 간다.
    geometry.narrow = true;
    geometry.scrollTop = 900;
    rerender(<Fixture section="engines" />);
    expect(assignedScrollTops).toEqual([638, 316]);
  });

  it("목표 고르기의 버튼을 누르면 분류가 그대로여도 그려진 뒤에 설정을 보여 주고, 다른 곳을 누르면 옮기지 않는다", () => {
    geometry.narrow = true;
    render(<Fixture section="quick" />);
    fireEvent.click(screen.getByText("목표 설명"));
    fireEvent.click(screen.getByRole("button", { name: "설정 버튼" }));
    fireEvent.click(screen.getByRole("tab", { name: "빠른 설정" }));
    fireEvent.click(screen.getByTestId("restore"));
    runFrames();
    expect(assignedScrollTops).toEqual([]);

    fireEvent.click(screen.getByText("빠른 펜"));
    expect(assignedScrollTops).toEqual([]);
    runFrames();
    expect(assignedScrollTops).toEqual([316]);
  });

  it("분류가 바뀌면 관찰 통지를 기다리지 않고 다시 계획한 뒤에 설정을 보여 준다", () => {
    geometry.narrow = true;
    const { rerender } = render(<Fixture section="quick" />);
    // 미리보기가 40px 커졌지만 관찰 통지는 아직 오지 않았다.
    geometry.previewHeight += 40;
    geometry.panelOffset += 40;

    rerender(<Fixture section="tip" />);
    expect(layoutProperties()["--studio-brush-pinned-height"]).toBe("362px");
    expect(assignedScrollTops).toEqual([316]);
  });

  it("목표 고르기의 버튼을 누르면 그려진 뒤에 다시 계획하고 설정을 보여 준다", () => {
    geometry.narrow = true;
    render(<Fixture section="quick" />);
    geometry.previewHeight += 40;
    geometry.panelOffset += 40;

    fireEvent.click(screen.getByText("빠른 펜"));
    runFrames();
    expect(layoutProperties()["--studio-brush-pinned-height"]).toBe("362px");
    expect(assignedScrollTops).toEqual([316]);
  });

  it("다른 분류로 갔다가 처음 분류로 돌아와도 설정을 보여 준다", () => {
    const { rerender } = render(<Fixture section="quick" />);
    rerender(<Fixture section="tip" />);
    geometry.scrollTop = 1200;
    rerender(<Fixture section="quick" />);
    expect(assignedScrollTops).toEqual([638, 638]);
  });
});
