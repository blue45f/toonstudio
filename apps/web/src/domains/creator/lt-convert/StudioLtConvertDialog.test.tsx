// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  StudioLtConvertDialog,
  type StudioLtConvertDialogSource,
} from "./StudioLtConvertDialog";

import type { StudioLtConvertResult } from "./studio-lt-convert";

// jsdom의 실제 캔버스가 받는 ImageData 생성자를 사용한다. 구조만 같은 가짜 객체는 네이티브 putImageData에서 거절된다.
beforeAll(() => {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("LT 미리보기 테스트에는 실제 2D 캔버스가 필요합니다.");
  vi.stubGlobal("ImageData", context.createImageData(1, 1).constructor);
});
afterAll(() => vi.unstubAllGlobals());

function makeSource(status: StudioLtConvertDialogSource["status"]): StudioLtConvertDialogSource {
  if (status !== "ready") {
    return {
      status,
      imageData: null,
      error: status === "error" ? "소스 오류" : null,
      label: "테스트 소스",
    };
  }
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = 200;
    data[index + 1] = 200;
    data[index + 2] = 200;
    data[index + 3] = 255;
  }
  return {
    status: "ready",
    imageData: new ImageData(data, 4, 4),
    error: null,
    label: "테스트 소스",
  };
}

function renderDialog(overrides?: Partial<Parameters<typeof StudioLtConvertDialog>[0]>) {
  const onImportImage = vi.fn();
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(
    <StudioLtConvertDialog
      open
      source={makeSource("ready")}
      applyError={null}
      onImportImage={onImportImage}
      onApply={onApply}
      onCancel={onCancel}
      {...overrides}
    />,
  );
  return { onImportImage, onApply, onCancel };
}

afterEach(cleanup);

