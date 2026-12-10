// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dDistanceLineControls, StudioBg3dDistanceToneControls, StudioBg3dStyleNumber } from "./StudioBg3dDistanceStyleControls";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { serializeStudioBg3dToneClipboard } from "./studio-bg3d-tone-clipboard";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("거리 스타일의 접근 가능한 편집", () => {
  it("숫자 Enter와 blur는 한 번만 제출하고 빈 입력·Escape는 문서를 바꾸지 않는다", () => {
    const onCommit = vi.fn();
    render(<StudioBg3dStyleNumber id="width" label="선 두께" value={2} min={0.25} max={8} step={0.05} onCommit={onCommit} />);
    const number = screen.getByRole("spinbutton", { name: "선 두께" });
    fireEvent.change(number, { target: { value: "3.25" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(number, { key: "Enter" }); fireEvent.blur(number);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(3.25);
    onCommit.mockClear();
    fireEvent.change(number, { target: { value: "" } }); fireEvent.blur(number);
    fireEvent.change(number, { target: { value: "4" } }); fireEvent.keyDown(number, { key: "Escape" }); fireEvent.blur(number);
    expect(onCommit).not.toHaveBeenCalled();
    if (!(number instanceof HTMLInputElement)) throw new Error("숫자 입력 없음");
    expect(number.value).toBe("2");
    expect(number.className).toContain("min-h-11");
  });

  it("range 드래그·키 조작은 종료 때 한 단계만 제출하고 외부 문서 변경 뒤의 초안은 버린다", () => {
    const onCommit = vi.fn();
    const props = { id: "density", label: "톤 밀도", value: 60, min: 1, max: 200, step: 1, onCommit };
    const view = render(<StudioBg3dStyleNumber {...props} />);
    const slider = screen.getByRole("slider", { name: "톤 밀도" });
    fireEvent.change(slider, { target: { value: "70" } }); fireEvent.change(slider, { target: { value: "90" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider); fireEvent.blur(slider);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(90);
    onCommit.mockClear();
    fireEvent.change(slider, { target: { value: "80" } });
    view.rerender(<StudioBg3dStyleNumber {...props} value={100} />);
    fireEvent.keyUp(slider, { key: "ArrowRight" }); fireEvent.blur(slider);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("출력 픽셀 기준 전환은 현재 화면 높이를 기억하고 켜면 null로 해제한다", () => {
    const onChange = vi.fn();
    const line = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line;
    const view = render(<StudioBg3dDistanceLineControls line={line} onChange={onChange} referenceHeight={812} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "출력 픽셀 기준 선 두께" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ widthReferenceHeight: 812 });
    view.rerender(<StudioBg3dDistanceLineControls line={{ ...line, widthReferenceHeight: 812 }} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "출력 픽셀 기준 선 두께" }));
    expect(onChange).toHaveBeenLastCalledWith({ widthReferenceHeight: null });
  });

  it("유효한 톤 텍스트는 한 번에 붙여넣고 잘못된 텍스트는 설명한다", async () => {
    const tone = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone;
    const onChange = vi.fn();
    render(<StudioBg3dDistanceToneControls tone={tone} onChange={onChange} />);
    const text = screen.getByRole("textbox", { name: "톤 설정 텍스트" });
    fireEvent.change(text, { target: { value: "잘못된 설정" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "톤 붙여넣기" })));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("유효한");
    fireEvent.change(text, { target: { value: serializeStudioBg3dToneClipboard(tone) } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "톤 붙여넣기" })));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...tone, distanceDensity: null, waveAmount: 0, inkStrength: 1 });
  });

  it("클립보드 읽기 중 컷이 바뀌면 이전 요청을 새 컷에 적용하지 않는다", async () => {
    let resolveRead: (text: string) => void = () => { throw new Error("클립보드 요청 없음"); };
    const readText = vi.fn(() => new Promise<string>((resolve) => { resolveRead = resolve; }));
    vi.stubGlobal("navigator", { clipboard: { readText } });
    const tone = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone;
    const onChange = vi.fn();
    const view = render(<StudioBg3dDistanceToneControls tone={tone} onChange={onChange} contextKey={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "톤 붙여넣기" }));
    expect(readText).toHaveBeenCalledOnce();
    view.rerender(<StudioBg3dDistanceToneControls tone={tone} onChange={onChange} contextKey={{}} />);
    await act(async () => resolveRead(serializeStudioBg3dToneClipboard(tone)));
    expect(onChange).not.toHaveBeenCalled();
  });
});
