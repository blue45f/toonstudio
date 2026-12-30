// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioExpandedToolUiStage } from "../studio-cuttoon-editor/StudioExpandedToolUiStage";
import { StudioLiveCanvasBridgeContext, type StudioLiveCanvasBridgeValue } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { StudioBubbleEmotionGallery } from "./StudioBubbleEmotionGallery";
import { StudioParametricEmotionBubblePanel } from "./StudioParametricEmotionBubblePanel";

import type { StudioShapedBalloon } from "./studio-shaped-balloon";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

function setPanelOpen(open: boolean) {
  const details = document.querySelector<HTMLDetailsElement>("[data-studio-parametric-emotion-bubble]");
  if (!details) throw new Error("감정 말풍선 패널이 없습니다.");
  details.open = open;
  fireEvent(details, new Event("toggle"));
}

function open() { setPanelOpen(true); }

/** 미리보기에 그려진 테두리의 점과 굵기. */
function drawn(label: string) {
  const outline = screen.getByRole("img", { name: label }).querySelector("polygon")!;
  return { points: outline.getAttribute("points")!.split(" ").map(Number), width: Number(outline.getAttribute("stroke-width")), color: outline.getAttribute("stroke") };
}

/** 다시 그릴 때까지 기다렸다가 넣는다. */
async function add(name = "캔버스에 넣기") {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

describe("감정 말풍선 만들기", () => {
  it("처음에는 접혀 있고 직접 다듬고 접으면 넣을 윤곽과 대사를 기억한다", async () => {
    const insert = vi.fn<(balloon: StudioShapedBalloon) => void>();
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={insert} />);
    const details = document.querySelector<HTMLDetailsElement>("details.bubble-style-section");
    const summary = details?.querySelector("summary");
    expect(details?.open).toBe(false);
    expect(details?.hasAttribute("name")).toBe(false);
    expect(summary?.querySelector('[aria-hidden="true"] svg')).toBeTruthy();
    expect(summary?.textContent).toContain("외침");
    expect(screen.queryByRole("slider")).toBeNull();
    open();
    fireEvent.change(screen.getByLabelText("내 대사로 미리보기"), { target: { value: "조금만 더!" } });
    fireEvent.change(screen.getByLabelText("가시 개수"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "꼬리" }));
    await add();
    const first = insert.mock.calls[0]?.[0];
    expect(first).toMatchObject({ text: "조금만 더!", tail: "none" });
    setPanelOpen(false);
    expect(summary?.querySelector("polygon")?.getAttribute("points")).toBe(first?.customShapePoints.join(" "));
    expect(summary?.textContent).toContain("직접 다듬음");
    open();
    expect(screen.getByRole<HTMLInputElement>("slider", { name: "가시 개수" }).value).toBe("11");
    expect(screen.getByRole("button", { name: "꼬리" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "내 대사로 미리보기" }).value).toBe("조금만 더!");
    await add();
    expect(insert.mock.calls[1]?.[0]).toEqual(first);
  });

  it("모양과 갤러리를 오가도 대사를 공유하고 조절값은 각자 유지한다", async () => {
    const insert = vi.fn<(balloon: StudioShapedBalloon) => void>();
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={insert} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "둥근 사각" }));
    fireEvent.change(screen.getByLabelText("선 두께"), { target: { value: "5.5" } });
    fireEvent.change(screen.getByLabelText("내 대사로 미리보기"), { target: { value: "여기야!" } });
    fireEvent.click(screen.getByRole("button", { name: "감정 갤러리" }));
    const strength = await screen.findByRole("slider", { name: "감정 강도" }, { timeout: 15_000 });
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("여기야!");
    fireEvent.change(strength, { target: { value: "37" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "이쪽이야!" } });
    setPanelOpen(false);
    open();
    expect(screen.getByRole("button", { name: "감정 갤러리" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("감정 강도").getAttribute("aria-valuetext")).toBe("37%");
    await add("놀람 말풍선 넣기");
    fireEvent.click(screen.getByRole("button", { name: "모양 다듬기" }));
    expect(screen.getByRole("button", { name: "둥근 사각" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("선 두께").getAttribute("aria-valuetext")).toBe("5.5px");
    await add();
    expect(insert.mock.calls.map(([balloon]) => balloon.text)).toEqual(["이쪽이야!", "이쪽이야!"]);
    expect(insert.mock.calls[1]?.[0].strokeWidth).toBe(5.5);
    fireEvent.click(screen.getByRole("button", { name: "감정 갤러리" }));
    expect(screen.getByLabelText("감정 강도").getAttribute("aria-valuetext")).toBe("37%");
  }, 30_000);

  it("다듬은 값이 미리보기에 나타나고, 보이는 윤곽과 선 굵기 그대로 넣는다", async () => {
    const insert = vi.fn<(balloon: StudioShapedBalloon) => void>();
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={insert} />);
    open();
    await add();
    const first = insert.mock.calls[0]![0];
    expect(drawn("넣을 말풍선").points).toEqual(first.customShapePoints);

    fireEvent.change(screen.getByLabelText("가시 개수"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("선 두께"), { target: { value: "6" } });
    await add();
    const second = insert.mock.calls[1]![0];
    const shown = drawn("넣을 말풍선");
    expect(shown.points).toEqual(second.customShapePoints);
    expect(shown.width).toBe(6);
    expect(second.strokeWidth).toBe(6);
    // 가시가 22개에서 9개로 줄어든 만큼 점도 준다.
    expect(second.customShapePoints.length).toBeLessThan(first.customShapePoints.length / 1.5);
    expect(document.querySelector("summary")!.textContent).toContain("직접 다듬음");
  });

  it("고른 모양을 바꾸는 조절기만 보여 준다", () => {
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={vi.fn()} />);
    open();
    const sliders = () => screen.getAllByRole("slider").map((slider) => slider.closest("div")!.querySelector("label")!.textContent);
    expect(sliders()).toEqual(["가시 개수", "가시 길이", "흐트러짐", "선 두께"]);
    expect(screen.getByLabelText("흐트러짐").getAttribute("aria-valuetext")).toBe("65%");
    fireEvent.click(screen.getByRole("button", { name: "둥근 사각" }));
    expect(sliders()).toEqual(["볼록함", "흐트러짐", "선 두께"]);
    fireEvent.click(screen.getByRole("button", { name: "설렘" }));
    expect(sliders()).toEqual(["구름 개수", "구름 크기", "흐트러짐", "선 두께"]);
  });

  it("꼬리를 끄면 꼬리 없는 말풍선이 들어가고, 혼잣말은 꼬리 없이 시작한다", async () => {
    const insert = vi.fn<(balloon: StudioShapedBalloon) => void>();
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={insert} />);
    open();
    const tail = () => screen.getByRole("button", { name: "꼬리" });
    await add();
    fireEvent.click(tail());
    await add();
    const lowest = ({ customShapePoints }: StudioShapedBalloon) => Math.max(...customShapePoints.filter((_, index) => index % 2 === 1));
    expect(insert.mock.calls.map(([{ tail: side }]) => side)).toEqual(["left", "none"]);
    expect(lowest(insert.mock.calls[1]![0])).toBeLessThan(lowest(insert.mock.calls[0]![0]) - 20);
    fireEvent.click(screen.getByRole("button", { name: "혼잣말" }));
    expect(tail().getAttribute("aria-pressed")).toBe("false");
  });

  it("열린 원고가 없으면 넣는 척하지 않고 까닭을 알린다", async () => {
    render(<StudioParametricEmotionBubblePanel />);
    open();
    expect(await screen.findByRole("img", { name: "넣을 말풍선" })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "캔버스에 넣기" }).disabled).toBe(true);
    expect(screen.getByText("원고를 열면 넣을 수 있어요.")).toBeTruthy();
  });

  it("영어 화면에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    render(<StudioParametricEmotionBubblePanel onInsertBalloon={vi.fn()} />);
    open();
    await screen.findByRole("img", { name: "Balloon to add" });
    for (const shape of ["Oval", "Rounded", "Box", "Mutter", "Shout", "Thought"]) {
      fireEvent.click(screen.getByRole("button", { name: shape }));
      expect(document.body.innerHTML).not.toMatch(/[가-힣]/u);
    }
    fireEvent.click(screen.getByRole("button", { name: "Mood gallery" }));
    await waitFor(() => expect(screen.getAllByRole("img", { name: /balloon preview$/u })).toHaveLength(6), { timeout: 15_000 });
    expect(document.body.innerHTML).not.toMatch(/[가-힣]/u);
  }, 30_000);
});

