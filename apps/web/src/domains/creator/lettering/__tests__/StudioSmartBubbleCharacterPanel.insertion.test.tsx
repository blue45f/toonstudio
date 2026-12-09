// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudioSmartBubbleCharacterPanel } from "../StudioSmartBubbleCharacterPanel";
import type { StudioSmartEditorAsset } from "../studio-smart-editor-insertion";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

describe("맞춤 요소와 텍스트 말풍선의 삽입", () => {
  it("모양 조절 결과를 SVG 삽입으로 보내고 기본 텍스트 말풍선 경로를 보존한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    const textBubble = vi.fn();
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} onInsertBubble={textBubble} />);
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

  it("캐릭터와 컷 테두리 조절값을 실제 SVG 요소로 삽입한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("tab", { name: /16파츠 캐릭터/u }));
    fireEvent.change(screen.getByRole("slider", { name: "머리 회전" }), { target: { value: "22" } });
    fireEvent.change(screen.getByLabelText("파트 색상"), { target: { value: "#f36475" } });
    fireEvent.click(screen.getByRole("button", { name: "캐릭터를 SVG 요소로 넣기" }));
    expect(insert.mock.calls[0]?.[0].svg).toContain("rotate(22 150 160)");
    expect(insert.mock.calls[0]?.[0].svg).toContain("#f36475");
    fireEvent.click(screen.getByRole("tab", { name: /가변 컷·9종 대지/u }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "컷 테두리를 SVG 요소로 넣기" }));
    expect(insert.mock.calls[1]?.[0].svg).toContain(" Q ");
    expect(insert.mock.calls[1]?.[0].svg).not.toContain("/*");
    fireEvent.click(screen.getByRole("tab", { name: /16파츠 캐릭터/u }));
    expect(screen.getByRole("slider", { name: "머리 회전" }).getAttribute("value")).toBe("22");
  });

  it("독백 말풍선에서 가시 설정을 조절한 미리보기와 삽입 SVG가 일치한다", () => {
    const insert = vi.fn<(asset: StudioSmartEditorAsset) => boolean>(() => true);
    render(<StudioSmartBubbleCharacterPanel onInsertAsset={insert} />);
    fireEvent.click(screen.getByRole("button", { name: /독백 성게형/u }));
    const before = screen.getByAltText("절차적 말풍선 SVG 프리뷰").getAttribute("src");
    fireEvent.change(screen.getByRole("slider", { name: /가시 길이/u }), { target: { value: "100" } });
    fireEvent.change(screen.getByRole("slider", { name: /길이 편차/u }), { target: { value: "0.9" } });
    fireEvent.change(screen.getByRole("slider", { name: /안쪽 비율/u }), { target: { value: "0.5" } });
    fireEvent.change(screen.getByRole("slider", { name: /가시 밑변 폭/u }), { target: { value: "8" } });
    fireEvent.change(screen.getByRole("slider", { name: /외곽 점선 길이/u }), { target: { value: "17" } });
    const after = screen.getByAltText("절차적 말풍선 SVG 프리뷰").getAttribute("src");
    expect(after).not.toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "현재 모양을 SVG 요소로 넣기" }));
    expect(after).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(insert.mock.calls[0]?.[0].svg ?? "")}`);
    expect(insert.mock.calls[0]?.[0].svg).toContain('stroke-dasharray="17 16"');
  });
});
