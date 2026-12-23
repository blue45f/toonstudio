// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudioSmartBubbleCharacterPanel } from "../StudioSmartBubbleCharacterPanel";
import type { StudioSmartEditorAsset } from "../studio-smart-editor-insertion";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

describe("맞춤 요소와 텍스트 말풍선의 삽입", () => {
  it("대지의 실제1920×1080과 유효한 사용자 크기만 명령으로 전달한다", () => {
    const apply = vi.fn<(size: { width: number; height: number }) => boolean>(() => true);
    const { rerender } = render(<StudioSmartBubbleCharacterPanel onApplyArtboard={apply} />);
    fireEvent.click(screen.getByRole("tab", { name: /가변 컷·9종 대지/u }));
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
    fireEvent.click(screen.getByRole("tab", { name: /가변 컷·9종 대지/u }));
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
