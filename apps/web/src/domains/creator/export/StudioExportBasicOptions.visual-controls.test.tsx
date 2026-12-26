// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { StudioExportBasicOptions } from "./StudioExportBasicOptions";

// 파일 경계만 대체하고 실제 합성 미리보기·위치 입력·요약을 함께 렌더한다.
vi.mock("./studio-export", () => ({
  EXPORT_FORMATS: ["png", "jpg", "webp"], EXPORT_SCALES: [1, 2, 3],
  exportFormatLabel: (format: string) => format === "jpg" ? "JPG" : format === "webp" ? "WebP" : "PNG",
  canCopyImageToClipboard: () => false,
}));

type Props = ComponentProps<typeof StudioExportBasicOptions>;
function props(overrides: Partial<Props> = {}): Props {
  return {
    canvasWidth: 800, canvasHeight: 1200, exportScale: 1, exportFormat: "png", exportTransparent: true,
    watermark: { enabled: true, text: "© 작가", position: "br", opacity: 0.55, size: 0.028, repeatTile: false, blendMode: "multiply", antiAiNoiseEnabled: true },
    isExporting: false, busy: false,
    setExportScale: vi.fn(), setExportFormat: vi.fn(), setExportTransparent: vi.fn(), setExportPresetId: vi.fn(),
    setWatermark: vi.fn(), onCopyToClipboard: vi.fn(), ...overrides,
  };
}

function StatefulOptions(configuration: Props) {
  const [watermark, setWatermark] = useState(configuration.watermark);
  return <StudioExportBasicOptions {...configuration} watermark={watermark} setWatermark={(next) => { configuration.setWatermark(next); setWatermark(next); }} />;
}

function openAppearance(container: HTMLElement): HTMLDetailsElement {
  const details = container.querySelector('[data-studio-export-section="appearance"]');
  if (!(details instanceof HTMLDetailsElement)) throw new Error("배경·서명 설정 누락");
  const toggle = details.querySelector("summary");
  if (!toggle) throw new Error("배경·서명 펼침 누락");
  fireEvent.click(toggle);
  return details;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); useI18n.setState({ lang: "ko" }); });

