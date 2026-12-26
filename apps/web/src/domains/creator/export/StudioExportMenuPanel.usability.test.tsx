// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import { resetStudioPdfPrintSpecDraft } from "./studio-export-print-spec";
import { StudioEnhancedExportMenuPanel } from "./StudioEnhancedExportMenuPanel";
import { StudioExportMenuPanel, type StudioExportMenuPanelProps } from "./StudioExportMenuPanel";
import { openStudioExportSection } from "./StudioExportMenuPanel.test-helpers";

function panelProps(overrides: Partial<StudioExportMenuPanelProps> = {}): StudioExportMenuPanelProps {
  return {
    canvasWidth: 800, canvasHeight: 1200, exportScale: 1, exportFormat: "png",
    exportTransparent: false, exportPresetId: null, isExporting: false,
    watermark: { enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 },
    exportTitle: "첫 원고", pageCount: 4, pageLabels: ["1", "2", "3", "4"],
    setExportScale: vi.fn(), setExportFormat: vi.fn(), setExportTransparent: vi.fn(),
    setExportPresetId: vi.fn(), setWatermark: vi.fn(), onCopyToClipboard: vi.fn(),
    onDownloadCurrentPage: vi.fn(), capturePagesForPreset: vi.fn(async () => []),
    ...overrides,
  };
}

function section(id: string): HTMLDetailsElement {
  const element = document.querySelector(`[data-studio-export-section="${id}"]`);
  if (!(element instanceof HTMLDetailsElement)) throw new Error(`설정 섹션 누락: ${id}`);
  return element;
}

