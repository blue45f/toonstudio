// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { getStudioOpenedDocument, getStudioOpeningCompare, isStudioOpeningShown, rememberStudioOpenedDocument, setStudioOpeningCompare, toggleStudioOpeningCompare } from "./studio-opening-compare";
import { StudioOpeningCompareBar } from "./StudioOpeningCompareBar";
import { useStudioOpeningView } from "./use-studio-opening-view";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const stroke = (id: string, x: number): El => ({ id, type: "draw", points: [x, 0, x, 50], stroke: "#111111", strokeWidth: 4 });
const page = (id: string, elements: El[], more: Partial<PageState> = {}): PageState => ({ id, elements, bg: "#ffffff", bgGrad: null, canvasH: 1080, ...more });
const master = { elements: [stroke("logo", 700)] };
const first = page("p1", [stroke("a", 10)], { groups: [{ id: "g", name: "선화" }] });
const second = page("p2", [stroke("b", 20)]);
const project = (value: PageState) => value;

function Harness({ pages, active = 0, suspended = false, currentMaster = master }: { pages: readonly PageState[]; active?: number; suspended?: boolean; currentMaster?: typeof master }) {
  const { compare, status, canvas } = useStudioOpeningView({ pages, activePage: pages[active]!, suspended, project, master: currentMaster });
  return (
    <>
      <div id="studio-canvas-workspace" tabIndex={-1} data-testid="canvas">
        <span data-testid="drawn">{canvas ? canvas.elements!.map(({ id, type }) => `${type}:${id}`).join(" ") : "지금"}</span>
      </div>
      <button type="button">내보내기</button>
      {compare !== "off" ? <StudioOpeningCompareBar compare={compare} status={status} /> : null}
    </>
  );
}

const drawn = () => screen.getByTestId("drawn").textContent;
const message = () => screen.getByRole("status").textContent;
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  rememberStudioOpenedDocument({ pages: [first, second], master });
});
afterEach(() => {
  cleanup();
  setStudioOpeningCompare("off");
  useI18n.setState({ lang: "ko" });
});

