// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PictureBookHotspotEditor } from "./PictureBookHotspotEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PictureBookHotspotEditor", () => {
  it("기본 그래프를 열고 핫스팟 추가·동작 변경·접지선 토글·호환 고지를 제공한다", () => {
    const onChange = vi.fn();
    render(<PictureBookHotspotEditor trimPresetId="square-210" onChangeGraph={onChange} />);

    expect(screen.getByTestId("picture-book-hotspot-editor")).toBeTruthy();
    expect(screen.getByTestId("picture-book-spread-guide-svg")).toBeTruthy();
    expect(screen.getByTestId("picture-book-compat-matrix").textContent).toContain(
      "표준 EPUB3는 접근성 텍스트·선택적 오디오 위주이며, 탭 분기·핫스팟은 ToonStudio 웹 리더에서 동작해요.",
    );

    // 핫스팟 추가
    fireEvent.click(screen.getByRole("button", { name: /핫스팟 추가/ }));
    expect(onChange).toHaveBeenCalled();
    expect(screen.getByTestId("hotspot-box-hs-2")).toBeTruthy();

    // 동작을 효과음 재생으로 전환 → 오디오 ID 입력칸 노출
    fireEvent.change(screen.getByLabelText("핫스팟 동작"), { target: { value: "play-sfx" } });
    expect(screen.getByPlaceholderText("예: door-knock")).toBeTruthy();

    // 접지선 토글 끄기
    fireEvent.click(screen.getByRole("button", { name: "접지선 가이드" }));
    expect(screen.queryByTestId("picture-book-spread-guide-svg")).toBeNull();

    // 단면 전환
    fireEvent.click(screen.getByRole("button", { name: "펼침면" }));
    expect(screen.getByRole("button", { name: "단면" })).toBeTruthy();
  });

  it("자막 대체 텍스트가 비어 있으면 .tsbook.json 내보내기를 차단하고 안내한다", () => {
    const createObjectUrl = vi.fn(() => "blob:tsbook");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
    render(<PictureBookHotspotEditor trimPresetId="square-250" />);

    fireEvent.change(screen.getByLabelText("자막 대체 텍스트"), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("picture-book-export-tsbook"));

    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("자막 대체 텍스트");
  });

  it("유효한 상태에서 .tsbook.json 내려받기를 실행한다", () => {
    const createObjectUrl = vi.fn(() => "blob:tsbook-valid");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(<PictureBookHotspotEditor trimPresetId="square-210" />);
    fireEvent.click(screen.getByTestId("picture-book-export-tsbook"));

    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:tsbook-valid");
    expect(screen.getByRole("status").textContent).toContain(".tsbook.json 파일을 저장했어요.");
  });
});