describe("실제 결과와 연결된 내보내기 시각 선택", () => {
  it("실제 원고 미리보기를 형식 선택보다 먼저 배치하고 JPG 전환에도 투명도 권위를 따른다", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const configuration = props({ activePage: { id: "actual-page", elements: [], bg: "#ffffff" } });
    const view = render(<StudioExportBasicOptions {...configuration} />);
    const preview = screen.getByTestId("studio-export-composite-preview");
    const formats = screen.getByRole("group", { name: "파일 형식" });
    expect(preview.compareDocumentPosition(formats) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(preview.getAttribute("data-effective-transparent")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "JPG" }));
    expect(configuration.setExportFormat).toHaveBeenCalledExactlyOnceWith("jpg");
    view.rerender(<StudioExportBasicOptions {...configuration} exportFormat="jpg" />);
    expect(preview.getAttribute("data-effective-transparent")).toBe("false");
    expect(screen.getByRole("button", { name: "JPG" }).getAttribute("aria-pressed")).toBe("true");
    expect(configuration.setExportTransparent).not.toHaveBeenCalled();
  });

  it("직접 고르기와 타일 설명을 처음에는 접되 실제 선택값·경고는 숨기지 않는다", () => {
    const configuration = props({ canvasWidth: 2000, exportScale: 2, watermark: { ...props().watermark, text: "" } });
    const { container } = render(<StudioExportBasicOptions {...configuration} />);
    const manual = container.querySelector('[data-studio-export-manual="true"]');
    const extra = container.querySelector('[data-studio-export-output-details="true"]');
    if (!(manual instanceof HTMLDetailsElement) || !(extra instanceof HTMLDetailsElement)) throw new Error("내보내기 상세 설정 누락");
    const manualToggle = manual.querySelector(":scope > summary"), extraToggle = extra.querySelector(":scope > summary");
    if (!manualToggle || !extraToggle) throw new Error("내보내기 상세 설정 펼침 누락");
    expect(manualToggle.textContent).toContain("직접 고르기");
    expect(manualToggle.textContent).toContain("2×");
    expect(manual.querySelector("details")).toBeNull();
    // JSDOM 역할 조회는 닫힌 details의 가시성 판정이 아니다. 접힘과 동일 입력 보존을 검증한다.
    const scaleChoice = within(manual).getByRole("button", { name: "3×", hidden: true });
    const tileInfo = extra.querySelector('[data-studio-export-tile-plan="true"]');
    expect(manual.open).toBe(false);
    expect(extra.open).toBe(false);
    expect(scaleChoice.closest("details")).toBe(manual);
    expect(tileInfo).not.toBeNull();
    expect(tileInfo?.closest("details")).toBe(extra);
    const values = container.querySelector('[data-studio-export-output-summary="true"] dl');
    expect(values?.textContent).toContain("4000 × 2400 px");
    expect(values?.textContent).toContain("문구 없음");
    const warning = screen.getByText("큰 이미지예요. 제출처의 가로·세로 제한을 확인하세요.", { exact: false });
    expect(warning.closest("details")).toBeNull();
    fireEvent.click(manualToggle);
    expect(manual.open).toBe(true);
    expect(within(manual).getByRole("button", { name: "3×" })).toBe(scaleChoice);
    fireEvent.click(scaleChoice);
    expect(configuration.setExportScale).toHaveBeenCalledExactlyOnceWith(3);
    expect(configuration.setExportPresetId).toHaveBeenCalledExactlyOnceWith(null);
    fireEvent.click(manualToggle);
    expect(manual.open).toBe(false);
    expect(manual.contains(scaleChoice)).toBe(true);
    fireEvent.click(extraToggle);
    expect(extra.open).toBe(true);
    expect(extra.querySelector('[data-studio-export-tile-plan="true"]')).toBe(tileInfo);
    fireEvent.click(extraToggle);
    expect(extra.open).toBe(false);
    expect(extra.querySelector('[data-studio-export-tile-plan="true"]')).toBe(tileInfo);
  });

  it.each([[800, 1200], [1200, 800], [800, 40000]])("출력 도식의 %s×%s 비율은 실제 크기를 따른다", (canvasWidth, canvasHeight) => {
    const { container } = render(<StudioExportBasicOptions {...props({ canvasWidth, canvasHeight })} />);
    const paper = container.querySelector('[data-studio-export-aspect="true"] rect');
    expect(paper).not.toBeNull();
    const shownWidth = Number(paper?.getAttribute("width"));
    const shownHeight = Number(paper?.getAttribute("height"));
    expect(shownWidth).toBeGreaterThan(0);
    expect(shownHeight).toBeGreaterThan(0);
    expect(shownWidth / shownHeight).toBeCloseTo(canvasWidth / canvasHeight, 8);
  });

  it.each([
    ["tl", "왼쪽 위"], ["tr", "오른쪽 위"], ["center", "가운데"], ["bl", "왼쪽 아래"], ["br", "오른쪽 아래"],
  ] as const)("%s 위치 선택은 서명 내용·투명도·기존 보호 설정을 그대로 보존한다", (position, name) => {
    const configuration = props({ watermark: { ...props().watermark, position: position === "br" ? "tl" : "br" } });
    const { container } = render(<StatefulOptions {...configuration} />);
    openAppearance(container);
    const group = screen.getByRole("group", { name: "워터마크 위치" });
    expect(within(group).getAllByRole("radio")).toHaveLength(5);
    const radio = within(group).getByRole("radio", { name });
    fireEvent.click(radio);
    expect(configuration.setWatermark).toHaveBeenCalledExactlyOnceWith({ ...configuration.watermark, position });
    expect(radio.getAttribute("type")).toBe("radio");
    expect((radio as HTMLInputElement).checked).toBe(true);
  });

  it("위치를 바꾸고 설정을 접었다 열어도 선택과 문구가 남는다", () => {
    const { container } = render(<StatefulOptions {...props()} />);
    const details = openAppearance(container);
    fireEvent.click(screen.getByRole("radio", { name: "가운데" }));
    const toggle = details.querySelector("summary");
    if (!toggle) throw new Error("배경·서명 펼침 누락");
    fireEvent.click(toggle); fireEvent.click(toggle);
    expect((screen.getByRole("radio", { name: "가운데" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("textbox", { name: "워터마크 문구" }) as HTMLInputElement).value).toBe("© 작가");
  });

  it("진행 중에는 시각 위치와 투명도 입력도 잠근다", () => {
    const configuration = props({ busy: true });
    const { container } = render(<StatefulOptions {...configuration} />);
    openAppearance(container);
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.matches(":disabled")).toBe(true);
      fireEvent.click(radio);
    }
    expect(screen.getByRole("slider", { name: "워터마크 투명도" }).matches(":disabled")).toBe(true);
    expect(configuration.setWatermark).not.toHaveBeenCalled();
  });

  it("두 내보내기의 native 위치 그룹 이름과 선택이 서로 섞이지 않는다", () => {
    const first = render(<StatefulOptions {...props()} />);
    const second = render(<StatefulOptions {...props()} />);
    openAppearance(first.container); openAppearance(second.container);
    const firstRadio = within(first.container).getByRole("radio", { name: "가운데" });
    const secondRadio = within(second.container).getByRole("radio", { name: "가운데" });
    expect(firstRadio.getAttribute("name")).not.toBe(secondRadio.getAttribute("name"));
    fireEvent.click(secondRadio);
    expect((firstRadio as HTMLInputElement).checked).toBe(false);
    expect((secondRadio as HTMLInputElement).checked).toBe(true);
  });

  it("영문에서도 위치와 파일 형식에 번역된 접근성 이름을 제공한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StudioExportBasicOptions {...props()} />);
    openAppearance(container);
    expect(screen.getByRole("group", { name: "Watermark position" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Bottom right" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PNG" })).toBeTruthy();
  });
});
