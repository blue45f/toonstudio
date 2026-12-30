// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { hangulOnScreen, showStudioIn } from "../../__fixtures__/studio-english-screen.test-support";
import { createDefaultEdProceduralBubbleParams, generateEdProceduralSpeechBubbleSvgPath } from "../studio-smart-editor-magic-suite";
import * as insertion from "../studio-smart-editor-insertion";
import { StudioSmartBubbleCharacterPanel } from "../StudioSmartBubbleCharacterPanel";
import type { StudioSmartEditorAsset } from "../studio-smart-editor-insertion";

afterEach(() => {
  cleanup();
  showStudioIn("ko");
  vi.restoreAllMocks();
});

describe("맞춤 요소와 텍스트 말풍선의 삽입", () => {
  it("대지의 실제1920×1080과 유효한 사용자 크기만 명령으로 전달한다", () => {
    const apply = vi.fn<(size: { width: number; height: number }) => boolean>(() => true);
    const { rerender } = render(<StudioSmartBubbleCharacterPanel onApplyArtboard={apply} />);
    fireEvent.click(screen.getByRole("tab", { name: "컷·대지" }));
    fireEvent.change(screen.getByRole("combobox", { name: "대지 규격 참고" }), { target: { value: "Presentation" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 페이지 대지에 적용" }));
    expect(apply).toHaveBeenLastCalledWith({ width: 1920, height: 1080 });
    expect(screen.getByRole("status").textContent).toContain("1920×1080px로 적용했어요");
    fireEvent.change(screen.getByRole("combobox", { name: "대지 규격 참고" }), { target: { value: "Custom" } });
    for (const value of ["5000", "512.5", "99"]) {
      fireEvent.change(screen.getByLabelText("대지 폭"), { target: { value } });
      expect(screen.getByRole("button", { name: "현재 페이지 대지에 적용" }).hasAttribute("disabled")).toBe(true);
      expect(screen.getByLabelText("대지 폭").getAttribute("aria-invalid")).toBe("true");
    }
    fireEvent.change(screen.getByLabelText("대지 폭"), { target: { value: "1024" } });
    fireEvent.change(screen.getByLabelText("대지 높이"), { target: { value: "3000" } });
    apply.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "현재 페이지 대지에 적용" }));
    expect(apply).toHaveBeenLastCalledWith({ width: 1024, height: 3000 });
    expect(screen.getByRole("status").textContent).toContain("적용하지 못했어요");
    rerender(<StudioSmartBubbleCharacterPanel onApplyArtboard={apply} insertionDisabled />);
    expect(screen.getByRole("button", { name: "현재 페이지 대지에 적용" }).hasAttribute("disabled")).toBe(true);
  });

  it("실제 프레임 삽입에 원래 꼭짓점·반경을 전달하고 거절과 잠금을 보존한다", () => {
    const insert = vi.fn(() => false);
    const { rerender } = render(<StudioSmartBubbleCharacterPanel onInsertFrame={insert} />);
    fireEvent.click(screen.getByRole("tab", { name: "컷·대지" }));
    fireEvent.click(screen.getByText(/컷 모서리 둥글기/u, { selector: "summary" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "편집 가능한 컷 프레임 넣기" }));
    expect(insert).toHaveBeenCalledWith({ version: 1, vertices: [
      { x: 20, y: 15, cornerRadius: 35 }, { x: 670, y: 40, cornerRadius: 35 },
      { x: 660, y: 420, cornerRadius: 35 }, { x: 15, y: 390, cornerRadius: 35 },
    ] }, expect.any(Function));
    expect(screen.getByRole("status").textContent).toContain("추가하지 못했어요");
    rerender(<StudioSmartBubbleCharacterPanel onInsertFrame={insert} insertionDisabled />);
    expect(screen.getByRole("button", { name: "편집 가능한 컷 프레임 넣기" }).hasAttribute("disabled")).toBe(true);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("모양 조절 결과를 SVG 삽입으로 보내고 기본 텍스트 말풍선 경로를 보존한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    const textBubble = vi.fn();
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} onInsertBubble={textBubble} />);
    fireEvent.click(screen.getByText("모양과 꼬리 조절"));
    fireEvent.change(screen.getByRole("slider", { name: /가시 뾰족함/u }), { target: { value: "4.3" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    const asset = insert.mock.calls[0]?.[0];
    expect(asset?.svg).toContain("<svg");
    expect(asset?.width).toBeGreaterThan(240);
    expect(textBubble).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("SVG 요소를 추가했어요");
    fireEvent.click(screen.getByRole("button", { name: "기본 텍스트 말풍선 넣기" }));
    expect(textBubble).toHaveBeenCalledWith("shout");
  });

  it("그림 파일 받기 단추는 보이는 글은 형식만, 이름은 하는 일까지 알려 준다", () => {
    render(<StudioSmartBubbleCharacterPanel />);
    for (const format of ["PNG", "WEBP", "SVG"]) {
      expect(screen.getByRole("button", { name: `말풍선 그림 파일 받기 (${format})` }).textContent).toBe(format);
    }
  });

  it("삽입 거부·예외·잠금에는 완료를 표시하지 않는다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => false);
    const { rerender } = render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    expect(screen.getByRole("status").textContent).toContain("추가하지 못했어요");
    insert.mockImplementation(() => { throw new Error("locked"); });
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    expect(screen.getByRole("status").textContent).not.toContain("추가했어요");
    rerender(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} insertionDisabled />);
    expect(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }).hasAttribute("disabled")).toBe(true);
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it("두 반전 방향은 독립적으로 전환하고 탭을 옮겨도 설정을 기억한다", () => {
    const onInsertAsset = vi.fn();
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={onInsertAsset} />);
    const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
    tab("캐릭터");
    const flip = (name: string) => screen.getByRole("button", { name });
    fireEvent.click(flip("좌우 반전"));
    expect(flip("좌우 반전").getAttribute("aria-pressed")).toBe("true");
    expect(flip("상하 반전").getAttribute("aria-pressed")).toBe("false");
    tab("말풍선");
    tab("캐릭터");
    expect(flip("좌우 반전").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(flip("좌우 반전"));
    expect(flip("좌우 반전").getAttribute("aria-pressed")).toBe("false");
    expect(onInsertAsset).not.toHaveBeenCalled();
  });

  it("캐릭터와 컷 테두리 조절값을 실제 SVG 요소로 삽입한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("tab", { name: "캐릭터" }));
    fireEvent.change(screen.getByRole("slider", { name: "머리 회전" }), { target: { value: "22" } });
    fireEvent.change(screen.getByLabelText("파트 색상"), { target: { value: "#f36475" } });
    fireEvent.click(screen.getByRole("button", { name: "캐릭터를 SVG 요소로 넣기" }));
    expect(insert.mock.calls[0]?.[0].svg).toContain("rotate(22 150 160)");
    expect(insert.mock.calls[0]?.[0].svg).toContain("#f36475");
    fireEvent.click(screen.getByRole("tab", { name: "컷·대지" }));
    fireEvent.click(screen.getByText(/컷 모서리 둥글기/u, { selector: "summary" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "컷 테두리를 SVG 요소로 넣기" }));
    expect(insert.mock.calls[1]?.[0].svg).toContain(" Q ");
    expect(insert.mock.calls[1]?.[0].svg).not.toContain("/*");
    fireEvent.click(screen.getByRole("tab", { name: "캐릭터" }));
    expect(screen.getByRole("slider", { name: "머리 회전" }).getAttribute("value")).toBe("22");
  });

  it("독백 말풍선에서 가시 설정을 조절한 미리보기와 삽입 SVG가 일치한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("button", { name: "독백" }));
    const before = screen.getByAltText("말풍선 미리보기").getAttribute("src");
    fireEvent.click(screen.getByText("모양과 꼬리 조절"));
    fireEvent.change(screen.getByRole("slider", { name: /가시 길이/u }), { target: { value: "100" } });
    fireEvent.change(screen.getByRole("slider", { name: /길이 편차/u }), { target: { value: "0.9" } });
    fireEvent.change(screen.getByRole("slider", { name: /안쪽 비율/u }), { target: { value: "0.5" } });
    fireEvent.change(screen.getByRole("slider", { name: /가시 밑변 폭/u }), { target: { value: "8" } });
    fireEvent.change(screen.getByRole("slider", { name: /외곽 점선 길이/u }), { target: { value: "17" } });
    const after = screen.getByAltText("말풍선 미리보기").getAttribute("src");
    expect(after).not.toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    expect(after).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(insert.mock.calls[0]?.[0].svg ?? "")}`);
    expect(insert.mock.calls[0]?.[0].svg).toContain('stroke-dasharray="17 16"');
  });
});

describe("벡터 모양 선택과 미리보기", () => {
  it("여섯 모양의 그림과 미리보기, SVG와 텍스트 말풍선의 삽입 명령을 맞춘다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    const textBubble = vi.fn();
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} onInsertBubble={textBubble} />);
    const shapes = within(screen.getByRole("group", { name: "말풍선 모양" }));
    expect(shapes.getAllByRole("button")).toHaveLength(6);
    const settings = screen.getByText("모양과 꼬리 조절").closest("details");
    expect(settings?.open).toBe(false);

    for (const [name, shape, variant] of [
      ["타원", "Ellipse", "speech"], ["사각", "Rectangle", "box"], ["외침", "Shout", "shout"],
      ["생각", "Thought", "thought"], ["독백", "SelfTalk", "whisper"], ["둥근 사각", "Squircle", "speech"],
    ] as const) {
      const button = shapes.getByRole("button", { name });
      const geometry = generateEdProceduralSpeechBubbleSvgPath(createDefaultEdProceduralBubbleParams(shape, "Action"));
      expect(button.querySelector('svg[aria-hidden="true"] path')?.getAttribute("d")).toBe(geometry.bodyPathD);
      fireEvent.click(button);
      expect(shapes.getByRole("button", { pressed: true })).toBe(button);
      const preview = screen.getByAltText("말풍선 미리보기").getAttribute("src");
      fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
      const asset = insert.mock.lastCall?.[0];
      expect(asset?.proceduralSvg).toMatchObject({ kind: "bubble", params: { shapeType: shape } });
      expect(preview).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset?.svg ?? "")}`);
      fireEvent.click(screen.getByRole("button", { name: "기본 텍스트 말풍선 넣기" }));
      expect(textBubble).toHaveBeenLastCalledWith(variant);
    }
    expect(settings?.open).toBe(false);
  });

  it("선택한 모양에 영향을 주는 설정만 펼치고 조절한 값과 꼬리 방향을 삽입한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("button", { name: "생각" }));
    fireEvent.click(screen.getByText("모양과 꼬리 조절"));
    expect(screen.queryByRole("slider", { name: "가시 수" })).toBeNull();
    fireEvent.change(screen.getByRole("slider", { name: "구름 굴곡 수" }), { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "없음" }));
    expect(screen.queryByRole("slider", { name: "꼬리 두께" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "오른쪽" }));
    fireEvent.change(screen.getByRole("slider", { name: "꼬리 두께" }), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    expect(insert.mock.lastCall?.[0].proceduralSvg).toMatchObject({
      params: { shapeType: "Thought", numCurves: 18, hasTail: true, tailTipOffset: [52, 92], tailThickness: 80 },
    });
  });

  it("키보드로 탭을 순환하고 화면 언어가 바뀌어도 설정과 실제 선택을 보존한다", () => {
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={() => true} onInsertBubble={vi.fn()} />);
    const panel = screen.getByTestId("tooning-editor-bubble-character-panel");
    fireEvent.click(screen.getByRole("button", { name: "독백" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    showStudioIn("en");
    expect(hangulOnScreen(panel)).toEqual([]);
    expect(screen.getByRole("button", { name: "Aside", pressed: true })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("SVG");
    const tabs = within(screen.getByRole("tablist", { name: "Vector tools" }));
    for (const [key, name] of [
      ["ArrowRight", "Character"], ["End", "Panel & size"], ["ArrowRight", "Bubbles"],
      ["ArrowLeft", "Panel & size"], ["Home", "Bubbles"],
    ] as const) {
      fireEvent.keyDown(tabs.getByRole("tab", { selected: true }), { key });
      const tab = tabs.getByRole("tab", { name, selected: true });
      expect(document.activeElement).toBe(tab);
      expect(tab.tabIndex).toBe(0);
      expect(screen.getByRole("tabpanel", { name }).id).toBe(tab.getAttribute("aria-controls"));
      expect(hangulOnScreen(panel)).toEqual([]);
    }
    expect(screen.getByRole("button", { name: "Aside", pressed: true })).toBeTruthy();
  });

  it("연결 대기 중 페이지가 바뀌면 결과를 버리고, 잠금 중에는 넣기를 막는다", async () => {
    const asset = insertion.buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams());
    let finish: (result: StudioSmartEditorAsset) => void = () => { throw new Error("연결 요청이 없어요."); };
    const pending = new Promise<StudioSmartEditorAsset>(resolve => { finish = resolve; });
    const join = vi.spyOn(insertion, "buildSmartEditorMergedBubbleAsset").mockReturnValueOnce(pending);
    const insert = vi.fn(() => true);
    const text = vi.fn();
    const props = { onInsertAsset: insert, onInsertBubble: text };
    const { rerender } = render(<StudioSmartBubbleCharacterPanel {...props} insertionTargetKey="first" />);
    fireEvent.click(screen.getByText("말풍선 연결"));
    fireEvent.change(screen.getByRole("combobox", { name: "병합할 말풍선 개수" }), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "연결 말풍선 만들기" }));
    expect(join).toHaveBeenCalledWith(expect.objectContaining({ shapeType: "Shout" }), 5);
    expect(screen.getByRole("button", { name: "말풍선 연결 중…" })).toHaveProperty("disabled", true);
    rerender(<StudioSmartBubbleCharacterPanel {...props} insertionTargetKey="second" insertionDisabled />);
    await act(async () => { finish(asset); await pending; });
    expect(screen.queryByAltText("연결 말풍선 미리보기")).toBeNull();
    for (const name of ["현재 모양을 SVG 요소로 넣기", "기본 텍스트 말풍선 넣기"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveProperty("disabled", true);
      fireEvent.click(button);
    }
    expect(insert).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
  });
});