describe("열었을 때와 비교", () => {
  const edited = [{ ...first, elements: [stroke("a", 300), stroke("new", 90)], bg: "#fef3c7" }, second];

  it("같은 단추로 열었을 때와 지금을 오가고, 원고는 바꾸지 않는다", () => {
    render(<Harness pages={edited} />);
    expect(drawn()).toBe("지금");
    act(toggleStudioOpeningCompare);
    // 그때의 공통 요소까지 함께 그린다.
    expect([drawn(), message(), isStudioOpeningShown()]).toEqual(["draw:logo draw:a", "원고를 열었을 때의 모습이에요. 보기만 할 수 있어요.", true]);
    expect(document.activeElement).toBe(button("지금 모습 보기"));
    fireEvent.click(button("지금 모습 보기"));
    expect([drawn(), message(), isStudioOpeningShown()]).toEqual(["지금", "지금 모습이에요.", false]);
    fireEvent.click(button("열었을 때 모습 보기"));
    expect(drawn()).toBe("draw:logo draw:a");
    fireEvent.click(button("비교 끝내기"));
    expect([drawn(), getStudioOpeningCompare(), document.activeElement?.id]).toEqual(["지금", "off", "studio-canvas-workspace"]);
  });

  it("페이지 기록 없이 공통 요소만 바뀌어도 열었을 때와 지금을 오간다", () => {
    const pages = [first, second];
    const changedMaster = { elements: [stroke("new-logo", 450)] };
    render(<Harness pages={pages} currentMaster={changedMaster} />);
    act(toggleStudioOpeningCompare);
    expect(message()).toBe("원고를 열었을 때의 모습이에요. 보기만 할 수 있어요.");
    expect(drawn()).toBe("draw:logo draw:a");
    expect(button("지금 모습 보기").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(button("지금 모습 보기"));
    expect([drawn(), isStudioOpeningShown()]).toEqual(["지금", false]);
  });

  it("비교 중 공통 요소만 바뀌어도 지금으로 돌아오고, 공통 요소를 숨긴 페이지는 같은 모습으로 본다", () => {
    const hidden = { ...first, hideMaster: true };
    const pages = [hidden, second];
    rememberStudioOpenedDocument({ pages, master });
    const changedMaster = { elements: [stroke("new-logo", 450)] };
    const { rerender } = render(<Harness pages={pages} active={1} />);
    act(toggleStudioOpeningCompare);
    rerender(<Harness pages={pages} active={1} currentMaster={changedMaster} />);
    expect([drawn(), getStudioOpeningCompare()]).toEqual(["지금", "now"]);
    rerender(<Harness pages={pages} active={0} currentMaster={changedMaster} />);
    act(() => setStudioOpeningCompare("opening"));
    expect(message()).toBe("이 페이지는 열었을 때와 같아요.");
  });

  it("두 모습의 글이 같은 폭을 차지해, 같은 자리를 다시 눌러도 단추가 옮겨 가지 않는다", () => {
    const { container } = render(<Harness pages={edited} />);
    act(toggleStudioOpeningCompare);
    // 보이는 글과 자리만 잡는 글을 합치면 두 모습에서 같다. 자리만 잡는 글은 읽어 주지 않는다.
    const texts = () => [...container.querySelectorAll<HTMLElement>("[data-other]")].map((el) => [el.textContent, el.dataset["other"]]);
    const opening = texts();
    expect(opening).toHaveLength(2);
    fireEvent.click(button("지금 모습 보기"));
    expect(texts()).toEqual(opening.map(([shown, other]) => [other, shown]));
  });

  it("고른 것과 미리보기를 빼고 누를 수 없는 캔버스를 만든다", () => {
    const { result } = renderHook(() => useStudioOpeningView({ pages: edited, activePage: edited[0]!, suspended: false, project, master }));
    act(toggleStudioOpeningCompare);
    expect(result.current.canvas).toMatchObject({ bg: "#ffffff", canvasH: 1080, groups: [{ id: "g" }], masterRenderEls: [], selectedId: null, marqueeIds: [], canvasInteractionBlocked: true });
    // 지금의 공통 요소가 한 번 더 그려지지 않게 한다. 기억해 둔 페이지는 그대로다.
    expect(result.current.canvas!.activePage!.hideMaster).toBe(true);
    expect(first.hideMaster).toBeUndefined();
  });

  it("고치거나 캔버스와 비교 막대 밖을 누르거나 키를 누르면 지금 모습으로 돌아온다", () => {
    const { rerender } = render(<Harness pages={edited} />);
    const showOpening = () => act(() => { setStudioOpeningCompare("opening"); });
    showOpening();
    // 캔버스를 누르거나 스페이스로 화면을 옮기는 것은 보는 일이다.
    fireEvent.pointerDown(screen.getByTestId("canvas"));
    fireEvent.keyDown(document.body, { key: " " });
    fireEvent.keyDown(button("지금 모습 보기"), { key: "Enter" });
    expect(getStudioOpeningCompare()).toBe("opening");
    fireEvent.pointerDown(button("내보내기"));
    expect(getStudioOpeningCompare()).toBe("now");
    showOpening();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(getStudioOpeningCompare()).toBe("now");
    showOpening();
    fireEvent.keyDown(button("지금 모습 보기"), { key: "z", ctrlKey: true });
    expect(getStudioOpeningCompare()).toBe("now");
    showOpening();
    rerender(<Harness pages={[{ ...edited[0]!, bg: "#000000" }, second]} />);
    expect([getStudioOpeningCompare(), drawn()]).toEqual(["now", "지금"]);
  });

  it("내보내거나 저장하는 동안에는 지금 원고를 그린다", () => {
    const { rerender } = render(<Harness pages={edited} />);
    act(toggleStudioOpeningCompare);
    rerender(<Harness pages={edited} suspended />);
    expect([drawn(), isStudioOpeningShown()]).toEqual(["지금", false]);
  });

  it("바뀌지 않은 페이지와 나중에 만든 페이지에서는 그렇다고 말하고 오가지 않는다", () => {
    const added = page("p3", [stroke("c", 30)]);
    const pages = [...edited, added];
    const { rerender } = render(<Harness pages={pages} active={1} />);
    act(toggleStudioOpeningCompare);
    expect([message(), button("지금 모습 보기").getAttribute("aria-disabled")]).toEqual(["이 페이지는 열었을 때와 같아요.", "true"]);
    rerender(<Harness pages={pages} active={2} />);
    // 볼 옛 모습이 없으면 캔버스는 지금 원고이고 평소처럼 고칠 수 있다.
    expect([message(), drawn(), isStudioOpeningShown()]).toEqual(["이 페이지는 원고를 연 뒤에 만들었어요.", "지금", false]);
    fireEvent.click(button("열었을 때 모습 보기"));
    expect(drawn()).toBe("지금");
  });

  it("Esc로 끝내고, 새 원고를 열면 비교도 끝난다", () => {
    render(<Harness pages={edited} />);
    act(toggleStudioOpeningCompare);
    fireEvent.keyDown(button("지금 모습 보기"), { key: "Escape" });
    expect(getStudioOpeningCompare()).toBe("off");
    act(toggleStudioOpeningCompare);
    act(() => rememberStudioOpenedDocument({ pages: [second], master }));
    expect([getStudioOpeningCompare(), getStudioOpenedDocument()!.pages]).toEqual(["off", [second]]);
  });

  it("영어 화면에서는 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<Harness pages={edited} />);
    act(toggleStudioOpeningCompare);
    expect(button("Show now")).toBeTruthy();
    expect(container.querySelector("[data-studio-opening-compare]")!.outerHTML).not.toMatch(/[가-힣]/u);
  });
});