describe("StudioLtConvertDialog", () => {
  it("제목·슬라이더 3종·미리보기 토글·적용/취소 버튼을 렌더링한다", () => {
    renderDialog();
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "원본" }));
    const preview = screen.getByRole("dialog").querySelector("canvas");
    expect(preview?.width).toBe(4);
    expect(Array.from(preview!.getContext("2d")!.getImageData(0, 0, 1, 1).data)).toEqual([200, 200, 200, 255]);
    expect(screen.getByText("LT 변환")).toBeTruthy();
    expect(screen.getByLabelText("톤 농도")).toBeTruthy();
    expect(screen.getByLabelText("선 굵기")).toBeTruthy();
    expect(screen.getByLabelText("선 임계값")).toBeTruthy();
    expect(screen.getByLabelText("도트 스크린톤")).toBeTruthy();
    expect(screen.getByRole("button", { name: "원본" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "선화" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "톤" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "원고에 선화·톤 추가" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "취소" })).toBeTruthy();
  });

  it("슬라이더를 움직이면 표시 값이 바뀐다", () => {
    renderDialog();
    const toneSlider = screen.getByLabelText("톤 농도");
    expect(screen.getByText("4단계")).toBeTruthy();
    fireEvent.change(toneSlider, { target: { value: "8" } });
    expect(screen.getByText("8단계")).toBeTruthy();

    const thicknessSlider = screen.getByLabelText("선 굵기");
    fireEvent.change(thicknessSlider, { target: { value: "5" } });
    expect(screen.getByText("5px")).toBeTruthy();
  });

  it("미리보기 토글 버튼의 aria-pressed가 바뀐다", () => {
    renderDialog();
    const lineTab = screen.getByRole("button", { name: "선화" });
    const toneTab = screen.getByRole("button", { name: "톤" });
    expect(lineTab.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toneTab);
    expect(toneTab.getAttribute("aria-pressed")).toBe("true");
    expect(lineTab.getAttribute("aria-pressed")).toBe("false");
  });

  it("적용을 누르면 선화·톤 ImageData 쌍이 onApply로 전달된다", () => {
    const { onApply } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "원고에 선화·톤 추가" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const result = onApply.mock.calls[0]?.[0] as StudioLtConvertResult;
    expect(result.lineLayer).toBeInstanceOf(ImageData);
    expect(result.toneLayer).toBeInstanceOf(ImageData);
    expect(result.lineLayer.width).toBe(4);
    expect(result.toneLayer.height).toBe(4);
  });

  it("소스가 준비되지 않으면 적용 버튼이 비활성화된다", () => {
    renderDialog({ source: makeSource("capturing") });
    const applyButton = screen.getByRole("button", { name: "원고에 선화·톤 추가" });
    expect((applyButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("소스를 불러오는 중…")).toBeTruthy();
  });

  it("소스 오류 상태에서는 오류 메시지와 이미지 불러오기를 보여준다", () => {
    const { onImportImage } = renderDialog({ source: makeSource("error") });
    expect(screen.getByRole("alert").textContent).toContain("소스 오류");
    const fileInput = screen.getByLabelText("이미지 파일 불러오기");
    const file = new File(["x"], "test.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    expect(onImportImage).toHaveBeenCalledTimes(1);
    expect(onImportImage.mock.calls[0]?.[0]).toBe(file);
  });

  it("applyError가 있으면 경고로 표시한다", () => {
    renderDialog({ applyError: "레이어 저장 실패" });
    expect(screen.getByRole("alert").textContent).toContain("레이어 저장 실패");
  });

  it("open이 false면 아무것도 렌더링하지 않는다", () => {
    const { container } = render(
      <StudioLtConvertDialog
        open={false}
        source={makeSource("ready")}
        applyError={null}
        onImportImage={vi.fn()}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("미리보기 탭에서 좌우 화살표와 Home/End 키로 로빙 탭인덱스 전환이 동작한다", () => {
    renderDialog();
    const originalTab = screen.getByRole("button", { name: "원본" });
    const lineTab = screen.getByRole("button", { name: "선화" });
    const toneTab = screen.getByRole("button", { name: "톤" });

    expect(lineTab.getAttribute("tabindex")).toBe("0");
    expect(originalTab.getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(lineTab, { key: "ArrowRight" });
    expect(toneTab.getAttribute("aria-pressed")).toBe("true");
    expect(toneTab.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(toneTab, { key: "Home" });
    expect(originalTab.getAttribute("aria-pressed")).toBe("true");
    expect(originalTab.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(originalTab, { key: "End" });
    expect(toneTab.getAttribute("aria-pressed")).toBe("true");
  });

  it("실시간 3층 분리 SVG 미리보기(외곽선+먹베타+스크린톤)가 옵션 변경에 즉시 반응한다", () => {
    renderDialog();
    const preview = screen.getByTestId("lt-three-layer-stack-preview");
    const svg = preview.querySelector('svg[data-visual-glyph="lt-three-layer-stack"]');
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("data-extract-black-fill")).toBe("false");
    expect(svg?.getAttribute("data-screentone")).toBe("false");

    fireEvent.change(screen.getByLabelText("선 굵기"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("톤 농도"), { target: { value: "8" } });
    fireEvent.click(screen.getByLabelText("먹베타 추출"));
    fireEvent.click(screen.getByLabelText("도트 스크린톤"));

    const updated = preview.querySelector('svg[data-visual-glyph="lt-three-layer-stack"]');
    expect(updated?.getAttribute("data-line-thickness")).toBe("5");
    expect(updated?.getAttribute("data-tone-density")).toBe("8");
    expect(updated?.getAttribute("data-extract-black-fill")).toBe("true");
    expect(updated?.getAttribute("data-screentone")).toBe("true");
  });

  it("선 세선화(NMS)와 먹베타 추출 체크박스 및 먹베타 임계값 슬라이더가 동작한다", () => {
    renderDialog();
    const nmsCheckbox = screen.getByLabelText("선 세선화 (NMS)") as HTMLInputElement;
    const blackFillCheckbox = screen.getByLabelText("먹베타 추출") as HTMLInputElement;
    expect(nmsCheckbox.checked).toBe(false);
    expect(blackFillCheckbox.checked).toBe(false);
    expect(screen.queryByLabelText("먹베타 임계값")).toBeNull();

    fireEvent.click(nmsCheckbox);
    expect(nmsCheckbox.checked).toBe(true);

    fireEvent.click(blackFillCheckbox);
    expect(blackFillCheckbox.checked).toBe(true);
    const thresholdSlider = screen.getByLabelText("먹베타 임계값");
    expect(thresholdSlider).toBeTruthy();
    fireEvent.change(thresholdSlider, { target: { value: "30" } });
    expect(screen.getByText("30%")).toBeTruthy();
  });
});