describe("감정 갤러리에서 넣기", () => {
  it("쓴 대사와 고른 강도로 보이는 말풍선을 그대로 넣는다", async () => {
    const insert = vi.fn<(balloon: StudioShapedBalloon) => void>();
    render(<StudioBubbleEmotionGallery onInsertBalloon={insert} />);
    await add("분노 말풍선 넣기");
    fireEvent.change(screen.getByLabelText("내 대사로 미리보기"), { target: { value: "저리 가!" } });
    fireEvent.change(screen.getByLabelText("감정 강도"), { target: { value: "100" } });
    await add("분노 말풍선 넣기");
    const [sample, mine] = insert.mock.calls.map(([balloon]) => balloon) as [StudioShapedBalloon, StudioShapedBalloon];
    expect([sample.text, mine.text]).toEqual(["그만해!!!", "저리 가!"]);
    expect(mine.fontSize).toBeGreaterThan(sample.fontSize!);
    expect(drawn("분노 말풍선 미리보기")).toEqual({ points: mine.customShapePoints, width: mine.strokeWidth, color: "#e5484d" });
  });
});

describe("확장 도구 서랍의 감정 말풍선", () => {
  function openStage(bridge: Partial<StudioLiveCanvasBridgeValue> | null) {
    const [onActivity, onCloseDrawer] = [vi.fn(), vi.fn()];
    render(
      <StudioLiveCanvasBridgeContext value={bridge as StudioLiveCanvasBridgeValue | null}>
        <StudioExpandedToolUiStage loaderId="parametric-emotion-bubble-panel" primaryExportName="StudioParametricEmotionBubblePanel"
          loadedModule={{ StudioParametricEmotionBubblePanel }} onBack={vi.fn()} onActivity={onActivity} onCloseDrawer={onCloseDrawer} />
      </StudioLiveCanvasBridgeContext>,
    );
    open();
    return { onActivity, onCloseDrawer };
  }

  it("열린 원고에 실제로 넣고 나서 알리고 서랍을 닫는다", async () => {
    const addShapedBubble = vi.fn<NonNullable<StudioLiveCanvasBridgeValue["addShapedBubble"]>>(() => true);
    const { onActivity, onCloseDrawer } = openStage({ projectId: "work", pages: [], currentPageId: "page", addShapedBubble });
    await add();
    expect(addShapedBubble.mock.calls[0]![0].customShapePoints.length).toBeGreaterThan(20);
    expect(onActivity).toHaveBeenCalledWith("말풍선을 원고에 넣었어요.");
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });

  it("잠긴 페이지라 넣지 못했으면 넣었다고 하지 않는다", async () => {
    const { onActivity, onCloseDrawer } = openStage({ projectId: "work", pages: [], currentPageId: "page", addShapedBubble: () => false });
    await add();
    await act(async () => { await Promise.resolve(); });
    expect(onActivity).not.toHaveBeenCalled();
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });
});