beforeEach(() => { resetStudioExportGeometryDraft(); resetStudioPdfPrintSpecDraft(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("처음 사용하는 사람의 이미지 다운로드", () => {
  it("형식·크기와 바닥 내려받기를 먼저 보여주고 전문 설정은 접어 둔다", () => {
    const props = panelProps();
    render(<StudioExportMenuPanel {...props} />);

    expect(screen.getByRole("button", { name: "PNG" }).getAttribute("aria-pressed")).toBe("true");
    const download = screen.getByRole("button", { name: "PNG로 내려받기" });
    expect(download.closest("details")).toBeNull();
    for (const id of ["appearance", "range", "print", "exchange", "publish"]) {
      expect(section(id).open).toBe(false);
    }
    // 내려받기는 접힘 순서와 무관하게 시트 바닥에 붙는 행동 줄(스크롤하지 않아도 보인다)이다.
    const bar = download.closest("[data-studio-export-primary-action]");
    expect(bar?.className).toMatch(/\bsticky\b/u);
    expect(bar?.parentElement?.lastElementChild).toBe(bar);
    expect(props.capturePagesForPreset).not.toHaveBeenCalled();
    expect(props.onDownloadCurrentPage).not.toHaveBeenCalled();
  });

  it("선택한 파일 형식을 표시하고 툴바의 현재 페이지 저장 함수를 한 번 실행한다", () => {
    const props = panelProps();
    const result = render(<StudioExportMenuPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "WebP" }));
    expect(props.setExportFormat).toHaveBeenCalledExactlyOnceWith("webp");
    result.rerender(<StudioExportMenuPanel {...props} exportFormat="webp" />);
    fireEvent.click(screen.getByRole("button", { name: "WebP로 내려받기" }));
    expect(props.onDownloadCurrentPage).toHaveBeenCalledOnce();
    expect(props.capturePagesForPreset).not.toHaveBeenCalled();
  });

  it("다른 내보내기가 진행 중이면 현재 페이지 중복 저장을 막는다", () => {
    const props = panelProps({ isExporting: true });
    render(<StudioExportMenuPanel {...props} />);
    const download = screen.getByRole("button", { name: "파일 준비 중…" });
    expect(download.hasAttribute("disabled")).toBe(true);
    fireEvent.click(download);
    expect(props.onDownloadCurrentPage).not.toHaveBeenCalled();
  });

  it("전체 페이지 ZIP도 기본 화면에서 찾을 수 있고 검증 상세만 접혀 있다", () => {
    render(<StudioEnhancedExportMenuPanel {...panelProps()} />);
    expect(screen.getByRole("heading", { name: "전체 4페이지 PNG · ZIP" })).toBeTruthy();
    const zip = screen.getByRole("button", { name: "페이지 ZIP 다운로드" });
    expect(zip.closest("details")).toBeNull();
    expect(section("zip-options").open).toBe(false);
    expect(zip.compareDocumentPosition(section("publish")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("접기 구역을 열어 기존 교환 형식과 인쇄 설정을 계속 사용할 수 있다", () => {
    render(<StudioExportMenuPanel {...panelProps()} />);
    openStudioExportSection("더 많은 형식과 표시");
    expect(section("exchange").open).toBe(true);
    expect(screen.getByRole("button", { name: "ORA" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "CBZ · 4P" })).toBeTruthy();
    openStudioExportSection("인쇄·PDF");
    expect(screen.getByRole("button", { name: "PDF (전체 4페이지)" })).toBeTruthy();
  });

  it("인쇄 설정을 접었다 다시 열어도 수정한 해상도를 보존한다", () => {
    render(<StudioExportMenuPanel {...panelProps()} />);
    openStudioExportSection("인쇄·PDF");
    const dpi = screen.getByLabelText("내보내기 해상도 DPI") as HTMLInputElement;
    fireEvent.change(dpi, { target: { value: "150" } });
    const summary = section("print").querySelector("summary");
    if (!summary) throw new Error("인쇄 설정 제목 누락");
    fireEvent.click(summary);
    expect(section("print").open).toBe(false);
    openStudioExportSection("인쇄·PDF");
    expect((screen.getByLabelText("내보내기 해상도 DPI") as HTMLInputElement).value).toBe("150");
  });

  it("전문 설정은 `자세히` 하나에 모으고, 바꾼 설정 수를 접힌 줄에 알린다", () => {
    const more = () => {
      const element = document.querySelector('[data-studio-export-more="true"]');
      if (!(element instanceof HTMLDetailsElement)) throw new Error("자세히 접기 누락");
      return element;
    };
    const props = panelProps();
    const view = render(<StudioEnhancedExportMenuPanel {...props} pageCount={1} pageLabels={["1"]} />);
    expect(more().open).toBe(false);
    for (const id of ["appearance", "panel-delivery", "range", "print", "exchange", "publish", "zip-options"]) {
      expect(more().contains(section(id)), id).toBe(true);
    }
    expect(more().querySelector("[data-studio-export-changed-count]")).toBeNull();
    view.rerender(<StudioEnhancedExportMenuPanel {...props} pageCount={1} pageLabels={["1"]} exportTransparent exportPresetId="naver-webtoon" />);
    expect(more().querySelector(":scope > summary")?.getAttribute("aria-label")).toBe("자세히 · 바꾼 설정 2개");
  });

  it("범위 오류가 있으면 숨기지 않고 수정할 페이지 범위를 펼친다", () => {
    render(<StudioExportMenuPanel {...panelProps({ pageCount: 0, pageLabels: [] })} />);
    expect(section("range").open).toBe(true);
    expect(document.querySelector<HTMLDetailsElement>('[data-studio-export-more="true"]')?.open).toBe(true);
    expect(screen.getByRole("spinbutton", { name: "내보내기 시작 페이지" })).toBeTruthy();
  });

  it("용도 바의 인쇄·PDF 묶음과 전문가·호환 형식 열기가 실제 섹션을 펼친다", () => {
    render(<StudioExportMenuPanel {...panelProps()} />);
    expect(section("print").open).toBe(false);
    expect(section("exchange").open).toBe(false);
    const expert = screen.getByTestId("studio-export-expert-formats") as HTMLDetailsElement;
    expect(expert.open).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "인쇄·PDF 묶음" }));
    expect(section("print").open).toBe(true);
    expect(screen.getByRole("button", { name: "PDF (전체 4페이지)" })).toBeTruthy();

    fireEvent.click(expert.querySelector("summary")!);
    expect(expert.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "교환·전문 형식 열기" }));
    expect(section("exchange").open).toBe(true);
  });
});
